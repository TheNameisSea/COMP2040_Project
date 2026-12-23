# A hand trace across an I/O break

In `workloads/clock_check.txt`, one process uses three frames. Its first
burst references **2, 0, 4, 2, 1**. After two ticks of I/O it references
**0, 2, 0, 1, 3, 1**. The I/O neither accesses a page nor frees a frame.

The table gives the prediction for each reference. An entry such as
`F(4)` means a fault evicts page 4. A plain `F` fills a free frame and
`H` is a hit. The last three columns show Clock after the reference.

| Step | Page | FIFO | LRU | Clock | Clock frames | Bits | Next hand |
|---:|---:|---|---|---|---|---|---:|
| 1 | 2 | F | F | F | 2,-,- | 1-- | 0 |
| 2 | 0 | F | F | F | 2,0,- | 11- | 0 |
| 3 | 4 | F | F | F | 2,0,4 | 111 | 0 |
| 4 | 2 | H | H | H | 2,0,4 | 111 | 0 |
| 5 | 1 | F(2) | F(0) | F(2) | 1,0,4 | 100 | 1 |
| I/O | — | — | — | — | 1,0,4 | 100 | 1 |
| 6 | 0 | H | F(4) | H | 1,0,4 | 110 | 1 |
| 7 | 2 | F(0) | H | F(4) | 1,0,2 | 101 | 0 |
| 8 | 0 | F(4) | H | H | 1,0,2 | 111 | 0 |
| 9 | 1 | H | H | H | 1,0,2 | 111 | 0 |
| 10 | 3 | F(1) | F(2) | F(1) | 3,0,2 | 100 | 1 |
| 11 | 1 | F(2) | H | F(0) | 3,1,2 | 110 | 2 |
| **Faults** | | **8** | **6** | **7** | | | |

At step 5, FIFO removes page 2 because it arrived first. LRU keeps it
because step 4 just touched it. At step 7, Clock starts at frame 1.
The hit on page 0 at step 6 set its bit, so the hand clears it and
evicts page 4 in frame 2. Counting the faults down each column gives the
three expectations in `tests/run.sh`.
