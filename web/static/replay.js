// Reconstruct views from the kernel's ordered events and half-open CPU spans.
// The browser never chooses a dispatch, victim, recovery or disk request.
function initial(run) {
  const processes = {},
    sem = new Map(),
    resources = new Map()
  let p,
    pid = 0
  for (const line of run.source.split('\n')) {
    const [op, name, ...args] = line.split('#')[0].trim().split(/\s+/)
    const option = (key) => args.find((a) => a.startsWith(key + '='))?.split('=')[1]
    if (op === 'process') {
      p = processes[++pid] = {
        pid,
        state: 'NEW',
        level: 0,
        used: 0,
        burst: 0,
        pos: 0,
        cpu: 0,
        priority: Number(option('prio') ?? 5),
        pages: Number(option('pages') ?? 4),
        bursts: [],
      }
    } else if (op === 'cpu') {
      p.bursts.push({ length: +name, refs: option('refs')?.split(',').map(Number) })
    } else if (op === 'semaphore') sem.set(name, { initial: +args[0], value: +args[0], wait: [] })
    else if (op === 'resource')
      resources.set(name, { available: +args[0], held: {}, need: {}, wait: [] })
  }
  return {
    processes,
    sem,
    resources,
    ready: [],
    frames: Array(run.config.frames).fill(null),
    hand: 0,
    tick: -1,
    event: 0,
    dead: [],
    access: [],
    frameChanges: [],
    frameWaits: [],
    waiters: [],
    levels: [],
    pending: [],
    disk: [],
  }
}

