#!/bin/sh
# Tests against hand-computed textbook numbers. Extend this file as you
# implement policies (e.g. SJF/SRTF/PRIO/MLFQ on arrivals.txt, your own
# paging and disk workloads).
#
# A check whose command stops with "not implemented yet" prints SKIP: the
# expected value is already here, waiting for your implementation. Every SKIP
# must have become PASS by the deadline of its checkpoint.
BIN=./ossim
fail=0; pass=0; skip=0

check() {   # check <description> <command> <expected-word>
    out=$($2 2>&1)
    status=$?
    if echo "$out" | grep -q "not implemented yet"; then
        echo "SKIP  $1"; skip=$((skip + 1))
    elif [ "$status" -eq 0 ] && echo "$out" | grep -Fqw -- "$3"; then
        echo "PASS  $1"; pass=$((pass + 1))
    else
        echo "FAIL  $1"; echo "      expected: $3"; echo "$out" | sed 's/^/      /'; fail=1
    fi
}

check_no() {   # check_no <description> <command> <word that must NOT appear>
    out=$($2 2>&1)
    status=$?
    if echo "$out" | grep -q "not implemented yet"; then
        echo "SKIP  $1"; skip=$((skip + 1))
    elif [ "$status" -ne 0 ]; then
        echo "FAIL  $1 (exit $status)"; echo "$out" | sed 's/^/      /'; fail=1
    elif echo "$out" | grep -Fqw -- "$3"; then
        echo "FAIL  $1"; echo "      must not contain: $3"; echo "$out" | sed 's/^/      /'; fail=1
    else
        echo "PASS  $1"; pass=$((pass + 1))
    fi
}

# --- reference policies (must pass from day one) --------------------------
check "FCFS textbook example: avg waiting 17.00" \
      "$BIN workloads/basic.txt --sched fcfs --no-paging" "avg_waiting=17.00"

check "RR q=4 textbook example: avg waiting 5.67" \
      "$BIN workloads/basic.txt --sched rr --quantum 4 --no-paging" "avg_waiting=5.67"

check "RR q=4: context switches = 4 (P1,P2,P3,P1)" \
      "$BIN workloads/basic.txt --sched rr --quantum 4 --no-paging" "context_switches=4"

check "Paging: P1 alone, FIFO, 3 frames -> 15 faults (textbook Sec. 10.4.2)" \
      "$BIN workloads/paging_p1.txt --frames 3 --replace fifo" "page_faults=15"

check "Disk: FCFS, head 53 -> 640 cylinders (textbook Sec. 11.2.1)" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --disk fcfs" "head_movement=640"

check "Producer/consumer completes" \
      "$BIN workloads/producer_consumer.txt --sched rr --quantum 2 --no-paging" "finished=2/2"

check "Deadlock workload without detection: A and B stall, C finishes" \
      "$BIN workloads/deadlock.txt --sched rr --quantum 2 --max-ticks 60 --no-paging" "finished=1/3"

check "Mixed workload finishes" \
      "$BIN workloads/mixed.txt --sched rr --quantum 3 --frames 6" "finished=4/4"

check "Mixed workload finishes with 1 frame (faults wait for a frame)" \
      "$BIN workloads/mixed.txt --sched rr --quantum 3 --frames 1" "finished=4/4"

# --- checkpoint 1 ----------------------------------------------------------
check "Deadlock detection reports A and B (pids 1 2)" \
      "$BIN workloads/deadlock.txt --sched rr --quantum 2 --deadlock-every 5 --max-ticks 60 --no-paging" "pids: 1 2"

# Hand-computed in docs/checks/deadlock.md.
check "Deadlock detection: first found at the check of t=15" \
      "$BIN workloads/deadlock.txt --sched rr --quantum 2 --deadlock-every 5 --max-ticks 60 --no-paging" "DEADLOCK t=15 pids: 1 2"
check_no "Deadlock detection: reported once, not again at t=20" \
      "$BIN workloads/deadlock.txt --sched rr --quantum 2 --deadlock-every 5 --max-ticks 60 --no-paging" "DEADLOCK t=20"
check_no "Deadlock detection (2 instances): no report at t=4, B can still finish" \
      "$BIN workloads/deadlock_multi.txt --sched rr --quantum 1 --deadlock-every 2 --max-ticks 20 --no-paging" "DEADLOCK t=4"
check "Deadlock detection (2 instances): found at t=6" \
      "$BIN workloads/deadlock_multi.txt --sched rr --quantum 1 --deadlock-every 2 --max-ticks 20 --no-paging" "DEADLOCK t=6 pids: 1 2"
