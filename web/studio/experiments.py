"""One seed per request so the browser can show progress and stop a sweep."""
import csv
import io
from pathlib import Path
import tempfile

from .engine import ROOT, command, number

WS = "--pages 3 --locality 1 --io 0 --disk 0 --burst 60 60 --bursts 1 1 --arrive-max 0"
LAB = {
    "quantum": ["--gen=--procs 6 --arrive-max 4 --burst 6 14 --bursts 3 3 --pages 6 --io 0 --disk 0",
                "--base=--frames 12 --replace lru", "--vary", "quantum=1,2,4,6,8,12,16",
                "--vary", "sched=rr,mlfq"],
    "locality": ["--gen=--procs 8 --arrive-max 5 --burst 2 5 --bursts 6 6 --pages 4 --io 0 --disk 1",
                 "--base=--sched rr --quantum 4 --frames 24 --head 100 --direction up",
                 "--vary-gen", "disk-pattern=random,local", "--vary", "disk=fcfs,sstf,scan,clook"],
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
RECOVERY = ["--vary", "recover=min-work,max-held"]
INTERVALS = ["--vary", "deadlock-every=1,2,3,5,10,15,20,30"]
FIXED = {"deadlock": "--sched rr --quantum 2", "recover_textbook": "--sched fcfs",
         "philosophers": "--sched rr --quantum 1"}
for name, settings in FIXED.items():
    LAB[name] = [
        "--workload", f"workloads/{name}.txt", f"--base={settings} --no-paging --max-ticks 300",
        "--vary", "deadlock-every=1,2,3,4,5,7,10,20", *RECOVERY,
    ]
LAB["shifted"] = ["--base=--sched rr --quantum 1 --no-paging --max-ticks 400", *INTERVALS, *RECOVERY]
for pattern in ("cycle", "ordered"):
    LAB[pattern] = [
        "--gen=--procs 8 --resources 5 --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0 --disk 0 "
        "--resource-pattern " + pattern,
        "--base=--sched rr --quantum 4 --no-paging --max-ticks 2000", *INTERVALS, *RECOVERY,
    ]
# Experiment 3 on several CPUs, min-work only (tools/exp3_cpus.sh runs both rules).
RING = "--procs 8 --resources 5 --arrive-max 0 --bursts 2 2 --burst 2 12 --io 0 --disk 0"
LAB["rings"] = ["--base=--sched rr --quantum 4 --no-paging --max-ticks 2000 --recover min-work",
                "--vary", "cpus=1,2,4,8", *INTERVALS]
for key, cost in (("repeated_cost0", 0), ("repeated_cost1", 1)):
    LAB[key] = ["--gen=--procs 8 --resources 5 --resource-pattern random --rounds 5 "
                "--burst 1 6 --arrive-max 0 --io 0 --disk 0",
                "--base=--sched rr --quantum 4 --no-paging --max-ticks 50000 "
                f"--recover min-work --rerun --check-cost {cost}",
                "--vary", "cpus=1,2,4", "--vary", "deadlock-every=2,3,5,8,10,15,20,30,60"]
CPUS = ("rings", "repeated_cost0", "repeated_cost1")
SAVED = {key: ROOT / "results" / ("exp1" if key == "io" else "exp2") / (key + ".csv")
         for key in ("io", "belady", "procs", "frames")}
for key in (*FIXED, "shifted", "cycle", "ordered"):
    SAVED[key] = ROOT / "results/exp3" / (key + ".csv")
for key in CPUS:
    SAVED[key] = ROOT / "results/exp3_cpus" / (key + ".csv")


def shifted_run(index):
    # Match tools/exp3.sh without modifying the shared workload library.
    shift = number(index, 1, 60, "Copy") - 1
    source = (ROOT / "workloads/philosophers.txt").read_text(encoding="utf8")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"phil_{shift}.txt"
        path.write_text(source.replace("arrive=0", f"arrive={shift}"), encoding="utf8")
        return command(["python3", "tools/run_exp.py", "--workload", str(path), *LAB["shifted"]],
                       timeout=60)


def ring_run(index):
    # Match tools/exp3_cpus.sh, where seed s arrives at tick s - 1.
    seed = number(index, 1, 60, "Seed")
    source = command(["python3", "gen/gen.py", "--seed", str(seed), *RING.split()])["output"]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"ring_{seed}.txt"
        path.write_text(source.replace("arrive=0", f"arrive={seed - 1}"), encoding="utf8")
        return command(["python3", "tools/run_exp.py", "--workload", str(path), *LAB["rings"]],
                       timeout=60)


def experiment(data):
    key = data.get("experiment")
    if not isinstance(key, str) or key not in LAB:
        raise ValueError("Unknown experiment.")
    if data.get("saved"):
        if key not in SAVED or not SAVED[key].is_file():
            raise ValueError("No existing CSV found. Start a new sweep.")
        result = dict(command=f"cat {SAVED[key].relative_to(ROOT)}", output=SAVED[key].read_text())
    elif key == "shifted":
        result = shifted_run(data.get("seed"))
    elif key == "rings":
        result = ring_run(data.get("seed"))
    else:
        seed = number(data.get("seed"), 1, 999999, "Seed")
        result = command(["python3", "tools/run_exp.py", "--seeds", str(seed), *LAB[key]], timeout=60)
    result["rows"] = list(csv.DictReader(io.StringIO(result["output"])))
    if key == "shifted":
        for row in result["rows"]:
            name = Path(row["workload"]).name
            row["workload"] = name
            row["shift"] = int(Path(name).stem.removeprefix("phil_"))
    if key == "rings":
        for row in result["rows"]:
            row["workload"] = Path(row["workload"]).name
            row["seed"] = int(Path(row["workload"]).stem.removeprefix("ring_"))
    if key in CPUS:  # The project CSVs also hold max-held.
        result["rows"] = [r for r in result["rows"] if r.get("recover") != "max-held"]
    return result
