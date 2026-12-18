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
Date: 2026-11-12 · Decided by: B · Status: accepted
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
Date: 2026-11-13 · Decided by: A implementation · Status: open (B review pending)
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
Date: 2026-11-13 · Decided by: A implementation · Status: open (B review pending)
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
Date: 2026-11-13 · Decided by: A implementation · Status: open (B review pending)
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
Date: 2026-12-07 · Decided by: both · Status: accepted (plan)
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
- Files: src/sync.c (recovery, policies), src/main.c and include/sim.h
  (the option), src/metrics.c (the summary lines). The last three are
  outside our usual files, which this entry allows.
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

## Open questions

- **Q-3: Tie-breaking in SJF/SRTF/PRIO.** Equal keys: FIFO order of entering
  the ready queue, or lower pid? Implemented as FIFO in D-7; B review pending.
  Owner: A.
- **Q-4: Generator language.** Implemented in Python 3 using the standard
  library so the runner can invoke it directly with a seed.
- **Q-8: PRIO details.** Fresh quantum after being preempted by a higher
  priority? Equal-priority arrival waits for the quantum to end? Implemented
  in D-8; B review pending. Owner: A.
- **Q-10: Clock.** A newly installed page has `referenced = true` (set by
  `mem_install`); the hand moves past the victim. Owner: A.
