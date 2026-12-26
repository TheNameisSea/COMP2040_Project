"""Check Experiment 1 results and plot both metrics from the same CSV."""

import csv
from pathlib import Path
from statistics import mean, stdev


POLICIES = {
    "fcfs": ("#2060cc", "o"),
    "rr": ("#cc3030", "s"),
    "sjf": ("#208040", "^"),
    "srtf": ("#cc7020", "D"),
    "prio": ("#8040cc", "v"),
    "mlfq": ("#555555", "P"),
}
PROBABILITIES = (0, 0.2, 0.4, 0.6, 0.8)
SEEDS = range(1, 31)


def load_runs():
    runs = {}
    with Path("results/exp1/io.csv").open(newline="") as source:
        for row in csv.DictReader(source):
            key = row["sched"], float(row["io"]), int(row["seed"])
            if key in runs or row["finished"] != "8/8" or row["aborted"] != "0":
                raise ValueError(f"Duplicate or incomplete run: {key}")
            runs[key] = row

    expected_keys = {(policy, p, seed) for policy in POLICIES
                     for p in PROBABILITIES for seed in SEEDS}
    if runs.keys() != expected_keys:
        raise ValueError("Expected all six schedulers, five I/O settings and seeds 1 through 30")
    for seed in SEEDS:
        expected = runs["fcfs", 0, seed]["cpu_busy"]
        for policy in POLICIES:
            for probability in PROBABILITIES:
                row = runs[policy, probability, seed]
                if row["cpu_busy"] != expected or row["disk_requests"] != "0":
                    raise ValueError(f"CPU demand or disk activity changed for seed {seed}")
    return runs


def main():
    runs = load_runs()
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("CSV verified. To render the figure, run tools/plot_exp1.py with Matplotlib.")
        return

    plt.rcParams.update({"font.family": "serif", "font.size": 8, "axes.linewidth": 0.6})
    fig, axes = plt.subplots(1, 2, figsize=(7, 3), dpi=300)
    for ax, metric, title in zip(axes, ("avg_waiting", "avg_response"),
                                ("Waiting time", "Response time")):
        for policy, (color, marker) in POLICIES.items():
            means, errors = [], []
            for probability in PROBABILITIES:
                values = [float(runs[policy, probability, seed][metric]) for seed in SEEDS]
                means.append(mean(values))
                errors.append(stdev(values) / len(values) ** 0.5)
            ax.errorbar(PROBABILITIES, means, yerr=errors, color=color, marker=marker,
                        linestyle="--" if policy == "mlfq" else "-",
                        label=policy.upper(), markersize=3.8, linewidth=1.3, capsize=2)
        ax.set_title(title, fontsize=9, fontweight="bold")
        ax.set_xlabel("I/O probability per CPU burst")
        ax.set_ylabel("Mean time (ticks)")
        ax.set_xticks(PROBABILITIES)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.grid(axis="y", alpha=0.2, linewidth=0.5)
    axes[1].set_ylim(bottom=0)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, ncol=6, loc="lower center", frameon=False)
    fig.tight_layout(rect=(0, 0.10, 1, 1))
    output = Path("docs/figures/exp1_io.png")
    output.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output, dpi=300)
    plt.close(fig)
    print(f"Wrote {output}")


if __name__ == "__main__":
    main()
