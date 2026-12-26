import {
  $,
  colors,
  color,
  icon,
  btn,
  ib,
  options,
  table,
  chip,
  panel,
  esc,
  icons,
  download,
} from './ui.js'
import { replay, remaining } from './replay.js'
import { detail, prepare, renderDetail } from './visuals.js'

const metrics = {
  cpu: [
    ['CPU utilization', 'utilization', 'activity'],
    ['Avg. waiting', 'avg_waiting', 'clock-3', 'ticks'],
    ['Avg. turnaround', 'avg_turnaround', 'timer', 'ticks'],
    ['Context switches', 'context_switches', 'shuffle'],
  ],
  sync: [
    ['Finished', 'finished', 'check-check'],
    ['CPU utilization', 'utilization', 'activity'],
    ['Avg. waiting', 'avg_waiting', 'clock', 'ticks'],
    ['Context switches', 'context_switches', 'shuffle'],
  ],
  memory: [
    ['References', 'mem_refs', 'list'],
    ['Page faults', 'page_faults', 'file-warning'],
    ['Fault rate', 'fault_rate', 'activity'],
    ['Evictions', 'evictions', 'log-out'],
  ],
  disk: [
    ['Disk requests', 'disk_requests', 'hard-drive'],
    ['Head movement', 'head_movement', 'move-horizontal', 'cyl'],
    ['Avg. wait', 'avg_disk_wait', 'clock'],
    ['Fault service', 'avg_fault_service', 'timer', 'ticks'],
  ],
  deadlock: [
    ['Deadlocks', 'deadlocks', 'triangle-alert'],
    ['Victims', 'kills', 'user-minus'],
    ['Lost CPU', 'lost_work', 'timer', 'ticks'],
    ['Detection delay', 'avg_detect_delay', 'clock', 'ticks'],
  ],
}
function cards(mode, run) {
  const data = run.summary
  return (
    '<div class="cards">' +
    metrics[mode]
      .map(([name, key, symbol, unit], i) => {
        const v = data[key] ?? (key === 'kills' || key === 'lost_work' ? '0' : '—')
        const value = key === 'fault_rate' ? (+v * 100).toFixed(1) + '%' : v.replace('.00%', '%')
        return `<article class="metric" style="--c:${[colors[0], colors[1], colors[2], colors[3]][i]}">
      <div>${icon(symbol)} ${name}</div><strong>${esc(value)}</strong> <small>${unit || ''}</small></article>`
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
  const here = arriving.map((p) => chip(p.pid)).join(' ')
  const later = upcoming
    .filter((p) => +p.arrival === next)
    .map((p) => chip(p.pid))
    .join(' ')
  $('#arrivals').innerHTML = here ? here + ' now' : later ? later + ' at t=' + next : 'All arrived'
  const last = model.owner[tick - 1]
  $('#cpu-window').textContent = tick ? 't=' + (tick - 1) + ' → ' + tick : ''
  $('#on-cpu').innerHTML = !tick
    ? 'Not started'
    : last
      ? chip(last) + ' ' + esc(run.processes[last - 1].name)
      : run.spans.find(([a, b]) => a < tick && b >= tick)?.[2] === 'K'
        ? 'Kernel'
        : 'Idle'
  const blocked = all.filter((p) => p.state === 'WAITING')
  $('#blocked').innerHTML =
    blocked
      .map((p) => {
        const sem = [...s.sem].find(([, q]) => q.wait.includes(p.pid))
        return chip(p.pid) + (sem ? ' ' + esc(sem[0]) : '')
      })
      .join(' ') || 'None'
}

function timeline() {
  const lanes = run.processes.map((p) => 'P' + p.pid)
  if (+run.summary.cpu_kernel) lanes.push('K')
  if (+run.summary.cpu_idle) lanes.push('idle')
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
  const laneColors = lanes.map((id) =>
    id === 'K' ? '#d781dc' : id === 'idle' ? '#708096' : color(id.slice(1)),
  )
  tracks = new Map(lanes.map((id) => [id, { spans: [], shown: 0 }]))
  for (const span of [...run.spans, ...model.intervals]) tracks.get(span[2]).spans.push(span)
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
      const [a, b, , state] = track.spans[i]
      if (a >= tick) break
      const until = Math.min(tick, b)
      const block = box.children[i] || box.appendChild(document.createElement('div'))
      const label = state === 'READY' ? 'Ready' : state === 'WAITING' ? 'Blocked' : id
      block.className = state ? 'period ' + state.toLowerCase() : 'block'
      block.style.left = (100 * a) / end + '%'
      block.style.width = (100 * (until - a)) / end + '%'
      block.title = id + ' · ' + (state ? label : 'CPU') + ' · [' + a + ', ' + until + ')'
      block.textContent = !state && ((until - a) * zoom) / end > 0.027 ? id : ''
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
export function showSimulation(module, data, at) {
  stop()
  run = data
  mode = module
  totals = false
  zoom = 1
  end = +run.summary.ticks
  const timelineMode = ['cpu', 'sync'].includes(mode)
  model = replay(run, timelineMode)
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
    (timelineMode ? flow() : cards(mode, run)) +
    (run.warning ? `<p class="warning">${esc(run.warning)}</p>` : '') +
    gantt +
    detail(mode, run, model, player()) +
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
    <p class="subtle">${timelineMode ? 'Each tick shows arrivals and the queue before dispatch. Bars show elapsed time.' : 'Replay shows state after the selected tick.'} Tick ${end} is the final boundary.</p>`
  prepare(mode, run, model)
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
      : `<div class="queue-note"><span>Front</span><span>Back</span></div>
   <div class="running">On CPU ${model.owner[tick] ? chip(model.owner[tick]) : esc(run.spans.find(([a, b]) => tick >= a && tick < b)?.[2] || '—')}</div>`)
}
function seek(n) {
  tick = Math.max(0, Math.min(n, end))
  const s = model.seek(tick)
  $('#tick').textContent = tick
  const pct = (100 * tick) / (end || 1) + '%'
  $('#scrub').value = tick
  $('#scrub').style.setProperty('--pos', pct)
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
          ]
        }),
      )
  queue(s)
  const start = Math.max(0, s.event - 100)
  const list = run.events
    .slice(start, s.event)
    .map(([t, m], i) => [t, m, model.visibleAt?.[start + i] ?? t])
    .reverse()
  $('#events').innerHTML =
    list
      .map(([t, m, visible]) => `<button data-tick="${visible}"><b>t=${t}</b>${esc(m)}</button>`)
      .join('') || '<p>No events yet</p>'
  renderDetail(mode, run, model, s)
  if (tick === end) {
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
    b.innerHTML = icon('play')
    icons()
  }
}
export function jump(n) {
  stop()
  seek(n)
}
function saveTimeline() {
  const canvas = document.createElement('canvas')
  const labels = [...document.querySelectorAll('.lane label')].map((l) => l.textContent)
  canvas.width = 2400
  canvas.height = 2 * (120 + labels.length * 42)
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.fillStyle = '#151b25'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = '600 20px Inter'
  ctx.fillStyle = '#eef3fa'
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
  ctx.strokeStyle = '#394555'
  for (let t = 0; t <= end; t += Math.max(1, Math.ceil(end / 12))) {
    ctx.fillText(t, x(t), 75)
    ctx.beginPath()
    ctx.moveTo(x(t), 85)
    ctx.lineTo(x(t), canvas.height / 2 - 25)
    ctx.stroke()
  }
  labels.forEach((id, i) => ctx.fillText(id, 40, 113 + i * 42))
  for (const [a, b, id] of run.spans) {
    ctx.fillStyle = id === 'K' ? '#d781dc' : id === 'idle' ? '#708096' : color(id.slice(1))
    ctx.fillRect(x(a), 93 + labels.indexOf(id) * 42, Math.max(1, x(b) - x(a)), 30)
  }
  download('cpu-timeline.png', { url: canvas.toDataURL() })
}
export function playback(action) {
  if (!$('#scrub')) return
  if (action === 'gantt-png') return saveTimeline()
  const targets = { first: 0, prev: tick - 1, next: tick + 1, end }
  if (action in targets) jump(targets[action])
  if (action === 'totals') {
    totals = !totals
    $('[data-action=totals]').textContent = totals ? 'Live state' : 'Final metrics'
    seek(tick)
  }
  if (action === 'play') {
    if (timer) return stop()
    if (tick === end) seek(0)
    $('[data-action=play]').innerHTML = icon('pause')
    icons()
    const speed = +$('#speed').value
    timer = setInterval(() => seek(tick + Math.ceil(speed / 8)), 450 / Math.min(8, speed))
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
