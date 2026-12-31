import {
  $,
  boot,
  icon,
  btn,
  ib,
  options,
  table,
  chip,
  panel,
  esc,
  icons,
  toast,
  api,
  modal,
  download,
  csv,
  terminal,
  savePlot,
} from './ui.js'
import {
  showSimulation,
  stop,
  playback,
  jump,
  jumpToStep,
  jumpToEvent,
  currentTick,
  currentPosition,
} from './simulation.js'
import { toolsPage, toolAction, leaveTools, getSource, setSource } from './tools.js'

const modules = {
  overview: ['Overview', 'layout-dashboard'],
  cpu: ['CPU Scheduling', 'cpu', 'arrivals.txt', {}, 'sched'],
  sync: ['Synchronization', 'workflow', 'producer_consumer.txt', { quantum: 2 }, 'sched'],
  memory: [
    'Virtual Memory',
    'memory-stick',
    'clock_check.txt',
    { paging: true, replace: 'clock' },
    'replace',
  ],
  disk: ['Disk Scheduling', 'hard-drive', 'disk_textbook.txt', { head: 53, sched: 'fcfs' }, 'disk'],
  detection: [
    'Deadlock Detection',
    'network',
    'recover_textbook.txt',
    { sched: 'fcfs', 'deadlock-every': 5, recover: 'min-work', 'max-ticks': 60 },
    'recover',
  ],
  deadlock: [
    'Deadlock Recovery',
    'git-fork',
    'deadlock.txt',
    { quantum: 2, 'deadlock-every': 5, recover: 'min-work', 'max-ticks': 60 },
    'recover',
  ],
  workload: ['Workload Studio', 'file-code-2'],
  experiment: ['Experiment Lab', 'flask-conical'],
  validate: ['Validation', 'list-checks'],
}
const fields = {
  cpu: ['workload', 'sched', 'quantum', 'cpus', 'paging'],
  sync: ['workload', 'sched', 'quantum', 'paging'],
  memory: ['workload', 'replace', 'frames', 'paging'],
  disk: ['workload', 'disk', 'head', 'direction'],
  detection: ['workload', 'deadlock-every', 'recover', 'quantum'],
  deadlock: ['workload', 'deadlock-every', 'recover', 'quantum', 'cpus', 'rerun'],
}
const labels = {
  sched: 'Scheduler',
  quantum: 'Quantum',
  paging: 'Paging',
  workload: 'Workload',
  replace: 'Replacement',
  disk: 'Disk policy',
  direction: 'Direction',
  head: 'Initial head',
  frames: 'Frames',
  cylinders: 'Cylinders',
  recover: 'Recovery',
  'deadlock-every': 'Detect every',
  'seek-cost': 'Seek cost',
  'seek-speed': 'Seek speed',
  'transfer-cost': 'Transfer cost',
  'max-ticks': 'Max ticks',
  cpus: 'CPUs',
  rerun: 'Rerun victims',
  'check-cost': 'Cost per check',
}
const names = {
  rr: 'Round Robin',
  fcfs: 'FCFS',
  sjf: 'SJF',
  srtf: 'SRTF',
  prio: 'Priority',
  mlfq: 'MLFQ',
  fifo: 'FIFO',
  lru: 'LRU',
  clock: 'Clock',
  scan: 'SCAN',
  sstf: 'SSTF',
  clook: 'C-LOOK',
  off: 'Report only',
  'min-work': 'Min-work',
  'max-held': 'Max-held',
  up: 'Up',
  down: 'Down',
  custom: 'Editor text',
}
let mode,
  cfg,
  workload,
  result,
  revision = 0,
  selected
const sessions = {}
const links = (keys) =>
  keys.map((key) => btn('go', modules[key][0], modules[key][1], '', `data-module="${key}"`)).join('')
$('nav').innerHTML =
  links(['overview']) +
  '<h4>Simulator</h4>' +
  links(Object.keys(fields)) +
  '<h4>Tools</h4>' +
  links(['workload', 'experiment', 'validate'])
const title = (name, actions = '') =>
  ($('#title').innerHTML = `<h1>${name}</h1><div class="actions">${actions}</div>`)
