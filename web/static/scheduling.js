import { chip, panel } from './ui.js'

// Expiry changes the level at the end of the CPU tick. A boost applies
// before dispatch and also resets processes that are blocked or running.
export function levelHistory(run, s) {
  const q = run.config.quantum
  const end = Math.max(1, +run.summary.ticks)
  const pct = (t) => (100 * t) / end + '%'
  const boosts = s.levels.filter((e) => e.boost)
  const rows = run.processes.map((p) => {
    const stop = +p.finish < 0 ? s.tick : Math.min(+p.finish, s.tick)
    let from = +p.arrival,
      level = 0,
      bands = ''
    function segment(t) {
      if (t <= from) return
      bands += `<span class="level-${level}" style="left:${pct(from)};width:${pct(t - from)}" title="P${p.pid} · L${level} · [${from}, ${t})">${(t - from) / end > 0.05 ? 'L' + level : ''}</span>`
      from = t
    }
    for (const e of s.levels) {
      if (e.t < from || e.t > stop || (!e.boost && e.pid !== +p.pid)) continue
      segment(e.t)
      level = e.boost ? 0 : e.to
    }
    segment(stop)
    return `<div>${chip(p.pid)}<div class="bands">${bands}${boosts.map((e) => `<i style="left:${pct(e.t)}" title="Boost at tick ${e.t}"></i>`).join('')}</div>
      <b>${s.processes[p.pid].state === 'NEW' ? '—' : s.processes[p.pid].state === 'TERMINATED' ? 'Done' : 'L' + s.processes[p.pid].level}</b></div>`
  })
  const events = s.levels
    .slice(-80)
    .reverse()
    .map((e) => {
      const label = e.boost
        ? 'Boost all → L0'
        : e.rerun
          ? `P${e.pid} · starts again at L0`
          : `P${e.pid} · ${e.from === e.to ? 'L2 renewed' : `L${e.from} → L${e.to}`}`
      return `<button data-tick="${e.t}" class="${e.t === s.tick ? 'now' : ''}">t=${e.t} · ${label}</button>`
    })
  return `<div class="level-key">${[0, 1, 2].map((l) => `<span class="level-${l}">L${l} · q${q << l}</span>`).join('')}<span>Boost every 20 ticks</span></div>
    <div class="levels">${rows.join('')}</div><div class="markers">${events.join('') || 'No level changes yet.'}</div>`
}

export function schedulerPanel(run) {
  return run.config.sched === 'mlfq'
    ? panel(
        'MLFQ levels',
        '<div id="levels"></div>',
        '<span class="mono">0 – ' + run.summary.ticks + ' ticks</span>',
      )
    : ''
}

// The supplied bounded-buffer workload publishes an item with signal(full)
// and frees a slot with signal(empty). A direct wake leaves the count at 0.
export function bufferState(s) {
  const full = s.sem.get('full'),
    empty = s.sem.get('empty'),
    mutex = s.sem.get('mutex')
  if (!full || !empty) return ''
  const capacity = empty.initial + full.initial
  const made = full.initial + (full.signals || 0),
    taken = empty.signals || 0
  const size = made - taken
  if (size < 0 || size > capacity || capacity < 1) return ''
  const slots = Array.from({ length: Math.min(32, capacity) }, (_, i) => {
    const order = (i - (taken % capacity) + capacity) % capacity
    return `<div class="${order < size ? 'filled' : ''}"><small>Slot ${i + 1}</small>${order < size ? 'Item ' + (taken + order + 1) : 'Empty'}</div>`
  })
  const owner = mutex?.owner
  return `<div class="buffer"><div><b>Buffer · ${size} / ${capacity}</b>
    <small>${made} published · ${taken} removed</small></div>
    <div class="slots">${slots.join('')}${capacity > 32 ? '…' : ''}</div>
    ${mutex ? `<div><b>Mutex</b><span>${owner ? chip(owner) + ' holds lock' : mutex.value ? 'Unlocked' : 'Unavailable'}</span></div>` : ''}</div>`
}
