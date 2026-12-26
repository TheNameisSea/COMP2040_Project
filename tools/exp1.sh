#!/bin/sh
# Run from the project root after make. Each workload is shared by all policies.
set -eu
mkdir -p results/exp1
python3 tools/run_exp.py \
    --gen="--procs 8 --arrive-max 20 --burst 2 12 --bursts 5 5 --io-len 12 12 --disk 0" \
    --seeds 1-30 --vary-gen io=0,0.2,0.4,0.6,0.8 \
    --base="--no-paging --quantum 4" --vary sched=fcfs,rr,sjf,srtf,prio,mlfq \
    --out results/exp1/io.csv
"${PLOT_PYTHON:-python3}" tools/plot_exp1.py