check_no "Deadlock detection (2 instances): blocked but not deadlocked" \
      "$BIN workloads/no_deadlock_multi.txt --sched fcfs --deadlock-every 1 --no-paging" "DEADLOCK"
check "Deadlock detection (2 instances): non-deadlocked processes finish" \
      "$BIN workloads/no_deadlock_multi.txt --sched fcfs --deadlock-every 1 --no-paging" "finished=2/2"

for s in fcfs sjf srtf prio mlfq; do
    check "Producer/consumer completes under $s" \
          "$BIN workloads/producer_consumer.txt --sched $s --quantum 2 --no-paging" "finished=2/2"
done
# Person A: independent calculations and Gantt charts in docs/checks/.
check "SJF on arrivals: avg waiting 10.00 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched sjf --no-paging" "avg_waiting=10.00"
check "SJF on arrivals: avg response 9.00 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched sjf --no-paging" "avg_response=9.00"
check "SJF on arrivals: avg turnaround 17.83 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched sjf --no-paging" "avg_turnaround=17.83"
check "SJF on arrivals: 8 context switches (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched sjf --no-paging" "context_switches=8"

check "SRTF on arrivals: avg waiting 9.83 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched srtf --no-paging" "avg_waiting=9.83"
check "SRTF on arrivals: avg response 9.00 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched srtf --no-paging" "avg_response=9.00"
check "SRTF on arrivals: avg turnaround 17.67 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched srtf --no-paging" "avg_turnaround=17.67"
check "SRTF on arrivals: 9 context switches (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched srtf --no-paging" "context_switches=9"

check "PRIO q=2 on arrivals: avg waiting 12.83 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched prio --quantum 2 --no-paging" "avg_waiting=12.83"
check "PRIO q=2 on arrivals: avg response 8.33 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched prio --quantum 2 --no-paging" "avg_response=8.33"
check "PRIO q=2 on arrivals: avg turnaround 20.67 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched prio --quantum 2 --no-paging" "avg_turnaround=20.67"
check "PRIO q=2 on arrivals: 12 context switches (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched prio --quantum 2 --no-paging" "context_switches=12"

check "SJF textbook bursts 24,3,3: avg waiting 3.00" \
      "$BIN workloads/basic.txt --sched sjf --no-paging" "avg_waiting=3.00"

# These cases distinguish FIFO ties from pid order, and check that cpu
# ops back to back retain the CPU (and PRIO's quantum) without a dispatch.
check "SJF edge case: avg waiting 3.50" \
      "$BIN workloads/sched_edges.txt --sched sjf --no-paging" "avg_waiting=3.50"
check "SJF edge case: avg response 3.75" \
      "$BIN workloads/sched_edges.txt --sched sjf --no-paging" "avg_response=3.75"
check "SJF edge case: avg turnaround 6.25" \
      "$BIN workloads/sched_edges.txt --sched sjf --no-paging" "avg_turnaround=6.25"
check "SJF edge case: 4 context switches" \
      "$BIN workloads/sched_edges.txt --sched sjf --no-paging" "context_switches=4"

check "SRTF edge case: avg waiting 2.75" \
      "$BIN workloads/sched_edges.txt --sched srtf --no-paging" "avg_waiting=2.75"
check "SRTF edge case: avg response 1.50" \
      "$BIN workloads/sched_edges.txt --sched srtf --no-paging" "avg_response=1.50"
check "SRTF edge case: avg turnaround 5.50" \
      "$BIN workloads/sched_edges.txt --sched srtf --no-paging" "avg_turnaround=5.50"
check "SRTF edge case: 5 context switches" \
      "$BIN workloads/sched_edges.txt --sched srtf --no-paging" "context_switches=5"

check "PRIO q=2 edge case: avg waiting 3.50" \
      "$BIN workloads/sched_edges.txt --sched prio --quantum 2 --no-paging" "avg_waiting=3.50"
check "PRIO q=2 edge case: avg response 2.25" \
      "$BIN workloads/sched_edges.txt --sched prio --quantum 2 --no-paging" "avg_response=2.25"
check "PRIO q=2 edge case: avg turnaround 6.25" \
      "$BIN workloads/sched_edges.txt --sched prio --quantum 2 --no-paging" "avg_turnaround=6.25"
check "PRIO q=2 edge case: 5 context switches" \
      "$BIN workloads/sched_edges.txt --sched prio --quantum 2 --no-paging" "context_switches=5"

check "PRIO q=3: equal arrivals wait, fresh quantum after preemption; waiting 6.00" \
      "$BIN workloads/prio_check.txt --sched prio --quantum 3 --no-paging" "avg_waiting=6.00"
