# Checkpoint 1 feedback — independent scheduling check

The inputs in `workloads/cp1_hand.txt` give the following pencil-and-paper
schedule with paging off and quantum 2. Times are half-open, so A 0–2
uses ticks 0 and 1. The only operations are CPU bursts.

| Job | Arrival | Burst | Priority |
|---|---:|---:|---:|
| A | 0 | 6 | 2 |
| B | 1 | 3 | 1 |
| C | 2 | 1 | 1 |
| D | 3 | 2 | 2 |

## Predicted schedule

- **SJF** runs A 0–6, C 6–7, D 7–9, B 9–12. A starts alone. At 6 the
  remaining jobs have lengths 1, 2 and 3.
- **SRTF** runs A 0–1, B 1–2, C 2–3, B 3–5, D 5–7, A 7–12. At tick 3
  B and D each need two ticks. B rejoined the queue at tick 2 and wins.
- **PRIO** runs A 0–1, B 1–3, C 3–4, B 4–5, A 5–7, D 7–9, A 9–12.
  B interrupts A. C waits for B's slice to end. A and D share priority 2.
- **MLFQ** runs A 0–2, B 2–4, C 4–5, D 5–7, A 7–11, B 11–12. A and B
  use their first slices and enter level 1 in that order. C and D finish
  at level 0. A then has four ticks left, exactly one level-1 slice.

## Arithmetic

In A, B, C, D order, subtract arrivals from finish times for turnaround
and from first starts for response. Waiting equals turnaround minus burst.

| Policy | First starts | Finishes | Waiting | Response | Turnaround |
|---|---|---|---|---|---|
| SJF | 0,9,6,7 | 6,12,7,9 | 0,8,4,4 | 0,8,4,4 | 6,11,5,6 |
| SRTF | 0,1,2,5 | 12,5,3,7 | 6,1,0,2 | 0,0,0,2 | 12,4,1,4 |
| PRIO | 0,1,3,7 | 12,5,4,9 | 6,1,1,4 | 0,0,1,4 | 12,4,2,6 |
| MLFQ | 0,2,4,5 | 11,12,5,7 | 5,8,2,2 | 0,1,2,2 | 11,11,3,4 |

| Policy | Mean waiting | Mean response | Mean turnaround |
|---|---:|---:|---:|
| SJF | 16/4 = 4.00 | 16/4 = 4.00 | 28/4 = 7.00 |
| SRTF | 9/4 = 2.25 | 2/4 = 0.50 | 21/4 = 5.25 |
| PRIO | 12/4 = 3.00 | 5/4 = 1.25 | 24/4 = 6.00 |
| MLFQ | 17/4 = 4.25 | 5/4 = 1.25 | 29/4 = 7.25 |
