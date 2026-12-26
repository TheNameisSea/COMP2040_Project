# ossim Studio

Local Django dashboard for the COMP2040 simulator. The command-line project still builds, runs, and tests independently. This directory contains the entire optional UI, including fonts, icons, and charts.

## Start from the project root

Use Linux or Ubuntu under WSL, with Python 3.10+, SQLite support, make and a C compiler. On a fresh checkout install the Python dependency once.

```sh
python3 -m venv web/.venv
web/.venv/bin/python -m pip install -r web/requirements.txt
sh web/start.sh
```

Open [ossim Studio](http://127.0.0.1:8000/). Stop the server with Ctrl+C. Pass a different port as the first argument to the script if needed. The launcher runs `make`, applies the SQLite migration and starts the loopback-only Django development server. Restart after editing Python files or adding sample workloads.

For this Windows workspace, the pure Python dependencies can also be installed from PowerShell. This works with an Ubuntu installation that has Python but lacks pip or venv. Use one installation method. The optional local `.deps` directory takes precedence.

```powershell
python -m pip install --target web/.deps --no-compile -r web/requirements.txt
wsl.exe -d Ubuntu --exec sh web/start.sh
```

## Present a demo

New runs open paused at tick 0. Press Play or step forward to advance. CPU Scheduling and Synchronization show the queue after arrivals and preemption, just before dispatch. At tick 4, for example, the CPU panel shows who ran from 3 to 4 and the queue includes arrivals at 4. Diamonds mark known arrival times. Dashed bars show time ready, solid bars show CPU service, and stripes indicate blocking. The full run metrics expand at the end. The PNG download exports the entire CPU schedule.

- **CPU Scheduling** opens the arrivals workload in Round Robin with quantum 4. Click the chart or drag the slider. Space toggles playback, and the left and right arrow keys step through ticks. Try Compare for all six schedulers. The Processes panel switches between live state and final per-process metrics.
- **Synchronization** opens the producer and consumer. Jump to a wait or signal to see the blocked queue and semaphore values.
- **Virtual Memory** opens the three-frame Clock hand check. Jump between references and inspect loading, reserved, and resident frames. Compare FIFO, LRU and Clock. An access that faults and retries has one entry at its fault tick.
- **Disk Scheduling** starts at cylinder 53. The textbook comparison uses SCAN down and C-LOOK up. The solid path shows elapsed service, and the dashed line shows the remaining path. The moving head position is interpolated from the reported service times, movement and configured seek cost.
- **Deadlocks** opens the two-resource example at tick 0. Select a detection event to jump to it. Solid arrows point from resources to holders. Dashed arrows show requests. The graph shows the pre-recovery snapshot on a detection tick, while the process table shows state after the tick. Step forward to see resources released. Compare both victim policies with recovery off. Dashes indicate metrics the C report omits. With recovery off the simulator can hit the tick limit.
- **Options** exposes the simulator settings. Switch view there to inspect the same trace at the same tick. The sidebar opens each module's own demo or most recent settings. Overview reopens the demo defaults.
- **Workload Studio** accepts sample files, local text files, pasted text and seeded generator output. Run workload uses the selected module's demo settings. Download a copy to retain edits. Custom runs use a temporary file and never overwrite the workload library.
- **Experiment Lab** calls `tools/run_exp.py` for one seed at a time. Stop discards the current batch and prevents the next one. The charts show per-policy means. Export the individual rows to CSV or save the chart as PNG. Existing E1 and E2 CSVs under `results/` can also be loaded.
- **Validation** runs `make test` and lists the hand checks in `docs/checks/`.
- **Terminal** or T displays the most recent command and output. Custom paths in the log expire after execution. **Present** hides the sidebar and requests fullscreen. Escape leaves presentation mode.

## Boundaries and data

The browser sends typed options to Django. The adapters in `studio/engine.py` and `studio/experiments.py` use fixed programs and argument lists. The simulator's summary, per-process CSV, trace and Gantt spans provide the results. The browser reconstructs queues, frame metadata and resource state for replay. Work is a derived estimate of available units after feasible FIFO completions. The simulator supplies the actual deadlock reports and recovery choices.

Interactive runs default to 5,000 ticks, with a 20,000 tick ceiling and a 256 KB custom workload limit. Workload history stores the last 50 explicitly launched simulations in `web/studio.sqlite3`, including their input text. Replay reruns the saved input using the current executable. Automatic previews and experiment batches stay out of history. Keep this development app on localhost and use trusted workloads.

E1 uses the scheduling sweep in `tools/exp1.sh`. E2 covers the three sweeps in `tools/exp2.sh`. The E3 presets are exploratory. They use six processes, four shared resources, two CPU bursts, RR with quantum 2, paging off, and detection intervals 1, 2, 5, 10, 20 and 50. The ordered control changes only the acquisition pattern. These presets require the generator's shared-resource options.

## Verify

After building the simulator, run the integration checks from the repository root. Use `python3` instead of `web/.venv/bin/python` for the `.deps` installation.

```sh
make test
web/.venv/bin/python web/manage.py test studio
```

The Django tests use a separate, in-memory database. The browser requires no Node.js process, CDN or network connection after installation. The bundled libraries under `static/vendor/` are Apache ECharts 5.6.0, Lucide 0.468.0 and Inter Latin variable from Fontsource 5.2.5. Their license and notice files are included.
