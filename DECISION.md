# Decisions

A log of design and team decisions, newest at the bottom. Add an entry
whenever we choose between options, change a given file, or interpret the
handout. Reference entries from code comments and PRs as `D-<n>`.

Format:

```
## D-<n>: <title>
Date: YYYY-MM-DD · Decided by: A / B / both · Status: accepted | open | replaced by D-<m>
Context: what question came up.
Options: what we considered.
Decision: what we chose.
Why: the reason, in one or two sentences.
```

---

## D-1: Team of two, split by area
Date: 2026-11-12 · Decided by: both · Status: accepted
Context: The group has 2 members (confirmed).
Decision: A owns SJF/SRTF/PRIO, LRU/Clock and the generator; B owns MLFQ,
deadlock detection, the disk schedulers and the experiment runner. Each
reviews the other. Details in [guide/TASKS.md](guide/TASKS.md).
Why: Each of us gets work in every checkpoint and touches both the CPU and
the I/O side, so both can answer questions on everything.

## D-2: GitHub flow with reviewed PRs, no squash merges
Date: 2026-11-12 · Decided by: both · Status: accepted
Decision: `main` is protected; every change is a PR approved by the other
person; merge with a merge commit or rebase, never squash. See
[guide/GIT_WORKFLOW.md](guide/GIT_WORKFLOW.md).
Why: The commit history is evidence of individual contribution, and
reviews make sure both of us understand all the code.

## D-3: CLAUDE.md is local only
Date: 2026-11-12 · Decided by: both · Status: accepted
Decision: `CLAUDE.md` is in `.gitignore`; each member keeps their own.
Why: It is personal tool configuration, not part of the submission.

## D-4: Deadlock detection with the Sec. 8.6.2 algorithm, report only
Date: 2026-11-12 · Decided by: B · Status: extended by D-15 (FIFO-aware reduction)
Context: Q-1 (method) and Q-2 (recovery).
Options: wait-for graph (one instance per resource) or the detection
algorithm of Sec. 8.6.2 (several instances); report only or kill a victim.
Decision: the Sec. 8.6.2 algorithm. Only report, no recovery. A deadlock is
printed once, and again only if the deadlocked set changes. A terminated
process counts as finished.
Why: It handles resources with several instances (see
workloads/deadlock_multi.txt, where a wait-for graph would be wrong at t=4),
and it is what themes 7 and 8 build on. Recovery is optional in the Guide.

---

## D-7: FIFO ties and strict SRTF preemption (Q-3)
Date: 2026-11-13 · Decided by: A · Status: accepted (reviewed by B)
Context: Equal burst lengths or priorities need a deterministic order.
Decision: SJF/SRTF use the current CPU burst as their key; PRIO uses the
priority number. Each uses its own queue_t and q_pop_min, so equal keys
follow ready-queue entry order. SRTF preempts only on a strictly shorter
burst; equality keeps the runner. Arrivals and I/O completions enter before
a process preempted in that tick. Consecutive cpu ops keep the CPU as the
kernel already specifies.
Why: This follows the existing queue API and simulation rules without
changing the kernel. Hand calculations are in docs/checks/sjf.md,
docs/checks/srtf.md and docs/checks/prio.md.

## D-8: PRIO quantum and preemption rules (Q-8)
Date: 2026-11-13 · Decided by: A · Status: accepted (reviewed by B)
Context: Decide what happens to a partial quantum after interruption, and
when equal- or lower-priority processes may take the CPU.
Decision: A strictly higher priority preempts immediately. Each dispatch
starts a fresh cfg.quantum, including after a higher-priority interruption.
An equal-priority arrival waits until quantum expiry. On expiry, the runner
joins the tail if an equal priority is ready; otherwise its quantum resets
and it keeps the CPU. Lower priorities cannot force rotation. Consecutive
cpu ops retain quantum_used because they do not dispatch again.
Why: This matches the scaffold's RR convention and the Person A guide.
workloads/prio_check.txt makes the fresh-quantum choice observable.

