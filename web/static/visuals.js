import { $, btn, ib, panel, chip, table, color, colors, esc, plot, axis } from './ui.js'

const tickButton = (t, label, cls = '') => `<button class="${cls}" data-tick="${t}">${label}</button>`
export function detail(mode, run, model, player) {
  const content = '<div id="detail"></div>'
  if (mode === 'sync') return panel('Semaphores', content)
  if (mode === 'cpu') return ''
  if (mode === 'memory')
    return panel(
      'Physical memory',
      content + player,
      `<span class="badge">${run.config.replace.toUpperCase()} · ${run.config.frames} frames</span>`,
    )
  if (mode === 'disk')
    return panel(
      'Disk head path',
      '<div id="plot"></div>' + content + player,
      ib('png', 'download', 'Save PNG'),
    )
  const markers = run.events.filter(([, m]) => /^(DEADLOCK|RECOVER)/.test(m))
  return (
    panel(
      'Resource allocation',
      '<div class="graph"><div id="plot"></div>' + content + '</div>' + player,
      ib('png', 'download', 'Save PNG'),
    ) +
    panel(
      'Detection & recovery',
      '<div class="markers">' +
        (markers.map(([t, m]) => tickButton(t, esc(m))).join('') || 'No deadlocks reported.') +
        '</div>',
    )
  )
}

let path
export function prepare(mode, run, model) {
  if (mode !== 'disk') return
  let x = run.config.head
  path = [[0, x]]
  for (const r of model.disk) {
    const duration = Math.ceil((r.move * run.config['seek-cost']) / run.config['seek-speed'])
    path.push([r.t, x])
    if (r.move > Math.abs(r.cyl - x)) {
      const via = r.move === x + r.cyl ? 0 : run.config.cylinders - 1
      path.push([r.t + (duration * Math.abs(via - x)) / r.move, via])
    }
    x = r.cyl
    path.push([r.t + duration, x], [r.done, x])
  }
}

function disk(run, s) {
  const i = path.findLastIndex(([t]) => t <= s.tick)
  const [t, x] = path[i],
    [next, y] = path[i + 1] || [t + 1, x]
  const point = [s.tick, x + ((y - x) * (s.tick - t)) / (next - t)]
  const current = s.disk.at(-1)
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
      { type: 'line', data: path, symbol: 'none', lineStyle: { color: '#49596d', type: 'dashed' } },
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
        data: s.disk.map((r) => [
          r.t + Math.ceil((r.move * run.config['seek-cost']) / run.config['seek-speed']),
          r.cyl,
        ]),
        itemStyle: { color: colors[2] },
      },
    ],
  })
  $('#detail').innerHTML = `<div class="chips">Head ≈ ${Math.round(point[1])} &nbsp; · &nbsp; Serving
    ${current?.done > s.tick ? chip(current.pid) + ' ' + current.kind + ' → ' + current.cyl : 'Idle'} &nbsp; · &nbsp; Pending
    ${s.pending.map((r) => chip(r.pid) + ' ' + r.cyl).join(' ') || 'None'}</div>
    <div class="markers">Service order ${modelDiskButtons(s)}</div>`
}
const modelDiskButtons = (s) => s.disk.map((r) => tickButton(r.t, r.cyl)).join('')