function control(key) {
  const value = key === 'workload' ? workload : cfg[key]
  const values = key === 'workload' ? [...boot.samples, 'custom'] : boot.policies[key]
  const ticks = ['quantum', 'deadlock-every', 'max-ticks', 'check-cost'].includes(key)
  const widget = values
    ? `<select data-key="${key}">${options(values, value, names)}</select>`
    : typeof value === 'boolean'
      ? `<input data-key="${key}" type="checkbox" role="switch" ${value ? 'checked' : ''}><span>${value ? 'On' : 'Off'}</span>`
      : `<input data-key="${key}" type="number" value="${value}" min="${key === 'cpus' ? 1 : 0}" ${key === 'cpus' ? 'max="16"' : ''}>${ticks ? '<span>ticks</span>' : ''}`
  return `<label class="field ${key}">${labels[key]}<div>${widget}</div></label>`
}
function controls() {
  $('#controls').innerHTML =
    `<article class="controls">${fields[mode].map(control).join('')}${btn('settings', 'Options', 'sliders-horizontal')}</article>`
  icons()
}
function payload() {
  return { config: { ...cfg }, module: mode, workload, source: workload === 'custom' ? getSource() : '' }
}
function dirty() {
  $('#notice').textContent = 'Settings changed. Run the simulation to refresh the results.'
}
document.addEventListener('change', (e) => {
  const key = e.target.dataset.key
  if (!key) return
  if (e.target.closest('dialog')) {
    if (e.target.type === 'checkbox') e.target.nextElementSibling.textContent = e.target.checked ? 'On' : 'Off'
    return
  }
  update(e.target)
  if (mode === 'cpu' && key === 'workload' && workload === 'mlfq_check.txt') {
    Object.assign(cfg, { sched: 'mlfq', quantum: 2, paging: false })
    controls()
    $('#notice').textContent = 'MLFQ demo selected · quantum 2, paging off. Run to refresh.'
    return
  }
  if (['deadlock', 'detection'].includes(mode) && key === 'workload') {
    const preset = {
      'deadlock.txt': ['rr', 2],
      'philosophers.txt': ['rr', 1],
      'recover_textbook.txt': ['fcfs', 1],
    }[workload]
    if (preset) {
      const [sched, quantum] = preset
      Object.assign(cfg, { sched, quantum, paging: false })
      controls()
      $('#notice').textContent =
        `Demo settings applied · ${names[sched]}${sched === 'rr' ? ' q=' + quantum : ''}, paging off. Run to refresh.`
      return
    }
  }
  dirty()
})
function update(input) {
  const key = input.dataset.key
  if (key === 'workload') workload = input.value
  else
    cfg[key] =
      input.type === 'checkbox'
        ? input.checked
        : input.type === 'number'
          ? input.valueAsNumber
          : input.value
  if (input.type === 'checkbox') input.nextElementSibling.textContent = input.checked ? 'On' : 'Off'
}
async function run(save = true, at) {
  const epoch = ++revision,
    data = payload()
  const button = $('[data-action=run]')
  button.disabled = true
  stop()
  $('#notice').textContent = ''
  try {
    const output = await api('run', { ...data, save })
    if (epoch !== revision) return
    result = output
    terminal(output)
    showSimulation(mode, result, at)
    if (JSON.stringify(data) !== JSON.stringify(payload())) dirty()
    else if (save && ['cpu', 'sync'].includes(mode)) toast('Ready at tick 0 · Press Play to begin')
  } finally {
    button.disabled = false
  }
}
function historyRows(rows) {
  return rows.length
    ? table(
        ['Workload', 'Module', 'Policy', 'Ticks', 'Started', ''],
        rows.map((r) => [
          esc(r.workload),
          modules[r.module][0],
          names[r.config[modules[r.module][4]]],
          +r.summary.ticks,
          new Date(r.created).toLocaleString(),
          btn('restore', 'Replay', 'rotate-ccw', 'compact', `data-id="${r.id}"`),
        ]),
      )
    : '<p>Run a simulation to save it here. Automatic previews are excluded.</p>'
}
const examples = [
  ['cpu', 'Arrivals and preemption'],
  ['cpu', 'MLFQ demotions and boosts', 'mlfq_check.txt', { sched: 'mlfq', quantum: 2 }],
  ['cpu', 'Six jobs on two CPUs', 'arrivals.txt', { cpus: 2 }],
  ['sync', 'Producer and consumer'],
  ['memory', 'Clock replacement'],
  ['memory', 'Two processes sharing one frame', 'paging.txt', { frames: 1 }],
  ['disk', 'Disk head movement'],
  ['disk', 'Requests arriving during a seek', 'disk_arrivals.txt', { head: 100, disk: 'sstf' }],
  ['detection', 'Work and Finish matrices'],
  ['deadlock', 'Circular wait'],
  ['deadlock', 'Two CPUs and a victim that runs again', 'deadlock.txt', { cpus: 2, rerun: true }],
  ['deadlock', 'Textbook victim selection', 'recover_textbook.txt', { sched: 'fcfs' }],
]
async function overview() {
  title('Overview', btn('go', 'Experiment Lab', 'flask-conical', '', 'data-module="experiment"'))
  const list = examples
    .map(
      (
        [key, description, file],
        i,
      ) => `<button data-action="demo" data-module="${key}" data-example="${i}">
    <span>${icon(modules[key][1])} ${modules[key][0]}</span><b>${description}</b>
    <code>${file || modules[key][2]}</code>${icon('arrow-right')}</button>`,
    )
    .join('')
  $('#view').innerHTML =
    panel('Simulation examples', `<div class="demos">${list}</div>`) +
    panel('Recent runs', '<div id="recent"></div>')
  icons()
  const { runs } = await api('history')
  if ($('#recent')) {
    $('#recent').innerHTML = historyRows(runs.slice(0, 8))
    icons()
  }
}
async function navigate(key, custom = null) {
  stop()
  leaveTools()
  revision++
  if (fields[mode]) sessions[mode] = { cfg, workload }
  mode = key
  const [name, , sample, preset] = modules[key]
  document.title = name + ' · ossim Studio'
  $('#current').textContent = name
  if (location.hash !== '#' + key) history.pushState({}, '', '#' + key)
  $('dialog').close()
  document.body.classList.remove('open')
  for (const b of document.querySelectorAll('nav button'))
    b.classList.toggle('active', b.dataset.module === key)
  $('#view').innerHTML = $('#controls').innerHTML = $('#notice').textContent = ''
  result = null
  window.scrollTo(0, 0)
  if (key === 'overview') return overview()
  if (!fields[key]) return toolsPage(key, name, title)
  // Runs saved before an option existed get its default.
  cfg = { ...boot.defaults, ...(custom?.config ?? sessions[key]?.cfg ?? preset) }
  workload = custom?.workload ?? sessions[key]?.workload ?? sample
  title(name, btn('compare', 'Compare', 'columns-2') + btn('run', 'Run simulation', 'play', 'primary'))
  controls()
  if (custom?.snapshot) {
    result = custom.snapshot
    terminal(result)
    showSimulation(key, result, custom.at)
  } else await run(!!custom?.save)
}
async function compare() {
  const epoch = revision,
    field = modules[mode][4],
    data = payload()
  const { results } = await api('compare', { ...data, field })
  if (epoch !== revision) return
  terminal(results)
  const keys = {
    sched: ['avg_waiting', 'avg_response', 'avg_turnaround', 'context_switches', 'utilization'],
    replace: ['page_faults', 'fault_rate', 'evictions', 'frame_waits', 'utilization'],
    disk: ['head_movement', 'avg_disk_wait', 'avg_fault_service', 'ticks'],
    recover: [
      'victims',
      'deadlocks',
      'kills',
      'released_units',
      'lost_work',
      'avg_detect_delay',
      'finished',
      'ticks',
    ],
  }[field]
  selected = { data, field, results }
  const rows = results.map((r) => [
    names[r.policy],
    ...keys.map((k) => esc(r.summary[k])),
    btn('open-policy', 'Open', '', 'compact', `data-policy="${r.policy}"`),
  ])
  const comparison =
    field === 'recover'
      ? `<div class="policy-compare">${results
          .filter((r) => r.policy !== 'off')
          .map(
            (r) => `<div>
    <h3>${names[r.policy]}</h3><p>${r.policy === 'min-work' ? 'Least CPU time' : 'Most units held'}</p>
    ${r.recoveries.map((v) => `<div><b>t=${v.tick} · ${chip(v.pid)}</b> · ${v.lost} CPU ticks lost<br>Released ${v.released.map(([key, n]) => esc(key) + ' × ' + n).join(', ') || '0 units'}</div>`).join('') || 'No victims'}
  </div>`,
          )
          .join('')}</div>`
      : ''
  modal(
    'Compare policies',
    `<p>${esc(workload)} · ${field === 'disk' && workload === 'disk_textbook.txt' ? 'Textbook directions (SCAN down, C-LOOK up)' : field === 'replace' ? 'Paging on' : 'Same workload and settings'}</p>` +
      comparison +
      table(['Policy', ...keys.map((k) => k.replaceAll('_', ' ')), ''], rows) +
      btn('compare-csv', 'Export CSV', 'download'),
  )
}
function toggleSidebar() {
  document.body.classList.toggle(matchMedia('(max-width: 900px)').matches ? 'open' : 'collapsed')
  window.dispatchEvent(new Event('resize'))
}
async function action(b) {
  const a = b.dataset.action,
    key = b.dataset.module
  switch (a) {
    case 'go':
      return navigate(key)
    case 'demo': {
      const [, , file, overrides] = examples[b.dataset.example]
      return navigate(key, {
        workload: file || modules[key][2],
        config: { ...boot.defaults, ...modules[key][3], ...overrides },
      })
    }
    case 'run':
      return run()
    case 'linked':
      return navigate(mode === 'detection' ? 'deadlock' : 'detection', {
        snapshot: result,
        at: currentPosition(),
        config: { ...result.config },
        workload: result.workload,
      })
    case 'settings': {
      const views = Object.keys(fields).filter((k) => k !== mode)
      const inspect = result
        ? '<div class="row"><span>Inspect current run in</span><select id="inspect">' +
          options(views, views[0], Object.fromEntries(views.map((k) => [k, modules[k][0]]))) +
          '</select>' +
          btn('inspect', 'Switch view', 'arrow-right') +
          '</div>'
        : ''
      return modal(
        'Simulation options',
        `${inspect}<div class="form">${Object.keys(cfg).map(control).join('')}</div>
        <div class="row">${btn('reset', 'Demo defaults', 'rotate-ccw') + btn('apply', 'Apply settings', 'check', 'primary')}</div>`,
      )
    }
    case 'inspect':
      return navigate($('#inspect').value, {
        snapshot: result,
        at: currentTick(),
        config: { ...result.config },
        workload: result.workload,
      })
    case 'apply':
      document.querySelectorAll('#modal [data-key]').forEach(update)
      $('dialog').close()
      controls()
      dirty()
      return
    case 'reset':
      cfg = { ...boot.defaults, ...modules[mode][3] }
      workload = modules[mode][2]
      $('dialog').close()
      controls()
      dirty()
      return
    case 'compare':
      return compare()
    case 'open-policy': {
      const { data, field } = selected
      data.config[field] = b.dataset.policy
      if (field === 'replace') data.config.paging = true
      if (field === 'disk' && data.workload === 'disk_textbook.txt')
        data.config.direction = b.dataset.policy === 'scan' ? 'down' : 'up'
      return navigate(mode, { ...data, save: true })
    }
    case 'compare-csv':
      return download(
        'comparison.csv',
        csv(selected.results.map((r) => ({ policy: r.policy, ...r.summary }))),
      )
    case 'history':
      return modal('Run history', historyRows((await api('history')).runs))
    case 'restore': {
      const item = await api('restore', { id: +b.dataset.id })
      if (
        item.workload === 'custom' ||
        !boot.samples.includes(item.workload) ||
        (await api('sample', { name: item.workload })).text !== item.source
      ) {
        setSource(item.source)
        item.workload = 'custom'
      }
      return navigate(item.module, item)
    }
    case 'close':
      return $('dialog').close()
    case 'sidebar':
      return toggleSidebar()
    case 'present':
      document.body.classList.toggle('present')
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.body.classList.contains('present'))
        await document.documentElement.requestFullscreen?.().catch(() => {})
      window.dispatchEvent(new Event('resize'))
      return
    case 'terminal':
      $('#terminal').hidden = !$('#terminal').hidden
      return
    case 'copy':
      await navigator.clipboard.writeText($('#terminal pre').textContent)
      return toast('Copied to clipboard')
    case 'download-log':
      return download('ossim.log', $('#terminal pre').textContent)
    case 'csv':
      return download('processes.csv', csv(result.processes))
    case 'png':
      return savePlot()
    case 'editor-run': {
      const k = $('#target').value
      return navigate(k, {
        workload: 'custom',
        config: { ...boot.defaults, ...modules[k][3] },
        save: true,
      })
    }
    default:
      playback(a)
      return toolAction(a, b)
  }
}
function error(e) {
  if ($('dialog').open) $('dialog').close()
  const el = $('#notice')
  el.textContent = e.message
  el.scrollIntoView({ block: 'nearest' })
}
document.addEventListener('click', (e) => {
  if (document.body.classList.contains('open') && !e.target.closest('aside')) {
    document.body.classList.remove('open')
    return
  }
  const step = e.target.closest('[data-step]')
  if (step) return jumpToStep(+step.dataset.step)
  const event = e.target.closest('[data-event]')
  if (event) return jumpToEvent(+event.dataset.event)
  const t = e.target.closest('[data-tick]')
  if (t) return jump(+t.dataset.tick, t.dataset.ref === undefined ? undefined : +t.dataset.ref)
  const b = e.target.closest('[data-action]')
  if (b) action(b).catch(error)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('#terminal').hidden = true
    document.body.classList.remove('present', 'open')
  }
  if (
    e.target.closest('input,textarea,select,dialog') ||
    $('dialog').open ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return
  if (e.key.toLowerCase() === 't') $('[data-action=terminal]').click()
  const a = { ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next' }[e.key]
  if (a && $('#scrub') && !(e.key === ' ' && e.target.closest('button'))) {
    e.preventDefault()
    playback(a)
  }
})
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) document.body.classList.remove('present')
})
const route = () =>
  navigate(Object.hasOwn(modules, location.hash.slice(1)) ? location.hash.slice(1) : 'cpu').catch(error)
window.addEventListener('popstate', route)
$('#terminal pre').textContent = 'Run a simulation to see the command and output.'
icons()
route()
