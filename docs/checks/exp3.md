# Experiment 3, detection interval: hand checks

Question: how does `--deadlock-every k` change how long a deadlock goes
unnoticed (avg_detect_delay) and how much work recovery throws away
(lost_work), for `--recover min-work` and `max-held`?

Rules: D-12 (recovery) and the kernel loop. In tick `now` the kernel runs
the tick, then calls deadlock_check() if `now > 0 && now % k == 0`. A
process that blocks on a resource blocks at the end of the tick that ran
its previous op, and that tick is its `res_blocked_at`. A deadlock forms at
tick f when its last process blocks, and the check of that same tick
already sees it. So it is found at the first multiple of k that is ≥ f:

    delay(k) = ⌈f / k⌉ · k − f

and over formation times spread evenly over a multiple of k ticks, the
residues f mod k are all equally likely, so

    mean delay = (0 + 1 + … + (k − 1)) / k = (k − 1) / 2.

**Lost work does not depend on k.** A deadlocked process is waiting, so
its cpu_time is frozen from f on; the victim and its cpu_time are the
same whenever the check comes. This assumes the set of deadlocked
processes does not change before the check, as in all workloads here. A
later check makes the stuck processes wait longer; whether turnaround
grows depends on what else can use the CPU (sections 4 and 5).

## 1. workloads/philosophers.txt (RR q = 1)

| tick | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|---|
| runs | P1 | P2 | P3 | P4 | P5 | P1 | P2 | P3 | P4 | P5 |
| | takes F1 | F2 | F3 | F4 | F5 | blocks on F2 | on F3 | on F4 | on F5 | on F1 |

Each takes its own fork with a zero-time acquire when first dispatched,
then runs its first of 2 cpu ticks. In the second round each finishes the
burst and blocks on the next fork, held by its neighbour. **f = 9**, all
five deadlocked (`pids: 1 2 3 4 5`), each with cpu_time 2 and 1 fork.

Victim: both policies tie (cpu 2 each, 1 held each), the lower pid wins:
**P1, lost_work = 2** for every k. Killing P1 frees F1; P5 (waiting for
F1) gets it, and after that P5 finishes and frees F5 for P4, and so on.
1 kill.

| k | 1 | 2 | 3 | 4 | 5 | 7 | 10 | 20 |
|---|---|---|---|---|---|---|---|---|
| found at | 9 | 10 | 9 | 12 | 10 | 14 | 10 | 20 |
| delay | 0 | 1 | 0 | 3 | 1 | 5 | 1 | 11 |

**Shifted copies (tools/exp3.sh).** Every `arrive=` + d moves everything
by d ticks: f = 9 + d. For d = 0..59 (60 copies) and k dividing 60, each
residue of f mod k appears 60 / k times, so the mean delay is exactly
(k − 1) / 2:

| k | 1 | 2 | 3 | 5 | 10 | 15 | 20 | 30 |
|---|---|---|---|---|---|---|---|---|
| mean delay | 0 | 0.5 | 1 | 2 | 4.5 | 7 | 9.5 | 14.5 |

lost_work stays 2 per run for every k and both policies.

## 2. workloads/deadlock.txt (RR q = 2)

From docs/checks/deadlock.md: B blocks at 11, A at 12, **f = 12**.
Victims as in recover.md: min-work kills B (cpu 4), max-held kills A
(tie on 1 held, lower pid; cpu 5).

| k | 1 | 2 | 3 | 4 | 5 | 7 | 10 | 20 |
|---|---|---|---|---|---|---|---|---|
| delay | 0 | 0 | 0 | 0 | 3 | 2 | 8 | 8 |

lost_work: **min-work 4, max-held 5** for every k.

## 3. workloads/recover_textbook.txt (FCFS)

From recover.md: **f = 16** (P2 blocks on C after its io). Checks before
16 see a safe state. min-work kills P4 (pid 5, cpu 2), max-held kills P2
(pid 3, cpu 5).

| k | 1 | 2 | 3 | 4 | 5 | 7 | 10 | 20 |
|---|---|---|---|---|---|---|---|---|
| delay | 0 | 0 | 2 | 0 | 4 | 5 | 4 | 4 |

lost_work: **min-work 2, max-held 5** for every k.

## 4. Results (`sh tools/exp3.sh`)

All 48 values of sections 1–3 (8 intervals × 2 policies × 3 workloads)
come out exactly as above: the delays follow ⌈f/k⌉·k − f and lost_work
stays at 2, 4/5 and 2/5. Every run has 1 kill.

