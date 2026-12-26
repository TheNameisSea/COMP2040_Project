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
    } else if (op === 'semaphore') sem.set(name, { value: +args[0], wait: [] })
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
    if (p.state === 'READY') s.ready.push(p)
    else s.ready = s.ready.filter((q) => q !== p)
    if (p.state === 'RUNNING') p.used = 0
    if (p.state === 'TERMINATED') {
      if (p.aborted) p.state = 'ABORTED'
      s.frames.forEach((f, i) => {
        if (f?.pid === p.pid) s.frames[i] = null
      })
      for (const r of s.resources.values()) {
        delete r.need[p.pid]
        r.wait = r.wait.filter((id) => id !== p.pid)
      }
      s.dead = s.dead.filter((id) => id !== p.pid)
    }
  } else if ((m = msg.match(/^P(\d+) \(.*\) aborted/))) {
    proc(m[1]).aborted = true
  } else if ((m = msg.match(/^MLFQ P(\d+) .*level (\d+)/))) {
    proc(m[1]).level = +m[2]
    proc(m[1]).used = 0
  } else if (msg.startsWith('MLFQ boost')) {
    s.ready.sort((a, b) => a.level - b.level)
    for (const p of Object.values(s.processes)) p.level = p.used = 0
  } else if ((m = msg.match(/^P(\d+) (wait|signal)\((.+)\) (.*)$/))) {
    const sem = s.sem.get(m[3])
    if (!sem) return
    if (m[4] === 'blocks') sem.wait.push(+m[1])
    else if (m[4].startsWith('wakes')) sem.wait.shift()
    else sem.value = +m[4].slice(3)
  } else if ((m = msg.match(/^P(\d+) (acquire|release)\((.+),(\d+)\) (.*)$/))) {
    const r = s.resources.get(m[3]),
      id = m[1]
    if (!r) return
    if (m[5].startsWith('blocks')) {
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
    s.detection = { t, resources: structuredClone(s.resources), dead: s.dead }
  } else if (msg.startsWith('RECOVER')) {
    s.dead = []
  } else if ((m = msg.match(/^P(\d+) page (\d+) FAULT: (.*)frame (\d+)$/))) {
    const pid = +m[1],
      page = +m[2],
      frame = +m[4]
    if (cfg.replace === 'clock' && m[3].startsWith('evict')) {
      // Replay second-chance bit clearing up to the reported eviction.
      for (let i = 0; i < 2 * s.frames.length; i++) {
        const index = s.hand,
          f = s.frames[index]
        s.hand = (index + 1) % s.frames.length
        if (!f || f.loading || f.retry) continue
        if (index === frame && !f.bit) break
        f.bit = 0
      }
    }
    s.access.push({ pid, page, t, fault: true, victim: s.frames[frame] })
    s.frames[frame] = { pid, page, loading: true, bit: 0 }
  } else if ((m = msg.match(/installed in frame (\d+)$/))) {
    Object.assign(s.frames[m[1]], { loading: false, retry: true, bit: 1, last: t, loaded: t })
  } else if ((m = msg.match(/^DISK submit (\S+) P(\d+) cyl (\d+)/))) {
    s.pending.push({ kind: m[1], pid: +m[2], cyl: +m[3], submitted: t })
  } else if ((m = msg.match(/^DISK start \S+ P(\d+) cyl (\d+) \(move (\d+), done at t=(\d+)/))) {
    const index = s.pending.findIndex((r) => r.pid === +m[1] && r.cyl === +m[2])
    s.disk.push({ ...s.pending.splice(index, 1)[0], t, move: +m[3], done: +m[4] })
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
      if (!frame.retry) s.access.push({ pid, page, t, fault: false })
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

export function replay(run, scheduling = false) {
  const owner = new Uint8Array(+run.summary.ticks)
  for (const [a, b, id] of run.spans) if (id.startsWith('P')) owner.fill(+id.slice(1), a, b)
  const cfg = run.config
  const { visibleAt, intervals } = scheduling ? schedulingTrace(run) : {}
  let s = initial(run)
  function complete(t) {
    let pid = owner[t]
    while (run.events[s.event]?.[0] === t) {
      const msg = run.events[s.event++][1]
      if (pid && (/^MLFQ P/.test(msg) || msg === 'P' + pid + ' finished cpu burst')) {
        execute(s, pid, t, cfg)
        pid = 0
      }
      transition(s, msg, t, cfg)
    }
    if (pid) execute(s, pid, t, cfg)
  }
  function seek(tick) {
    if (tick < s.tick) s = initial(run)
    while (s.tick < tick) {
      if (scheduling && s.tick >= 0) complete(s.tick)
      const t = ++s.tick
      if (!scheduling) complete(t)
      else {
        while (run.events[s.event]?.[0] === t && visibleAt[s.event] === t)
          transition(s, run.events[s.event++][1], t, cfg)
      }
    }
    const key = (p) =>
      cfg.sched === 'prio'
        ? p.priority
        : cfg.sched === 'mlfq'
          ? p.level
          : ['sjf', 'srtf'].includes(cfg.sched)
            ? remaining(p)
            : 0
    s.queue = [...s.ready].sort((a, b) => key(a) - key(b))
    return s
  }
  if (scheduling) return { seek, owner, visibleAt, intervals }
  const { disk, access } = seek(+run.summary.ticks)
  return { seek, disk, access, owner }
}
