#!/bin/sh
# Experiment 3, extended: does the detection interval matter more with more
# CPUs, and is there a best interval? (D-21 to D-23)
# Hand checks and predictions: docs/checks/multicpu.md.
# Usage: sh tools/exp3_cpus.sh   (after make; CSVs in results/exp3_cpus)
# Then:  python3 tools/plot_cpus.py   (tables, and plots in docs/figures)
set -e
out=results/exp3_cpus
mkdir -p "$out/ws"
run="python3 tools/run_exp.py"
pol="--vary recover=min-work,max-held"

# a) The 60 rings of experiment 3, one deadlock each. All arrivals of seed s
#    move by s - 1 ticks, so that the deadlocks do not all form at the same
#    distance from a check. Turnaround counts from arrival and is not affected.
ring="--procs 8 --resources 5 --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0 --disk 0"
ws=""
s=1
while [ $s -le 60 ]; do
    python3 gen/gen.py --seed $s $ring | sed "s/arrive=0/arrive=$((s - 1))/" > "$out/ws/ring_$s.txt"
    ws="$ws --workload $out/ws/ring_$s.txt"
    s=$((s + 1))
done
$run $ws --base="--sched rr --quantum 4 --no-paging --max-ticks 2000" \
     --vary cpus=1,2,4,8 --vary deadlock-every=1,2,3,5,10,15,20,30 $pol \
     --out "$out/rings.csv" & rings=$!

# b) Repeated deadlocks: 8 processes, 5 rounds each. A round takes two random
#    resources out of five. Victims run again. Once with free checks, once
#    with checks that take 1 tick of CPU 0. One job per cost.
many="--procs 8 --resources 5 --resource-pattern random --rounds 5 --burst 1 6 --arrive-max 0 --io 0 --disk 0"
for cost in 0 1; do
    $run --gen="$many" --seeds 1-200 \
         --base="--sched rr --quantum 4 --no-paging --max-ticks 50000 --rerun --check-cost $cost" \
         --vary cpus=1,2,4 --vary deadlock-every=2,3,5,8,10,15,20,30,60 $pol \
         --out "$out/repeated_cost$cost.csv" &
    eval "job$cost=$!"
done
wait $rings
wait $job0
wait $job1
