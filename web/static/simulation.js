import { memorySteps, diskSteps, recoverySteps, detectionSteps } from './walkthrough.js'
import { $, color, icon, btn, ib, options, table, chip, panel, esc, icons, download } from './ui.js'
import { replay, remaining } from './replay.js'
import { detail, prepare, renderDetail } from './visuals.js'

const metrics = {
  cpu: [
    ['CPU utilization', 'utilization'],
    ['Avg. waiting', 'avg_waiting', 'ticks'],
    ['Avg. turnaround', 'avg_turnaround', 'ticks'],
    ['Context switches', 'context_switches'],
  ],
  sync: [
    ['Finished', 'finished'],
    ['CPU utilization', 'utilization'],
    ['Avg. waiting', 'avg_waiting', 'ticks'],
    ['Context switches', 'context_switches'],
  ],
  memory: [
    ['References', 'mem_refs'],
    ['Page faults', 'page_faults'],
    ['Fault rate', 'fault_rate'],
    ['Evictions', 'evictions'],
  ],
  disk: [
    ['Disk requests', 'disk_requests'],
    ['Head movement', 'head_movement', 'cyl'],
    ['Avg. wait', 'avg_disk_wait'],
    ['Fault service', 'avg_fault_service', 'ticks'],
  ],
  deadlock: [
    ['Deadlocks', 'deadlocks'],
    ['Victims', 'kills'],
    ['Lost CPU', 'lost_work', 'ticks'],
    ['Avg. detection delay', 'avg_detect_delay', 'ticks'],
  ],
}
function cards(mode, run) {
  const data = run.summary
  return (
    '<div class="cards">' +
    metrics[mode]
      .map(([name, key, unit]) => {
        const v = data[key] ?? (key === 'kills' || key === 'lost_work' ? '0' : '—')
        const value = key === 'fault_rate' ? (+v * 100).toFixed(1) + '%' : v.replace('.00%', '%')
        return `<article class="metric">
      <div>${name}</div><strong data-metric="${key}">${esc(value)}</strong> <small>${unit || ''}</small></article>`
      })
      .join('') +
    '</div>'
  )
}

let run, model, mode, tick, end, timer, zoom, totals, tracks
export const currentTick = () => tick
function flow() {
  return `<article class="flow">
    <div><h4>${icon('log-in')} Arrivals</h4><div id="arrivals"></div></div>
    <div><h4>${icon('list-ordered')} Ready queue <span id="count"></span></h4><div id="queue"></div></div>
    <div><h4>${icon('cpu')} CPU <span id="cpu-window"></span></h4><div id="on-cpu"></div></div>
    <div><h4>${icon('circle-pause')} Blocked</h4><div id="blocked"></div></div>
  </article>`
}

function updateFlow(s) {
  const all = Object.values(s.processes)
  const arriving = run.processes.filter((p) => +p.arrival === tick)
  const upcoming = run.processes.filter((p) => +p.arrival > tick)
  const next = Math.min(...upcoming.map((p) => +p.arrival))
  const again = run.events
    .filter(([t, m]) => t === tick && / arrives$/.test(m))
    .map(([, m]) => +m.match(/^P(\d+)/)[1])
    .filter((pid) => +run.processes[pid - 1].arrival < tick)
  const here = [...arriving.map((p) => chip(p.pid)), ...again.map((pid) => chip(pid) + ' again')].join(' ')
  const later = upcoming
    .filter((p) => +p.arrival === next)
    .map((p) => chip(p.pid))
    .join(' ')
  $('#arrivals').innerHTML = here ? here + ' now' : later ? later + ' at t=' + next : 'All arrived'
  $('#cpu-window').textContent = tick ? 't=' + (tick - 1) + ' → ' + tick : ''
  $('#on-cpu').innerHTML = !tick
    ? 'Not started'
    : model
        .cpusAt(tick - 1)
        .map((id, c) => {
          const work = typeof id === 'number' ? chip(id) + ' ' + esc(run.processes[id - 1].name) : id === 'K' ? 'Kernel' : 'Idle'
          return cpuCount() > 1 ? `<div class="cpu-row"><small>CPU ${c}</small> ${work}</div>` : work
        })
        .join('')
  const blocked = all.filter((p) => p.state === 'WAITING')
  $('#blocked').innerHTML =
    blocked
      .map((p) => {
        const sem = [...s.sem].find(([, q]) => q.wait.includes(p.pid))
        return chip(p.pid) + (sem ? ' ' + esc(sem[0]) : '')
      })
      .join(' ') || 'None'
}