check "PRIO q=3: avg response 3.75" \
      "$BIN workloads/prio_check.txt --sched prio --quantum 3 --no-paging" "avg_response=3.75"
check "PRIO q=3: avg turnaround 9.50" \
      "$BIN workloads/prio_check.txt --sched prio --quantum 3 --no-paging" "avg_turnaround=9.50"
check "PRIO q=3: 7 context switches" \
      "$BIN workloads/prio_check.txt --sched prio --quantum 3 --no-paging" "context_switches=7"

for s in sjf srtf prio; do
    check "Mixed workload finishes under $s with paging" \
          "$BIN workloads/mixed.txt --sched $s --quantum 3 --frames 6" "finished=4/4"
    check "Mixed workload finishes under $s with one frame" \
          "$BIN workloads/mixed.txt --sched $s --quantum 3 --frames 1" "finished=4/4"
done
# Person B: MLFQ, hand-computed in docs/checks/mlfq.md.
check "MLFQ q=2 on arrivals: avg waiting 15.33 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched mlfq --quantum 2 --no-paging" "avg_waiting=15.33"
check "MLFQ q=2 on arrivals: avg response 0.00 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched mlfq --quantum 2 --no-paging" "avg_response=0.00"
check "MLFQ q=2 on arrivals: avg turnaround 23.17 (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched mlfq --quantum 2 --no-paging" "avg_turnaround=23.17"
check "MLFQ q=2 on arrivals: 19 context switches (hand-computed)" \
      "$BIN workloads/arrivals.txt --sched mlfq --quantum 2 --no-paging" "context_switches=19"

# Bottom level, keeping the CPU alone, and a boost that delays C.
check "MLFQ edge case: avg waiting 1.67" \
      "$BIN workloads/mlfq_check.txt --sched mlfq --quantum 2 --no-paging" "avg_waiting=1.67"
check "MLFQ edge case: avg response 0.33 (boost puts A back on level 0)" \
      "$BIN workloads/mlfq_check.txt --sched mlfq --quantum 2 --no-paging" "avg_response=0.33"
check "MLFQ edge case: avg turnaround 13.00" \
      "$BIN workloads/mlfq_check.txt --sched mlfq --quantum 2 --no-paging" "avg_turnaround=13.00"
check "MLFQ edge case: 5 context switches" \
      "$BIN workloads/mlfq_check.txt --sched mlfq --quantum 2 --no-paging" "context_switches=5"
check "Mixed workload finishes under mlfq with paging" \
      "$BIN workloads/mixed.txt --sched mlfq --quantum 3 --frames 6" "finished=4/4"
check "Mixed workload finishes under mlfq with one frame" \
      "$BIN workloads/mixed.txt --sched mlfq --quantum 3 --frames 1" "finished=4/4"

# CP1 feedback: the sums and timelines are in docs/checks/cp1_hand.md.
hand="$BIN workloads/cp1_hand.txt --quantum 2 --no-paging"
check "SJF hand trace on four jobs" "$hand --sched sjf" \
      "avg_turnaround=7.00 avg_waiting=4.00 avg_response=4.00"
check "SRTF hand trace on four jobs" "$hand --sched srtf" \
      "avg_turnaround=5.25 avg_waiting=2.25 avg_response=0.50"
check "PRIO hand trace on four jobs" "$hand --sched prio" \
      "avg_turnaround=6.00 avg_waiting=3.00 avg_response=1.25"
check "MLFQ hand trace on four jobs" "$hand --sched mlfq" \
      "avg_turnaround=7.25 avg_waiting=4.25 avg_response=1.25"

# --- checkpoint 2 ----------------------------------------------------------
check "Paging: LRU, 3 frames -> 12 faults (textbook Sec. 10.4.4)" \
      "$BIN workloads/paging_p1.txt --frames 3 --replace lru" "page_faults=12"
# One hand trace across two bursts, worked in docs/checks/clock.md.
check "Clock second chance with three frames" \
      "$BIN workloads/clock_check.txt --frames 3 --replace clock" "page_faults=7"
check "FIFO on the Clock comparison" \
      "$BIN workloads/clock_check.txt --frames 3 --replace fifo" "page_faults=8"
check "LRU on the Clock comparison" \
      "$BIN workloads/clock_check.txt --frames 3 --replace lru" "page_faults=6"
for policy in lru clock; do
    check "Mixed workload with one frame under $policy" \
          "$BIN workloads/mixed.txt --sched rr --frames 1 --replace $policy" "finished=4/4"
done

