import { detect } from './walkthrough.js'
import { bufferState, schedulerPanel, levelHistory } from './scheduling.js'
import { memoryPanel, showMemory } from './memory.js?v=2'
import { $, btn, ib, panel, chip, table, color, colors, esc, plot, axis } from './ui.js'

const tickButton = (t, label, cls = '') => `<button class="${cls}" data-tick="${t}">${label}</button>`
export function detail(mode, run, model, player) {
  const content = '<div id="detail"></div>'
  if (mode === 'sync') return panel('Semaphores', content) + schedulerPanel(run)
  if (mode === 'cpu') return schedulerPanel(run)
  if (mode === 'memory') return memoryPanel(run, player)
  if (mode === 'disk')
    return (
      panel(
        'Disk head path',
        player + '<div id="seek"></div><div id="plot"></div>' + content,
        ib('png', 'download', 'Save PNG'),
      ) +
      panel(
        'Request selection',
        '<div id="dispatches"></div>',
        `<span class="mono">${run.config.disk.toUpperCase()}</span>`,
      )
    )
  const detection = mode === 'detection'
  const markers = model.steps
    .map(({ decision, after }, i) => {
      const { t, formed } = decision
      const formation =
        !after && formed < t && model.steps[i - 1]?.decision.t !== t
          ? tickButton(formed, `Formed · t=${formed}`)
          : ''
      const detected = model.steps[i - 1]?.more ? 'Recheck' : 'Detected'
      const title = after ? 'After recovery · P' + decision.victim : detected
      return formation + `<button data-step="${i}">${title} · t=${t}</button>`
    })
    .join('')
  const interval = run.config['deadlock-every']
  const empty = !interval ? 'Detection disabled' : 'No deadlock reported during this run.'
  const policy = run.config.recover === 'off' ? 'Report only' : run.config.recover
  return (
    panel(
      detection ? 'Detection walkthrough' : 'Recovery timeline',
      `${player}${detection ? '' : '<div class="recovery-nav">' + (markers || empty) + '</div>'}
    <div class="graph recovery"><div><div id="plot"></div>
      <div class="resource-key"><span>Allocated</span><span>Requested</span></div></div>
      ${content}</div>`,
      `<span class="subtle">${run.config.sched.toUpperCase()} · ${policy}</span>` +
        btn('linked', detection ? 'Open recovery' : 'Inspect detection', 'arrow-right', 'compact') +
        ib('png', 'download', 'Save PNG'),
    ) + (detection ? panel('Work history', '<div id="work"></div>') : '')
  )
}

let path
export function prepare(mode, run, model) {
  if (mode !== 'disk') return
  let x = run.config.head
  path = [[0, x]]
  let dir = run.config.direction === 'up' ? 1 : -1
  for (const r of model.disk) {
    r.from = x
    const behind = (r.cyl - x) * dir < 0
    const direction = dir === 1 ? 'up' : 'down'
    const edge = dir === 1 ? run.config.cylinders - 1 : 0
    r.reason = {
      fcfs: 'Oldest queued request',
      sstf: 'Shortest seek · ' + r.move + ' cylinders',
      scan: behind ? 'Reverse at ' + edge : 'Nearest going ' + direction,
      clook: behind
        ? 'Wrap to ' + (dir === 1 ? 'lowest' : 'highest') + ' request'
        : 'Nearest going ' + direction,
    }[run.config.disk]
    if (behind && run.config.disk === 'scan') dir = -dir
    const duration = Math.ceil((r.move * run.config['seek-cost']) / run.config['seek-speed'])
    path.push([r.t, x])
    if (r.move > Math.abs(r.cyl - x)) {
      const via = r.move === x + r.cyl ? 0 : run.config.cylinders - 1
      r.via = via
      path.push([r.t + (duration * Math.abs(via - x)) / r.move, via])
    }
    x = r.cyl
    path.push([r.t + duration, x], [r.done, x])
    r.pathEnd = path.length - 1
  }
}