const cpuCount = () => run.config.cpus ?? 1
const spanColor = (id) => (id === 'K' ? '#9040a6' : id === 'idle' ? '#606d80' : color(id.slice(1)))
// Several CPUs can be idle at once, so each one gets its own lane.
function laneNames() {
  const lanes = run.processes.map((p) => 'P' + p.pid)
  if (cpuCount() > 1) return [...lanes, ...Array.from({ length: cpuCount() }, (_, c) => 'CPU ' + c)]
  if (+run.summary.cpu_kernel) lanes.push('K')
  if (+run.summary.cpu_idle) lanes.push('idle')
  return lanes
}
function lanesOf([, , id, , cpu]) {
  if (cpu == null) return [id]
  return id === 'idle' ? [] : id === 'K' ? ['CPU ' + cpu] : [id, 'CPU ' + cpu]
}
function timeline() {
  const lanes = laneNames()
  const t = Math.max(1, end)
  const step =
    [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000].find((n) => n >= t / (11 * zoom)) || 2000
  const pct = (n) => (100 * n) / t + '%'
  let ticks = ''
  for (let x = 0; x <= t; x += step) {
    if (x !== t && t - x < step * 0.55) continue
    ticks += `<span style="left:${pct(x)}">${x}</span>`
  }
  if (t % step) ticks += `<span style="left:100%">${t}</span>`
  const laneColors = lanes.map((id) => (id.startsWith('CPU') ? '#35435b' : spanColor(id)))
  tracks = new Map(lanes.map((id) => [id, { spans: [], shown: 0 }]))
  for (const span of [...run.spans, ...model.intervals])
    for (const id of lanesOf(span)) tracks.get(id).spans.push(span)
  for (const track of tracks.values()) track.spans.sort((a, b) => a[0] - b[0])
  const lane = (id, i) => {
    const arrival = Number(run.processes[i]?.arrival)
    const marker =
      arrival <= end
        ? `<span class="arrival-pin" style="left:${pct(arrival)}" title="${id} arrives at tick ${arrival}"><i></i><b>t=${arrival}</b></span>`
        : ''
    return `<div class="lane" data-lane="${id}" style="--c:${laneColors[i]}"><label><i></i>${id}</label>${marker}<div class="history"></div></div>`
  }
  return `<div id="gantt"><div class="grid" style="width:${100 * zoom}%">
    <div class="axis">${ticks}</div>
    ${lanes.map(lane).join('')}
    <div id="cursor"><span></span></div></div></div>`
}

