# Presentation outline (10 minutes, then questions)

Speakers: **Minh** and **Hai**, each on their own part.
Main demo: **ossim Studio** (`web/`).

**The one thing to remember:** *A choice made in one part of the system
shows up as waiting somewhere else. ossim simulates this, so we can count it.*

| # | Slide | Speaker | Length | Ends at |
|---|---|---|---|---|
| 1 | Title | Minh | 0:40 | 0:40 |
| 2 | What ossim does | Minh | 0:40 | 1:20 |
| 3 | What we built and how we checked it | Minh | 0:40 | 2:00 |
| 4 | **Demo 1: who gets the CPU next?** | Minh | 1:00 | 3:00 |
| 5 | Experiment 1: more I/O | Minh | 1:05 | 4:05 |
| 6 | Experiment 2: too little memory | Hai | 1:20 | 5:25 |
| 7 | Our theme: getting out of a deadlock | Hai | 0:45 | 6:10 |
| 8 | **Demo 2: a deadlock, step by step** | Hai | 2:00 | 8:10 |
| 9 | Experiment 3: how often to check | Hai | 1:00 | 9:10 |
| 10 | What we learned | Both | 0:35 | 9:45 |

There is only one change of speaker before the last slide, after slide 5.

How to read each slide below: **On the slide** is what the audience sees.
**Say** is a draft. Change it to your own words and do not read it aloud.

---

## 1. Title (Minh)

**On the slide**
- ossim: an operating system simulator
- Nguyen Vu Nhat Minh, Do Chi Hai, Group 10

**Say**
> "ossim is a simulator of an operating system, written in C. It does not
> run real programs. We give it a text file that describes some processes:
> when each one arrives, how long it needs the CPU, and when it needs the
> disk or a resource. ossim then simulates how an operating system would
> handle them, and reports the results, such as how long each one waited.
>
> This lets us give the same processes to different methods and compare
> them fairly."

---

## 2. What ossim does (Minh)

**On the slide**: one picture

```
        waiting for the CPU  ──►  running on the CPU  ──►  finished
                 ▲                        │
                 │                        ▼
                 └──────────  waiting for something else
                              (disk, I/O, a page, a resource)
```

- **In:** a text file that describes the processes
- **Out:** who ran when, and how long each process waited
- Time is simulated in small steps called **ticks**. There is one CPU, so
  at most one process runs in each tick

**Say**
> "In the simulation, a process is either running, waiting for its turn,
> or waiting for something else, such as the disk. In every tick, ossim
> first wakes up whoever is done waiting. Then it chooses who runs. Then
> that process runs for one tick.
>
> All parts share the same clock. If a process needs a page that is not in
> memory, it has to wait for the disk, and another process can use the CPU."

---

## 3. What we built and how we checked it (Minh)

**On the slide**

| Part | What it decides | Choices |
|---|---|---|
| CPU | who runs next | FCFS, RR, SJF, SRTF, Priority, MLFQ |
| Memory | which page to remove | FIFO, LRU, Clock |
| Disk | which request to serve next | FCFS, SSTF, SCAN, C-LOOK |
| Deadlock | which process to stop | least work done, most resources held |

- Worked out by hand first, then compared with ossim
- 115 automatic checks, all pass
- Small line at the bottom: *Textbook: Silberschatz, Galvin, Gagne,
  Operating System Concepts, 10th ed. (disk examples from the 8th ed.)*

**Say**
> "Each part has one decision to make, and we built several ways to make
> it. The simplest ones were given to us: FCFS, RR and FIFO.
>
> To check our work, we solved small cases on paper first. For example,
> the textbook has a list of disk requests where the head moves 236
> cylinders with SSTF. Ours gives 236 too."

---

## 4. Demo 1: who gets the CPU next? (Minh)

**Screen:** Studio, **CPU Scheduling** page (tab 1, already open).
Workload `arrivals.txt`, Round Robin, quantum 4.