check "Disk: SSTF, head 53 -> 236" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --disk sstf" "head_movement=236"
check "Disk: SCAN moving down, head 53 -> 236" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --direction down --disk scan" "head_movement=236"
check "Disk: C-LOOK moving up, head 53 -> 322" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --direction up --disk clook" "head_movement=322"

# Person B: own disk cases, hand-computed in docs/checks/disk.md.
check "Disk: SCAN moving up, head 53 -> 331 (to 199, then down)" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --direction up --disk scan" "head_movement=331"
check "Disk: C-LOOK moving down, head 53 -> 326 (jump to 183)" \
      "$BIN workloads/disk_textbook.txt --no-paging --head 53 --direction down --disk clook" "head_movement=326"
check "Disk arrivals: FCFS -> 280" \
      "$BIN workloads/disk_arrivals.txt --no-paging --head 100 --disk fcfs" "head_movement=280"
check "Disk arrivals: SSTF tie at t=6 goes to the older request -> 270" \
      "$BIN workloads/disk_arrivals.txt --no-paging --head 100 --disk sstf" "head_movement=270"
check "Disk arrivals: SCAN -> 248" \
      "$BIN workloads/disk_arrivals.txt --no-paging --head 100 --disk scan" "head_movement=248"
check "Disk arrivals: SCAN avg disk wait 7.75" \
      "$BIN workloads/disk_arrivals.txt --no-paging --head 100 --disk scan" "avg_disk_wait=7.75"
check "Disk arrivals: C-LOOK -> 280" \
      "$BIN workloads/disk_arrivals.txt --no-paging --head 100 --disk clook" "head_movement=280"
for d in sstf scan clook; do
    check "Mixed workload finishes with paging and $d" \
          "$BIN workloads/mixed.txt --sched rr --quantum 3 --frames 6 --disk $d" "finished=4/4"
done

check "Generator: 100 seeds, samples, locality, I/O, disk, resource recovery and limits" \
      "python3 tests/generator.py" "generator checks passed"

# --- theme 8: deadlock recovery (D-12), hand-computed in docs/checks/recover.md
tb="$BIN workloads/recover_textbook.txt --sched fcfs --no-paging --deadlock-every 5"
check_no "Recovery textbook: safe state at t=15 is not a deadlock" "$tb" "DEADLOCK t=15"
check "Recovery textbook: P1..P4 (pids 2-5) deadlocked at t=20" "$tb" "DEADLOCK t=20 pids: 2 3 4 5"
check_no "Recovery off: no recovery lines without --recover" "$tb" "deadlocks="
check "Recovery textbook, min-work: kills P4 (pid 5), the least cpu" \
      "$tb --recover min-work" "RECOVER t=20 kill P5"
check "Recovery textbook, min-work: 1 kill, lost 2, delay 4" \
      "$tb --recover min-work" "deadlocks=1 kills=1 lost_work=2 avg_detect_delay=4.00"
check "Recovery textbook, min-work: every other process finishes" \
      "$tb --recover min-work" "finished=4/5"
check "Recovery textbook, max-held: kills P2 (pid 3), the most held" \
      "$tb --recover max-held" "RECOVER t=20 kill P3"
check "Recovery textbook, max-held: 1 kill, lost 5, delay 4" \
      "$tb --recover max-held" "deadlocks=1 kills=1 lost_work=5 avg_detect_delay=4.00"
dl="$BIN workloads/deadlock.txt --sched rr --quantum 2 --deadlock-every 5 --max-ticks 60 --no-paging"
check "Recovery deadlock.txt, min-work: kills B (4 cpu ticks)" \
      "$dl --recover min-work" "deadlocks=1 kills=1 lost_work=4 avg_detect_delay=3.00"
check "Recovery deadlock.txt, max-held: tie, lower pid A (5 cpu ticks)" \
      "$dl --recover max-held" "RECOVER t=15 kill P1"
check "Recovery deadlock.txt: C and the survivor finish" \
      "$dl --recover min-work" "finished=2/3"

# --- experiment 2: Belady's anomaly, hand-computed in docs/checks/exp2.md
for c in "fifo 3 9" "fifo 4 10" "lru 3 10" "lru 4 8" "clock 3 9" "clock 4 10"; do
    set -- $c
    check "Belady string: $1 with $2 frames -> $3 faults" \
          "$BIN workloads/belady.txt --frames $2 --replace $1" "page_faults=$3"
done

