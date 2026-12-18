# Checkpoint 1 walkthrough — Nguyen Vu Nhat Minh

Speaker notes for my part of the [Group 10 report](Group10_CP1.pdf), with a one-minute Checkpoint 2 preview at the end.

## Opening

My part was deciding which ready process gets the CPU and when a running process should give it up. I implemented three policies in `src/sched.c`: shortest job first (SJF), shortest remaining time first (SRTF), and preemptive priority (PRIO). I also worked out schedules by hand so I could check the simulator against an independent prediction.

## Page 1 · How my schedulers work

Each policy has its own ready queue. When a process becomes ready, it joins the tail. The kernel handles arrivals and I/O completions before it decides who runs that tick. In the code, `pick` chooses the next process and `should_preempt` decides whether to interrupt the current one. All three policies use `q_pop_min` to scan the queue. If two ready processes have the same key, the one nearer the head wins. A scan costs O(n), and the simulator supports up to 64 processes.

**SJF.** I pick the process with the shortest current CPU burst. Once it starts, it keeps the CPU until it blocks or finishes. Consecutive CPU operations can therefore run back to back. In `arrivals.txt` at tick 9, J3 has two three-tick bursts separated by I/O. Its *next* burst is three ticks, so J3 runs ahead of J5, whose burst is five.

**SRTF.** I use the same burst length, but check it before every tick. Two moments in the same workload show exactly what the comparison does. At tick 4, J3 arrives needing three ticks and J1 has three left. J1 continues. At tick 17, J3 returns from I/O needing three ticks and J5 has four left. J3 takes the CPU, finishes at tick 20, and J5 resumes. Those two decisions explain the strict less-than sign in `srtf_should_preempt`.

**PRIO.** A smaller priority number runs first. Equal priorities share the CPU by round robin. In `prio_check.txt`, the quantum is three ticks. A starts at tick 0. B arrives at tick 1 with the same priority, so it waits. H arrives at tick 2 with higher priority and interrupts A immediately. When H finishes, B is ahead of A in the queue. B runs for three ticks, then A gets a fresh three-tick slice. The handout left the interrupted slice open to interpretation, so I reset `quantum_used` on every dispatch and tested that choice. One limitation is that PRIO has no aging: a steady stream of higher-priority work can leave a lower-priority process waiting indefinitely.

## Page 2 · How I checked the results

I drew the CPU timeline for the six jobs in `arrivals.txt` with paging off. For each job, I counted ticks spent ready as **waiting**, subtracted arrival from first dispatch for **response**, and subtracted arrival from finish for **turnaround**. Then I averaged each column and compared it with `ossim`.

| My policy | Average waiting | Average response | Average turnaround |
|---|---:|---:|---:|
| SJF | 10.00 | 9.00 | 17.83 |
| SRTF | 9.83 | 9.00 | 17.67 |
| PRIO, quantum 2 | 12.83 | 8.33 | 20.67 |

The hand and simulator values agreed in every cell. For one calculation I can show aloud, under SRTF the six jobs waited 2, 28, 9, 1, 8, and 11 ticks. That adds to 59, and 59 divided by 6 gives **9.83**. The tick-17 interruption improved average waiting slightly on this workload. It left average response at 9.00 because both affected jobs had already received CPU time.

I also checked queue ties and consecutive bursts in `sched_edges.txt`, and confirmed that producer/consumer finished under each of my three policies. I tightened the shell test helpers so a command error could not accidentally pass a check for absent output, and fixed the shell-script line endings for WSL. The **Checkpoint 1 report** records 65 passes, 4 skips for later work, and 0 failures across the team's suite.

## My deadlock review

My role here was review. In `deadlock_multi.txt`, at tick 4 both resource instances are held. A wants another one, but B currently requests zero. In the detector's hypothetical finish order, B can finish and release its instance, then A can finish too. At tick 6 both request one more instance and zero are available. Neither can release first. That is why I expected a report at tick 6 and checked for a false alarm at tick 4.

## If I show one terminal run

```sh
./ossim workloads/arrivals.txt --sched srtf --no-paging --gantt
```

Point to `[16-16] P5 | [17-19] P3 | [20-23] P5`. The terminal includes both endpoints. P5 runs one tick, P3 takes its three ticks, then P5 finishes its remaining four. This is the preemption I predicted on paper.

Detailed hand calculations: [SJF](checks/sjf.md), [SRTF](checks/srtf.md), [PRIO](checks/prio.md), and the [deadlock review case](checks/deadlock.md).

## Closing · My part in Checkpoint 2

In Checkpoint 1, I decided which process gets the CPU. In Checkpoint 2, my question is what happens when that process needs a page and memory is full. I implemented two ways to choose a page to evict. **LRU** picks the page whose last use was longest ago. **Clock** moves a hand around the frames. If a page's reference bit is set, the hand clears it and moves on, giving that page a second chance.

For the next presentation, I’ll show one three-frame example I traced by hand. I predicted 8 page faults with FIFO, 7 with Clock, and 6 with LRU. The simulator matched all three. I’ll also show how my Python workload generator lets us repeat an experiment with the same seed. In one 128-reference run with three LRU frames, letting the process draw from all 32 pages produced 111 faults. Keeping its references within three pages brought that down to 3.

My code and tests are ready for teammate review. My remaining job is to check Hai’s disk schedulers against the textbook request sequence. I’ll work out the head movement for SSTF and C-LOOK and check that SCAN counts the trip to the disk edge before it reverses. We’ll finish the joint report once we have those results and have chosen our theme.
