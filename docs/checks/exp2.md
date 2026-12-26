# Experiment 2, frames and replacement: hand checks

Rules: global replacement over `--frames` frames; FIFO evicts the oldest
loaded page, LRU the least recently used, Clock follows D-13 (installing
or hitting a page sets its bit, only the scan clears it, the hand starts
at frame 0 and resumes just past the last victim). D-16 protects a newly
loaded page until its owner retries; with one process the retry is the
next reference, so it changes nothing here.

## 1. Belady's anomaly: workloads/belady.txt

One process, the textbook (Sec. 10.4.2) string
`1 2 3 4 1 2 5 1 2 3 4 5`. F = fault, `.` = hit; memory after each
reference (FIFO: oldest first; Clock: frames f0 f1 ..., `*` = bit set).

**FIFO, 3 frames: 9 faults.**

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | F | F | F | . | . | F | F | . |
| mem | 1 | 12 | 123 | 234 | 341 | 412 | 125 | 125 | 125 | 253 | 534 | 534 |

**FIFO, 4 frames: 10 faults** (more frames, more faults).

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | . | . | F | F | F | F | F | F |
| mem | 1 | 12 | 123 | 1234 | 1234 | 1234 | 2345 | 3451 | 4512 | 5123 | 1234 | 2345 |

**LRU, 3 frames: 10 faults.** Memory as least → most recently used.

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | F | F | F | . | . | F | F | F |
| mem | 1 | 12 | 123 | 234 | 341 | 412 | 125 | 251 | 512 | 123 | 234 | 345 |

**LRU, 4 frames: 8 faults.** LRU is a stack algorithm: the pages in k
frames are always a subset of those in k+1, so it cannot show the anomaly.

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | . | . | F | . | . | F | F | F |
| mem | 1 | 12 | 123 | 1234 | 2341 | 3412 | 4125 | 4251 | 4512 | 5123 | 1234 | 2345 |

**Clock, 3 frames: 9 faults.** On the first fault for page 4, Clock
clears all three bits and returns to f0 to evict page 1. The next
fault finds a clear bit at f1 and evicts page 2 immediately. Clock
chooses the same victims as FIFO on this trace (Lecture 8, slide 44).

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | F | F | F | . | . | F | F | . |
| f0 f1 f2 | 1* | 1* 2* | 1* 2* 3* | 4* 2 3 | 4* 1* 3 | 4* 1* 2* | 5* 1 2 | 5* 1* 2 | 5* 1* 2* | 5 3* 2 | 5 3* 4* | 5* 3* 4* |

At 3 the hand is at f1 (past victim f0); the scan clears 1, 2, 5 and
takes f1. At 4 the hand is at f2 whose bit is clear: victim 2.

**Clock, 4 frames: 10 faults.** The hits on 1 and 2 find bits already
set. At 5 the scan clears all four and takes f0; after that the hand
meets cleared bits: 2, 3, 4 go in turn. At 4 the bits of 5, 1, 2, 3 are
all set again, so a full scan takes f0 (5); at 5 the hand is at f1 (1),
clear: victim.

| ref | 1 | 2 | 3 | 4 | 1 | 2 | 5 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | F | F | F | F | . | . | F | F | F | F | F | F |

Clock is not a stack algorithm, so it can show the anomaly too.

**Other frame counts.** With 1 or 2 frames every reference faults (12):
no page is referenced again before two other pages. With 5 or 6 frames
only the 5 first loads fault.

| frames | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| FIFO | 12 | 12 | 9 | **10** | 5 | 5 |
| LRU | 12 | 12 | 10 | 8 | 5 | 5 |
| Clock | 12 | 12 | 9 | **10** | 5 | 5 |

The simulator gives the same 18 values; 3 and 4 frames are in
tests/run.sh.

## 2. Thrashing: what to expect before running

