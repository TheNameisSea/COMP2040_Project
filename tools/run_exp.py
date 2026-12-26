#!/usr/bin/env python3
"""Run ossim over a grid of options and collect the summary as CSV.

Each run is one workload (a file, or gen/gen.py with one seed) and one
combination of the --vary values. The runner reads the key=value pairs
of the "summary" block of the report and writes one CSV row per run.

Examples
  # Experiment 2: frames vs page faults, three replacers, 5 seeds
  python3 tools/run_exp.py --gen="--procs 6 --pages 12" --seeds 1-5 \\
      --base="--sched rr --quantum 4" \\
      --vary frames=2,3,4,6,8 --vary replace=fifo,lru,clock \\
      --out exp2.csv --plot frames:page_faults:replace --png exp2.png

  # Experiment 3: detection interval on a fixed workload
  python3 tools/run_exp.py --workload workloads/deadlock.txt \\
      --base="--sched rr --quantum 2 --no-paging" \\
      --vary deadlock-every=1,2,5,10 --vary recover=min-work,max-held

  # Thrashing: more processes in the same 12 frames
  python3 tools/run_exp.py --gen="--pages 3 --locality 1 --io 0 --disk 0" \\
      --vary-gen procs=1,2,4,6,8 --base="--frames 12" --plot procs:utilization

When --vary-gen and --vary share a name, use gen_NAME for the generator
column in CSV and plots (e.g. gen_disk for probability, disk for policy).
A value "-" leaves the option out (recover=-,min-work runs once without
--recover). Plots show the mean over all workloads and seeds. Write
--base=ARGS and --gen=ARGS with "=", since ARGS starts with "--".
"""

import argparse
import csv
import itertools
import os
import re
import shlex
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OSSIM = os.path.join(ROOT, "ossim")
GEN = os.path.join(ROOT, "gen", "gen.py")


def parse_seeds(text):
    """'1-5' -> [1..5], '1,4,9' -> [1, 4, 9]."""
    seeds = []
    for part in text.split(","):
        lo, _, hi = part.partition("-")
        seeds.extend(range(int(lo), int(hi or lo) + 1))
    return seeds


def parse_vary(text):
    """'frames=2,3,4' -> ('frames', ['2', '3', '4'])."""
    name, sep, values = text.partition("=")
    if not sep or not name or not values:
        sys.exit(f"run_exp: --vary wants NAME=V1,V2,... (got '{text}')")
    return name, values.split(",")


def parse_summary(report):
    """The key=value pairs after the 'summary' line, in report order.
    '100.00%' becomes '100.00'."""
    _, found, tail = report.partition("\nsummary\n")
    if not found:
        return None
    return {k: v.rstrip("%") for k, v in re.findall(r"(\w+)=(\S+)", tail)}


def run_ossim(workload, args):
    cmd = [OSSIM, workload] + args
    res = subprocess.run(cmd, capture_output=True, text=True)
    summary = parse_summary(res.stdout)
    if res.returncode != 0 or summary is None:
        sys.exit(f"run_exp: failed: {shlex.join(cmd)}\n{res.stderr.strip()}")
    return summary


def workloads(opts, tmpdir, simulator_names):
    """Yield (columns, path): the CSV columns that describe the workload
    and its file. Generated workloads go to tmpdir, one per seed and
    --vary-gen combination."""
    for path in opts.workload:
        yield {"workload": path, "seed": ""}, path
    if opts.gen is None:
        return
    gen_vary = [parse_vary(v) for v in opts.vary_gen]
    gen_columns = [
        f"gen_{name}" if name in simulator_names else name
        for name, _ in gen_vary
    ]
    n = 0
    for combo in itertools.product(*(values for _, values in gen_vary)):
        extra = []
        for (name, _), value in zip(gen_vary, combo):
            extra += ["--" + name, value]
        for seed in parse_seeds(opts.seeds):
            n += 1
            path = os.path.join(tmpdir, f"gen_{n}.txt")
            cmd = [sys.executable, GEN, "--seed", str(seed)] + shlex.split(opts.gen) + extra
            with open(path, "w") as f:
                res = subprocess.run(cmd, stdout=f, stderr=subprocess.PIPE, text=True)
            if res.returncode != 0:
                sys.exit(f"run_exp: generator failed: {shlex.join(cmd)}\n{res.stderr.strip()}")
            cols = {"workload": "gen " + opts.gen, "seed": seed}
            cols.update(zip(gen_columns, combo))
            yield cols, path