function transition(s, msg, t, cfg) {
  let m
  const proc = (id) => s.processes[id]
  if ((m = msg.match(/^P(\d+) \(.*\) \w+ -> (\w+)$/))) {
    const p = proc(m[1])
    p.state = m[2]
    // A killed victim that reruns goes back to its first operation.
    if (p.state === 'NEW') {
      if (cfg.sched === 'mlfq') s.levels.push({ t: t + 1, pid: p.pid, from: p.level, to: 0, rerun: true })
      Object.assign(p, { aborted: false, level: 0, used: 0, burst: 0, pos: 0, cpu: 0 })
      p.reruns = (p.reruns || 0) + 1
    }
    if (p.state === 'READY') s.ready.push(p)
    else s.ready = s.ready.filter((q) => q !== p)
    if (p.state === 'RUNNING') p.used = 0
    if (p.state === 'TERMINATED') {
      if (p.aborted) p.state = 'ABORTED'
      s.frames.forEach((f, i) => {
        if (f?.pid === p.pid) {
          s.frameChanges.push([s.access.length, i, null])
          s.frames[i] = null
        }
      })
      for (const r of s.resources.values()) {
        delete r.need[p.pid]
        r.wait = r.wait.filter((id) => id !== p.pid)
      }
      s.dead = s.dead.filter((id) => id !== p.pid)
    }
  } else if ((m = msg.match(/^CPU (\d+) takes P(\d+)$/))) {
    proc(m[2]).on = +m[1]
  } else if ((m = msg.match(/^P(\d+) \(.*\) aborted/))) {
    proc(m[1]).aborted = true
  } else if ((m = msg.match(/^MLFQ P(\d+) .*level (\d+)/))) {
    s.levels.push({ t: t + 1, pid: +m[1], from: proc(m[1]).level, to: +m[2] })
    proc(m[1]).level = +m[2]
    proc(m[1]).used = 0
  } else if (msg.startsWith('MLFQ boost')) {
    s.levels.push({ t, boost: true })
    s.ready.sort((a, b) => a.level - b.level)
    for (const p of Object.values(s.processes)) if (p.state !== 'TERMINATED') p.level = p.used = 0
  } else if ((m = msg.match(/^P(\d+) (wait|signal)\((.+)\) (.*)$/))) {
    const sem = s.sem.get(m[3])
    if (!sem) return
    if (m[4] === 'blocks') sem.wait.push(+m[1])
    else {
      const wake = m[4].startsWith('wakes') ? sem.wait.shift() : null
      if (!wake) sem.value = +m[4].slice(3)
      if (m[3] === 'mutex') sem.owner = m[2] === 'wait' ? +m[1] : wake
      if (m[2] === 'signal') sem.signals = (sem.signals || 0) + 1
    }
  } else if ((m = msg.match(/^P(\d+) (acquire|release)\((.+),(\d+)\) (.*)$/))) {
    const r = s.resources.get(m[3]),
      id = m[1]
    if (!r) return
    if (m[5].startsWith('blocks')) {
      proc(id).blockedAt = t
      r.need[id] = +m[4]
      r.wait.push(+id)
    } else {
      r.available = +m[5].split(' ').at(-1)
      r.held[id] = (r.held[id] || 0) + (m[2] === 'acquire' ? +m[4] : -m[4])
    }
  } else if ((m = msg.match(/^P(\d+) granted (\d+) of '(.+)'/))) {
    const r = s.resources.get(m[3])
    if (!r) return
    delete r.need[m[1]]
    r.wait = r.wait.filter((id) => id !== +m[1])
    r.held[m[1]] = (r.held[m[1]] || 0) + +m[2]
    r.available -= +m[2]
  } else if (msg.startsWith('DEADLOCK')) {
    s.dead = msg.split('pids:')[1].trim().split(/\s+/).map(Number)
  } else if (msg.startsWith('RECOVER')) {
    s.dead = []
  } else if ((m = msg.match(/^P(\d+) page (\d+) FAULT: no frame available/))) {
    const wait = { pid: +m[1], page: +m[2], t }
    s.waiters.push(wait)
    s.frameWaits.push(wait)
  } else if ((m = msg.match(/^P(\d+) can try its page fault again/))) {
    const index = s.waiters.findIndex((w) => w.pid === +m[1])
    if (index >= 0) s.waiters.splice(index, 1)[0].ready = t
  } else if ((m = msg.match(/^P(\d+) page (\d+) FAULT: (.*)frame (\d+)$/))) {
    const pid = +m[1],
      page = +m[2],
      frame = +m[4]
    const scan = []
    if (cfg.replace === 'clock' && m[3].startsWith('evict')) {
      // Replay second-chance bit clearing up to the reported eviction.
      for (let i = 0; i < 2 * s.frames.length; i++) {
        const index = s.hand,
          f = s.frames[index]
        s.hand = (index + 1) % s.frames.length
        scan.push({ frame: index, bit: f?.loading || f?.retry ? null : f?.bit })
        if (!f || f.loading || f.retry) continue
        if (index === frame && !f.bit) break
        f.bit = 0
      }
    }
    const old = s.frames[frame]
    const ref = {
      pid,
      page,
      t,
      frame,
      scan,
      fault: true,
      victim: old && { pid: old.pid, page: old.page, loaded: old.loaded, last: old.last },
    }
    // A sparse history avoids allocating frames × ticks. Record before a last
    // CPU burst can release the entire address space at this same tick.
    s.frameChanges.push([s.access.length, frame, ref])
    s.access.push(ref)
    s.frames[frame] = { pid, page, loading: true, bit: 0, ref }
  } else if ((m = msg.match(/installed in frame (\d+)$/))) {
    s.frames[m[1]].ref.installed = t
    Object.assign(s.frames[m[1]], { loading: false, retry: true, bit: 1, last: t, loaded: t })
  } else if ((m = msg.match(/^DISK submit (\S+) P(\d+) cyl (\d+)/))) {
    const request = { kind: m[1], pid: +m[2], cyl: +m[3], submitted: t }
    if (request.kind === 'page-in') s.access.at(-1).request = request
    s.pending.push(request)
  } else if ((m = msg.match(/^DISK start \S+ P(\d+) cyl (\d+) \(move (\d+), done at t=(\d+)/))) {
    const index = s.pending.findIndex((r) => r.pid === +m[1] && r.cyl === +m[2])
    const [request] = s.pending.splice(index, 1)
    Object.assign(request, { t, move: +m[3], done: +m[4], startEvent: s.event - 1 })
    s.disk.push(request)
  }
}

export const remaining = (p) => (p.bursts[p.burst]?.length || 0) - p.pos

function execute(s, pid, t, cfg) {
  const p = s.processes[pid],
    burst = p.bursts[p.burst]
  if (!burst) return
  if (cfg.paging) {
    const page = burst.refs ? burst.refs[p.pos % burst.refs.length] : p.pos % p.pages
    const frame = s.frames.find((f) => f?.pid === pid && f.page === page)
    if (frame) {
      if (frame.retry) frame.ref.retry = t
      else s.access.push({ pid, page, t, frame: frame.ref.frame, fault: false })
      Object.assign(frame, { last: t, bit: 1, retry: false })
    }
  }
  p.cpu++
  p.used++
  if (++p.pos === burst.length) {
    p.pos = 0
    p.burst++
  }
}

// The kernel admits arrivals and wakes waiters before it selects a process.
// At boundary t we can show these events, but cannot yet show the work of [t,t+1).
function schedulingTrace(run) {
  const visibleAt = []
  const intervals = []
  const open = new Map()
  let dispatch = -1,
    execution = -1
  const close = (id, t) => {
    const start = open.get(id)
    if (start && t > start.from) intervals.push([start.from, t, id, start.state])
    open.delete(id)
  }
  for (const [t, msg] of run.events) {
    if (/^(MLFQ P\d+ |P\d+ (finished cpu burst|page \d+ FAULT:)|DEADLOCK |RECOVER )/.test(msg))
      execution = t
    if (/ READY -> RUNNING$/.test(msg)) dispatch = t
    visibleAt.push(t + Number(dispatch === t || execution === t))
    const match = msg.match(/^(P\d+) \(.*\) \w+ -> (\w+)$/)
    if (!match) continue
    const [, id, state] = match
    const from = execution === t ? t + 1 : t
    close(id, from)
    if (state === 'READY' || state === 'WAITING') open.set(id, { from, state })
  }
  for (const id of open.keys()) close(id, +run.summary.ticks)
  return { visibleAt, intervals }
}

// A single kernel check can abort several victims before time advances.
// Keep the visible state on both sides of each abort, sharing immutable bursts.
function snapshot(s) {
  const processes = {}
  for (const p of Object.values(s.processes)) processes[p.pid] = { ...p }
  return {
    tick: s.tick,
    event: s.event,
    dead: s.dead,
    processes,
    resources: structuredClone(s.resources),
    ready: s.ready.map((p) => processes[p.pid]),
  }
}

export function replay(run, scheduling = false, recovery = false) {
  const cfg = run.config
  // For each CPU, the process that got work done in every tick (0 = none).
  const owners = Array.from({ length: cfg.cpus ?? 1 }, () => new Uint8Array(+run.summary.ticks))
  for (const [a, b, id, , cpu = 0] of run.spans)
    if (id.startsWith('P')) owners[cpu].fill(+id.slice(1), a, b)
  const { visibleAt, intervals } = scheduling ? schedulingTrace(run) : {}
  let s = initial(run)
  let paused = null
  const steps = []
  let recording = recovery
  let decision
  function finishDecision(more = false) {
    if (!decision) return
    if (decision.victim) steps.push({ decision, after: true, more, state: snapshot(s) })
    decision = null
  }
  function record(msg) {
    if (msg.startsWith('DEADLOCK')) {
      const before = snapshot(s)
      const formed = Math.max(...s.dead.map((id) => s.processes[id].blockedAt))
      decision = { t: s.tick, before, formed, grants: [] }
      steps.push({ decision, after: false, state: before })
    } else if (decision) {
      const kill = msg.match(/^RECOVER t=\d+ kill P(\d+) \(.*\) policy=(\S+) cpu=(\d+)$/)
      if (kill) {
        decision.victim = +kill[1]
        decision.policy = kill[2]
        decision.lost = +kill[3]
        decision.killEvent = s.event
      }
      const grant = msg.match(/^P(\d+) granted (\d+) of '(.+)'$/)
      if (grant) decision.grants.push({ pid: +grant[1], units: +grant[2], resource: grant[3] })
    }
  }
  // Stop before the next event when several operations share a tick.
  // Keep any outstanding CPU work so resuming never charges it twice.
  function complete(t, limit = Infinity) {
    // CPUs run in number order. Before an event that one of them causes, the
    // CPUs before it have already done their tick.
    let work = paused ?? owners.map((owner) => owner[t])
    paused = null
    const runUntil = (count) => {
      for (let c = 0; c < count; c++) if (work[c]) execute(s, work[c], t, cfg)
      work = work.map((pid, c) => (c < count ? 0 : pid))
    }
    while (run.events[s.event]?.[0] === t) {
      if (s.event >= limit) {
        paused = work
        return
      }
      if (decision && run.events[s.event][1].startsWith('DEADLOCK')) finishDecision(true)
      const msg = run.events[s.event++][1]
      const actor = msg.match(/^(?:MLFQ )?P(\d+) (?:used its quantum|finished cpu burst|page \d+ FAULT)/)
      if (msg.startsWith('DEADLOCK ')) runUntil(work.length)
      else if (actor) {
        const cpu = work.indexOf(+actor[1])
        // A fault does no work itself, so its CPU is not in the list.
        runUntil(cpu >= 0 ? cpu + 1 : msg.includes('FAULT') ? (s.processes[actor[1]].on ?? 0) : 0)
      }
      transition(s, msg, t, cfg)
      if (recording) record(msg)
    }
    runUntil(work.length)
    finishDecision()
  }
  function seek(tick, step) {
    if (step?.state) return withQueue(step.state)
    if (step?.initial) return withQueue({ ...initial(run), tick: 0 })
    const limit = step?.limit ?? Infinity
    if (tick < s.tick || s.event > limit) {
      s = initial(run)
      paused = null
    }
    if (paused !== null) complete(s.tick, limit)
    while (s.tick < tick) {
      if (scheduling && s.tick >= 0) complete(s.tick)
      const t = ++s.tick
      if (!scheduling) complete(t, limit)
      else {
        while (run.events[s.event]?.[0] === t && visibleAt[s.event] === t)
          transition(s, run.events[s.event++][1], t, cfg)
      }
    }
    return withQueue(s)
  }
  function withQueue(state) {
    const key = (p) =>
      cfg.sched === 'prio'
        ? p.priority
        : cfg.sched === 'mlfq'
          ? p.level
          : ['sjf', 'srtf'].includes(cfg.sched)
            ? remaining(p)
            : 0
    state.queue = [...state.ready].sort((a, b) => key(a) - key(b))
    return state
  }
  // What every CPU did in tick t: a pid, 'K' or 'idle'.
  const cpusAt = (t) =>
    owners.map((owner, c) => owner[t] || run.spans.find((x) => (x[4] ?? 0) === c && x[0] <= t && x[1] > t)?.[2])
  if (scheduling) return { seek, cpusAt, visibleAt, intervals }
  const { disk, pending, access, frameChanges } = seek(+run.summary.ticks)
  recording = false
  return { seek, disk, pending, access, frameChanges, cpusAt, steps }
}
