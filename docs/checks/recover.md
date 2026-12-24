# Theme 8, deadlock recovery: hand checks

Rules: DECISION.md D-12 (recovery) and D-15 (FIFO-aware detection).
`--recover min-work` kills the stuck process with the least cpu_time,
`--recover max-held` the one holding the most instances; ties go to the
lower pid. After each kill, detection runs again.

## 1. Textbook Sec. 8.6.2 example: workloads/recover_textbook.txt

`--sched fcfs --no-paging --deadlock-every 5 [--recover POLICY]`

Resources A 7, B 2, C 6. The Allocation matrix is the textbook's. In
ossim a process waits for one resource at a time, so each Request is one
blocked `acquire`. Names P0..P4 are pids 1..5.

| Process (pid) | Allocation (A,B,C) | then waits for | cpu before it |
|---|---|---|---|
| P0 (1) | 0,1,0 | nothing: `io 40` | 0 |
| P1 (2) | 2,0,0 | A 2 | 4 |
| P2 (3) | 3,0,3 | C 1, after `io 7` | 5 |
| P3 (4) | 2,1,1 | A 1 | 3 |
| P4 (5) | 0,0,2 | C 2 | 2 |

All allocations are zero-time `acquire`s at t = 0, in pid order, so
Available = (0,0,0). FCFS ready queue P1, P2, P3, P4 (P0 is in io).

| ticks | runs | after it |
|---|---|---|
| 0–3 | P1 | blocks on A 2, queue A: [P1] |
| 4–8 | P2 | io 7, done at 16 |
| 9–11 | P3 | blocks on A 1, queue A: [P1, P3] |
| 12–13 | P4 | blocks on C 2, queue C: [P4] |
| 14–… | idle | |

**Check at t = 15 (the textbook's safe state).** P0 and P2 are not waiting
for a resource, so Work = (0,0,0) + (0,1,0) + (3,0,3) = (3,1,3).
Queue A head P1 needs 2 ≤ 3: Work = (5,1,3). Next P3 needs 1 ≤ 5:
Work = (7,2,4). Queue C head P4 needs 2 ≤ 4: Work = (7,2,6).
**No deadlock**, as in the textbook. (Checks at 5 and 10: also none.)

**t = 16.** P2's io ends and it asks for one more C (the textbook's extra
request). Available C = 0, so it blocks: queue C: [P4, P2].

**Check at t = 20.** Work = (0,1,0) (only P0). Head of A is P1 (needs 2),
head of C is P4 (needs 2): nothing fits. All four hold something, so
**`DEADLOCK t=20 pids: 2 3 4 5`** (P1..P4, the textbook's set).
The last of them blocked at 16: **avg_detect_delay = 20 − 16 = 4**.

| | P1 | P2 | P3 | P4 |
|---|---|---|---|---|
| cpu_time at t = 20 | 4 | 5 | 3 | **2** |
| instances held | 2 | **6** | 4 | 2 |

- **min-work** kills **P4 (pid 5)**. It frees C 2; C's queue is now [P2],
  which needs 1 ≤ 2 and is granted. Detection again: P2 is no longer
  waiting, Work = (3,1,4), then P1 and P3 fit. No deadlock.
  **1 kill, lost_work = 2.**
- **max-held** kills **P2 (pid 3)**. It frees A 3 and C 3: P1 (A 2) and
  P3 (A 1) are granted, then P4 (C 2). No deadlock.
  **1 kill, lost_work = 5.**

In both runs the other four processes finish (`finished=4/5 aborted=1`).

## 2. workloads/deadlock.txt (RR q = 2, check every 5)

From docs/checks/deadlock.md: B blocks at the end of tick 11, A at the end
of tick 12, both found at t = 15: **delay 15 − 12 = 3**.
A ran t 0, 1, 6, 7, 12 (cpu 5); B ran t 4, 5, 10, 11 (cpu 4); each holds 1.

- **min-work** kills **B (pid 2)**, lost_work = 4.
- **max-held**: a tie (1 each), the lower pid wins: kills **A (pid 1)**,
  lost_work = 5.

The survivor and C finish (`finished=2/3 aborted=1`).