def mean_by(rows, x, y, group):
    """{group value: [(x, mean y), ...]} sorted by x."""
    sums = {}
    for row in rows:
        if row.get(y) in (None, "", "N/A"):
            continue
        key = (row[group] if group else y, row[x])
        s, n = sums.get(key, (0.0, 0))
        sums[key] = (s + float(row[y]), n + 1)
    lines = {}
    for (g, xv), (s, n) in sums.items():
        lines.setdefault(g, []).append((xv, s / n))

    def sort_key(point):
        try:
            return (0, float(point[0]), "")
        except ValueError:
            return (1, 0.0, point[0])
    return {g: sorted(pts, key=sort_key) for g, pts in lines.items()}


def plot(rows, spec, png):
    parts = spec.split(":")
    if len(parts) not in (2, 3):
        sys.exit("run_exp: --plot wants X:Y or X:Y:GROUP")
    x, y, group = parts[0], parts[1], parts[2] if len(parts) == 3 else None
    lines = mean_by(rows, x, y, group)
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("run_exp: matplotlib not found, printing the means instead", file=sys.stderr)
        for g, pts in lines.items():
            print(g, " ".join(f"{xv}:{yv:.2f}" for xv, yv in pts), file=sys.stderr)
        return
    def as_number(v):              # numeric x values get a real scale
        try:
            return float(v)
        except ValueError:
            return v
    fig, ax = plt.subplots(figsize=(5, 3.5))
    # Own marker, dash and size per line, so lines that coincide (e.g. FIFO
    # and Clock on the Belady string) both stay visible.
    styles = [("o", "-"), ("s", "--"), ("^", ":"), ("D", "-."), ("v", "-")]
    for i, (g, pts) in enumerate(lines.items()):
        marker, dash = styles[i % len(styles)]
        ax.plot([as_number(p[0]) for p in pts], [p[1] for p in pts], label=g,
                marker=marker, linestyle=dash, markersize=9 - 2 * (i % 3), fillstyle="none")
    ax.set_xlabel(x)
    ax.set_ylabel(y + " (mean)")
    if group:
        ax.legend(title=group)
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(png, dpi=150)
    print(f"run_exp: wrote {png}", file=sys.stderr)


def options():
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--workload", action="append", default=[], help="workload file (repeatable)")
    p.add_argument("--gen", metavar="ARGS", help="generate workloads with gen/gen.py ARGS")
    p.add_argument("--seeds", default="1", help="seeds for --gen, e.g. 1-10 or 1,3,7")
    p.add_argument("--base", default="", metavar="ARGS", help="ossim options for every run")
    p.add_argument("--vary-gen", action="append", default=[], metavar="NAME=V1,V2",
                   help="gen/gen.py option to sweep, without the leading -- (repeatable)")
    p.add_argument("--vary", action="append", default=[], metavar="NAME=V1,V2",
                   help="ossim option to sweep, without the leading -- (repeatable)")
    p.add_argument("--out", help="CSV file (default: standard output)")
    p.add_argument("--plot", metavar="X:Y[:GROUP]", help="plot the mean of Y against X")
    p.add_argument("--png", default="plot.png", help="file for --plot (default plot.png)")
    opts = p.parse_args()
    if not opts.workload and opts.gen is None:
        p.error("give --workload FILE or --gen ARGS")
    if not os.access(OSSIM, os.X_OK):
        p.error(f"{OSSIM} not found, run make first")
    return opts


def main():
    opts = options()
    vary = [parse_vary(v) for v in opts.vary]
    names = [name for name, _ in vary]
    rows = []
    with tempfile.TemporaryDirectory() as tmpdir:
        for cols, path in workloads(opts, tmpdir, names):
            for combo in itertools.product(*(values for _, values in vary)):
                args = shlex.split(opts.base)
                for name, value in zip(names, combo):
                    if value != "-":
                        args += ["--" + name, value]
                row = dict(cols)
                row.update(zip(names, combo))
                row.update(run_ossim(path, args))
                rows.append(row)

    columns = []
    for row in rows:
        columns += [k for k in row if k not in columns]
    out = open(opts.out, "w", newline="") if opts.out else sys.stdout
    writer = csv.DictWriter(out, fieldnames=columns, restval="")
    writer.writeheader()
    writer.writerows(rows)
    if opts.out:
        out.close()
        print(f"run_exp: {len(rows)} runs -> {opts.out}", file=sys.stderr)
    if opts.plot:
        plot(rows, opts.plot, opts.png)


if __name__ == "__main__":
    main()
