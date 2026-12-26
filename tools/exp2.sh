#!/bin/sh
# Experiment 2: frames, thrashing and Belady's anomaly (TASKS 3.5).
# Hand checks and expectations: docs/checks/exp2.md.
# Usage: sh tools/exp2.sh     (after make; CSVs in results/exp2, plots in docs/figures)
set -e
out=results/exp2; fig=docs/figures
mkdir -p "$out" "$fig"
run="python3 tools/run_exp.py"
# Each process loops over its own 3 pages for 60 references, no I/O.
ws="--pages 3 --locality 1 --io 0 --disk 0 --burst 60 60 --bursts 1 1 --arrive-max 0"

# a) Belady's anomaly: one process, frames 1..6.
$run --workload workloads/belady.txt \
     --vary frames=1,2,3,4,5,6 --vary replace=fifo,lru,clock \
     --out "$out/belady.csv" --plot frames:page_faults:replace --png "$fig/exp2_belady.png"

# b) Thrashing: more processes in the same 12 frames (knee at 4 procs = 12 pages).
$run --gen="$ws" --seeds 1-5 --vary-gen procs=1,2,3,4,5,6,8,10 \
     --base="--sched rr --quantum 4 --frames 12" --vary replace=fifo,lru,clock \
     --out "$out/procs.csv" --plot procs:utilization:replace --png "$fig/exp2_procs_util.png"

# c) Fewer frames for 6 processes (knee at 18 frames = 6 x 3 pages).
$run --gen="--procs 6 $ws" --seeds 1-5 \
     --base="--sched rr --quantum 4" \
     --vary frames=3,6,9,12,14,15,16,17,18,20,24 --vary replace=fifo,lru,clock \
     --out "$out/frames.csv" --plot frames:fault_rate:replace --png "$fig/exp2_frames_rate.png"
$run --gen="--procs 6 $ws" --seeds 1-5 \
     --base="--sched rr --quantum 4" \
     --vary frames=3,6,9,12,14,15,16,17,18,20,24 --vary replace=fifo,lru,clock \
     --plot frames:utilization:replace --png "$fig/exp2_frames_util.png" > /dev/null