function diskTrack(run, model, s, position) {
  const current = model.disk[s.disk.length - 1]
  const active = current?.done > s.tick
  const next = model.disk[s.disk.length]
  const max = run.config.cylinders - 1
  const left = (x) => (100 * x) / (max || 1) + '%'
  const movement = s.disk.reduce((sum, r) => sum + r.move, 0)
  const completed = s.disk.filter((r) => r.done <= s.tick)
  const faults = completed.filter((r) => r.kind === 'page-in')
  const mean = (rs, field) =>
    rs.length ? (rs.reduce((sum, r) => sum + r[field] - r.submitted, 0) / rs.length).toFixed(2) : '—'
  const values = {
    disk_requests: completed.length,
    head_movement: movement,
    avg_disk_wait: mean(completed, 't'),
    avg_fault_service: mean(faults, 'done'),
  }
  for (const [key, val] of Object.entries(values)) $(`[data-metric="${key}"]`).textContent = val
  const currentLine = current
    ? `${chip(current.pid)} ${current.from} → ${current.via != null ? current.via + ' → ' : ''}${current.cyl} · ${current.move} cylinders · ${current.reason}`
    : 'Initial head · ' + run.config.head
  const upcoming = next && next.t <= s.tick
  const arrivals = current
    ? [...model.disk, ...model.pending]
        .filter((r) => r.submitted > current.t && r.submitted <= Math.min(s.tick, current.done))
        .sort((a, b) => a.submitted - b.submitted)
    : []
  const wait = s.pending
    .map((r) => {
      const chosen = upcoming && next.pid === r.pid && next.cyl === r.cyl
      return `<span data-arrival="${r.submitted}" class="${chosen ? 'picked' : ''}">P${r.pid} · ${r.cyl} <small>Δ ${Math.abs(r.cyl - Math.round(position))}</small></span>`
    })
    .join('')
  $('#seek').innerHTML =
    `<div class="row"><b>${currentLine}</b><span>${upcoming ? 'Next · ' + next.cyl + ' · ' + next.reason : active ? 'Serving until t=' + current.done : next ? 'Next dispatch at t=' + next.t : 'No further dispatches'}</span></div>
    <div class="rail"><small>0</small><small>${max}</small>
    ${s.pending.map((r) => `<i data-arrival="${r.submitted}" style="left:${left(r.cyl)}" title="P${r.pid} · ${r.cyl}"></i>`).join('')}
    <b style="left:${left(position)}">${Math.round(position)}</b></div>
    <div class="policy-order"><strong>Pending · Δ from head</strong>${wait || 'Empty'}</div>
    ${arrivals.length ? `<div class="policy-order arrivals"><strong>Arrived during service</strong>${arrivals.map((r) => `<span>t=${r.submitted} · P${r.pid} → ${r.cyl}</span>`).join('')}</div>` : ''}`
  if (model.animate && current) {
    const duration = 1250 / Number($('#speed').value)
    const keyframes = [{ left: left(current.from) }]
    if (current.via != null && current.move)
      keyframes.push({
        left: left(current.via),
        offset: Math.abs(current.via - current.from) / current.move,
      })
    keyframes.push({ left: left(position) })
    $('#seek .rail b').animate(keyframes, { duration })
    for (const el of document.querySelectorAll('#seek [data-arrival]')) {
      const fraction = (Number(el.dataset.arrival) - current.t) / (current.done - current.t)
      if (fraction > 0)
        el.animate([{ opacity: 0 }, { opacity: 1 }], {
          delay: fraction * duration,
          duration: 120,
          fill: 'backwards',
        })
    }
    for (const [i, el] of document.querySelectorAll('#seek .arrivals span').entries()) {
      const progress = (arrivals[i].submitted - current.t) / (current.done - current.t)
      el.animate(
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { delay: duration * progress, duration: 140, fill: 'backwards' },
      )
    }
  }
}
function disk(run, model, s) {
  const last = model.guided ? (model.disk[s.disk.length - 1]?.pathEnd ?? 0) : path.length - 1
  const i = path.findLastIndex(([t], index) => index <= last && t <= s.tick)
  const [t, x] = path[i],
    [next, y] = i < last ? path[i + 1] : [t + 1, x]
  const point = [s.tick, x + ((y - x) * (s.tick - t)) / (next - t)]
  const current = s.disk.at(-1)
  diskTrack(run, model, s, point[1])
  plot({
    xAxis: { ...axis, type: 'value', min: 0, max: +run.summary.ticks, name: 'Tick' },
    yAxis: {
      ...axis,
      type: 'value',
      min: 0,
      max: run.config.cylinders - 1,
      name: 'Cylinder',
      nameGap: 42,
    },
    series: [
      {
        type: 'line',
        data: model.guided ? [] : path,
        symbol: 'none',
        lineStyle: { color: '#98a4b5', type: 'dashed' },
      },
      {
        type: 'line',
        data: [...path.slice(0, i + 1), point],
        symbol: 'none',
        lineStyle: { color: colors[0], width: 3 },
      },
      { type: 'scatter', symbolSize: 12, data: [point], itemStyle: { color: colors[0] } },
      {
        type: 'scatter',
        symbolSize: 7,
        data: s.disk
          .filter((r) => r.done <= s.tick)
          .map((r) => [
            r.t + Math.ceil((r.move * run.config['seek-cost']) / run.config['seek-speed']),
            r.cyl,
          ]),
        itemStyle: { color: colors[2] },
      },
    ],
  })
  const served = model.disk.slice(0, s.disk.length)
  $('#detail').innerHTML =
    `<div class="markers">Service order ${served.map((r) => tickButton(r.t, r.cyl, r.t === current?.t ? 'now' : '')).join('') || '—'}</div>`
  const queued = s.pending.map((r) => [
    chip(r.pid),
    r.kind,
    r.cyl,
    r.submitted,
    s.tick - r.submitted,
    'Queued',
    '—',
  ])
  const history = served
    .slice(-100)
    .reverse()
    .map((r) => [
      chip(r.pid),
      r.kind,
      r.from + ' → ' + r.cyl,
      r.submitted,
      r.t - r.submitted,
      tickButton(r.t, `t=${r.t} · ${r.reason}`, r.done > s.tick ? 'now' : ''),
      r.done,
    ])
  $('#dispatches').innerHTML =
    table(
      ['PID', 'Type', 'Cylinder', 'Queued at', 'Wait (ticks)', 'Selected at · reason', 'Due'],
      [...queued, ...history],
    ) +
    `<p class="subtle">${{ fcfs: 'Arrival order breaks ties.', sstf: 'Equal distances favor the older request.', scan: 'The head reaches the edge before reversing.', clook: 'The wrap counts toward head movement.' }[run.config.disk]}${served.length > 100 ? ' Showing the last 100 selections.' : ''}</p>`
}

