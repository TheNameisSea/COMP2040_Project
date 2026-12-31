# Rerun, several CPUs and the cost of a check: hand checks

Sections 1 to 5 were written before the code was run, and all values came out
as written. Rules: DECISION.md D-21 (`--rerun`),
D-22 (`--cpus`) and D-23 (`--check-cost`). "t" is a tick; a job that runs
its last tick at t finishes at t + 1.

## 1. Rerun, one CPU: workloads/deadlock.txt

`--sched rr --quantum 2 --no-paging --deadlock-every 5 --recover min-work --rerun`

Up to t = 15 nothing changes (docs/checks/recover.md): the deadlock forms
at 12, is found at 15, and B is killed after 4 ticks of work.

| ticks | runs | what happens |
|---|---|---|
| 15 | idle | B is killed, A gets R2 and is ready |
| 16-17 | A | B arrives again at 16, behind A. A finishes at 18 |
| 18 | B | first cpu tick again, then takes R2 (free) |
| 19-21 | B | then takes R1 (free) |
| 22-23 | B | finishes at 24 |

Turnaround counts from the first arrival: A 18, B 24 - 1 = 23, C 15.
Mean 56 / 3 = **18.67**. `finished=3/3 aborted=0`, 24 ticks, busy
2 + 3 + 2 + 6 + 6 = 19 plus B's lost 4 = **23**, idle **1**.
`kills=1 lost_work=4`, `reruns=1`.

## 2. Two CPUs, FCFS: workloads/basic.txt (24, 3, 3)

CPU 0 runs P1 for 0-23. CPU 1 runs P2 for 0-2 and P3 for 3-5.
Waiting 0, 0, 3: mean **1.00**. Turnaround 24, 3, 6: mean **11.00**.
3 dispatches. 24 ticks x 2 CPUs = 48, busy 30: utilization **62.50%**.

## 3. Two CPUs, MLFQ: workloads/mlfq_2cpu.txt (q = 2)

| ticks | CPU 0 | CPU 1 | after them |
|---|---|---|---|
| 0-1 | P1 | P2 | both used 2 ticks, both go to level 1 |
| 2-3 | P3 | P4 | they were ready at level 0; both go to level 1 |
| 4-5 | P1 | P2 | P1, P2 were ready at the same level; both finish at 6 |
| 6-7 | P3 | P4 | both finish at 8 |

Turnaround 6, 6, 8, 8: mean **7.00**. Response 0, 0, 2, 2: mean **1.00**.
Waiting = turnaround - 4: mean **3.00**.
At tick 4 both CPUs must see that their quantum is over. With a single
"who expired" variable, P4 would overwrite P3 and P3 would keep its CPU.

## 4. Two CPUs with a deadlock: workloads/deadlock.txt

`--sched rr --quantum 2 --no-paging --deadlock-every 5 --recover min-work --cpus 2`

| ticks | CPU 0 | CPU 1 | what happens |
|---|---|---|---|
| 0-1 | A | C | B arrives at 1. After t = 1 A takes R1 |
| 2-3 | B | A | both quanta were over. After t = 2 B takes R2 |
| 4-5 | C | B | after t = 5 B wants R1 and blocks (4 cpu ticks) |
| 6 | A | C | A wants R2 and blocks (5 cpu ticks): **f = 6** |
| 7 | idle | C | C finishes at 8 |
| 8-10 | idle | idle | the check at 10 finds it: **delay 4** |

The check at t = 5 finds nothing: only B waits. At 10 min-work kills B
(4 < 5), **lost 4**. A gets R2, runs 11-12 and finishes at **13**.
Turnaround A 13, C 8: mean **10.50**. Busy 13 + 4 = 17 of 26:
utilization **65.38%**.

One CPU has f = 12 and finds it at 15. With two CPUs the deadlock forms
earlier, and both CPUs stand idle for ticks 8-10.

**With --rerun:** B arrives again at 11 and gets CPU 1. It runs 1 tick, wants
R2 and blocks, because A holds it until the end of t = 12. B then runs
13-15 and 16-17 and finishes at **18**. Turnaround 13, 17, 8: mean
38 / 3 = **12.67**.

## 5. A check that takes 1 tick: workloads/deadlock.txt, one CPU

`--sched rr --quantum 2 --no-paging --deadlock-every 5 --recover min-work --check-cost 1`

A check at the end of tick t takes CPU 0 for tick t + 1. The process
that was running keeps its place and its quantum.

| ticks | runs | what happens |
|---|---|---|
| 0-1, 2-3, 4-5 | A, C, B | check at 5: nothing |
| 6 | check | |
| 7-8, 9-10 | A, C | check at 10: nothing |
| 11 | check | |
| 12-13 | B | wants R1, blocks (4 ticks) |
| 14 | A | wants R2, blocks: **f = 14** |
| 15 | C | check at 15 finds it: **delay 1**, B is killed |
| 16 | check | |
| 17 | C | finishes at 18 |
| 18-19 | A | finishes at 20 |

