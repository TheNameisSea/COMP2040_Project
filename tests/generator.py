"""Exercise the generator through its CLI and the real workload loader."""

import re
import subprocess
import sys
import tempfile
from pathlib import Path


def generate(*args):
    return subprocess.check_output([sys.executable, "tools/gen.py", *args])


def simulate(path, workload, *args):
    path.write_bytes(workload)
    return subprocess.check_output(["./ossim", str(path), "--sched", "rr", *args], text=True)


with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / "workload.txt"
    mixed = ("--seed", "17", "--procs", "4", "--bursts", "4", "4", "--io", "1",
             "--io-len", "2", "2", "--disk", "1", "--disk-pattern", "local")
    sample = generate(*mixed)
    assert sample == generate(*mixed), "seed 17 produced different bytes"
    cylinders = [int(n) for n in re.findall(rb"^    disk (\d+)", sample, re.M)]
    assert len(cylinders) == sample.count(b"    io 2\n") == 16
    assert all(abs(a - b) <= 5 for a, b in zip(cylinders, cylinders[1:]))
    assert "finished=4/4" in simulate(path, sample)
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
    assert faults[1] == 3 and faults[0] > 4 * faults[1], faults
    print(f"Locality 0 and 1: {faults[0]} and {faults[1]} faults")

    # Exercise each loader limit while keeping the simulations short.
    maximum = ("--pages", "1024", "--io", "0", "--disk", "0")
    many = generate(*maximum, "--procs", "64", "--bursts", "128", "128", "--burst", "1", "1")
    assert "finished=64/64" in simulate(path, many, "--no-paging")
    long_burst = generate(*maximum, "--procs", "1", "--bursts", "1", "1", "--burst", "512", "512")
    assert "finished=1/1" in simulate(path, long_burst)

for args in [("--procs", "65"), ("--pages", "1025"), ("--burst", "1", "513"),
             ("--bursts", "64", "64", "--io", "1", "--disk", "1")]:
    result = subprocess.run([sys.executable, "tools/gen.py", *args], capture_output=True)
    assert result.returncode and not result.stdout and b"error:" in result.stderr, args

print("generator checks passed")