function detector(model, s, check) {
  const ids = Object.values(s.processes).map((p) => p.pid)
  const names = [...s.resources.keys()],
    rs = [...s.resources.values()]
  const vector = (values) => '[' + values.join(', ') + ']'
  const available = rs.map((r) => r.available)
  if (!rs.length) {
    $('#detail').innerHTML = '<p>No resources declared.</p>'
    $('#work').innerHTML = ''
    return
  }
  const rows = ids.map((id) => [
    chip(id),
    vector(rs.map((r) => r.held[id] || 0)),
    vector(rs.map((r) => r.need[id] || 0)),
    !check
      ? '—'
      : check.finished.has(id)
        ? 'True'
        : check.stuck?.includes(id)
          ? '<b class="FAIL">Stuck</b>'
          : 'False',
  ])
  const status = check
    ? `<h3>${esc(check.title)}</h3><p>${esc(check.note)}</p>`
    : model.guided
      ? '<h3>Choose a snapshot</h3><p>Next step loads the selected resource state and initializes Work.</p>'
      : '<h3>Resource snapshot</h3><p>Switch to Step-by-step to test this state.</p>'
  $('#detail').innerHTML = `<div class="decision">${status}
    <div class="vectors"><span>${names.map(esc).join(' · ')}</span><span>Available <b>${vector(available)}</b></span><span>Work <b>${check ? vector(check.work) : '—'}</b></span></div></div>
    ${table(['PID', 'Allocation', 'Request', 'Finish'], rows)}
    <p class="subtle">Rows show the original snapshot. The graph removes hypothetical completions. Red marks the final deadlocked set.</p>`
  if (check?.pid) $('#detail tbody').rows[ids.indexOf(check.pid)].classList.add('examined')
  const progress = check ? model.points.slice(1, model.index + 1) : []
  $('#work').innerHTML = progress.length
    ? table(
        ['Step', 'Operation', 'Work', 'Finished'],
        progress
          .reverse()
          .map(({ check: c }, i) => [
            model.index - i,
            esc(c.title),
            vector(c.work),
            [...c.finished].map((id) => 'P' + id).join(', ') || '—',
          ]),
      )
    : '<p>Work changes appear here as each process is checked.</p>'
}
function selection(run, step) {
  const { before, victim, policy, lost, formed, t, grants } = step.decision
  const resources = [...before.resources]
  const candidates = before.dead.map((pid) => {
    const held = resources.reduce((sum, [, r]) => sum + (r.held[pid] || 0), 0)
    return { pid, held, cpu: before.processes[pid].cpu }
  })
  const chosen = candidates.find((p) => p.pid === victim)
  const delay = `Detected at t=${t} · ${t - formed} tick${t - formed === 1 ? '' : 's'} after formation`
  if (!chosen)
    return `<h3>Deadlock reported</h3><p>${delay}</p>
    <div class="chips">${before.dead.map(chip).join('')}</div>
    <p>Recovery is off. Select Min-work or Max-held and run again to release resources.</p>`

  const label = chip(victim) + ' (' + esc(run.processes[victim - 1].name) + ')'
  if (step.after) {
    const freed = resources
      .filter(([, r]) => r.held[victim])
      .map(([key, r]) => esc(key) + ' × ' + r.held[victim])
    const outcome = grants.map((g) => [chip(g.pid), esc(g.resource), g.units])
    return `<h3>${label} aborted</h3>
      <p>${lost} CPU tick${lost === 1 ? '' : 's'} lost · Released ${freed.join(', ') || '0 units'}</p>
      ${outcome.length ? table(['Granted to', 'Resource', 'Units'], outcome) : '<p>No new grants.</p>'}
      ${run.config.rerun ? `<p>P${victim} starts again from its first operation at t=${t + 1}.</p>` : ''}
      <p class="outcome">${step.more ? 'Deadlock persists. Step forward to see the next selection.' : 'Recheck complete · No deadlock remains.'}</p>`
  }
  const key = policy === 'min-work' ? 'cpu' : 'held'
  const rule = key === 'cpu' ? 'Least CPU time' : 'Most units held'
  const tie = candidates.filter((p) => p[key] === chosen[key]).length > 1
  const rows = candidates.map((p) => [
    chip(p.pid),
    esc(run.processes[p.pid - 1].name),
    p.cpu,
    p.held,
    p.pid === victim ? '<b class="victim">Victim</b>' : '',
  ])
  return `<h3>Victim selection</h3><p>${delay}</p>
    ${table(['PID', 'Name', 'CPU ticks', 'Held', ''], rows)}
    <p>${label} · ${rule}${tie ? ' · Lowest PID breaks the tie' : ''}</p>`
}