20 ticks: busy 17, kernel **3**, idle 0.

## 6. Other checks

- **Nothing changes by default.** 4,416 runs (23 workloads, six schedulers,
  paging on and off, with and without recovery) gave exactly the output of the
  version before these options, including trace, timeline and CSV.
- **A second simulator.** A separate small Python model of RR, resources,
  recovery, reruns, CPUs and check cost gave the same ticks, finished
  processes, kills, lost work, delay and turnaround in 11,520 random runs.
  At first 1,577 runs differed, all with a check cost on several CPUs: the
  model let the process on CPU 0 move away during a check. With the rule of
  D-23 in the model, none differed.
- `tests/multicpu.py` (in `make test`) checks for all six schedulers that busy +
  idle + kernel = ticks x CPUs, that busy = cpu_time + lost_work, and that
  every process finishes.

## 7. One deadlock per run (`sh tools/exp3_cpus.sh`, part a)

The 60 rings of docs/checks/exp3.md, seed s shifted by s - 1 ticks. RR q = 4,
no rerun, checks are free. Mean turnaround with min-work:

| CPUs | k = 1 | k = 10 | k = 20 | k = 30 | increase at 30 | delay at 30 |
|---|---|---|---|---|---|---|
| 1 | 83.85 | 83.69 | 83.84 | 85.01 | 1.4% | 14.98 |
| 2 | 44.91 | 45.98 | 48.08 | 50.26 | 11.9% | 14.38 |
| 4 | 27.22 | 30.07 | 32.73 | 36.16 | 32.9% | 15.65 |
| 8 | 22.29 | 24.59 | 27.45 | 30.40 | 36.4% | 14.20 |

Lost work is 2.75 (min-work) and 6.68 (max-held) in every cell.

**Check on paper.** Of the 7 processes that finish, 4 were stuck. If the CPUs
have nothing else to do, those 4 finish later by the full delay and the
mean grows by 4/7 of it: 15.65 x 4/7 = 8.94 on 4 CPUs and 14.20 x 4/7 = 8.11 on
8 CPUs. Measured: 36.16 - 27.22 = 8.94 and 30.40 - 22.29 = 8.11. So 8 CPUs cannot be
much worse than 4: the full delay is already paid.

## 8. Repeated deadlocks with reruns (part b)

`--procs 8 --resources 5 --resource-pattern random --rounds 5 --burst 1 6`, 200
seeds, RR q = 4, `--rerun`. About 20 kills per run. Mean turnaround, min-work:

| k | 2 | 3 | 5 | 8 | 10 | 15 | 20 | 30 | 60 |
|---|---|---|---|---|---|---|---|---|---|
| free check, 1 CPU | 489 | 490 | 496 | 499 | 508 | 524 | 543 | 587 | 721 |
| free check, 2 CPUs | 262 | 265 | 272 | 284 | 290 | 316 | 331 | 376 | 557 |
| free check, 4 CPUs | 184 | 186 | 192 | 207 | 214 | 234 | 261 | 312 | 529 |
| cost 1, 1 CPU | 972 | 732 | 618 | 571 | **561** | 563 | 566 | 604 | 725 |
| cost 1, 2 CPUs | 355 | 316 | **298** | 301 | 304 | 321 | 338 | 375 | 557 |
| cost 1, 4 CPUs | 212 | 207 | **205** | 211 | 220 | 235 | 260 | 312 | 528 |

Intervals within two standard errors of the best (differences taken seed by
seed): 10 to 20 on 1 CPU, 5 to 10 on 2 CPUs, 3 to 5 on 4 CPUs.

- With a free check, more often is better (2 and 3 are about equal).
- With a cost there is a best interval, and it is shorter with more CPUs. A
  check takes one CPU out of N, and a late check leaves more CPUs idle.
- Lost work shows no trend with k (about 194 to 216 everywhere).

**The two rules.** Means over all k, for seeds where both rules finish:

| cost 0 | kills | lost work | turnaround | runs that never finish |
|---|---|---|---|---|
| 1 CPU: min-work / max-held | 19.6 / 21.5 | 205 / 400 | 539 / 754 | 0 / 34 of 1,800 |
| 2 CPUs | 20.1 / 21.7 | 210 / 406 | 328 / 471 | 0 / 27 |
| 4 CPUs | 19.9 / 21.6 | 204 / 398 | 257 / 386 | 0 / 31 |

max-held loses about twice the work and does not save kills. In 92 of its 5,400
runs some processes had not finished after 50,000 ticks, while the longest
run that did finish took under 5,000. It ignores the work done, so it can kill
the same processes again and again just before they finish. min-work
finished every run here. That is a result for these workloads, not a proof.

**Limits.** The cost of 1 tick is our choice, moving between CPUs is free, all
processes start together, and a rerun always starts from the beginning.