// Only draw elapsed intervals. Rewind removes later work and shortens the last span.
function drawTimeline() {
  for (const el of document.querySelectorAll('.lane')) {
    const id = el.dataset.lane
    const track = tracks.get(id)
    const box = el.querySelector('.history')
    const arrival = Number(run.processes[+id.slice(1) - 1]?.arrival)
    el.classList.toggle('future', arrival > tick)
    el.classList.toggle('arriving', arrival === tick)
    while (track.shown && track.spans[track.shown - 1][0] >= tick) {
      box.lastElementChild.remove()
      track.shown--
    }
    for (let i = Math.max(0, track.shown - 1); i < track.spans.length; i++) {
      const [a, b, who, state, cpu] = track.spans[i]
      const text = id.startsWith('CPU') ? who : cpu == null ? id : 'C' + cpu
      if (a >= tick) break
      const until = Math.min(tick, b)
      const block = box.children[i] || box.appendChild(document.createElement('div'))
      const label = state === 'READY' ? 'Ready' : state === 'WAITING' ? 'Blocked' : id
      block.className = state ? 'period ' + state.toLowerCase() : 'block'
      block.style.left = (100 * a) / end + '%'
      block.style.width = (100 * (until - a)) / end + '%'
      if (id.startsWith('CPU')) block.style.setProperty('--c', spanColor(who))
      const place = state ? label : cpu == null ? 'CPU' : id.startsWith('CPU') ? (who === 'K' ? 'Kernel' : who) : 'CPU ' + cpu
      block.title = id + ' · ' + place + ' · [' + a + ', ' + until + ')'
      block.textContent = !state && ((until - a) * zoom) / end > 0.027 ? text : ''
      track.shown = i + 1
    }
  }
}
function player() {
  return `<div class="player">
    <div>${ib('first', 'skip-back', 'First tick') + ib('prev', 'step-back', 'Previous tick') + ib('play', 'play', 'Play or pause') + ib('next', 'step-forward', 'Next tick') + ib('end', 'skip-forward', 'Last tick')}</div>
    <span class="mono">Tick <b id="tick"></b> / ${end}</span>
    <input type="range" id="scrub" min="0" max="${end}" aria-label="Replay tick">
    <select aria-label="Playback speed" id="speed">${options([0.5, 1, 2, 4, 8, 16, 64], 1, Object.fromEntries([0.5, 1, 2, 4, 8, 16, 64].map((n) => [n, n + '×'])))}</select>
    </div>`
}