function recoveryMetrics(model, s) {
  let kills = 0,
    lost = 0,
    delay = 0
  const checks = new Set()
  for (const item of model.steps) {
    if (item.state.event > s.event) break
    const { t, formed } = item.decision
    if (item.after) continue
    if (item.decision.killEvent <= s.event) {
      kills++
      lost += item.decision.lost
    }
    if (!checks.has(t)) {
      checks.add(t)
      delay += t - formed
    }
  }
  $('[data-metric=deadlocks]').textContent = checks.size
  $('[data-metric=kills]').textContent = kills
  $('[data-metric=lost_work]').textContent = lost
  $('[data-metric=avg_detect_delay]').textContent = checks.size ? (delay / checks.size).toFixed(2) : '—'
}
function graph(run, model, s, detection) {
  if (!detection) recoveryMetrics(model, s)
  const check = model.point?.check
  const resources = s.resources
  const dead = check ? check.stuck || [] : s.dead
  const { step } = model
  const nav = $('.recovery-nav')
  if (nav) {
    const current = nav.querySelector('[aria-current]')
    const active = step
      ? nav.querySelector(`[data-step="${model.steps.indexOf(step)}"]`)
      : nav.querySelector(`[data-tick="${s.tick}"]`)
    if (current !== active) {
      current?.removeAttribute('aria-current')
      if (active) {
        active.setAttribute('aria-current', 'step')
        nav.scrollLeft = active.offsetLeft - nav.clientWidth / 2 + active.offsetWidth / 2
        nav.scrollTop = active.offsetTop - nav.clientHeight / 2 + active.offsetHeight / 2
      }
    }
  }
  const nodes = [],
    links = [],
    ids = Object.keys(s.processes)
  function node(id, label, x, i, n, red) {
    const pid = x ? null : +id.slice(1)
    const aborted = pid && s.processes[pid].aborted
    const victim =
      pid &&
      (detection ? check?.pid === pid : model.point?.phase !== 'detect' && step?.decision.victim === pid)
    nodes.push({
      id,
      name: label,
      x,
      y: (360 * (i + 1)) / (n + 1),
      symbol: x ? 'rect' : 'circle',
      symbolSize: Math.max(19, Math.min(49, 245 / n)),
      itemStyle: {
        color: check?.finished.has(pid)
          ? '#657386'
          : aborted
            ? '#657386'
            : red
              ? '#b63143'
              : x
                ? colors[1]
                : color(pid),
        borderWidth: victim ? 3 : 0,
        borderColor: '#ffd18c',
      },
    })
  }
  ids.forEach((id, i) => node('P' + id, 'P' + id, 0, i, ids.length, dead.includes(+id)))
  let index = 0
  const rows = []
  const work = detection ? null : detect(resources, ids.map(Number)).at(-1).work
  for (const [key, r] of resources) {
    const id = 'R' + index
    node(id, key, 320, index++, resources.size, false)
    for (const pid of ids) {
      if (check?.finished.has(+pid)) continue
      const p = 'P' + pid
      for (const [source, target, value, isNeed] of [
        [id, p, r.held[pid], false],
        [p, id, r.need[pid], true],
      ]) {
        if (value)
          links.push({
            source,
            target,
            value,
            label: { color: isNeed ? '#963812' : '#183f9c' },
            lineStyle: {
              color: isNeed ? '#be562d' : colors[0],
              type: isNeed ? 'dashed' : 'solid',
              curveness: 0.08,
            },
          })
      }
    }
    if (!detection)
      rows.push([
        esc(key),
        r.available,
        work[index - 1],
        r.wait.map((pid) => chip(pid)).join(' → ') || '—',
        ...ids.map((pid) => (r.held[pid] || 0) + ' / ' + (r.need[pid] || 0)),
      ])
  }
  plot({
    tooltip: { trigger: 'item', renderMode: 'richText' },
    series: [
      {
        type: 'graph',
        layout: 'none',
        data: nodes,
        links,
        roam: true,
        left: 50,
        right: 50,
        top: 40,
        bottom: 40,
        edgeSymbol: ['none', 'arrow'],
        edgeSymbolSize: 9,
        lineStyle: { width: 2, opacity: 0.85 },
        label: { show: true, color: '#fff', fontWeight: 700 },
        edgeLabel: {
          show: true,
          formatter: '{c}',
          fontSize: 14,
          fontWeight: 700,
          backgroundColor: '#fff',
          padding: [1, 3],
        },
      },
    ],
  })
  if (detection) return detector(model, s, check)
  const interval = run.config['deadlock-every']
  const next = interval && interval * (1 + Math.floor(s.tick / interval))
  const nextCheck = interval && next < +run.summary.ticks ? 'Next check at t=' + next : ''
  const forming = model.steps.find((item) => !item.after && item.decision.formed === s.tick)
  const title = forming
    ? 'Deadlock formed'
    : dead.length
      ? 'Deadlock reported'
      : s.tick === +run.summary.ticks
        ? 'Run ended'
        : 'Resource queues'
  const event = model.point
  const status =
    event?.phase === 'detect'
      ? `<h3>Deadlock detected</h3><p>${step.decision.t - step.decision.formed} ticks after formation · ${s.dead.map(chip).join(' ')}</p>
    <p>${step.decision.victim ? 'Next event compares eligible victims.' : 'Report only. No victim will be aborted.'}</p>`
      : step
        ? selection(run, step)
        : event
          ? `<h3>${esc(event.title)}</h3><p>${event.formed ? 'Deadlock formed. ' : ''}${event.initial ? 'Step through resource requests in trace order.' : nextCheck || 'Tick ' + s.tick}</p>`
          : `<h3>${title}</h3>
    <p>${nextCheck || 'Tick ' + s.tick} · ${run.config.paging ? 'Paging on' : 'Paging off'}</p>`
  $('#detail').innerHTML =
    `<div class="decision">${status}</div>` +
    (rows.length
      ? table(['Resource', 'Free', 'Work', 'FIFO queue', ...ids.map(chip)], rows) +
        '<p class="subtle">Each PID shows held / requested units. Work estimates free units after feasible completions.</p>'
      : '<p>This workload declares no resources.</p>')
}
export function renderDetail(mode, run, model, s) {
  if ($('#levels')) $('#levels').innerHTML = levelHistory(run, s)
  if (mode === 'sync')
    $('#detail').innerHTML =
      bufferState(s) +
      table(
        ['Semaphore', 'Value', 'Blocked processes'],
        [...s.sem].map(([name, q]) => [esc(name), q.value, q.wait.map(chip).join(' ') || '—']),
      ) +
      '<div class="markers">' +
      (run.events
        .slice(0, s.event)
        .map(([t, m], i) => [t, m, model.visibleAt[i]])
        .filter(([, m]) => /^P\d+ (wait|signal)\(/.test(m))
        .reverse()
        .map(([t, m, visible]) =>
          tickButton(visible, 't=' + t + ' ' + esc(m), visible === s.tick ? 'now' : ''),
        )
        .join('') || 'No semaphore operations yet.') +
      '</div>'
  if (mode === 'memory') showMemory(run, model, s)
  if (mode === 'disk') disk(run, model, s)
  if (mode === 'deadlock' || mode === 'detection') graph(run, model, s, mode === 'detection')
}
