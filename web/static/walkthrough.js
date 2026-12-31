// Guided playback points refer to the same ordered trace as tick replay.
// A limit is the first event the user has not yet seen.
export function memorySteps(model) {
  return [{ t: 0, initial: true }, ...model.access.map((ref, i) => ({ t: ref.t, ref: i }))]
}

export function diskSteps(model, end) {
  const points = [{ t: 0 }]
  for (const [i, r] of model.disk.entries()) {
    const before = points.at(-1)
    if (before.t === r.t) before.limit = r.startEvent
    points.push({ t: Math.min(end, r.done), request: i })
  }
  return points
}

export function recoverySteps(run, model) {
  const events = [{ t: 0, initial: true, title: 'Initial resources' }]
  const decisions = new Map(model.steps.filter((s) => !s.after).map((s) => [s.state.event, s]))
  const ends = new Map(model.steps.filter((s) => s.after).map((s) => [s.state.event, s]))
  let pending
  for (const [i, [t, msg]] of run.events.entries()) {
    const detection = decisions.get(i + 1)
    const after = ends.get(i + 1)
    const op = msg.match(/^P(\d+) (acquire|release)\((.+),(\d+)\) (.*)$/)
    const grant = msg.match(/^P(\d+) granted (\d+) of '(.+)'$/)
    if (detection) {
      const d = detection.decision
      events.push({ t, event: i, step: detection, phase: 'detect', title: 'Deadlock detected' })
      if (d.victim)
        events.push({ t, event: i + 1, step: detection, phase: 'select', title: 'Victim selection' })
    } else if (msg.startsWith('RECOVER')) {
      pending = events.at(-1).step.decision
    } else if (pending && msg.startsWith('P' + pending.victim + ' (') && msg.endsWith('-> TERMINATED')) {
      events.push({
        t,
        event: i - 1,
        limit: i + 1,
        title: `P${pending.victim} aborted · ${pending.lost} CPU ticks lost`,
      })
      pending = null
    } else if (/^P\d+ \(.*\) TERMINATED -> NEW$/.test(msg)) {
      events.push({
        t,
        event: i,
        limit: i + 1,
        title: `${msg.split(' ')[0]} will start again at t=${t + 1}`,
      })
    } else if (op) {
      const [, pid, kind, key, units, result] = op
      const verb =
        kind === 'release' ? 'releases' : result.startsWith('blocks') ? 'waits for' : 'acquires'
      events.push({ t, event: i, limit: i + 1, title: `P${pid} ${verb} ${units} × ${key}` })
    } else if (grant) {
      events.push({
        t,
        event: i,
        limit: i + 1,
        title: `P${grant[1]} receives ${grant[2]} × ${grant[3]}`,
      })
    }
    if (after) events.push({ t, step: after, phase: 'recheck', title: 'Recheck' })
  }
  // Include the wakeup or termination that follows a resource operation.
  for (let i = 1; i < events.length; i++) {
    const e = events[i],
      next = events[i + 1]
    if (e.limit != null) {
      while (
        run.events[e.limit]?.[0] === e.t &&
        /^P\d+ \(.*\) .*-> (READY|TERMINATED)$/.test(run.events[e.limit][1])
      )
        e.limit++
      if (!next || next.t !== e.t) delete e.limit
    }
  }
  for (const { decision, after } of model.steps) {
    if (after) continue
    const formed = events.findLast((e) => e.t === decision.formed && e.title.includes('waits for'))
    if (formed) formed.formed = true
  }
  if (events.length > 1) events.push({ t: +run.summary.ticks, title: 'Run ended' })
  return events
}

// Explain src/sync.c's FIFO detector on a copy of its resource queues.
// The real detector and recovery events still come exclusively from ossim.
export function detect(resources, ids) {
  const names = [...resources.keys()]
  const rs = [...resources.values()]
  const queues = rs.map((r) => [...r.wait])
  const work = rs.map((r) => r.available)
  const holds = (id) => rs.some((r) => r.held[id])
  const finished = new Set(ids.filter((id) => !holds(id) && !queues.some((q) => q.includes(id))))
  const steps = []
  function record(title, note, pid, stuck) {
    steps.push({ title, note, pid, work: [...work], finished: new Set(finished), stuck })
  }
  function finish(pid) {
    rs.forEach((r, i) => (work[i] += r.held[pid] || 0))
    finished.add(pid)
    record(
      `P${pid} can finish`,
      'Return its allocation to Work. Any temporary grant is also returned.',
      pid,
    )
  }
  record(
    'Initialize Work and Finish',
    'Copy the available units. Processes with no allocation or resource request can already finish.',
  )
  for (const pid of ids) {
    if (holds(pid) && !queues.some((q) => q.includes(pid))) {
      record(
        `Check P${pid}`,
        'No outstanding resource request. This process can return its allocation.',
        pid,
      )
      finish(pid)
    }
  }
  let changed
  do {
    changed = false
    queues.forEach((q, i) => {
      while (q.length) {
        const pid = q[0],
          need = rs[i].need[pid],
          fits = need <= work[i]
        record(
          `Check P${pid} · ${names[i]}`,
          `Request ${need} ${fits ? '≤' : '>'} Work ${work[i]}. ${fits ? 'The FIFO head can proceed.' : 'Later requests must wait behind this process.'}`,
          pid,
        )
        if (!fits) break
        q.shift()
        finish(pid)
        changed = true
      }
    })
  } while (changed)
  const stuck = new Set()
  for (const q of queues) {
    const last = q.findLastIndex(holds)
    for (const id of q.slice(0, last + 1)) stuck.add(id)
  }
  const blocked = [...stuck].sort((a, b) => a - b)
  record(
    blocked.length ? 'Deadlock found' : 'No deadlock',
    blocked.length
      ? 'Stuck holders and FIFO predecessors: ' +
          blocked.map((id) => 'P' + id).join(', ') +
          '. Trailing waiters without allocations are excluded.'
      : 'All holders can finish and return their allocations.',
    undefined,
    blocked,
  )
  return steps
}

export function detectionSteps(model, target) {
  const s = model.seek(target.t, target.step ?? target)
  const checks = detect(
    s.resources,
    Object.values(s.processes).map((p) => p.pid),
  )
  return [{ t: 0, initial: true }, ...checks.map((check) => ({ ...target, check }))]
}
