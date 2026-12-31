import assert from 'node:assert/strict'
import test from 'node:test'
import { replay } from '../static/replay.js'
import { detect, memorySteps, diskSteps, recoverySteps, detectionSteps } from '../static/walkthrough.js'

test('page-in, retry, hit and release retain two reference columns', () => {
  const model = replay({
    source: 'process A arrive=0 pages=2\n cpu 2 refs=1,1\nend',
    config: { paging: true, frames: 1 },
    summary: { ticks: 5 },
    spans: [
      [0, 1, 'K'],
      [1, 3, 'idle'],
      [3, 5, 'P1'],
    ],
    events: [
      [0, 'P1 page 1 FAULT: free frame 0'],
      [0, 'DISK submit page-in P1 cyl 48 (queue 1)'],
      [1, 'DISK start page-in P1 cyl 48 (move 48, done at t=3)'],
      [3, 'P1 page 1 installed in frame 0'],
      [4, 'P1 finished cpu burst'],
      [4, 'P1 (A) RUNNING -> TERMINATED'],
    ],
  })
  const points = memorySteps(model)
  assert.deepEqual(
    points.map((p) => p.t),
    [0, 0, 4],
  )
  assert.equal(model.seek(0, points[0]).access.length, 0)
  assert.equal(model.seek(0, points[1]).access.length, 1)
  assert.deepEqual(
    model.access.map((r) => [r.t, r.frame, r.fault]),
    [
      [0, 0, true],
      [4, 0, false],
    ],
  )
  const fault = model.access[0]
  assert.deepEqual(
    [fault.request.submitted, fault.request.t, fault.installed, fault.retry],
    [0, 1, 3, 3],
  )
  assert.deepEqual(
    model.frameChanges.map(([i, f, r]) => [i, f, r?.page]),
    [
      [0, 0, 1],
      [2, 0, undefined],
    ],
  )
  assert.equal(model.seek(0).frames[0].loading, true)
  assert.equal(model.seek(3).access.length, 1)
  assert.equal(model.seek(4).frames[0], null)
  assert.deepEqual(model.seek(5).access, model.access)
})

test('disk steps expose arrivals but stop before dispatching the next request', () => {
  const m = replay({
    source: '',
    config: { frames: 1 },
    summary: { ticks: 6 },
    spans: [],
    events: [
      [0, 'DISK submit file-io P1 cyl 20 (queue 1)'],
      [0, 'DISK start file-io P1 cyl 20 (move 20, done at t=3)'],
      [1, 'DISK submit file-io P2 cyl 40 (queue 1)'],
      [3, 'DISK start file-io P2 cyl 40 (move 20, done at t=6)'],
    ],
  })
  const points = diskSteps(m, 6)
  for (const i of [0, 1, 2, 1, 0, 2]) {
    const s = m.seek(points[i].t, points[i])
    assert.equal(s.disk.length, i)
    assert.deepEqual(
      s.pending.map((r) => r.pid),
      i < 2 ? [i + 1] : [],
    )
  }
})

test('the detector respects FIFO predecessors and excludes trailing bystanders', () => {
  const r = new Map([
    ['A', { available: 0, held: { 2: 1 }, need: { 1: 1, 2: 1, 3: 1 }, wait: [1, 2, 3] }],
  ])
  const report = detect(r, [1, 2, 3])
  assert.deepEqual(report.at(-1).stuck, [1, 2])
  assert.deepEqual(r.get('A').wait, [1, 2, 3])
  r.get('A').available = 1
  const safe = detect(r, [1, 2, 3]).at(-1)
  assert.deepEqual(safe.stuck, [])
  assert.deepEqual(safe.work, [2])
})

test('recovery separates selection, abort, release and grant even at one tick', () => {
  const run = {
    source: 'resource A 1\nresource B 1\nprocess One\nend\nprocess Two\nend',
    config: { frames: 1 },
    summary: { ticks: 3 },
    spans: [],
    events: [
      [0, 'P1 acquire(A,1) -> available 0'],
      [0, 'P2 acquire(B,1) -> available 0'],
      [1, 'P1 acquire(B,1) blocks (available 0)'],
      [1, 'P2 acquire(A,1) blocks (available 0)'],
      [2, 'DEADLOCK t=2 pids: 1 2'],
      [2, 'RECOVER t=2 kill P1 (One) policy=min-work cpu=0'],
      [2, 'P1 (One) aborted'],
      [2, 'P1 (One) WAITING -> TERMINATED'],
      [2, 'P1 release(A,1) -> available 1'],
      [2, "P2 granted 1 of 'A'"],
      [2, 'P2 (Two) WAITING -> READY'],
    ],
  }
  const m = replay(run, false, true)
  const points = recoverySteps(run, m).filter((e) => e.t === 2)
  assert.deepEqual(
    points.map((p) => p.phase ?? 'operation'),
    ['detect', 'select', 'operation', 'operation', 'operation', 'recheck'],
  )
  assert.deepEqual(detectionSteps(m, points[0]).at(-1).check.stuck, [1, 2])
  const state = (i) => m.seek(2, points[i].step ?? points[i])
  assert.equal(state(2).processes[1].state, 'ABORTED')
  assert.equal(state(3).resources.get('A').available, 1)
  assert.equal(state(4).resources.get('A').held[2], 1)
  assert.deepEqual(detectionSteps(m, points[5]).at(-1).check.stuck, [])
  assert.equal(state(3).resources.get('A').available, 1)
  assert.equal(state(1).resources.get('A').held[1], 1)
})

