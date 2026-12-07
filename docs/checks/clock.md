# Clock with three frames

For `workloads/clock_check.txt`, each row shows the state after serving
one reference. The hand points to the next frame to inspect. Free frames
fill in index order. A hit or installation sets the page's bit to 1.

| Page | Result | Frames 0,1,2 | Bits 0,1,2 | Hand |
|---:|:---|:---|:---|---:|
| 0 | fault | 0,-,- | 1,-,- | 0 |
| 1 | fault | 0,1,- | 1,1,- | 0 |
| 2 | fault | 0,1,2 | 1,1,1 | 0 |
| 3 | fault | 3,1,2 | 1,0,0 | 1 |
| 1 | hit   | 3,1,2 | 1,1,0 | 1 |
| 0 | fault | 3,1,0 | 1,0,1 | 0 |
| 3 | hit   | 3,1,0 | 1,0,1 | 0 |
| 2 | fault | 3,2,0 | 0,1,1 | 2 |
| 1 | fault | 1,2,0 | 1,1,0 | 1 |
| 0 | hit   | 1,2,0 | 1,1,1 | 1 |

On reference six (page 0), the hand encounters page 1 with its bit set
by the preceding hit. It clears that bit and evicts page 2. FIFO evicts
page 1 there. The resulting fault positions (counting from 1) are:

| Policy | Fault positions | Total |
|---|---|---:|
| FIFO | 1,2,3,4,6,9 | 6 |
| Clock | 1,2,3,4,6,8,9 | 7 |
| LRU | 1,2,3,4,6,8,9,10 | 8 |

Run `./ossim workloads/clock_check.txt --frames 3 --replace clock --trace`.