| Do | The audience sees | Say |
|---|---|---|
| Press the right arrow 4 times, to tick 4 | P1 has run for 4 ticks. Ready queue: P2, P3, P1 | "Each process gets 4 ticks. P1 has used its turn, so it goes to the back of the line." |
| Press **Play** for a few seconds | Bars fill in from left to right | "Solid means running. Dashed means ready, but waiting for its turn." |
| Click **Compare** | A table with all six choices | "Same six processes, six ways to choose." |

**Point at two rows in the table**

| | average waiting | average response |
|---|---|---|
| SRTF | **9.83** | 9.00 |
| MLFQ | 15.67 | **3.50** |

> "SRTF has the least waiting. MLFQ gives everyone a first turn the
> soonest. So the best choice depends on what you care about."

---

## 5. Experiment 1: more I/O (Minh)

**Slide title:** *With more I/O, FCFS starts jobs sooner but makes them wait longer in total*

**On the slide**
- Picture: `docs/figures/exp1_io.png`
- Two short meanings:
  - **Response:** how long until a job gets its first turn
  - **Waiting:** all the time spent in line for the CPU

| FCFS | no I/O | I/O after 80% of bursts |
|---|---|---|
| Response | 116 ticks | **21 ticks** |
| Waiting | 116 ticks | **163 ticks** |

**Say**
> "We made 30 random sets of 8 jobs and slowly added more I/O.
>
> With FCFS and no I/O, a job keeps the CPU until it is completely done.
> Everyone behind it waits. When jobs stop for I/O, the next job gets in
> earlier, so response drops a lot.
>
> But a job that comes back from I/O joins the end of the line again. It
> queues many times, so its total waiting goes up.
>
> MLFQ always gave the fastest first turn, because new jobs start in the
> top queue."

**Hand over:** "So far every job had enough memory. Hai will show what
happens when they do not."

---

## 6. Experiment 2: too little memory (Hai)

**Slide title:** *When memory runs short, FIFO slows down first*

**On the slide**
- Picture: `docs/figures/exp2_frames_util.png`
- 6 processes × 3 pages each = **18 frames needed**

| Frames | FIFO | Clock | LRU |
|---|---|---|---|
| 18 (enough) | 85% | 85% | 85% |
| 15 | **38%** | 71% | 81% |
| 9 (half) | 21% | 21% | 21% |

*(how much of the time the CPU does useful work)*

**Say**
> "Six processes each use three pages over and over. With 18 frames,
> everything fits.
>
> Take away three frames. FIFO drops to 38%, but LRU stays at 81%. FIFO
> removes the page that came in first, even if it is still being used. LRU
> removes the page nobody has used for the longest time.
>
> With only 9 frames, the choice no longer helps. A page is thrown out
> and needed again soon after, so processes mostly wait for the disk. The
> same work takes about four times longer. This is called thrashing."

**Only if there is time**
> "More memory is not always better. On one textbook example, FIFO has 9
> page faults with 3 frames but 10 with 4. LRU never does this."

---

## 7. Our theme: getting out of a deadlock (Hai)

**Slide title:** *Two processes, each holding what the other one needs*

**On the slide**

```
   A  has R1, wants R2
   B  has R2, wants R1        →  both wait forever
```

- **Find it:** every few ticks, look for processes that can never continue
- **Fix it:** stop one of them, so its resources become free
- **Which one?**
  - `min-work`: the one that has used the CPU least
  - `max-held`: the one holding the most resources

**Say**
> "A has the first resource and wants the second. B has the second and
> wants the first. Neither will ever let go.
>
> To find this, we ask: if every process that can continue finishes and
> gives back what it has, who is still stuck? Those are in a deadlock.
>
> Then we stop one process. We lose the work it already did, so we want to
> choose well. We tried two ways."

---

## 8. Demo 2: a deadlock, step by step (Hai)