# --- experiment 3: detection interval, hand-computed in docs/checks/exp3.md
ph="$BIN workloads/philosophers.txt --sched rr --quantum 1 --no-paging --max-ticks 300"
check "Philosophers: all five deadlocked at t=10 (every 5)" "$ph --deadlock-every 5" "DEADLOCK t=10 pids: 1 2 3 4 5"
check "Philosophers, every 20: delay 11, lost 2 (tie, P1)" \
      "$ph --deadlock-every 20 --recover max-held" "deadlocks=1 kills=1 lost_work=2 avg_detect_delay=11.00"
check "deadlock.txt, every 10: delay 8, min-work still loses 4" \
      "$BIN workloads/deadlock.txt --sched rr --quantum 2 --no-paging --max-ticks 300 --deadlock-every 10 --recover min-work" \
      "deadlocks=1 kills=1 lost_work=4 avg_detect_delay=8.00"
check "Textbook, every 7: delay 5, max-held still loses 5" \
      "$BIN workloads/recover_textbook.txt --sched fcfs --no-paging --deadlock-every 7 --recover max-held" \
      "deadlocks=1 kills=1 lost_work=5 avg_detect_delay=5.00"

# --- rerun, several CPUs, check cost (D-21 to D-23), hand-computed in docs/checks/multicpu.md
mc="$BIN workloads/deadlock.txt --sched rr --quantum 2 --no-paging --max-ticks 300 --deadlock-every 5 --recover min-work"
check "Rerun: B starts again, all three finish" "$mc --rerun" "finished=3/3 aborted=0"
check "Rerun: turnaround counts from the first arrival (18, 23, 15)" "$mc --rerun" "avg_turnaround=18.67"
check "Rerun: lost ticks stay in cpu_busy" "$mc --rerun" "cpu_busy=23 cpu_idle=1 cpu_kernel=0"
check "Rerun: one kill, one rerun" "$mc --rerun" "reruns=1 max_reruns=1"
check_no "Rerun off: no rerun line" "$mc" "reruns="
check "2 CPUs, FCFS basic.txt: avg turnaround 11.00, waiting 1.00" \
      "$BIN workloads/basic.txt --cpus 2 --no-paging" "avg_turnaround=11.00 avg_waiting=1.00"
check "2 CPUs, FCFS basic.txt: 30 of 48 CPU ticks busy" \
      "$BIN workloads/basic.txt --cpus 2 --no-paging" "utilization=62.50%"
check "2 CPUs, MLFQ: two quanta end in the same tick" \
      "$BIN workloads/mlfq_2cpu.txt --sched mlfq --quantum 2 --cpus 2 --no-paging" \
      "avg_turnaround=7.00 avg_waiting=3.00 avg_response=1.00"
check "2 CPUs, deadlock.txt: forms at 6, delay 4, lost 4" \
      "$mc --cpus 2" "deadlocks=1 kills=1 lost_work=4 avg_detect_delay=4.00"
check "2 CPUs, deadlock.txt: avg turnaround 10.50" "$mc --cpus 2" "avg_turnaround=10.50"
check "2 CPUs, deadlock.txt with rerun: avg turnaround 12.67" "$mc --cpus 2 --rerun" "avg_turnaround=12.67"
check "Check cost 1: three checks take 3 ticks" "$mc --check-cost 1" "cpu_busy=17 cpu_idle=0 cpu_kernel=3"
check "Check cost 1: forms at 14, delay 1" "$mc --check-cost 1" "lost_work=4 avg_detect_delay=1.00"
check "Six schedulers on 1 to 5 CPUs: every CPU tick counted, reruns finish" \
      "python3 tests/multicpu.py" "multi-CPU checks passed"

# --- experiment runner (tools/run_exp.py): the same deadlock.txt values as above
rx="python3 tools/run_exp.py --workload workloads/deadlock.txt --base=--no-paging --vary sched=rr --vary quantum=2 --vary deadlock-every=5"
check "Runner: min-work row has deadlocks 1, kills 1, lost 4, delay 3" \
      "$rx --vary recover=min-work" "1,1,4,3.00"
check "Runner: max-held row has deadlocks 1, kills 1, lost 5, delay 3" \
      "$rx --vary recover=max-held" "1,1,5,3.00"

disk_grid="python3 tools/run_exp.py --gen=--procs=1 --base=--no-paging --vary-gen disk=0,1 --vary disk=fcfs,sstf"
check "Runner: separate generator disk probability and disk scheduler columns" \
      "$disk_grid" "workload,seed,gen_disk,disk"
check "Runner: preserve disk probability 1 with SSTF" \
      "$disk_grid" "gen --procs=1,1,1,sstf"

echo "---"
echo "$pass passed, $skip skipped (not implemented yet), $([ $fail = 0 ] && echo 0 || echo some) failed"
exit $fail
