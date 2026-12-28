import { $, chip, panel, options } from './ui.js'

export function memoryPanel(run, player) {
  if (!run.config.paging)
    return panel(
      'Page replacement',
      player + '<p>Enable paging and run the simulation to inspect frames.</p>',
    )
  return (
    panel(
      'Page replacement',
      player +
        `
    <div class="ref-tools row">
      <div class="key"><span>Hit</span><span>Fault</span></div>
      <div class="actions"><span id="ranges"></span><b id="ref-count"></b></div>
    </div>
    <div id="matrix" class="scroll" tabindex="0" aria-label="Frame history"></div>
    <div id="policy"></div>
    <div id="residency"></div>`,
      `<span class="mono">${run.config.replace.toUpperCase()} · ${run.config.frames} frames</span>`,
    ) +
    '<details class="inspect"><summary>Inspect page fault</summary><div id="reference"></div></details>' +
    panel('Frame wait queue', '<div id="frame-wait"></div>', '<span class="mono">FIFO</span>')
  )
}

const label = (r, multi) => (multi ? `P${r.pid}·${r.page}` : r.page)
const jump = (t, text) => `<button class="compact" data-tick="${t}">${text}</button>`

// One column per original reference. Later installs and retries advance
// the process without adding a hit column. Rebuild only the visible window.
function matrix(run, model, s, first, last, base) {
  const multi = run.processes.length > 1
  const refs = model.access.slice(first, last)
  const n = s.access.length
  const frames = []
  let change = 0
  const rows = s.frames.slice(base, base + 64).map(() => [])
  const headings = [],
    results = []
  refs.forEach((ref, j) => {
    const i = first + j
    const active = i === n - 1 ? 'current' : ''
    const done = i < n
    while (model.frameChanges[change]?.[0] <= i) {
      const [, f, val] = model.frameChanges[change++]
      frames[f] = val
    }
    headings.push(
      `<th scope="col" class="${active}"><button data-tick="${ref.t}" title="Reference ${i + 1}, P${ref.pid} page ${ref.page}, tick ${ref.t}"><small>${multi ? 'P' + ref.pid : 't=' + ref.t}</small>${ref.page}</button></th>`,
    )
    rows.forEach((row, k) => {
      const f = k + base
      const page = frames[f]
      const mark = done && f === ref.frame ? (ref.fault ? 'miss' : 'hit') : ''
      const value = !done ? '' : page ? label(page, multi) : '–'
      row.push(
        `<td class="${active} ${mark}" data-tick="${ref.t}" title="Frame ${f}, reference ${i + 1}">${value}</td>`,
      )
    })
    results.push(
      `<td class="${active}" data-tick="${ref.t}">${done ? (ref.fault ? 'Fault' : 'Hit') : ''}</td>`,
    )
  })
  return `<table class="pages"><thead><tr><th scope="col">Page</th>${headings.join('')}</tr></thead>
    <tbody>${rows.map((row, k) => `<tr><th scope="row">Frame ${base + k}</th>${row.join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">Result</th>${results.join('')}</tr></tfoot></table>`
}

function liveFrames(run, s, base) {
  const policy = run.config.replace
  return s.frames
    .slice(base, base + 64)
    .map((f, k) => {
      const hand = policy === 'clock' && base + k === s.hand
      const meta = !f
        ? 'Free'
        : f.loading
          ? 'Loading'
          : f.retry
            ? 'Awaiting retry'
            : policy === 'clock'
              ? 'Bit ' + f.bit
              : policy === 'fifo'
                ? 'Loaded t=' + f.loaded
                : 'Age ' + (s.tick - f.last)
      return `<span><b>F${base + k}</b> ${f ? label(f, true) + ' · ' : ''}${meta}${hand ? ' <strong>← hand</strong>' : ''}</span>`
    })
    .join('')
}

function policy(run, model, s) {
  const ref = s.access.at(-1)
  if (!ref) return '<p>Choose Next reference to bring the first page into memory.</p>'
  const { frame, victim, fault, scan } = ref
  const name = run.config.replace
  const action = !fault
    ? 'Hit in'
    : victim
      ? 'Replaces ' + label(victim, true) + ' in'
      : 'Loads into free'
  const title = `<b>${chip(ref.pid)} Page ${ref.page} · ${action} F${frame}</b>`
  if (name === 'clock') {
    const trail =
      scan
        ?.map((visit, i) => {
          const result = visit.bit === null ? 'reserved' : visit.bit ? '1 → 0' : '0 · evict'
          return `<span class="${i === scan.length - 1 ? 'picked' : ''}" style="--i:${Math.min(i, 12)}">F${visit.frame} · ${result}</span>`
        })
        .join('') || ''
    const why = !fault
      ? 'A hit sets the reference bit to 1.'
      : victim
        ? 'Clear each set bit. Replace the first eligible page with bit 0.'
        : 'A free frame leaves the hand in place.'
    return `<div>${title} ${why}</div><div class="policy-order ${model.animate ? 'scan' : ''}">${trail}<strong>Hand → F${s.hand}</strong></div>`
  }
  const fifo = name === 'fifo'
  const key = fifo ? 'loaded' : 'last'
  const order = s.frames
    .map((f, i) => ({ f: fault && i === frame ? victim : f, i }))
    .filter(({ f }) => f && !f.loading && !f.retry)
    .sort((a, b) => a.f[key] - b.f[key] || a.i - b.i)
  const why = victim
    ? (fifo ? 'Earliest installation' : 'Least recent use') + ' at t=' + victim[key] + '.'
    : fault
      ? 'No eviction needed.'
      : fifo
        ? 'A hit leaves the FIFO order unchanged.'
        : 'The hit updates the last-use time.'
  const strip = order
    .map(
      ({ f, i }, j) =>
        `<span class="${!j ? 'picked' : ''}">F${i} · ${label(f, true)} · t=${f[key]}</span>`,
    )
    .join(' → ')
  return `<div>${title} ${why}</div><div class="policy-order"><strong>${fifo ? 'FIFO · oldest first' : 'LRU · least recent first'}${victim ? ' before eviction' : ''}</strong>${strip || 'No eligible pages'}</div>`
}

function reference(model, s, index) {
  const ref = model.access[index]
  if (!ref) return '<p>No page reference yet.</p>'
  const title = `${chip(ref.pid)} Page <b>${ref.page}</b> · Frame ${ref.frame}`
  if (!ref.fault) return `<p>${title} · Hit at t=${ref.t}. The page was already resident.</p>`
  const r = ref.request
  const stages = [
    ['Fault', ref.t, ref.victim ? 'Evict ' + label(ref.victim, true) : 'Free frame'],
    ['Kernel', ref.t, 'Process blocked'],
    ['Disk queue', r?.submitted, 'Cylinder ' + r?.cyl],
    ['Page-in', r?.t, r?.t == null ? 'Queued' : 'Waited ' + (r.t - r.submitted) + ' ticks'],
    ['Installed', ref.installed, 'Ready to retry'],
    ['Retry', ref.retry, 'CPU resumes'],
  ]
  const current = stages.findLastIndex(([, t]) => t <= s.tick)
  return `<div class="row ref-title">${title}<span class="spacer"></span>Reference ${index + 1}</div>
    <div class="stages">${stages
      .map(
        (
          [name, t, note],
          i,
        ) => `<button ${t == null ? 'disabled' : `data-tick="${t}" data-ref="${index}"`}
      class="${i < current ? 'past' : i === current ? 'at' : ''}"><small>${t == null ? 'Pending' : 't=' + t}</small><b>${name}</b>${note}</button>`,
      )
      .join('')}</div>`
}

export function showMemory(run, model, s) {
  if (!$('#matrix')) return
  const n = s.access.length
  const total = model.access.length
  const ranges = $('#ranges')
  if (total > 40 && !ranges.firstChild) {
    const offsets = Array.from({ length: Math.ceil(total / 40) }, (_, i) => i * 40)
    const labels = Object.fromEntries(offsets.map((i) => [i, `${i + 1}–${Math.min(total, i + 40)}`]))
    ranges.innerHTML = `<select aria-label="Reference columns">${options(offsets, 0, labels)}</select>`
  }
  if (model.rangeAt !== n) {
    model.rangeAt = n
    model.range = Math.floor(Math.max(0, n - 1) / 40) * 40
  }
  const first = model.range
  if (ranges.firstChild) {
    ranges.firstChild.value = first
    ranges.firstChild.onchange = (e) => {
      model.range = +e.target.value
      showMemory(run, model, s)
    }
  }
  const last = Math.min(first + 40, total)
  const base = model.frameBase ?? Math.floor((s.access.at(-1)?.frame || 0) / 64) * 64
  $('#ref-count').textContent = `Reference ${n} / ${total}`
  $('#ref-count').hidden = model.guided
  const box = $('#matrix')
  const key = [n, base, first].join('/')
  if (box.dataset.key !== key) {
    box.dataset.key = key
    box.innerHTML = total
      ? matrix(run, model, s, first, last, base)
      : '<p>No references in this run.</p>'
    if (box.dataset.first !== String(first)) box.scrollLeft = 0
    box.dataset.first = first
    const cell = box.querySelector('thead .current')
    if (cell) {
      const x = cell.getBoundingClientRect().left - box.getBoundingClientRect().left
      if (x < 100 || x + cell.offsetWidth > box.clientWidth) box.scrollLeft += x - box.clientWidth / 2
    }
  }
  const groups = Array.from({ length: Math.ceil(s.frames.length / 64) }, (_, i) => i * 64)
  $('#residency').innerHTML =
    `<b>Live at t=${s.tick}</b>` +
    (groups.length > 1 ? `<label>First frame <select>${options(groups, base)}</select></label>` : '') +
    liveFrames(run, s, base)
  if (groups.length > 1)
    $('#residency select').onchange = (e) => {
      model.frameBase = +e.target.value
      showMemory(run, model, s)
    }
  $('#policy').innerHTML = policy(run, model, s)
  $('#reference').innerHTML = reference(model, s, model.inspectRef ?? n - 1)
  $('#frame-wait').innerHTML =
    `<div class="chips">Waiting now ${s.waiters.map((w) => chip(w.pid) + ' page ' + w.page).join(' → ') || '· Empty'}
    <span class="spacer"></span>${s.frameWaits.length} waits${s.frameWaits.length > 30 ? ' · last 30 shown' : ''}</div>` +
    (s.frameWaits.length
      ? `<div class="markers">${s.frameWaits
          .slice(-30)
          .map(
            (w) =>
              jump(w.t, `P${w.pid} · page ${w.page} waits at t=${w.t}`) +
              (w.ready == null ? '' : jump(w.ready, 'Ready at t=' + w.ready)),
          )
          .join('')}</div>`
      : '')
  const faults = s.access.filter((r) => r.fault)
  const counts = {
    mem_refs: n,
    page_faults: faults.length,
    evictions: faults.filter((r) => r.victim).length,
    fault_rate: n ? ((100 * faults.length) / n).toFixed(1) + '%' : '—',
  }
  for (const [k, v] of Object.entries(counts)) $(`[data-metric="${k}"]`).textContent = v
}