## D-9: LF endings for shell tests
Date: 2026-11-13 · Decided by: A · Status: accepted (reviewed by B)
Context: The first WSL make test built successfully but sh rejected the
checked-out CRLF tests/run.sh with a carriage-return error and an unexpected
elif. Windows checkouts must preserve executable shell syntax for WSL.
Decision: Normalize tests/run.sh to LF and add .gitattributes with
tests/*.sh text eol=lf. Both check() and check_no() require a successful
process exit before PASS and use fixed-string matching for expected metrics.
Why: This makes the required shell tests usable on Windows/WSL checkouts
and prevents a failed run from passing on incidental matching output.
No kernel, header, Makefile, or output format changes are needed.

## D-10: MLFQ rules (Q-9)
Date: 2026-11-13 · Decided by: B · Status: accepted
Context: The Guide fixes 3 levels, quanta q, 2q, 4q, demotion on a full
quantum, no demotion on an earlier block, and a boost every 20 ticks. The
rest is ours to choose.
Decision:
- Demotion happens in on_tick when the quantum is used up, so a process
  that uses its whole quantum is demoted even if it blocks in that tick.
  Level 2 is the bottom: there it only starts a new quantum.
- After its quantum the process is preempted only if a process is ready at
  its new level or higher; otherwise it keeps the CPU with a new quantum
  (the RR rule of the Guide).
- A process ready at a higher level preempts at once. The preempted one
  keeps its level (it did not use its whole quantum) and gets a fresh
  quantum at its next dispatch.
- Boost at t = 20, 40, ... (not 0), at the start of should_preempt or pick,
  whichever the kernel calls first that tick. Levels 1 then 2 move to the
  tail of level 0 in order; every process that has not terminated, blocked
  and running included, gets level 0; the running one gets a fresh quantum.
- Bursts back to back keep the CPU and quantum_used (no new dispatch).
Why: Each rule follows the Guide or the RR convention of the scaffold, and
both are visible in docs/checks/mlfq.md (workloads/mlfq_check.txt shows the
boost changing C's response time).

## D-11: Disk scheduler rules (Q-11)
Date: 2026-12-07 · Decided by: B · Status: accepted
Context: The Guide fixes the textbook numbers (640, 236, 236, 322). Ties,
requests at the head, and what C-LOOK does at the end are ours to choose.
Decision:
- Ties on distance go to the older request (lower index in pending[],
  which is in submission order). SSTF, SCAN and C-LOOK all use this.
- A request exactly at the head counts as "ahead" in either direction.
- SCAN goes to the edge (0 or cylinders-1) only when nothing is left in
  its direction, writes that edge into via[0] (not if the head is already
  there) and reverses the direction.
- C-LOOK never changes direction: after the last request in its
  direction it jumps straight to the farthest one the other way, and the
  jump counts as head movement (as in the textbook's 322).
Why: Older-first is fair and deterministic, and every rule is visible in
docs/checks/disk.md (workloads/disk_arrivals.txt has an SSTF tie).

## D-12: Theme 8, deadlock recovery
Date: 2026-12-07 · Decided by: both · Status: accepted, implemented 2026-12-23
Context: Q-5. Guide Section 6, theme 8: kill a victim with kernel_abort(),
or restart it, with at least two ways to choose the victim. Check: the
detection example of textbook Sec. 8.6.2. Question: how does the detection
interval trade unnoticed deadlock against lost work?
Decision:
- Recovery by **killing** (kernel_abort), one victim at a time: after each
  kill, run detection again until no deadlock is left. Restart is a stretch
  goal only.
- Turned on by `--recover POLICY`. Without it, deadlock_check() only
  reports, exactly as now, so every existing test gives the same output.
- Two victim policies, ties to the lower pid:
  - `min-work`: the deadlocked process with the least cpu_time (least
    work lost).
  - `max-held`: the one holding the most resource instances (frees the
    most at once, so fewer kills).
- New summary lines, printed only with --recover: number of deadlocks
  found, lost_work (sum of cpu_time of killed processes) and
  avg_detect_delay (detection tick minus the tick the deadlock formed,
  which is the last time one of its processes blocked on a resource).
- Files: src/sync.c (recovery, policies), include/sync.h (statistics),
  src/main.c and include/sim.h (the option), src/metrics.c (the summary
  line). The last four are outside our usual files, which this entry allows.
Implementation notes (2026-12-23):
- Built on the FIFO-aware detector of D-15, so the candidates are all
  stuck processes, including one that holds nothing but blocks a holder.
  All of them wait in a resource queue, as kernel_abort() requires.
- Output with --recover: one `RECOVER t=<tick> kill P<pid> (<name>)
  policy=<p> cpu=<n>` line after each DEADLOCK line, and the summary line
  `deadlocks= kills= lost_work= avg_detect_delay= recover=`.
- The deadlock forms at the last res_acquire() block among its processes;
  the delay is counted once per check that finds a deadlock.
- --recover needs --deadlock-every N > 0.
Plan:
1. Hand check: build the Sec. 8.6.2 example (A 7, B 2, C 6 instances;
   P0..P4; P2's extra request for one C makes P1..P4 deadlocked) as a
   workload, and compute by hand the victims and kills of each policy.
2. Implement the option and both policies, with the check in tests/run.sh.
3. Experiment 3: sweep --deadlock-every (e.g. 1, 2, 5, 10, 20, 50) with both
   policies on generated workloads with resource contention; plot
   avg_detect_delay and lost_work against the interval.
Owner: B (recovery code, hand check, experiment); A (resource ops in the
workload generator, review). Split can change until Week 13.

## D-13: Clock reference bits and LRU ties (Q-10)

**Q-10. Clock reference bits.** Installing a page or hitting it sets its
reference bit. Only a Clock scan clears the bit. The hand starts at frame
0, stays in place while free frames fill, and resumes just past the last
victim. Free and loading frames are skipped. LRU breaks equal timestamps
by taking the lowest eligible frame index.

## D-14: Tick boundaries and metric corrections
Date: 2026-12-20 · Status: accepted (reviewed by B, PR #5)
Context: The Guide, Section 1, defines a CPU burst of N ticks starting at
t as finishing at t + N. Lecture 4 defines response time and throughput,
and Lecture 9 distinguishes disk queue waiting from service time.
Decision:
- A file request following a CPU burst is submitted at the completion
  boundary through EV_DISK_SUBMIT. All events due at that tick are
  delivered before the disk policy selects a request.
- Deliver completion events at --max-ticks, and stop before counting
  another idle tick when the last process has finished.
- Average disk waiting time uses completed requests for both the sum and
  count. Average CPU response uses completed processes with a first
  dispatch; report N/A when none has one.
Why: These changes correct timing and statistics in the starter code.
For example, cpu 1 followed by disk 0 with the head at 0 finishes at
t=2. A process containing only io 1 finishes at t=1, including with
--max-ticks 1. For disk_arrivals.txt with upward SCAN and --max-ticks 12,
two requests have completed, with waits of 0 and 2 (mean 1.00).
Files: src/kernel.c, src/event.c, include/event.h, src/disk.c,
src/metrics.c.

## D-15: Resource release and FIFO-aware deadlock detection
Date: 2026-12-20 · Status: accepted (reviewed by B, PR #5)
Context: The starter allocator grants resource requests in FIFO order.
The detection algorithm in Section 8.6.2 assumes a fitting request can
proceed; FIFO can prevent that. The original normal exit also left held
resource instances allocated.
Decision:
- Return held resource instances on normal termination, using the same
  release logic as kernel_abort(). Recheck FIFO waiters after removing
  an aborted process from its queue.
- Extend the multi-instance detection reduction to respect queue order.
  Start with Available and the allocations of processes that can proceed
  outside resource queues. Repeatedly reduce fitting requests at queue
  heads, returning each hypothetical finisher's Allocation to Work.
  Report remaining holders and their blocked FIFO predecessors.
Why: With two instances of R, A holds one, B queues for two, and then A
queues for one. The free instance cannot be granted to A ahead of B,
so neither can progress. The detector reports both pids. This extension
preserves the starter allocation rule and supports the Theme 8 recovery
plan. Semaphore dependencies remain outside the resource-only detector.
Files: src/sync.c, include/sync.h, src/kernel.c.

## D-16: Protect a page until its faulting reference retries
Date: 2026-12-20 · Status: accepted (reviewed by B, PR #5)
Context: Two processes with one CPU tick each and one physical frame
can repeatedly evict each other's newly loaded pages with --seek-cost 0.
The Guide explicitly protects frames during loading. Extending that
protection until the retry is a simulation design choice.
Decision: Set awaiting_retry when a page is installed and clear it on
the owner's first successful reference. FIFO, LRU and Clock use the
same mem_evictable() check. A process waits for a frame when every frame
is reserved.
Why: Each completed page-in can enable useful CPU work. The two-process
example finishes with two faults under each of the three policies.
Record this additional eligibility rule when interpreting the final
memory-pressure experiment.
Files: src/mem.c, include/mem.h, src/kernel.c.

## D-17: Independent random streams for controlled workloads
Date: 2026-12-20 · Status: accepted (reviewed by B, PR #5)
Context: Guide Section 5 suggests an experiment varying the amount of
I/O. Lecture 4, slide 50, calls for fixed arrivals and CPU bursts in
controlled comparisons. Previously an I/O length draw could change
subsequent CPU burst lengths and arrivals.
Decision: Use separate seeded streams for CPU structure, page references,
disk cylinders, I/O decisions, I/O lengths and disk decisions.
Regenerate workloads/gen/short.txt, local.txt and random.txt with the
existing documented commands.
Why: With seed 17, changing --io from 0 to 1 preserves arrivals,
priorities, CPU bursts, page references and explicit disk requests.
The generator remains reproducible with identical options; generated
files from earlier versions may differ.
Files: gen/gen.py, tests/generator.py, workloads/gen/.

## D-18: Experiment runner
Date: 2026-12-23 · Status: proposed (B), A review pending
Context: The final checkpoint needs three experiments, each averaged
over workloads or seeds and shown as a plot or table (Task 3.1).
Decision: `tools/run_exp.py` (Python 3) runs ossim over the product of
`--vary NAME=V1,V2` values for each `--workload` file or each `--seeds`
seed of `gen/gen.py`. It parses the key=value pairs of the report's
summary block (no change to ossim output) and writes one CSV row per
run. `--plot X:Y[:GROUP]` draws the mean of Y over workloads and seeds;
matplotlib is optional (without it the means are printed). A value "-"
leaves an option out, so one sweep can include runs without it.
Why: One tool for all three experiments, reproducible from one command
line per plot. It reads only the existing output, so it cannot change
simulator behaviour. It is not submitted C code, so the no-library rule
for the simulator is unaffected.
`--vary-gen NAME=V1,V2` sweeps generator options too (e.g. the number
of processes). When both sweeps use the same name, CSVs and plots use
`gen_NAME` for the generator value. This keeps `gen_disk` (request
probability) distinct from `disk` (scheduling policy).
Git checks out `tools/*.sh` with LF endings so WSL can run the scripts
from a Windows checkout, following D-9.
Experiment scripts are `tools/expN.sh`; their CSVs go to
`results/` (not committed, in .gitignore) and their plots to
`docs/figures/` (committed, for the report).
Files: tools/run_exp.py, tools/exp2.sh, tools/exp3.sh, tests/run.sh, docs/figures/.

## D-19: Controlled resource contention for Theme 8
Date: 2026-12-26 · Status: implemented locally, review pending

The first N jobs hold one resource each before requesting the next one
in a ring. Each request takes all instances of its resource. An independent
seeded draw gives one resource two instances so that max-held has a unique
choice. The ordered control sorts each pair by resource number to prevent
circular wait (Lecture 6, slide 21). See docs/checks/exp1.md for a trace.
Both patterns add four operations per participant. The generator checks
the worst case against MAX_OPS before printing.

## D-20: Controlled I/O sweep for Experiment 1
Date: 2026-12-26 · Status: implemented locally, review pending

Use the runner from D-18 with the same 30 seeds at each I/O probability.
Keep each delay at 12 ticks and disable disk requests and paging so
only the occurrence of I/O varies within a seed. Use the same CSV for
both panels, with one standard error across seeds (Lecture 4, slides
50 and 53 cover controlled comparisons and seeded simulation).

## D-21: Killed victims can run again
Date: 2026-12-31 · Decided by: B · Status: proposed, A review pending
Context: D-12 left restart as a stretch goal. After the presentation we want
every process to finish.
Decision: `--rerun` (needs `--recover`). `kernel_abort()` stays as it is; then
`kernel_restart()` resets the operations and the victim arrives again at the
next tick, behind the processes it unblocked. Its cpu_time starts again at 0
and the lost ticks go to lost_work, so cpu_busy = sum of cpu_time + lost_work.
Arrival, first run and waiting time are kept, so turnaround includes the
failed attempt. The summary gets `reruns= max_reruns=`; `kills=` now counts
every kill (the same as `aborted=` without the option).
Workloads with semaphores are refused: a `signal` that already woke another
process cannot be taken back.
Limit: nothing stops a process from being chosen again and again. max-held
can starve this way (docs/checks/multicpu.md, section 8).
Files: src/kernel.c, src/sync.c, src/metrics.c, src/main.c and headers.

## D-22: Several CPUs with one ready queue
Date: 2026-12-31 · Decided by: B · Status: proposed, A review pending
Context: the instructors asked whether the detection interval matters with
two or more CPUs.
Options: one ready queue per CPU (needs load balancing) or one shared queue.
Decision: `--cpus N`, 1 to 16, one shared ready queue. In each tick the kernel
first asks should_preempt() for every CPU, then fills the free CPUs with
pick(), lowest number first, so SRTF and PRIO run the N best processes.
CPUs then run their tick in number order; an acquire at the end of a tick is
served in that order too. Moving to another CPU is free. Utilization is over
ticks x N. MLFQ remembers per process whether its quantum ended, because
several can end in one tick.
Why: the scheduler interface stays the same, so all six policies work. With
one CPU the output is unchanged.
Files: src/kernel.c, src/sched.c (MLFQ), src/metrics.c, src/main.c, headers.

## D-23: A deadlock check can cost time
Date: 2026-12-31 · Decided by: B · Status: proposed, A review pending
Context: checks were free, so checking every tick always looked best.
Decision: `--check-cost C`: every check takes the next C ticks of CPU 0, counted
as cpu_kernel. The victim is killed at once; the cost comes after. The process
on CPU 0 keeps its CPU and quantum but does not run. C must be smaller than
the interval. The cost is the same for every check, also when nobody waits.
Why: a fixed cost is the simplest model that shows the trade-off. The size of
C is our assumption, not a measurement.
Files: src/kernel.c, src/main.c, include/sim.h.

## D-24: Workloads with repeated deadlocks
Date: 2026-12-31 · Decided by: B · Status: proposed, A review pending
Context: a ring (D-19) deadlocks once per run, which cannot show reruns or the
cost of frequent checks.
Decision: `--resource-pattern random --rounds R` in gen/gen.py. Every process does
R rounds: cpu, take a random resource, cpu, take a second one, cpu, release
both. Resources have 1 to 3 instances and a request takes all of them, so
processes hold different amounts. The other patterns give the same files as
before.
Files: gen/gen.py, tests/multicpu.py, tools/exp3_cpus.sh, tools/plot_cpus.py.

## Open questions

- **Q-4: Generator language.** Implemented in Python 3 using the standard
  library so the runner can invoke it directly with a seed.