**Screen:** Studio, **Deadlock Recovery** page (tab 2, already open).
Workload `deadlock.txt`, Detect every 5, Recovery Min-work, Quantum 2.
Studio writes **P1 for A** and **P2 for B**. Say this first.

| Do | The audience sees | Say |
|---|---|---|
| **Next event** twice | P1 takes R1, P2 takes R2 | "A solid arrow means the process has this resource." |
| **Next event** twice | Two dashed arrows, ticks 11 and 12 | "A dashed arrow means it is waiting. Follow the arrows: they make a circle. From tick 12, both are stuck." |
| **Next event** | *Deadlock detected*, tick 15, both turn red | "We check every 5 ticks, so we only notice at tick 15. That is 3 ticks late." |
| **Next event** | *Victim selection*: P1 used 5 ticks, P2 used 4 | "P2 has done less work, so min-work stops P2." |
| **Next event** | *P2 aborted, 4 CPU ticks lost* | "Those 4 ticks are the price we pay." |
| **Next event** until *Recheck* | R2 is given to P1 | "P1 gets R2 and can continue. We check again: no deadlock is left." |
| Click **Compare** | Three rows, see below | "Here are all the choices side by side." |

**The Compare table**

| | finished | work lost |
|---|---|---|
| Report only | **1 of 3** | 0 |
| Min-work | 2 of 3 | **4** |
| Max-held | 2 of 3 | 5 |

> "If we only report the deadlock, two of the three processes never
> finish. We stop that run at tick 60. If we stop one process, the other
> two finish. Min-work loses a bit less.
>
> Here max-held had a tie, one resource each, so it took the lower number,
> P1."

**If more than 30 seconds are left:** choose `philosophers.txt`, click
**Run simulation**, then **Detected**. Five processes form one big circle.

---

## 9. Experiment 3: how often to check (Hai)

**Slide title:** *Checking less often costs time, not lost work*

**On the slide**

| Check every | 1 tick | 10 ticks | 30 ticks |
|---|---|---|---|
| Noticed after (average) | 0 | 4.7 | 12.0 ticks |
| Work lost, min-work | 2.75 | 2.75 | 2.75 |
| Work lost, max-held | 6.68 | 6.68 | 6.68 |

*(average of 60 random workloads)*

**Say**
> "We expected that checking later would lose more work. It does not. A
> stuck process is not running, so the work it has done stays the same
> until we find it.
>
> What does change is how long it stays stuck. If other processes have
> work to do, the CPU stays busy and the delay hardly matters. If everyone
> is stuck, the whole delay is wasted.
>
> The choice of process matters more. Min-work lost less than half as much.
> In these tests, stopping one process was always enough, so freeing extra
> resources did not help."

---

## 10. What we learned (both)

**On the slide**
1. **CPU:** a fast first turn and little total waiting are different goals
2. **Memory:** a good choice of page helps only while memory is *almost* enough
3. **Deadlock:** check often to save time, choose well to save work

*What our simulator leaves out: checking for a deadlock takes no time in
ossim. On a real computer it would, so checking every tick is not free.*

**Say**
> Minh: point 1. Hai: points 2 and 3, then the limit.
> "Thank you. We are happy to take questions."

---

# Before the talk

1. In WSL, from the project folder: `sh web/start.sh`
2. Open two browser tabs and leave them ready:
   - Tab 1: http://127.0.0.1:8000/#cpu
   - Tab 2: http://127.0.0.1:8000/#deadlock
3. Zoom the browser until the text can be read from the back of the room.
4. Close other programs and turn off notifications.
5. Practise on the same laptop, with a timer, at least twice.

**If Studio does not work**, use the terminal. Have it open already:

```sh
./ossim workloads/arrivals.txt --sched rr --quantum 4 --no-paging --gantt
./ossim workloads/deadlock.txt --sched rr --quantum 2 --no-paging --deadlock-every 5 --max-ticks 60
./ossim workloads/deadlock.txt --sched rr --quantum 2 --no-paging --deadlock-every 5 --recover min-work
```

