#!/usr/bin/env python3
"""Generate a reproducible ossim workload on standard output."""

import argparse
import random


def options():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--procs", type=int, default=4, help="number of processes (1..64)")
    parser.add_argument("--seed", type=int, default=1, help="random seed (default 1)")
    parser.add_argument("--arrive-max", type=int, default=10, help="latest arrival tick")
    parser.add_argument("--burst", nargs=2, type=int, metavar=("MIN", "MAX"),
                        default=(3, 10), help="ticks per CPU burst (1..512)")
    parser.add_argument("--bursts", nargs=2, type=int, metavar=("MIN", "MAX"),
                        default=(1, 3), help="CPU bursts per process")
    parser.add_argument("--io", type=float, default=0.3, help="I/O probability after each burst")
    parser.add_argument("--io-len", nargs=2, type=int, metavar=("MIN", "MAX"),
                        default=(1, 5), help="ticks per I/O")
    parser.add_argument("--pages", type=int, default=16, help="pages per process (1..1024)")
    parser.add_argument("--locality", type=float, default=0.8,
                        help="probability of referencing the process's three-page working set")
    parser.add_argument("--disk", type=float, default=0.2, help="disk probability after each burst")
    parser.add_argument("--disk-pattern", choices=("random", "local"), default="random",
                        help="uniform cylinders 0..199, or within 5 of the previous request")
    parser.add_argument("--resources", type=int, default=0, metavar="N",
                        help="first N processes share N resources (0 disables, otherwise 2..32)")
    parser.add_argument("--resource-pattern", choices=("cycle", "ordered", "random"),
                        help="request the next resource cyclically (default), in ascending order, "
                             "or a random pair in each of --rounds rounds (every process)")
    parser.add_argument("--rounds", type=int, default=5,
                        help="rounds per process with --resource-pattern random (default 5)")
    args = parser.parse_args()

    if not 1 <= args.procs <= 64:
        parser.error("--procs must be in 1..64")
    if args.resources != 0 and not 2 <= args.resources <= min(args.procs, 32):
        parser.error("--resources must be 0 or 2..32 and cannot exceed --procs")
    if args.resource_pattern and not args.resources:
        parser.error("--resource-pattern requires --resources")
    if not 1 <= args.pages <= 1024:
        parser.error("--pages must be in 1..1024")
    if not 0 <= args.arrive_max <= 1_000_000_000:
        parser.error("--arrive-max must be in 0..1000000000")
    for name, bounds, limit in (("--burst", args.burst, 512),
                                ("--bursts", args.bursts, 128),
                                ("--io-len", args.io_len, 1_000_000_000)):
        if not 1 <= bounds[0] <= bounds[1] <= limit:
            parser.error(f"{name} requires 1 <= MIN <= MAX <= {limit}")
    for name in ("io", "disk", "locality"):
        if not 0 <= getattr(args, name) <= 1:
            parser.error(f"--{name} must be in 0..1")
    if args.rounds < 1:
        parser.error("--rounds must be at least 1")
    max_ops = args.bursts[1] * (1 + (args.io > 0) + (args.disk > 0))
    if args.resource_pattern == "random":
        # Three CPU bursts, two acquisitions and two releases per round.
        max_ops = args.rounds * (7 + (args.io > 0) + (args.disk > 0))
    elif args.resources:
        max_ops += 4  # Two acquisitions and their matching releases.
    if max_ops > 128:
        parser.error("these settings can exceed 128 ops per process")
    return args


def resource_claims(args):
    """Declare the resources and pair each participant with its two requests."""
    if not args.resources:
        return {}
    # One holder owns two instances so max-held has a unique choice in a cycle.
    heavy = random.Random(f"{args.seed}:resources").randint(1, args.resources)
    claims = {}
    for pid in range(1, args.resources + 1):
        claims[pid] = f"R{pid} {2 if pid == heavy else 1}"
        print(f"resource {claims[pid]}")

    pairs = {}
    for pid in claims:
        first, second = pid, pid % args.resources + 1
        if args.resource_pattern == "ordered" and first > second:
            first, second = second, first
        pairs[pid] = claims[first], claims[second]
    return pairs


def random_claims(args):
    """Declare resources of 1..3 instances. For each process, choose the two
    different resources of every round. A request takes all instances."""
    rng = random.Random(f"{args.seed}:resources")
    names = [f"R{i} {rng.randint(1, 3)}" for i in range(1, args.resources + 1)]
    for name in names:
        print(f"resource {name}")
    return {pid: [rng.sample(names, 2) for _ in range(args.rounds)]
            for pid in range(1, args.procs + 1)}


def main():
    args = options()
    structure = random.Random(args.seed)
    # Changing locality or the disk pattern preserves the other workload parameters.
    pages = random.Random(structure.getrandbits(64))
    disk = random.Random(structure.getrandbits(64))
    io_choices = random.Random(f"{args.seed}:io")
    io_lengths = random.Random(f"{args.seed}:io-length")
    disk_choices = random.Random(f"{args.seed}:disk-choice")
    cylinder = disk.randrange(200)
    window = min(3, args.pages)

    rounds = random_claims(args) if args.resource_pattern == "random" else None
    claims = {} if rounds else resource_claims(args)

    for pid in range(1, args.procs + 1):
        arrival = structure.randint(0, args.arrive_max)
        priority = structure.randint(1, 5)
        print(f"process P{pid} arrive={arrival} prio={priority} pages={args.pages}")
        pair = claims.get(pid)
        if pair:
            print(f"    acquire {pair[0]}")
        start = pages.randrange(args.pages - window + 1)
        bursts = args.rounds if rounds else structure.randint(*args.bursts)

        def cpu_burst():
            length = structure.randint(*args.burst)
            refs = []
            for _ in range(length):
                if pages.random() < args.locality:
                    page = start + pages.randrange(window)
                else:
                    page = pages.randrange(args.pages)
                refs.append(str(page))
            print(f"    cpu {length} refs={','.join(refs)}")

        for burst in range(bursts):
            cpu_burst()
            if rounds:
                first, second = rounds[pid][burst]
                print(f"    acquire {first}")
                cpu_burst()
                print(f"    acquire {second}")
                cpu_burst()
                print(f"    release {second}")
                print(f"    release {first}")
            if pair and burst == 0:
                print(f"    acquire {pair[1]}")
            if pair and burst == bursts - 1:
                print(f"    release {pair[1]}")
                print(f"    release {pair[0]}")
            if io_choices.random() < args.io:
                print(f"    io {io_lengths.randint(*args.io_len)}")
            if disk_choices.random() < args.disk:
                if args.disk_pattern == "local":
                    cylinder = disk.randint(max(0, cylinder - 5), min(199, cylinder + 5))
                else:
                    cylinder = disk.randrange(200)
                print(f"    disk {cylinder}")
        print("end")


if __name__ == "__main__":
    main()
