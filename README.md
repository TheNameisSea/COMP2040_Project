# ossim

The starting code of the COMP2040 group project: a small simulator in which
processes, CPU scheduling, paging, a disk and semaphores run together, one
tick at a time. The tasks are in the project handout on Canvas. This file is
only about the code.

## Build and run

```
make
make test
./ossim --help
./ossim workloads/basic.txt --sched rr --quantum 4 --no-paging --gantt
```

`--trace` prints every change of state, `--gantt` the CPU timeline, and
`--csv out.csv` the numbers of each process.

## Where you work

| File | What to write |
|---|---|
| `src/sched.c` | SJF, SRTF, PRIO, MLFQ (FCFS and RR are given) |
| `src/sync.c` | `deadlock_check()` |
| `src/mem.c` | LRU and Clock (FIFO is given) |
| `src/disk.c` | SSTF, SCAN and C-LOOK (FCFS is given) |
| `tests/run.sh` | a check for every policy you write |
| `workloads/` | your own workloads |

Read `src/kernel.c` first, the tick loop is there. You normally do not change
the other files. The workload format is in `include/workload.h`.

`make test` prints SKIP for a policy that is not written yet, and PASS or
FAIL once it is.

## Generate a workload

```sh
python3 gen/gen.py --procs 4 --seed 17 --pages 32 --locality 0.9 > /tmp/workload.txt
./ossim /tmp/workload.txt --sched rr --frames 8 --replace clock
```

Use `python3 gen/gen.py --help` for the burst, arrival, I/O and disk options.
The same seed and options reproduce the same file. Locality is the chance of
sampling a process's three-page window (or all its pages if it has fewer).
Other references sample its full address space. Disk operations use cylinders
0 through 199. The local pattern stays within five cylinders of the previous
generated disk request. The generator checks the largest possible operation
count for the requested ranges before printing.

Reproduce the examples included with the submission from the project root.

```sh
python3 gen/gen.py --seed 7 --procs 1 --bursts 1 1 --burst 5 5 --io 1 --disk 1 > workloads/gen/short.txt
python3 gen/gen.py --seed 17 --disk 1 --disk-pattern local > workloads/gen/local.txt
python3 gen/gen.py --seed 17 --disk 1 --disk-pattern random > workloads/gen/random.txt
```

### Shared resources for Theme 8

`--resources N` makes the first N processes share N resources (2 to 32,
at most the process count). Other processes run in the background. The
default of zero disables resource operations. Use `--resource-pattern cycle`
for circular requests or `ordered` for the same pairs in ascending order.
With all arrivals at zero, the cycle forms when the last participant
requests its second resource. Staggered arrivals can let a process finish
before the cycle forms.

```sh
python3 gen/gen.py --seed 5 --procs 6 --resources 4 --resource-pattern cycle \
  --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0 --disk 0 > /tmp/resources.txt
./ossim /tmp/resources.txt --no-paging --sched rr --quantum 4 --deadlock-every 5 --recover min-work
```

Use `--resource-pattern random --rounds R` for workloads that deadlock many
times. Every process then takes a random pair of resources in each round.

### Reruns, several CPUs and the cost of a check

```sh
./ossim workloads/deadlock.txt --sched rr --quantum 2 --no-paging \
  --deadlock-every 5 --recover min-work --rerun --cpus 2 --check-cost 1 --gantt
```

`--rerun` starts killed victims again, `--cpus N` runs up to 16 CPUs from one
ready queue, and `--check-cost N` makes every deadlock check use N ticks of
CPU 0. All three are off by default. See D-21 to D-23 in DECISION.md.

`sh tools/exp3_cpus.sh` and then `python3 tools/plot_cpus.py` repeat the
experiment on several CPUs.

### Experiment 1

After `make`, run `sh tools/exp1.sh` from the project root. The script
writes `results/exp1/io.csv` and checks the 900 runs. With Matplotlib it
also draws `docs/figures/exp1_io.png`. If Matplotlib is installed in
Windows Python, use `PLOT_PYTHON=python.exe sh tools/exp1.sh` in WSL.
To redraw from the CSV alone, run `python3 tools/plot_exp1.py`.
See [the checks and results](docs/checks/exp1.md).