Also keep screenshots of both demos at the end of the slides.

**If we run late**, cut in this order: the memory example with 3 and 4
frames, **Play** in demo 1, the philosophers.

---

# Backup slides (only for questions)

- Clock with 3 frames (Studio, **Virtual Memory**, reference 5)
- MLFQ (Studio, **Overview**, *MLFQ demotions and boosts*)
- Disk: 640, 236, 236 and 322 cylinders (Studio, **Disk Scheduling**, **Compare**)
- The textbook deadlock (Studio, **Deadlock Detection**)

---

# Questions to practise

Either of us can be asked about anything, so practise the **other
person's** questions.

## Minh's part (Hai should practise these)

**SRTF always picks the shortest. Why is its waiting not the lowest in Experiment 1?**
It only looks at the current burst. Each job there has five bursts, so
finishing a short burst does not mean the job is finished.

**How does Clock choose a page?**
It goes around the frames in a circle. If a page was used recently, it
clears that mark and moves on. It removes the first page without a mark.

**Why can a page that was just loaded not be removed right away?**
The process waited for that page. If another process took the frame before
it was used, both could keep taking it from each other and never move on.

**Does Studio calculate the results?**
No. It runs the same `ossim` program and reads its output. The page draws
it and explains the steps.

**Does ossim run real programs?**
No. A process in ossim is only a list of steps, such as "use the CPU for 5
ticks, then wait 3 ticks for I/O". Nothing is really loaded into memory or
read from a disk. ossim keeps track of what would happen, and when.

## Hai's part (Minh should practise these)

**How does MLFQ work?**
There are three queues. New processes start in the top one. A process that
uses its whole turn moves down, where turns are longer but come later.
Every 20 ticks, all of them go back to the top, so nobody is forgotten.

**Why did you change the textbook's way of finding deadlocks?**
In ossim, waiting for a resource is a strict line. Say one unit is free,
but the first in line needs two. The second needs only one, but still
cannot pass. The textbook assumes it could, so it can miss a deadlock.
*(Minh found and fixed this.)*

**Why can LRU not get worse with more frames?**
With 4 frames, LRU always keeps the same pages it would keep with 3, plus
one more. So it cannot miss a page that 3 frames would have had.

**Is max-held ever better?**
Possibly, if there are several deadlocks at once and freeing more
resources means stopping fewer processes. We did not test that.

**Why not check for deadlocks every tick?**
In ossim it costs nothing, so it would be fine. A real system would spend
CPU time on every check.

**What is the difference between SCAN and C-LOOK?**
SCAN moves one way to the end of the disk, then serves requests on the way
back. C-LOOK goes only as far as the last request, then jumps back and
goes the same way again.

## For both

**How did you use AI?**
Say honestly what it helped with. Then be ready to open a function you
submitted and explain it line by line. Good ones to prepare:
`mlfq_boost`, `find_deadlock`, `choose_victim` and `scan_pick` (Hai), and
the SRTF and Clock functions (Minh).

**What would you do next?**
Make each deadlock check cost some CPU time, and test several deadlocks at
once.

---

# Words we use

If a word is not in this list, explain it or leave it out.

| Word | What we mean |
|---|---|
| tick | one small step of simulated time |
| process | a program in the simulation, described in the text file by the steps it takes |
| workload | the text file that describes the processes |
| burst | the CPU time a process needs before it stops for something else |
| quantum | how long a process may run before the next one gets a turn |
| page / frame | a piece of a program / a place in memory for one piece |
| page fault | the piece we need is not in memory, so we fetch it from disk |
| response | time until the first turn |
| waiting | total time in line for the CPU |
| deadlock | processes waiting for each other forever |
| work lost | CPU time already used by the process we stop |
