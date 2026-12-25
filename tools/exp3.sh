#!/bin/sh
# Experiment 3 (theme): detection interval vs detection delay and lost
# work, for --recover min-work and max-held (TASKS 3.6).
# Predictions and hand checks: docs/checks/exp3.md.
# Usage: sh tools/exp3.sh     (after make; CSVs in results/exp3, plots in docs/figures)
set -e
out=results/exp3; fig=docs/figures
mkdir -p "$out/ws" "$fig"
run="python3 tools/run_exp.py"
pol="--vary recover=min-work,max-held"

# a) Fixed workloads: delay follows ceil(f/k)*k - f, lost work stays flat.
for spec in "philosophers|--sched rr --quantum 1" \
            "deadlock|--sched rr --quantum 2" \
            "recover_textbook|--sched fcfs"; do
    w=${spec%%|*}; opts=${spec#*|}
    $run --workload "workloads/$w.txt" --base="$opts --no-paging --max-ticks 300" \
         --vary deadlock-every=1,2,3,4,5,7,10,20 $pol --out "$out/$w.csv"
done

# b) 60 copies of the philosophers, every arrival shifted by d = 0..59, so
#    the deadlock forms at 9 + d. Mean delay should be (k - 1) / 2.
ws=""
d=0
while [ $d -lt 60 ]; do
    sed "s/arrive=0/arrive=$d/" workloads/philosophers.txt > "$out/ws/phil_$d.txt"
    ws="$ws --workload $out/ws/phil_$d.txt"
    d=$((d + 1))
done
$run $ws --base="--sched rr --quantum 1 --no-paging --max-ticks 400" \
     --vary deadlock-every=1,2,3,5,10,15,20,30 $pol \
     --out "$out/shifted.csv" --plot deadlock-every:avg_detect_delay:recover \
     --png "$fig/exp3_delay.png"
$run $ws --base="--sched rr --quantum 1 --no-paging --max-ticks 400" \
     --vary deadlock-every=1,2,3,5,10,15,20,30 $pol \
     --plot deadlock-every:avg_turnaround:recover --png "$fig/exp3_turnaround.png" > /dev/null