**Shifted philosophers** (60 workloads per point, `exp3_delay.png`,
`exp3_turnaround.png`), the same for both policies:

| k | 1 | 2 | 3 | 5 | 10 | 15 | 20 | 30 |
|---|---|---|---|---|---|---|---|---|
| mean avg_detect_delay | 0.00 | 0.50 | 1.00 | 2.00 | 4.50 | 7.00 | 9.50 | 14.50 |
| mean lost_work | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 |
| mean avg_turnaround | 17.5 | 18.0 | 18.5 | 19.5 | 22.0 | 24.5 | 27.0 | 32.0 |

The delay is exactly (k − 1) / 2. avg_turnaround is exactly
17.5 + (k − 1) / 2: every survivor finishes later by the same delay.

Observations for the discussion:
- The interval does not change *what* recovery loses, only *when* it
  happens. Lost work is fixed when the deadlock forms (frozen
  cpu_time); the price of a long interval is the time the stuck
  processes sit idle, which shows up as turnaround (and as an idle CPU
  when nothing else is ready).
- The policy matters for lost work, not for delay: deadlock.txt loses
  4 (min-work) vs 5 (max-held), the textbook case 2 vs 5. On the
  philosophers they tie (same cpu and holdings), and the lower pid is the
  victim either way.
- Not modelled: ossim charges no time for deadlock_check(), so the
  cost of a small k (about ticks / k checks, each O(processes ×
  resources)) does not show up in the metrics. In a real OS this is the
  other side of the trade-off.
- All five philosophers are stuck, so the CPU idles for the whole delay.
  Section 5 shows what changes when other processes are ready.

## 5. Random workloads (`gen/gen.py`, D-19)

`--procs 8 --resources 5 --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0
--disk 0`, RR q = 4, seeds 1-60. P1..P5 form a resource ring, P6..P8 run
in the background. One resource has 2 instances, the others 1.

**Prediction from the workload file.** Each ring process holds its own
resource, runs its first burst and blocks on the next one, so at the
deadlock its cpu_time is its first burst. For every k:
- min-work loses the shortest first burst of P1..P5,
- max-held loses the first burst of the process holding 2 instances,
- there is 1 kill, and 7 of 8 processes finish.

The delay is again ceil(f/k)*k - f, with f read from a report-only run
with `--deadlock-every 1`. With `--resource-pattern ordered` there is no
circular wait, so there should be no deadlock and no kill.

**Result.** All 960 cycle runs (60 seeds, 8 intervals, 2 policies) match
these values run by run. All 960 ordered runs finish 8/8 with 0 kills.
Means over the 60 seeds (`exp3_lost_work.png`):

| k | 1 | 2 | 3 | 5 | 10 | 15 | 20 | 30 |
|---|---|---|---|---|---|---|---|---|
| avg_detect_delay, both | 0.00 | 0.58 | 0.93 | 2.07 | 4.65 | 6.73 | 7.98 | 11.98 |
| (k - 1) / 2 | 0 | 0.5 | 1 | 2 | 4.5 | 7 | 9.5 | 14.5 |
| lost_work, min-work | 2.75 | 2.75 | 2.75 | 2.75 | 2.75 | 2.75 | 2.75 | 2.75 |
| lost_work, max-held | 6.68 | 6.68 | 6.68 | 6.68 | 6.68 | 6.68 | 6.68 | 6.68 |
| cpu_idle, both | 0.00 | 0.00 | 0.00 | 0.02 | 0.10 | 0.43 | 1.12 | 3.07 |
| avg_turnaround, min-work | 83.85 | 83.85 | 83.85 | 83.86 | 83.67 | 83.77 | 84.11 | 85.07 |
| avg_turnaround, max-held | 83.92 | 83.92 | 83.92 | 83.93 | 83.77 | 83.90 | 84.24 | 85.22 |

Observations for the discussion:
- min-work loses 2.75 ticks per deadlock, max-held 6.68. One kill breaks
  a single ring under either policy, so the extra instances max-held
  frees save no kills here.
- For k = 20 and 30 the mean delay is below (k - 1) / 2. That formula
  needs f spread evenly over multiples of k, but here f only ranges over
  28..65.
- The delay costs little while P6..P8 have work: from k = 1 to 30 it
  grows by 12 ticks but turnaround by only about 1.2. The CPU idles only
  if the background work ends before the check. The philosophers, with
  no background work, pay the full delay.
- Limits: one ring, one deadlock per run, all arrivals at 0.