const units = { memory: 'Reference', disk: 'Request', deadlock: 'Event', detection: 'Step' }
function mountPlayer() {
  const host = $('#transport')
  const guided = model.guided
  const unit = units[mode]
  const speed = guided ? [0.5, 1, 2, 4] : [0.5, 1, 2, 4, 8, 16, 64]
  const switches = `<div class="switches">${['Step-by-step', 'Tick replay'].map((label, i) => btn(i ? 'ticks' : 'guide', label, '', 'compact', `aria-pressed="${guided === !i}"`)).join('')}</div>`
  const list = model.targets
  const target = list
    ? `<label>Snapshot <select id="snapshot">${options(
        list.map((_, i) => i),
        model.targetIndex,
        list.map((t) => t.label),
      )}</select></label>`
    : ''
  host.innerHTML = `<div class="transport-bar">${switches}${guided ? target : ''}
    <div class="walk-buttons">
    ${ib('first', 'rotate-ccw', 'Reset')}
    ${btn('prev', 'Previous', 'chevron-left', 'compact')}
    ${btn('next', 'Next ' + (guided ? unit.toLowerCase() : 'tick'), 'chevron-right', 'compact primary')}
    ${btn('play', 'Auto', 'play', 'compact')}
    ${btn('end', 'Show all', '', 'compact')}
    </div>
    <select id="speed" aria-label="Playback speed">${options(speed, 1, Object.fromEntries(speed.map((n) => [n, n + '×'])))}</select></div>
    <div class="walk-position"><span id="progress-label"></span>
    <input type="range" id="scrub" aria-label="${guided ? unit : 'Replay tick'}" min="0">
    <span class="mono">Tick <b id="tick"></b> / ${end}</span></div>`
  $('#scrub').oninput = (e) => {
    stop()
    if (model.guided) goTo(+e.target.value)
    else seek(+e.target.value)
  }
  if ($('#snapshot'))
    $('#snapshot').onchange = (e) => {
      stop()
      model.targetIndex = +e.target.value
      model.points = detectionSteps(model, list[model.targetIndex])
      goTo(1)
    }
  icons()
}
function targetFor(t, step, source = {}) {
  const list = model.targets
  const { limit, initial, phase } = source
  let index = list.findIndex(
    (p) =>
      p.t === t && p.step === step && p.limit === limit && p.initial === initial && p.phase === phase,
  )
  if (index < 0) index = list.push({ t, step, limit, initial, phase, label: 'Selected · t=' + t }) - 1
  return index
}
function setupGuide(at) {
  const linked = at != null && typeof at === 'object'
  const t = linked ? at.t : at
  const chosen = linked ? model.steps[at.step] : undefined
  if (mode === 'memory') model.points = memorySteps(model)
  if (mode === 'disk') model.points = diskSteps(model, end)
  if (mode === 'deadlock') {
    model.points = recoverySteps(run, model)
    model.eventIndex = new Map(model.points.map((point, i) => [point.event, i]))
  }
  if (mode === 'detection') {
    model.targets = []
    for (const step of model.steps) {
      const { t, formed, victim } = step.decision
      const label = step.after
        ? 'After P' + victim
        : model.targets.some((p) => p.t === t)
          ? 'Recheck before P' + victim
          : 'Detection'
      model.targets.push({ t, step, label: label + ' · t=' + t })
      if (!step.after && formed < t) {
        for (const time of [formed - 1, formed])
          if (time >= 0 && !model.targets.some((p) => p.t === time))
            model.targets.push({
              t: time,
              label: (time === formed ? 'Formed' : 'Before formation') + ' · t=' + time,
            })
      }
    }
    if (!model.targets.length) {
      const sample =
        run.events.findLast(([, m]) => m.includes('acquire(') && m.includes('blocks'))?.[0] ?? 0
      model.targets.push({ t: sample, label: 'Resources · t=' + sample })
    }
    model.targetIndex = linked ? targetFor(t, chosen, at) : 0
    model.points = detectionSteps(model, model.targets[model.targetIndex])
  }
  model.guided = at == null || linked
  mountPlayer()
  if (!model.guided) return seek(t)
  if (!linked) return goTo(0)
  if (mode === 'detection') return goTo(1)
  const match = model.points.findIndex(
    (p) =>
      p.t === t &&
      p.step === chosen &&
      p.limit === at.limit &&
      p.initial === at.initial &&
      p.phase === at.phase,
  )
  if (match >= 0) return goTo(match)
  if (chosen) return goTo(model.points.findIndex((p) => p.step === chosen))
  // A safe snapshot between resource events can only be shown in tick replay.
  if (!model.points.some((p) => p.t === t)) {
    model.guided = false
    mountPlayer()
    return seek(t)
  }
  goTo(model.points.findLastIndex((p) => p.t <= t))
}
function goTo(index, animate = false) {
  const i = Math.max(0, Math.min(index, model.points.length - 1))
  model.animate =
    animate && i === model.index + 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches
  model.index = i
  const point = model.points[i]
  seek(point.t, point.step, point.ref, point)
  model.animate = false
}
function switchView(guided) {
  if (model.guided === guided) return
  stop()
  model.guided = guided
  if (guided && mode === 'detection') {
    model.targetIndex = targetFor(tick, model.step)
    model.points = detectionSteps(model, model.targets[model.targetIndex])
  }
  mountPlayer()
  if (!guided) return seek(tick, model.step)
  if (mode === 'detection') return goTo(1)
  const exact = model.step ? model.points.findIndex((p) => p.step === model.step) : -1
  goTo(exact < 0 ? model.points.findLastIndex((p) => p.t <= tick) : exact)
}
export function currentPosition() {
  const { limit, initial, phase } = model.point ?? {}
  return { t: tick, step: model.steps?.indexOf(model.step), limit, initial, phase }
}
function updatePlayer() {
  const guided = model.guided
  const max = guided ? model.points.length - 1 : end
  const value = guided ? model.index : tick
  $('#tick').textContent = tick
  if ($('#transport')) {
    $('#progress-label').textContent = guided ? `${units[mode]} ${value} / ${max}` : 'Timeline'
    $('[data-action=prev]').disabled = value === 0
    $('[data-action=next]').disabled = value === max
    $('[data-action=play]').disabled = max === 0
  }
  const pct = (100 * value) / (max || 1) + '%'
  $('#scrub').max = max
  $('#scrub').value = value
  $('#scrub').style.setProperty('--pos', pct)
  return pct
}

