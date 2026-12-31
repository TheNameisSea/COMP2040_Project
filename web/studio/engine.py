"""Allowlisted CLI adapters. Everything runs from the unmodified project root."""
from pathlib import Path
import re
import shlex
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = {p.relative_to(ROOT / "workloads").as_posix(): p
           for p in sorted((ROOT / "workloads").rglob("*.txt"))}
CHECKS = {p.stem: p for p in sorted((ROOT / "docs/checks").glob("*.md"))}
POLICIES = {
    "sched": ["fcfs", "rr", "sjf", "srtf", "prio", "mlfq"],
    "disk": ["fcfs", "sstf", "scan", "clook"],
    "replace": ["fifo", "lru", "clock"],
    "direction": ["up", "down"], "recover": ["off", "min-work", "max-held"],
}
LIMITS = {
    "quantum": (1, 10000), "frames": (1, 4096), "head": (0, 99999),
    "cylinders": (1, 100000), "seek-speed": (1, 10000), "seek-cost": (0, 10000),
    "transfer-cost": (0, 10000), "max-ticks": (1, 20000), "deadlock-every": (0, 20000),
    "cpus": (1, 16), "check-cost": (0, 1000),
}
DEFAULTS = dict(sched="rr", quantum=4, paging=False, frames=3, replace="fifo",
                disk="fcfs", head=0, cylinders=200, direction="up", recover="off")
DEFAULTS.update({"seek-speed": 10, "seek-cost": 1, "transfer-cost": 1,
                 "deadlock-every": 0, "max-ticks": 5000,
                 "cpus": 1, "rerun": False, "check-cost": 0})


def number(value, lo, hi, name):
    if type(value) is not int or not lo <= value <= hi:
        raise ValueError(f"{name} must be a whole number from {lo} to {hi}.")
    return value


def command(args, timeout=12, check=True):
    try:
        result = subprocess.run(args, cwd=ROOT, stdin=subprocess.DEVNULL,
                                capture_output=True, timeout=timeout, encoding="utf8", errors="replace")
    except FileNotFoundError as exc:
        raise ValueError(f"Missing {args[0]}. Start with sh web/start.sh in Linux or WSL.") from exc
    except subprocess.TimeoutExpired as exc:
        raise ValueError(f"Command timed out after {timeout}s. Reduce the workload.") from exc
    output = result.stdout + result.stderr
    if check and result.returncode:
        raise ValueError(output[-2000:] or f"Command exited with {result.returncode}")
    return {"command": shlex.join(args), "output": output, "status": result.returncode}


def config_for(options):
    if not isinstance(options, dict) or options.keys() - DEFAULTS.keys():
        raise ValueError("Unknown simulator option.")
    cfg = DEFAULTS | options
    for key, choices in POLICIES.items():
        if cfg[key] not in choices:
            raise ValueError(f"Invalid {key} policy.")
    for key, limits in LIMITS.items():
        number(cfg[key], *limits, key)
    if type(cfg["paging"]) is not bool:
        raise ValueError("Paging must be on or off.")
    if type(cfg["rerun"]) is not bool:
        raise ValueError("Rerun must be on or off.")
    if cfg["rerun"] and cfg["recover"] == "off":
        raise ValueError("Choose Min-work or Max-held to rerun victims.")
    if cfg["check-cost"] and cfg["check-cost"] >= cfg["deadlock-every"]:
        raise ValueError("A check must cost fewer ticks than the detection interval.")
    if cfg["head"] >= cfg["cylinders"]:
        raise ValueError("Starting head must be inside the disk.")
    if cfg["recover"] != "off" and not cfg["deadlock-every"]:
        raise ValueError("Set a positive detection interval for recovery.")
    return cfg


