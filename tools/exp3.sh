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

# c) Random workloads (gen/gen.py, D-19): 5 processes in a resource ring and
#    3 in the background, 60 seeds. The victims differ, so do the policies.
#    The ordered control requests the same pairs without a circular wait.
ring="--procs 8 --resources 5 --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0 --disk 0"
# The runner prints means when matplotlib is unavailable. Only publish
# a cycle plot produced by this run, even if an older cycle.png exists.
cycle_plot=$(mktemp "$out/cycle.XXXXXX.png")
trap 'rm -f "$cycle_plot"' EXIT
for pat in cycle ordered; do
    plot="$out/$pat.png"
    if [ "$pat" = cycle ]; then plot="$cycle_plot"; fi
    $run --gen="$ring --resource-pattern $pat" --seeds 1-60 \
         --base="--sched rr --quantum 4 --no-paging --max-ticks 2000" \
         --vary deadlock-every=1,2,3,5,10,15,20,30 $pol \
         --out "$out/$pat.csv" --plot deadlock-every:lost_work:recover \
         --png "$plot"
done
if [ -s "$cycle_plot" ]; then
    cp "$cycle_plot" "$out/cycle.png"
    cp "$cycle_plot" "$fig/exp3_lost_work.png"
fi
