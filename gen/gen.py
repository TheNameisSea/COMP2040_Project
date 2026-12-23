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
    args = parser.parse_args()

    if not 1 <= args.procs <= 64:
        parser.error("--procs must be in 1..64")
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
    # Each CPU burst can independently add an I/O and a disk operation.
    if args.bursts[1] * (1 + (args.io > 0) + (args.disk > 0)) > 128:
        parser.error("these --bursts, --io and --disk settings can exceed 128 ops per process")
    return args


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

    for pid in range(1, args.procs + 1):
        arrival = structure.randint(0, args.arrive_max)
        priority = structure.randint(1, 5)
        print(f"process P{pid} arrive={arrival} prio={priority} pages={args.pages}")
        start = pages.randrange(args.pages - window + 1)
        for _ in range(structure.randint(*args.bursts)):
            length = structure.randint(*args.burst)
            refs = []
            for _ in range(length):
                if pages.random() < args.locality:
                    page = start + pages.randrange(window)
                else:
                    page = pages.randrange(args.pages)
                refs.append(str(page))
            print(f"    cpu {length} refs={','.join(refs)}")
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
