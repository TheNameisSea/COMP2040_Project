#!/usr/bin/env python3
"""Tables and plots for experiment 3 on several CPUs (tools/exp3_cpus.sh).

Usage: python3 tools/plot_cpus.py
Reads results/exp3_cpus/*.csv, prints the tables of docs/checks/multicpu.md
and writes docs/figures/exp3_cpus_*.png.

"+-" is the standard error over seeds of a difference taken seed by seed, so
it does not include how much the workloads differ from each other.
"""

import csv
import os
import statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "results", "exp3_cpus")
FIGURES = os.path.join(ROOT, "docs", "figures")
STYLES = [("o", "-"), ("s", "--"), ("^", ":"), ("D", "-.")]


def load(name):
    """{(policy, cpus, interval): {workload or seed: row}}"""
    table = {}
    with open(os.path.join(DATA, name)) as f:
        for row in csv.DictReader(f):
            key = row["recover"], int(row["cpus"]), int(row["deadlock-every"])
            table.setdefault(key, {})[row["seed"] or row["workload"]] = row
    return table


def finished_all(row):
    done, total = row["finished"].split("/")
    return done == total


def mean(rows, column):
    return statistics.mean(float(r[column]) for r in rows)


def difference(a, b, column, seeds=None):
    """Mean of a - b over the same seeds, and its standard error."""
    d = [float(a[s][column]) - float(b[s][column]) for s in (seeds or a)]
    return statistics.mean(d), statistics.stdev(d) / len(d) ** 0.5


def axis(table, policy):
    cpus = sorted({c for p, c, _ in table if p == policy})
    return cpus, sorted({k for p, _, k in table if p == policy})


def one_deadlock():
    table = load("rings.csv")
    print("a) One deadlock per run (rings, 60 workloads)")
    print("   avg_turnaround at k = 1 and at each k the increase over k = 1, min-work")
    lines = {}
    cpus, intervals = axis(table, "min-work")
    for c in cpus:
        base = table["min-work", c, 1]
        first = mean(base.values(), "avg_turnaround")
        points = []
        text = []
        for k in intervals:
            rows = table["min-work", c, k]
            diff, error = difference(rows, base, "avg_turnaround")
            points.append((k, 100 * diff / first, 100 * error / first))
            text.append(f"k={k}: {diff:+.2f} +- {error:.2f}")
        lines[f"{c} CPU" + ("s" if c > 1 else "")] = points
        last = table["min-work", c, intervals[-1]]
        print(f"   {c} CPUs: {first:.2f}; " + ", ".join(text[1:]))
        print(f"      delay at k={intervals[-1]}: {mean(last.values(), 'avg_detect_delay'):.2f}, "
              f"increase {points[-1][1]:.1f}%, lost work "
              f"{mean(last.values(), 'lost_work'):.2f} (max-held "
              f"{mean(table['max-held', c, intervals[-1]].values(), 'lost_work'):.2f})")
    return lines


def many_deadlocks(cost):
    table = load(f"repeated_cost{cost}.csv")
    print(f"\nb) Repeated deadlocks with reruns, a check costs {cost} (200 workloads), min-work")
    lines = {}
    cpus, intervals = axis(table, "min-work")
    for c in cpus:
        rows = {k: table["min-work", c, k] for k in intervals}
        means = {k: mean(rows[k].values(), "avg_turnaround") for k in intervals}
        best = min(means, key=means.get)
        points, text, close = [], [], []
        for k in intervals:
            diff, error = difference(rows[k], rows[best], "avg_turnaround")
            if diff < 2 * error or k == best:
                close.append(str(k))
            points.append((k, means[k], error))
            text.append(f"{k}: {means[k]:.0f}")
        lines[f"{c} CPU" + ("s" if c > 1 else "")] = points
        print(f"   {c} CPUs: " + ", ".join(text))
        print(f"      best k={best}; within 2 standard errors of it: {', '.join(close)}")
        print("      lost work " + ", ".join(
            f"{k}: {mean(rows[k].values(), 'lost_work'):.0f}" for k in intervals))
    return table, lines


def compare_rules(table, cost):
    print(f"\nc) The two rules, check cost {cost}. Means use the seeds where both finish.")
    cpus, intervals = axis(table, "min-work")
    for c in cpus:
        stuck = {p: 0 for p in ("min-work", "max-held")}
        parts = {"kills": [], "lost_work": [], "avg_turnaround": []}
        for k in intervals:
            a, b = table["min-work", c, k], table["max-held", c, k]
            for policy, rows in (("min-work", a), ("max-held", b)):
                stuck[policy] += sum(not finished_all(r) for r in rows.values())
            both = [s for s in a if finished_all(a[s]) and finished_all(b[s])]
            for column, values in parts.items():
                values.append((mean([a[s] for s in both], column),
                               mean([b[s] for s in both], column)))
        runs = sum(len(table["min-work", c, k]) for k in intervals)
        print(f"   {c} CPUs: runs that never finish: min-work {stuck['min-work']}, "
              f"max-held {stuck['max-held']} of {runs}")
        for column, values in parts.items():
            print(f"      {column}: min-work {statistics.mean(v[0] for v in values):.1f}, "
                  f"max-held {statistics.mean(v[1] for v in values):.1f}")


def draw(panels, name):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib not found, no plots written")
        return
    fig, axes = plt.subplots(1, len(panels), figsize=(4.4 * len(panels), 3.4), squeeze=False)
    for ax, (title, ylabel, lines, log) in zip(axes[0], panels):
        for (label, points), (marker, dash) in zip(lines.items(), STYLES):
            ax.errorbar([p[0] for p in points], [p[1] for p in points],
                        yerr=[p[2] for p in points], label=label, marker=marker,
                        linestyle=dash, fillstyle="none", capsize=2)
        if log:
            ticks = [p[0] for p in next(iter(lines.values()))]
            ax.set_xscale("log")
            ax.set_xticks(ticks, [str(t) for t in ticks])
            ax.minorticks_off()
        ax.set_ylim(bottom=0 if log else -1)
        ax.set_title(title, fontsize=10)
        ax.set_xlabel("Ticks between checks")
        ax.set_ylabel(ylabel)
        ax.grid(alpha=0.3)
        ax.legend()
    fig.tight_layout()
    path = os.path.join(FIGURES, name)
    fig.savefig(path, dpi=150)
    plt.close(fig)
    print(f"wrote {os.path.relpath(path, ROOT)}")


def main():
    rings = one_deadlock()
    free, free_lines = many_deadlocks(0)
    paid, paid_lines = many_deadlocks(1)
    compare_rules(free, 0)
    compare_rules(paid, 1)
    draw([("One deadlock per run", "Increase in average turnaround (%)", rings, False)],
         "exp3_cpus_ring.png")
    draw([("A check is free", "Average turnaround (ticks)", free_lines, True),
          ("A check takes 1 tick", "Average turnaround (ticks)", paid_lines, True)],
         "exp3_cpus_interval.png")


if __name__ == "__main__":
    main()
