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
same whenever the check comes. A later check only makes the stuck
processes wait longer (their turnaround grows by the extra delay).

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
- Next, with resource ops in gen/gen.py (A): random workloads where
  victims differ, so the policies can be compared on lost work and kills
  per deadlock, and where more processes can pile onto a deadlock while
  it goes unnoticed.