export function showSimulation(module, data, at) {
  stop()
  run = data
  mode = module
  totals = false
  zoom = 1
  end = +run.summary.ticks
  const timelineMode = ['cpu', 'sync'].includes(mode)
  model = replay(run, timelineMode, mode === 'deadlock' || mode === 'detection')
  const tools = timelineMode
    ? `<span class="subtle">${run.processes.length} processes</span>
    ${ib('minus', 'zoom-out', 'Zoom out') + ib('plus', 'zoom-in', 'Zoom in') + ib('gantt-png', 'download', 'Download full timeline PNG')}`
    : ''
  const legend = `<div class="legend"><span>Arrival</span><span>Ready</span><span>On CPU</span><span>Blocked</span></div>`
  const gantt = timelineMode
    ? panel(
        'CPU timeline',
        '<div id="track">' + timeline() + '</div>' + legend + player(),
        tools,
        'timeline',
      )
    : ''
  $('#view').innerHTML =
    (timelineMode ? flow() : mode === 'detection' ? '' : cards(mode, run)) +
    (run.warning ? `<p class="warning">${esc(run.warning)}</p>` : '') +
    gantt +
    detail(mode, run, model, '<div id="transport"></div>') +
    `<div class="${timelineMode ? '' : 'split'}">${panel('Processes', '<div id="processes"></div>', btn('totals', 'Final metrics', '', 'compact') + btn('csv', 'CSV', 'download', 'plain compact'))}
     ${timelineMode ? '' : panel('Ready queue', '<div id="queue"></div>', '<span id="count" class="badge"></span>')}</div>
    ${panel('Event trace', '<div id="events"></div>', btn('terminal', 'Terminal', 'terminal', 'plain compact'))}
    <details id="summary" ${timelineMode ? '' : 'open'}><summary>Full run metrics</summary>${timelineMode ? cards(mode, run) : ''}${panel(
      'Run summary',
      `<div class="facts">${Object.entries(run.summary)
        .map(([k, v]) => `<span>${esc(k.replaceAll('_', ' '))}<b>${esc(v)}</b></span>`)
        .join('')}</div>`,
    )}
    </details>
    <p class="subtle">${timelineMode ? 'Each tick shows arrivals and the queue before dispatch. Bars show elapsed time.' : mode === 'deadlock' ? 'Step through each victim and recheck within the same tick.' : 'Replay shows state after the selected tick.'} Tick ${end} is the final boundary.</p>`
  prepare(mode, run, model)
  if (!timelineMode) return setupGuide(at)
  $('#scrub').oninput = (e) => jump(+e.target.value)
  if ($('#track'))
    $('#track').onclick = (e) => {
      const box = $('.grid').getBoundingClientRect()
      jump(Math.floor(((e.clientX - box.left) / box.width) * end))
    }
  jump(at ?? 0)
  icons()
}
function queue(s) {
  const groups = run.config.sched === 'mlfq' ? [0, 1, 2] : [0]
  $('#count').textContent = s.queue.length + ' waiting'
  $('#queue').innerHTML =
    groups
      .map((level) => {
        const row = s.queue.filter((p) => p.level === level)
        return `<div class="chips">${groups.length === 3 ? 'L' + level + ' · q' + (run.config.quantum << level) : ''}
      ${row.map((p) => chip(p.pid)).join('<span>→</span>') || 'Empty'}</div>`
      })
      .join('') +
    (model.visibleAt
      ? ''
      : model.point?.initial
        ? '<div class="running">Before dispatch</div>'
        : `<div class="queue-note"><span>Front</span><span>Back</span></div>
   ${model
     .cpusAt(tick)
     .map((id, c) => `<div class="running">On CPU ${cpuCount() > 1 ? c + ' ' : ''}${typeof id === 'number' ? chip(id) : esc(id || '—')}</div>`)
     .join('')}`)
}
function seek(n, step, ref, point) {
  if ((tick === 0 && n > 0) || model.guided) $('#toast').hidden = true
  tick = Math.max(0, Math.min(n, end))
  model.point = point
  model.step = step ?? (!point ? model.steps?.find((item) => item.decision.t === tick) : undefined)
  const s = model.seek(tick, model.step ?? point)
  model.inspectRef = ref
  const pct = updatePlayer()
  if ($('#cursor')) {
    updateFlow(s)
    drawTimeline()
    $('#cursor').style.left = pct
    $('#cursor span').textContent = tick
    const scroll = $('#gantt')
    const x = $('#cursor').offsetLeft
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 104)
      scroll.scrollLeft = x - scroll.clientWidth / 2
  }
  const q = run.config.quantum
  const sliced = ['rr', 'mlfq', 'prio'].includes(run.config.sched)
  const metrics = [
    'finish',
    'turnaround',
    'waiting',
    'response',
    'cpu_time',
    'block_time',
    'page_faults',
    'disk_requests',
    'dispatches',
  ]
  $('#processes').innerHTML = totals
    ? table(
        ['PID', ...metrics.map((k) => k.replaceAll('_', ' '))],
        run.processes.map((p) => [chip(p.pid), ...metrics.map((k) => (+p[k] < 0 ? '—' : +p[k]))]),
      )
    : table(
        [
          'PID',
          'Name',
          'State',
          'Arrival',
          'Priority',
          'Burst left',
          'CPU',
          ...(sliced ? ['Slice'] : []),
          ...(cpuCount() > 1 ? ['On'] : []),
          ...(run.config.rerun ? ['Reruns'] : []),
        ],
        run.processes.map((p) => {
          const live = s.processes[p.pid],
            state = live.state
          const size = q << live.level
          return [
            chip(p.pid),
            esc(p.name),
            `<span class="state ${state}">${state.toLowerCase()}</span>`,
            +p.arrival,
            live.priority,
            remaining(live),
            live.cpu,
            ...(sliced ? [state === 'RUNNING' ? ((live.used - 1) % size) + 1 + '/' + size : '—'] : []),
            ...(cpuCount() > 1 ? [state === 'RUNNING' ? 'CPU ' + live.on : '—'] : []),
            ...(run.config.rerun ? [live.reruns || 0] : []),
          ]
        }),
      )
  queue(s)
  const start = Math.max(0, s.event - 100)
  const list = run.events
    .slice(start, s.event)
    .map(([t, m], i) => [t, m, model.visibleAt?.[start + i] ?? t, start + i])
    .reverse()
  $('#events').innerHTML =
    list
      .map(([t, m, visible, index]) => {
        const event = model.guided ? model.eventIndex?.get(index) : undefined
        if (event != null) return `<button data-event="${event}"><b>t=${t}</b>${esc(m)}</button>`
        const step = model.steps?.findIndex((item) => item.decision.t === t && index < item.state.event)
        const target = step >= 0 ? `data-step="${step}"` : `data-tick="${visible}"`
        return `<button ${target}><b>t=${t}</b>${esc(m)}</button>`
      })
      .join('') || '<p>No events yet</p>'
  renderDetail(mode, run, model, s)
  if (
    mode === 'deadlock' &&
    model.guided &&
    model.index === model.points.length - 1 &&
    model.index > 0
  ) {
    $('#detail .decision').innerHTML += `<div class="markers">${model.points
      .slice(1, -1)
      .map((p, i) => `<button data-event="${i + 1}">t=${p.t} · ${esc(p.title)}</button>`)
      .join('')}</div>`
  }
  if (model.guided ? model.index === model.points.length - 1 : tick === end) {
    stop()
    if (model.visibleAt) $('#summary').open = true
  } else if (model.visibleAt && !tick) $('#summary').open = false
}
export function stop() {
  if (!timer) return
  clearInterval(timer)
  timer = null
  const b = $('[data-action=play]')
  if (b) {
    b.innerHTML = icon('play') + ($('#transport') ? 'Auto' : '')
    icons()
  }
}
export function jump(n, ref) {
  stop()
  if (model.guided) {
    const i =
      mode === 'disk'
        ? model.disk.findIndex((r) => r.t === n) + 1
        : ref == null
          ? model.points.findIndex((p, j) => j > 0 && p.t === n && (mode !== 'deadlock' || p.formed))
          : -1
    if (i > 0) return goTo(i)
    model.guided = false
    mountPlayer()
  }
  seek(n, undefined, ref)
}
export function jumpToStep(index) {
  const step = model.steps[index]
  stop()
  if (model.guided && mode === 'deadlock') return goTo(model.points.findIndex((p) => p.step === step))
  if (model.guided && mode === 'detection') {
    model.targetIndex = targetFor(step.decision.t, step)
    model.points = detectionSteps(model, model.targets[model.targetIndex])
    mountPlayer()
    return goTo(1)
  }
  seek(step.decision.t, step)
}
export function jumpToEvent(index) {
  stop()
  goTo(index)
}
function advance(amount) {
  if (model.guided) return goTo(model.index + Math.sign(amount), true)
  const steps = model.steps
  if (steps?.length) {
    const adjacent = steps[steps.indexOf(model.step) + Math.sign(amount)]
    if (adjacent?.decision.t === tick) return seek(tick, adjacent)
    // Even fast playback visits each victim before crossing a detection.
    const next =
      amount > 0
        ? steps.find((item) => item.decision.t > tick && item.decision.t <= tick + amount)
        : steps.findLast((item) => item.decision.t < tick && item.decision.t >= tick + amount)
    if (next) return seek(next.decision.t, next)
  }
  seek(tick + amount)
}
function saveTimeline() {
  const canvas = document.createElement('canvas')
  const labels = [...document.querySelectorAll('.lane label')].map((l) => l.textContent)
  canvas.width = 2400
  canvas.height = 2 * (120 + labels.length * 42)
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = '600 20px Inter'
  ctx.fillStyle = '#172538'
  ctx.fillText(
    'CPU timeline  ·  ' +
      run.workload +
      '  ·  ' +
      run.config.sched.toUpperCase() +
      '  ·  q=' +
      run.config.quantum,
    24,
    38,
  )
  const x = (t) => 80 + (1080 * t) / Math.max(1, end)
  ctx.font = '14px Inter'
  ctx.textAlign = 'center'
  ctx.strokeStyle = '#d1dae6'
  for (let t = 0; t <= end; t += Math.max(1, Math.ceil(end / 12))) {
    ctx.fillText(t, x(t), 75)
    ctx.beginPath()
    ctx.moveTo(x(t), 85)
    ctx.lineTo(x(t), canvas.height / 2 - 25)
    ctx.stroke()
  }
  labels.forEach((id, i) => ctx.fillText(id, 40, 113 + i * 42))
  for (const span of run.spans) {
    const [a, b, id] = span
    ctx.fillStyle = spanColor(id)
    for (const lane of lanesOf(span))
      ctx.fillRect(x(a), 93 + labels.indexOf(lane) * 42, Math.max(1, x(b) - x(a)), 30)
  }
  download('cpu-timeline.png', { url: canvas.toDataURL() })
}
export function playback(action) {
  if (!$('#scrub')) return
  if (action === 'gantt-png') return saveTimeline()
  if (action === 'guide' || action === 'ticks') return switchView(action === 'guide')
  const targets = { first: 0, end }
  if (action in targets) {
    stop()
    if (model.guided) return goTo(action === 'end' ? model.points.length - 1 : 0)
    jump(targets[action])
  }
  if (action === 'prev' || action === 'next') {
    stop()
    advance(action === 'next' ? 1 : -1)
  }
  if (action === 'totals') {
    totals = !totals
    $('[data-action=totals]').textContent = totals ? 'Live state' : 'Final metrics'
    seek(tick, model.step, model.inspectRef, model.point)
  }
  if (action === 'play') {
    if (timer) return stop()
    if (model.guided) {
      if (model.points.length < 2) return
      if (model.index === model.points.length - 1) goTo(0)
    } else if (tick === end) seek(0)
    $('[data-action=play]').innerHTML = icon('pause') + ($('#transport') ? 'Pause' : '')
    icons()
    const speed = +$('#speed').value
    timer = model.guided
      ? setInterval(() => advance(1), 1800 / speed)
      : setInterval(() => advance(Math.ceil(speed / 8)), 450 / Math.min(8, speed))
    $('#speed').onchange = () => {
      if (timer) {
        stop()
        playback('play')
      }
    }
  }
  if (['minus', 'plus'].includes(action)) {
    zoom = Math.max(1, Math.min(16, zoom * (action === 'plus' ? 2 : 0.5)))
    $('#track').innerHTML = timeline()
    seek(tick)
    $('#gantt').scrollLeft = $('#cursor').offsetLeft - $('#gantt').clientWidth / 2
  }
}
