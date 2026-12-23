"""Exercise the generator through its CLI and the real workload loader."""

import re
import subprocess
import sys
import tempfile
from pathlib import Path


def generate(*args):
    return subprocess.check_output([sys.executable, "gen/gen.py", *args])


def simulate(path, workload, *args):
    path.write_bytes(workload)
    return subprocess.check_output(["./ossim", str(path), "--sched", "rr", *args], text=True)


with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / "workload.txt"
    for seed in range(1, 101):
        workload = generate("--seed", str(seed))
        summary = simulate(path, workload)
        if "finished=4/4 aborted=0" not in summary:
            raise AssertionError(f"Seed {seed} failed to finish all four processes\n{summary}")

    # Vary only simulated I/O. Every other workload line must stay identical.
    without_io = generate("--seed", "17", "--io", "0")
    with_io = generate("--seed", "17", "--io", "1")
    assert without_io.splitlines() == [
        line for line in with_io.splitlines() if not line.startswith(b"    io ")
    ]

    for example in ("short", "local", "random"):
        sample_path = Path("workloads/gen") / f"{example}.txt"
        data = sample_path.read_bytes()
        count = len(re.findall(rb"^process ", data, re.M))
        assert f"finished={count}/{count} aborted=0" in simulate(path, data), example

    mixed = ("--seed", "17", "--procs", "4", "--pages", "1", "--burst", "2", "2",
             "--bursts", "4", "4", "--io", "1",
             "--io-len", "2", "2", "--disk", "1", "--disk-pattern", "local")
    sample = generate(*mixed)
    assert sample == generate(*mixed), "seed 17 produced different bytes"
    cylinders = [int(n) for n in re.findall(rb"^    disk (\d+)", sample, re.M)]
    assert len(cylinders) == sample.count(b"    io 2\n") == 16
    assert all(abs(a - b) <= 5 for a, b in zip(cylinders, cylinders[1:]))
    # 4 processes x 4 bursts x 2 ticks. Each private page faults once.
    # The disk serves 16 explicit requests plus 4 page-ins.
    result = simulate(path, sample, "--frames", "4")
    metrics = dict(re.findall(r"\b(\w+)=([\w/]+)", result))
    for key, expected in (("cpu_busy", "32"), ("page_faults", "4"),
                          ("disk_requests", "20"), ("finished", "4/4")):
        assert metrics[key] == expected, (key, expected, metrics[key])
    scatter = generate(*mixed[:-1], "random")
    scattered = [int(n) for n in re.findall(rb"^    disk (\d+)", scatter, re.M)]
    assert any(abs(a - b) > 5 for a, b in zip(scattered, scattered[1:]))
    assert "finished=4/4" in simulate(path, scatter)

    # One process isolates page locality. Both runs execute the same 128 CPU ticks.
    cpu = ("--seed", "17", "--procs", "1", "--arrive-max", "0", "--burst", "128",
           "128", "--bursts", "1", "1", "--pages", "32", "--io", "0", "--disk", "0")
    faults = []
    for locality in ("0", "1"):
        output = simulate(path, generate(*cpu, "--locality", locality),
                          "--frames", "3", "--replace", "lru")
        assert "finished=1/1" in output
        faults.append(int(re.search(r"\bpage_faults=(\d+)", output).group(1)))
    # The local window fits in three frames. Each distinct page can fault only once.
    assert 1 <= faults[1] <= 3 and faults[0] > faults[1], faults
    print(f"Locality 0 and 1: {faults[0]} and {faults[1]} faults")

    # Exercise each loader limit while keeping the simulations short.
    maximum = ("--pages", "1024", "--io", "0", "--disk", "0")
    many = generate(*maximum, "--procs", "64", "--bursts", "128", "128", "--burst", "1", "1")
    assert "finished=64/64" in simulate(path, many, "--no-paging")
    long_burst = generate(*maximum, "--procs", "1", "--bursts", "1", "1", "--burst", "512", "512")
    assert "finished=1/1" in simulate(path, long_burst)

for args in [("--procs", "65"), ("--pages", "1025"), ("--burst", "1", "513"),
             ("--bursts", "64", "64", "--io", "1", "--disk", "1")]:
    result = subprocess.run([sys.executable, "gen/gen.py", *args], capture_output=True)
    assert result.returncode and not result.stdout and b"error:" in result.stderr, args

print("generator checks passed")
