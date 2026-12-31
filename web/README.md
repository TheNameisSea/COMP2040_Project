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

New runs open paused at tick 0. Virtual Memory, Disk Scheduling, Deadlock Detection and Deadlock Recovery start in **Step-by-step**. Use Previous, Next, Auto or Show all. The slider counts references, requests, algorithm steps or events. The timestamp beside it always uses simulator ticks. **Tick replay** switches to the original timeline. Step-by-step resumes at the most recent relevant step. Turning on reduced motion in the browser skips the hand and head animations.

CPU Scheduling and Synchronization keep their tick player. They show the queue after arrivals and preemption, just before dispatch. At tick 4, for example, the CPU panel shows who ran from 3 to 4 and the queue includes arrivals at 4. Diamonds mark known arrival times. Dashed bars show time ready, solid bars show CPU service, and stripes indicate blocking. The full run metrics expand at the end. The PNG download exports the entire CPU schedule.

- **CPU Scheduling** opens the arrivals workload in Round Robin with quantum 4. Click the chart or drag the slider. Space toggles playback, and the left and right arrow keys step through ticks. Try Compare for all six schedulers. The Processes panel switches between live state and final per-process metrics.
- Select **MLFQ demotions and boosts** in Overview. The level bands show where a process spent time, including time waiting, and the buttons jump to quantum expirations and boosts. A full quantum changes the level at the next tick boundary. The boost at tick 20 applies before dispatch.
- **Synchronization** opens the producer and consumer. Jump to a wait or signal to see the blocked queue and semaphore values. The slot display infers FIFO items from the example's `signal(full)` and `signal(empty)` operations. A direct handoff can wake a consumer while the semaphore value stays at zero. The mutex label follows successful waits and handoffs.
- **Virtual Memory** opens the three-frame Clock hand check. Next reference fills one column. At reference 5, watch the hand clear three bits before returning to frame 0. FIFO and LRU show eligible frames in eviction order. Green marks the hit and red marks only the page brought in on a fault. Show all reveals the last reference. The live strip below the table shows actual frame state at the selected tick, so the incoming page can still be loading. Expand **Inspect page fault** and select a stage to see its exact tick.
- Click a page header and follow the fault through kernel handling, disk service, installation and retry. For multiple processes, `P2·3` means process 2, page 3. Try **Two processes sharing one frame** in Overview to see waits for an evictable frame. A wait alone adds no reference. Large tables use selectors for groups of 40 references and 64 frames.
- **Disk Scheduling** starts at cylinder 53. Next request follows the head through one service, including a SCAN reversal or C-LOOK wrap. The textbook comparison uses SCAN down and C-LOOK up. Try **Requests arriving during a seek** from Overview to see the arrivals at ticks 1 and 4. The head animation is illustrative. Tick replay interpolates the path from reported service times and seek costs, with future movement dashed.
- **Request selection** shows pending waits and the latest 100 dispatches. Click a selection to revisit that request. The explanation uses the chosen policy and movement reported by the simulator.
- **Deadlock Detection** opens the textbook workload. Choose a snapshot and step through the FIFO checks, Work vector and Finish flags. Compare ticks 15 and 16, then the detection and post-recovery snapshots at tick 20. In tick replay, select any tick and switch back to Step-by-step to analyze it. Gray nodes have hypothetically finished or were already aborted. The matrices preserve the original snapshot.
- **Deadlock Recovery** opens the two-resource example. Select **Detected** and press Next event to compare candidates. Advance through abort, release, grant and recheck without advancing the clock. Use **Inspect detection** and **Open recovery** to move between the two views of the same trace. Solid arrows point to holders and dashed arrows show requests. Compare shows both policies side by side and includes a report-only run, which can reach the tick limit. Formation time comes from the last resource block in the reported set.
- To reproduce the textbook check, select `recover_textbook.txt` and use a five-tick interval. The sample selects FCFS with paging off. At tick 20 Min-work aborts PID 5 (name P4) and loses two ticks. Max-held aborts PID 3 (name P2), releases six units and loses five ticks.
- **Several CPUs and reruns.** CPU Scheduling and Deadlock Recovery have a CPUs field (1 to 16). With two or more, the timeline adds one lane per CPU and the panels show what each CPU runs. **Rerun victims** starts a killed process again at the next tick. **Cost per check**, in Options, makes each deadlock check use that many ticks of CPU 0. The Overview example **Two CPUs and a victim that runs again** forms a deadlock at tick 6, finds it at 10 and finishes all three processes at 18.
- **Options** exposes the simulator settings. Switch view there to inspect the same trace at the same tick. The sidebar opens each module's own demo or most recent settings. Overview reopens the demo defaults.
- **Workload Studio** accepts sample files, local text files, pasted text and seeded generator output. Run workload uses the selected module's demo settings. Download a copy to retain edits. Custom runs use a temporary file and never overwrite the workload library.
- **Experiment Lab** calls `tools/run_exp.py` for one workload or seed at a time. Stop discards the current batch and prevents the next one. The charts show per-policy means. Export the individual rows to CSV or save the chart as PNG. Load existing E1, E2 and E3 CSVs under `results/` with **Load project CSV**.
- The additional **Quantum sensitivity** sweep compares RR and MLFQ with LRU and 12 frames at seven base quanta. **Random and local requests** compares file traffic under four disk policies with paging enabled. Both default to five seeds. Select a metric to redraw the chart without rerunning the sweep.
- **Validation** runs `make test` and lists the hand checks in `docs/checks/`.
- **Terminal** or T displays the most recent command and output. Custom paths in the log expire after execution. **Present** hides the sidebar and requests fullscreen. Escape leaves presentation mode.

## Boundaries and data

The browser sends typed options to Django. The adapters in `studio/engine.py` and `studio/experiments.py` use fixed programs and argument lists. The simulator's summary, per-process CSV, trace and Gantt spans provide the results. The browser reconstructs queues, frame metadata and resource state for replay. Work is a derived estimate of available units after feasible FIFO completions. The simulator supplies the actual deadlock reports and recovery choices.

Interactive runs default to 5,000 ticks, with a 20,000 tick ceiling and a 256 KB custom workload limit. Workload history stores the last 50 explicitly launched simulations in `web/studio.sqlite3`, including their input text. Replay reruns the saved input using the current executable. Automatic previews and experiment batches stay out of history. Keep this development app on localhost and use trusted workloads.

The three CPU sweeps follow `tools/exp3_cpus.sh` for min-work. They default to 60 seeds. The project CSV for repeated deadlocks has 200.

E1 uses the scheduling sweep in `tools/exp1.sh`. E2 covers the three sweeps in `tools/exp2.sh`. The first six E3 presets follow `tools/exp3.sh`. Three fixed cases, 60 shifted copies of the philosophers, and 60 seeds each for the cyclic and ordered resource workloads produce 2,928 rows. The ordered control changes only the acquisition pattern.

## Verify

After building the simulator, run the integration checks from the repository root. Use `python3` instead of `web/.venv/bin/python` for the `.deps` installation.

```sh
make test
web/.venv/bin/python web/manage.py test studio
```

The Django tests use a separate, in-memory database. To run the optional replay tests with Node 22.18 or newer, use `node --test web/tests/replay.test.mjs`. The browser requires no Node.js process, CDN or network connection after installation. The bundled libraries under `static/vendor/` are Apache ECharts 5.6.0, Lucide 0.468.0 and Inter Latin variable from Fontsource 5.2.5. Their license and notice files are included.