def simulate(data, trace=True):
    cfg = config_for(data.get("config", {}))
    name = data.get("workload")
    with tempfile.TemporaryDirectory() as tmp:
        if name == "custom":
            source = data.get("source")
            if not isinstance(source, str) or not source.strip() or len(source.encode()) > 256000 or "\0" in source:
                raise ValueError("Provide a nonempty workload of up to 256 KB.")
            path = Path(tmp) / "custom.txt"
            path.write_text(source, encoding="utf8")
        elif isinstance(name, str) and name in SAMPLES:
            path = SAMPLES[name].relative_to(ROOT)
            source = SAMPLES[name].read_text(encoding="utf8")
        else:
            raise ValueError("Choose a workload from the library.")
        args = ["./ossim", str(path)]
        for key, value in cfg.items():
            if key == "paging":
                if not value:
                    args.append("--no-paging")
            elif key == "rerun":
                if value:
                    args.append("--rerun")
            elif value != "off":
                args.extend(["--" + key, str(value)])
        if trace:
            args.extend(["--trace", "--gantt", "--csv", "-"])
        result = command(args)
    raw, sep, report = result["output"].partition("\nsummary\n")
    if not sep:
        raise ValueError("No simulator summary found.")
    summary, _, rows = report.partition("pid,name,")
    result["summary"] = dict(re.findall(r"(\w+)=(\S+)", summary))
    # Report-only runs omit recovery counters. Count the sets printed by the detector.
    if cfg["recover"] == "off" and cfg["deadlock-every"]:
        reports = re.findall(r"^DEADLOCK t=\d+ pids:", raw, re.M)
        result["summary"].update(deadlocks=str(len(reports)), kills="0", lost_work="0")
    if not trace:
        return result

    events = []
    for line in raw.splitlines():
        match = re.match(r"\[t=\s*(\d+)\] (.*)", line)
        special = re.match(r"(?:DEADLOCK|RECOVER) t=(\d+)", line)
        if match:
            events.append([int(match[1]), match[2]])
        elif special:
            events.append([int(special[1]), line])
    # One timeline per CPU. With several CPUs a span also carries its CPU.
    spans = []
    for cpu, text in enumerate(re.split(r"^CPU(?: \d+)? timeline", raw, flags=re.M)[1:]):
        for a, b, key in re.findall(r"\[(\d+)-(\d+)\] (P\d+|idle|K) \|", text):
            spans.append([int(a), int(b) + 1, key] + (["", cpu] if cfg["cpus"] > 1 else []))
    # The simulator prints process names verbatim even if they contain commas.
    fields, *records = ("pid,name," + rows).splitlines()
    procs = []
    for line in records:
        if re.match(r"^\d+,", line):
            prefix, *metrics = line.rsplit(",", 11)
            procs.append(dict(zip(fields.split(","), [*prefix.split(",", 1), *metrics])))
    return dict(result, events=events, spans=spans, processes=procs, source=source,
                workload=name, config=cfg, warning=next((line for line in raw.splitlines()
                                                        if line.startswith("WARNING:")), ""))


GEN_LIMITS = {"procs": (1, 64), "seed": (0, 99999999), "arrive-max": (0, 10000),
              "pages": (1, 1024), "resources": (0, 32), "rounds": (1, 18), "burst": (1, 512),
              "bursts": (1, 128), "io-len": (1, 10000)}


def generate(data):
    args = ["python3", "gen/gen.py"]
    for key, bounds in GEN_LIMITS.items():
        keys = [key + "-min", key + "-max"] if key in ("burst", "bursts", "io-len") else [key]
        args.append("--" + key)
        args.extend(str(number(data.get(k), *bounds, k)) for k in keys)
    for key in ("io", "disk", "locality"):
        value = data.get(key)
        if type(value) not in (float, int) or not 0 <= value <= 1:
            raise ValueError(f"{key} must be between 0 and 1.")
        args.extend(["--" + key, str(value)])
    for key, choices in [("disk-pattern", ("local", "random")), ("resource-pattern", ("ordered", "cycle", "random"))]:
        if key == "resource-pattern" and not data["resources"]:
            continue
        if data.get(key) not in choices:
            raise ValueError(f"Invalid {key}.")
        args.extend(["--" + key, data[key]])
    result = command(args)
    if len(result["output"].encode()) > 256000:
        raise ValueError("Workload exceeds 256 KB. Reduce the generator settings.")
    return result