test('waiting for a frame does not create a reference or disk request', () => {
  const m = replay({
    source: 'process B arrive=0\n cpu 1\nend',
    config: { paging: true, frames: 1 },
    summary: { ticks: 4 },
    spans: [],
    events: [
      [0, 'P1 page 0 FAULT: no frame available, P1 waits'],
      [3, 'P1 can try its page fault again'],
    ],
  })
  assert.deepEqual(
    m.seek(0).waiters.map((w) => w.pid),
    [1],
  )
  assert.equal(m.seek(3).waiters.length, 0)
  assert.equal(m.seek(3).frameWaits[0].ready, 3)
  assert.equal(m.access.length, 0)
  assert.equal(m.disk.length, 0)
})

test('boost resets MLFQ before dispatch and rewinding restores the earlier level', () => {
  const m = replay(
    {
      source: 'process A arrive=0\n cpu 30\nend',
      config: { frames: 1, sched: 'mlfq' },
      summary: { ticks: 21 },
      spans: [[0, 21, 'P1']],
      events: [
        [1, 'MLFQ P1 used its quantum, now level 1'],
        [20, 'MLFQ boost: every process back to level 0'],
      ],
    },
    true,
  )
  assert.equal(m.seek(1).levels.length, 0)
  assert.equal(m.seek(2).levels[0].t, 2)
  assert.equal(m.seek(20).processes[1].level, 0)
  assert.equal(m.seek(19).processes[1].level, 1)
})

test('mutex handoff and a direct semaphore wake preserve ownership and item count', () => {
  const m = replay(
    {
      source: 'semaphore mutex 1\nsemaphore full 0',
      config: { frames: 1 },
      summary: { ticks: 4 },
      spans: [],
      events: [
        [0, 'P1 wait(mutex) -> 0'],
        [1, 'P2 wait(mutex) blocks'],
        [1, 'P3 wait(full) blocks'],
        [2, 'P1 signal(mutex) wakes P2'],
        [2, 'P1 signal(full) wakes P3'],
        [3, 'P2 signal(mutex) -> 1'],
      ],
    },
    true,
  )
  assert.equal(m.seek(1).sem.get('mutex').owner, 1)
  const sem = m.seek(2).sem
  assert.equal(sem.get('mutex').owner, 2)
  assert.equal(sem.get('full').signals, 1)
  assert.equal(sem.get('full').value, 0)
  assert.equal(m.seek(3).sem.get('mutex').owner, null)
})

test('two CPUs keep their own work, and a rerun starts from the first operation', () => {
  const m = replay({
    source: 'process One arrive=0\n cpu 2\nend\nprocess Two arrive=0\n cpu 1\n cpu 2\nend',
    config: { frames: 1, cpus: 2, sched: 'rr', quantum: 4 },
    summary: { ticks: 5 },
    spans: [
      [0, 2, 'P1', '', 0],
      [2, 5, 'idle', '', 0],
      [0, 1, 'P2', '', 1],
      [1, 2, 'K', '', 1],
      [2, 5, 'P2', '', 1],
    ],
    events: [
      [0, 'P1 (One) READY -> RUNNING'],
      [0, 'CPU 0 takes P1'],
      [0, 'P2 (Two) READY -> RUNNING'],
      [0, 'CPU 1 takes P2'],
      [0, 'P2 finished cpu burst'],
      [1, 'P1 finished cpu burst'],
      [1, 'P1 (One) RUNNING -> TERMINATED'],
      [1, 'P2 (Two) aborted'],
      [1, 'P2 (Two) WAITING -> TERMINATED'],
      [1, 'P2 (Two) TERMINATED -> NEW'],
      [2, 'P2 (Two) NEW -> READY'],
    ],
  })
  assert.deepEqual(m.cpusAt(0), [1, 2])
  assert.deepEqual(m.cpusAt(1), [1, 'K'])
  assert.deepEqual(m.cpusAt(3), ['idle', 2])
  assert.deepEqual([m.seek(0).processes[1].cpu, m.seek(0).processes[2].cpu], [1, 1])
  const two = m.seek(1).processes[2]
  assert.deepEqual([two.state, two.cpu, two.burst, two.reruns, two.aborted], ['NEW', 0, 0, 1, false])
  assert.equal(m.seek(5).processes[2].cpu, 3)
  assert.equal(m.seek(0).processes[2].burst, 1)
})