Workloads: `gen/gen.py --pages 3 --locality 1 --io 0 --disk 0 --burst 60 60
--bursts 1 1 --arrive-max 0`: every process makes 60 references to its own
3 pages and nothing else. RR q = 4.

- If memory holds every working set (frames ≥ 3 × procs), each process
  faults only on its 3 first loads: page_faults = 3 × procs,
  fault_rate = 3 / 60 = 0.05.
- Below that, a process that gets the CPU finds pages that other
  processes pushed out while it waited, so the fault rate jumps and the
  CPU idles waiting for the disk. Utilization should fall sharply at the
  point frames = 3 × procs. That is the knee to look for.

## 3. Results (`sh tools/exp2.sh`, mean of seeds 1–5)

Cells: utilization / fault_rate. Plots in docs/figures/exp2_*.png.

**b) 12 frames, more processes** (`exp2_procs_util.png`)

| procs | FIFO | LRU | Clock |
|---|---|---|---|
| 1 | 80.7% / 0.050 | 80.7% / 0.050 | 80.7% / 0.050 |
| 2 | 85.4% / 0.050 | 85.4% / 0.050 | 85.4% / 0.050 |
| 3 | 86.3% / 0.050 | 86.3% / 0.050 | 86.3% / 0.050 |
| 4 | 84.8% / 0.050 | 84.8% / 0.050 | 84.8% / 0.050 |
| 5 | 40.0% / 0.335 | 76.5% / 0.127 | 68.6% / 0.157 |
| 6 | 34.1% / 0.356 | 41.6% / 0.331 | 30.8% / 0.411 |
| 8 | 24.3% / 0.647 | 24.2% / 0.648 | 24.6% / 0.638 |
| 10 | 22.0% / 0.661 | 22.0% / 0.662 | 22.0% / 0.662 |

**c) 6 processes, fewer frames** (`exp2_frames_util.png`, `exp2_frames_rate.png`)

| frames | FIFO | LRU | Clock |
|---|---|---|---|
| 3 | 17.8% / 0.641 | 17.8% / 0.639 | 17.8% / 0.641 |
| 9 | 21.1% / 0.643 | 21.1% / 0.642 | 21.1% / 0.641 |
| 12 | 34.1% / 0.356 | 41.6% / 0.331 | 30.8% / 0.411 |
| 14 | 37.3% / 0.341 | 74.9% / 0.122 | 60.9% / 0.178 |
| 15 | 38.4% / 0.331 | 81.4% / 0.091 | 70.6% / 0.132 |
| 16 | 39.8% / 0.322 | 81.6% / 0.093 | 71.8% / 0.140 |
| 17 | 62.0% / 0.204 | 82.4% / 0.085 | 78.8% / 0.103 |
| 18 | 85.1% / 0.050 | 85.1% / 0.050 | 85.1% / 0.050 |
| 24 | 85.1% / 0.050 | 85.1% / 0.050 | 85.1% / 0.050 |

With 12 frames, all pages fit for up to 4 processes. With 6 processes,
all 18 pages fit at 18 frames. Each policy then has a fault rate of
0.050. Below these capacity limits, the drop in utilization depends on
the policy (Lecture 8, slides 52–56).

Observations for the discussion:
- Just below the knee LRU loses little (81% at 15 frames), Clock more,
  FIFO collapses (38%). FIFO evicts by load time, so it throws out pages
  that are still in use; LRU keeps the recently used ones.
- With 6 processes and 9 frames, all three policies show signs of
  thrashing. Roughly 64% of references fault and useful CPU utilization
  falls to 21% as processes wait for repeated page-ins.
- Utilization is ~85%, not 100%, even when everything fits: the first
  loads wait for the disk. With 1 process nothing else can run then.
- The generator samples each process's three pages uniformly. A reference
  repeats the previous page with probability 1/3. With 6 processes and
  3 frames across seeds 1–5, 604 of 1,800 references were consecutive
  repeats within a process. Each policy served 592 of those repeats
  without a new fault, helping explain the fault rate near 0.65.
