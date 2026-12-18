# Disk schedulers: hand checks

Rules: DECISION.md D-11. 200 cylinders. A request takes
⌈cylinders moved / 10⌉ + 1 ticks. `pending[]` is in submission order, so
"older" means a lower index.

## 1. Textbook queue (Sec. 11.2), head 53

Requests at t = 0, in this order: 98, 183, 37, 122, 14, 124, 65, 67.

| Policy | Order served | Head movement |
|---|---|---|
| FCFS | 98, 183, 37, 122, 14, 124, 65, 67 | **640** (given) |
| SSTF | 65, 67, 37, 14, 98, 122, 124, 183 | 12+2+30+23+84+24+2+59 = **236** |
| SCAN, down | 37, 14, *edge 0*, 65, 67, 98, 122, 124, 183 | 53 + 183 = **236** |
| C-LOOK, up | 65, 67, 98, 122, 124, 183, *jump*, 14, 37 | 130 + 169 + 23 = **322** |
| SCAN, up (ours) | 65, 67, 98, 122, 124, 183, *edge 199*, 122… 37, 14 | (199−53) + (199−14) = 146 + 185 = **331** |
| C-LOOK, down (ours) | 37, 14, *jump*, 183, 124, 122, 98, 67, 65 | 39 + 169 + 118 = **326** |

SCAN down: the head reaches 14, nothing is left below, so it goes to 0
(`via[0] = 0`), turns up and takes 65. C-LOOK up: after 183 nothing is
above, so it jumps straight to the lowest request (14) and keeps going up.

## 2. workloads/disk_arrivals.txt, head 100, moving up

| Process | arrives | request |
|---|---|---|
| P1 | 0 | 150 |
| P2 | 1 | 120 |
| P3 | 1 | 50 |
| P4 | 4 | 180 |

Every policy starts P1 at t = 0 (it is alone): move 50, ⌈50/10⌉+1 = 6 ticks,
done at t = 6. At t = 6 the head is at 150 and the queue is P2 120, P3 50,
P4 180.

**SSTF.** 120 and 180 are both 30 away: the older one, P2 (120), wins.

| start | request | move | ticks | done |
|---|---|---|---|---|
| 0 | 150 | 50 | 6 | 6 |
| 6 | 120 | 30 | 4 | 10 |
| 10 | 180 | 60 | 7 | 17 |
| 17 | 50 | 130 | 14 | 31 |

Total **270**. (Breaking the tie towards 180 would give 210.)

**SCAN.** Going up from 150: 180. Nothing above 180, so to the edge 199,
turn down, then 120 and 50.

| start | request | move | ticks | done | wait (start − submitted) |
|---|---|---|---|---|---|
| 0 | 150 | 50 | 6 | 6 | 0 |
| 6 | 180 | 30 | 4 | 10 | 6 − 4 = 2 |
| 10 | 120 (via 199) | 19 + 79 = 98 | 11 | 21 | 10 − 1 = 9 |
| 21 | 50 | 70 | 8 | 29 | 21 − 1 = 20 |

Total **248**, avg_disk_wait = 31 / 4 = **7.75**.

**C-LOOK.** Up from 150: 180, then jump to the lowest, 50, then up to 120.
Total 50 + 30 + 130 + 70 = **280**.

**FCFS.** 150, 120, 50, 180: 50 + 30 + 70 + 130 = **280**.
