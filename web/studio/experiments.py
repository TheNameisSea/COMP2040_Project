"""One seed per request so the browser can show progress and stop a sweep."""
import csv
import io

from .engine import ROOT, command, number

WS = "--pages 3 --locality 1 --io 0 --disk 0 --burst 60 60 --bursts 1 1 --arrive-max 0"
LAB = {
    "io": ["--gen=--procs 8 --arrive-max 20 --burst 2 12 --bursts 5 5 --io-len 12 12 --disk 0",
           "--base=--no-paging --quantum 4", "--vary-gen", "io=0,0.2,0.4,0.6,0.8",
           "--vary", "sched=fcfs,rr,sjf,srtf,prio,mlfq"],
    "belady": ["--workload", "workloads/belady.txt", "--vary", "frames=1,2,3,4,5,6"],
    "procs": ["--gen=" + WS, "--base=--sched rr --quantum 4 --frames 12",
              "--vary-gen", "procs=1,2,3,4,5,6,8,10"],
    "frames": ["--gen=--procs 6 " + WS, "--base=--sched rr --quantum 4",
               "--vary", "frames=3,6,9,12,14,15,16,17,18,20,24"],
}
for key in ("belady", "procs", "frames"):
    LAB[key].extend(["--vary", "replace=fifo,lru,clock"])
for pattern in ("cycle", "ordered"):
    LAB[pattern] = [
        "--gen=--procs 6 --resources 4 --arrive-max 0 --bursts 2 2 --disk 0 --io 0 --resource-pattern " + pattern,
        "--base=--no-paging --sched rr --quantum 2 --max-ticks 1000",
        "--vary", "deadlock-every=1,2,5,10,20,50", "--vary", "recover=min-work,max-held",
    ]
SAVED = {key: ROOT / "results" / ("exp1" if key == "io" else "exp2") / (key + ".csv")
         for key in ("io", "belady", "procs", "frames")}


def experiment(data):
    key = data.get("experiment")
    if not isinstance(key, str) or key not in LAB:
        raise ValueError("Unknown experiment.")
    if data.get("saved"):
        if key not in SAVED or not SAVED[key].is_file():
            raise ValueError("No existing CSV found. Start a new sweep.")
        result = dict(command=f"cat {SAVED[key].relative_to(ROOT)}", output=SAVED[key].read_text())
    else:
        seed = number(data.get("seed"), 1, 999999, "Seed")
        result = command(["python3", "tools/run_exp.py", "--seeds", str(seed), *LAB[key]], timeout=60)
    result["rows"] = list(csv.DictReader(io.StringIO(result["output"])))
    return result
