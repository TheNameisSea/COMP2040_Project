#!/usr/bin/env python3
"""Rules that must hold for every scheduler and number of CPUs.

The exact numbers are in docs/checks/multicpu.md. Here we only check what is
true for any run: every tick of every CPU is counted once, no CPU work gets
lost from the books, and killed processes that rerun all finish.
"""

import os
import re
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OSSIM = os.path.join(ROOT, "ossim")
GEN = ["python3", os.path.join(ROOT, "gen", "gen.py")]
PLAIN = ["--procs", "8", "--io", "0.3", "--disk", "0.2"]
LOCKS = ["--procs", "6", "--resources", "4", "--resource-pattern", "random",
         "--rounds", "3", "--burst", "1", "5", "--io", "0.2", "--disk", "0"]
RECOVER = ["--deadlock-every", "5", "--check-cost", "1", "--rerun", "--recover"]


def run(workload, *options):
    """The summary values and the CPU ticks of each process."""
    result = subprocess.run([OSSIM, workload, *options, "--csv", "-"],
                            capture_output=True, text=True, check=True)
    summary = dict(re.findall(r"(\w+)=(\S+)", result.stdout.split("\nsummary\n")[1]))
    rows = result.stdout.split("pid,name,", 1)[1].splitlines()[1:]
    return summary, [int(row.split(",")[8]) for row in rows]


def demand(workload):
    """CPU ticks that each process asks for in the workload file."""
    needs = []
    for line in open(workload):
        words = line.split()
        if words[:1] == ["process"]:
            needs.append(0)
        elif words[:1] == ["cpu"]:
            needs[-1] += int(words[1])
    return needs


def check(workload, cpus, *options):
    summary, cpu = run(workload, "--cpus", str(cpus), "--max-ticks", "20000", *options)
    where = f"{workload} --cpus {cpus} {' '.join(options)}: {summary}"
    needs = demand(workload)
    assert summary["finished"] == f"{len(needs)}/{len(needs)}", where
    assert cpu == needs, where
    busy, idle, kernel = (int(summary[k]) for k in ("cpu_busy", "cpu_idle", "cpu_kernel"))
    assert busy + idle + kernel == int(summary["ticks"]) * cpus, where
    assert busy == sum(cpu) + int(summary.get("lost_work", 0)), where
    assert summary.get("kills") == summary.get("reruns"), where


def main():
    with tempfile.TemporaryDirectory() as folder:
        for seed in range(1, 4):
            files = {}
            for name, options in (("plain", PLAIN), ("locks", LOCKS)):
                files[name] = os.path.join(folder, f"{name}{seed}.txt")
                with open(files[name], "w") as out:
                    subprocess.run([*GEN, "--seed", str(seed), *options], stdout=out, check=True)
            for sched in ("fcfs", "rr", "sjf", "srtf", "prio", "mlfq"):
                for cpus in (1, 2, 5):
                    check(files["plain"], cpus, "--sched", sched, "--frames", "9")
                    check(files["plain"], cpus, "--sched", sched, "--no-paging")
                for cpus in (1, 3):
                    check(files["locks"], cpus, "--sched", sched, "--no-paging",
                          *RECOVER, "min-work")
    print("multi-CPU checks passed")


if __name__ == "__main__":
    main()
