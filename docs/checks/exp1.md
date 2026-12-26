# Experiment 1 — CPU scheduling as I/O becomes more frequent

How do the mean time spent ready and the mean time to first dispatch
change with the probability of an I/O operation after each CPU burst?

## Hand check

Generate two jobs with the following options. Repeat with `--io 0`.

```sh
python3 gen/gen.py --seed 5 --procs 2 --arrive-max 0 --disk 0 \
  --bursts 2 2 --burst 2 2 --io-len 3 3 --io 0.8 > /tmp/io-check.txt
./ossim /tmp/io-check.txt --sched fcfs --no-paging --gantt
```

Both arrive at 0 and P1 enters the queue first. Intervals below exclude
the end tick. With probability 0, consecutive CPU operations keep the CPU.
P1 runs [0,4) and P2 runs [4,8). Both mean waiting and mean response are
(0 + 4)/2 = 2 ticks.

With probability 0.8 and seed 5, P1 blocks after its first burst and P2
blocks after both. P1 runs [0,2), P2 [2,4), the CPU idles [4,5), P1 runs
[5,7) and P2 [7,9). P2 finishes its last I/O at 12. Neither job waits
after returning from I/O. Both means are (0 + 2)/2 = 1 tick.
These cases run in `tests/generator.py` through `make test`.

## Experiment and runner check

Run `sh tools/exp1.sh` after `make`. Each seed from 1 to 30 defines eight
jobs arriving in ticks 0–20, with priorities 1–5 and five CPU bursts of
2–12 ticks each. Each burst, including the last, independently has a
chance of a 12-tick I/O delay. The same random draws select I/O at each
probability, so increasing it only adds delays. All other workload lines
matched within each seed. Explicit disk requests and paging are off.
RR and PRIO use quantum 4. MLFQ uses 4, 8 and 16 with a boost every 20 ticks.

The CSV has 30 × 5 × 6 = 900 rows. All runs finished eight jobs. Each
table entry is the mean of the 30 reported per-run means in ticks,
shown as waiting / response. Error bars in [the plot](../figures/exp1_io.png)
give the sample standard deviation of these means divided by √30.

| Policy | 0 | 0.2 | 0.4 | 0.6 | 0.8 |
|---|---:|---:|---:|---:|---:|
| FCFS | 116.07 / 116.07 | 139.62 / 76.23 | 154.77 / 48.65 | 156.89 / 31.86 | 163.27 / 21.27 |
| RR | 209.89 / 11.99 | 199.77 / 11.19 | 191.75 / 10.14 | 183.88 / 9.70 | 175.30 / 9.12 |
| SJF | 111.91 / 111.91 | 121.02 / 86.10 | 127.64 / 64.06 | 126.80 / 49.81 | 124.37 / 38.96 |
| SRTF | 147.64 / 43.82 | 142.72 / 40.46 | 136.86 / 36.55 | 131.23 / 35.16 | 125.52 / 32.76 |
| PRIO | 137.91 / 79.28 | 131.59 / 73.16 | 125.52 / 64.95 | 120.71 / 57.73 | 115.92 / 52.55 |
| MLFQ | 201.82 / 7.25 | 198.31 / 6.98 | 192.20 / 6.52 | 184.60 / 6.47 | 175.14 / 6.18 |

For an independent check of the runner's seed 1, RR, 0.4 row, run

```sh
python3 gen/gen.py --seed 1 --procs 8 --arrive-max 20 --burst 2 12 \
  --bursts 5 5 --io-len 12 12 --disk 0 --io 0.4 > /tmp/rr-check.txt
./ossim /tmp/rr-check.txt --sched rr --quantum 4 --no-paging
```

Per-process waits sum to 225 + 189 + 189 + 193 + 207 + 208 + 234 + 214
= 1,659. Responses sum to 2 + 10 + 20 + 0 + 22 + 15 + 7 + 12 = 88.
Dividing by eight gives 207.375 and 11 ticks. The CSV and direct run
both report 207.38 and 11.00, 305 busy ticks and 83 context switches.

At zero I/O, FCFS and SJF run each job to completion once dispatched.
More blocking gives other jobs earlier first turns but can send each
returning job through the queue several times. FCFS shows this most
clearly. Its mean response falls by 94.80 ticks while mean waiting rises
by 47.20. MLFQ gives new arrivals the shortest mean response throughout.
At probability 0.8, PRIO gives the lowest mean waiting, yet its mean
response is the highest. Rankings depend on the metric and this workload.

## Resource generator hand check for Experiment 3

```sh
python3 gen/gen.py --procs 2 --resources 2 --seed 5 --arrive-max 0 \
  --burst 1 6 --bursts 1 1 --io 0 --disk 0 > /tmp/cycle.txt
./ossim /tmp/cycle.txt --sched fcfs --no-paging --deadlock-every 5 --recover min-work
```

P1 holds both R1 instances at tick 0. P2 holds the single R2 instance.
P1 runs [0,6) and blocks on R2 at the end of tick 5. P2 runs [6,9)
and blocks on R1 at the end of tick 8. The detector runs after execution,
so the first positive check is tick 10 and its delay is 10 − 8 = 2.

| Recovery | Victim | Instances released | CPU ticks lost |
|---|---|---:|---:|
| min-work | P2 | 1 | 3 |
| max-held | P1 | 2 | 6 |

Each survivor can obtain its second resource, release both and finish.
With `--resource-pattern ordered`, P2 queues for R1 at arrival and holds
nothing. P1 can acquire R2 and release both. Both finish by tick 9.

For the two patterns in the README example, seeds 1–5, intervals
1, 2, 5, 10, 20, 50 and both policies gave 60 runs per pattern. Each
ordered run finished all six processes. Each cycle run aborted one and
finished five. A simultaneous ring isolates detection delay. Once the
participants block, their CPU times freeze, so the same policy on that
ring loses the same work at every interval. Treat this as a controlled
baseline when interpreting the theme experiment.