function memory(run, model, s) {
  if (!run.config.paging) return '<p>Enable paging and run the simulation to inspect frames.</p>'
  const clock = run.config.replace === 'clock'
  const first = Math.max(0, s.access.length - 30)
  const refs = model.access.slice(first, first + 60)
  return `<div class="markers">References ${
    refs
      .map((r) =>
        tickButton(
          r.t,
          'P' + r.pid + ' · ' + r.page + ' ' + (r.fault ? 'F' : 'H'),
          (r.fault ? 'fault' : 'hit') + (r.t === s.tick ? ' now' : ''),
        ),
      )
      .join('') || 'None'
  }</div>
    <div class="pad subtle">F = fault · H = hit · One entry per reference, including a single entry for a fault and retry.</div>
    <div class="frame-grid">${s.frames
      .map(
        (f, i) => `<div style="--c:${color(f?.pid)}" class="${clock && s.hand === i ? 'hand' : ''}">
      Frame ${i} ${clock && s.hand === i ? '← hand' : ''}<strong>${f ? 'P' + f.pid + ' · page ' + f.page : 'Free'}</strong>
      ${!f ? '—' : f.loading ? 'Loading' : (f.retry ? 'Reserved · ' : '') + (clock ? 'Bit ' + f.bit : run.config.replace === 'fifo' ? 'Loaded t=' + f.loaded : 'Age ' + (s.tick - f.last))}</div>`,
      )
      .join('')}</div>
    <div class="pad">${esc(run.events.slice(0, s.event).findLast(([, m]) => /FAULT|installed/.test(m))?.[1] || 'No faults yet')}</div>`
}

// Explain a snapshot by showing the Work vector after feasible FIFO grants.
// Deadlock highlighting itself is taken only from ossim's detection messages.
function workVector(resources, ids) {
  const rs = [...resources.values()],
    work = rs.map((r) => r.available)
  const queues = rs.map((r) => [...r.wait])
  const release = (id) =>
    rs.forEach((r, i) => {
      work[i] += r.held[id] || 0
    })
  for (const id of ids) if (!queues.some((q) => q.includes(+id))) release(id)
  let changed
  do {
    changed = false
    queues.forEach((q, i) => {
      while (q.length && rs[i].need[q[0]] <= work[i]) {
        release(q.shift())
        changed = true
      }
    })
  } while (changed)
  return work
}
function graph(run, s) {
  const before = s.detection?.t === s.tick
  const { resources, dead } = before ? s.detection : s
  const nodes = [],
    links = [],
    ids = Object.keys(s.processes)
  function node(id, label, x, i, n, red) {
    nodes.push({
      id,
      name: label,
      x,
      y: (360 * (i + 1)) / (n + 1),
      symbol: x ? 'rect' : 'circle',
      symbolSize: Math.max(19, Math.min(49, 245 / n)),
      itemStyle: { color: red ? '#fc7b8b' : x ? colors[1] : color(id.slice(1)) },
    })
  }
  ids.forEach((id, i) => node('P' + id, 'P' + id, 0, i, ids.length, dead.includes(+id)))
  let index = 0
  const rows = []
  const work = workVector(resources, ids)
  for (const [key, r] of resources) {
    const id = 'R' + index
    node(id, key, 320, index++, resources.size, false)
    for (const pid of ids) {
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
            lineStyle: {
              color: isNeed ? '#ff957d' : colors[0],
              type: isNeed ? 'dashed' : 'solid',
              curveness: 0.08,
            },
          })
      }
    }
    rows.push([
      esc(key),
      r.available,
      work[index - 1],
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
        label: { show: true, color: '#101724', fontWeight: 700 },
        edgeLabel: { show: true, formatter: '{c}', color: '#fff', backgroundColor: '#1c2631' },
      },
    ],
  })
  $('#detail').innerHTML =
    `<div class="pad">${before ? 'At detection, before recovery' : dead.length ? 'Deadlocked' : 'After tick ' + s.tick}
    <p class="subtle">Solid → held · Dashed → requested<br>Entries show held / requested units. Work estimates free units after feasible FIFO grants and completions.</p></div>` +
    (rows.length
      ? table(['Resource', 'Free', 'Work', ...ids.map(chip)], rows)
      : '<p>No resources declared.</p>')
}
export function renderDetail(mode, run, model, s) {
  if (mode === 'sync')
    $('#detail').innerHTML =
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
  if (mode === 'memory') $('#detail').innerHTML = memory(run, model, s)
  if (mode === 'disk') disk(run, s)
  if (mode === 'deadlock') graph(run, s)
}
