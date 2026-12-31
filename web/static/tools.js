import {
  $,
  boot,
  btn,
  ib,
  options,
  table,
  panel,
  esc,
  icons,
  toast,
  api,
  modal,
  download,
  csv,
  terminal,
  plot,
  axis,
} from './ui.js'

let source = '',
  active = 0,
  tests = [],
  output = [],
  logs = [],
  scenario,
  lab
export const getSource = () => source
export const setSource = (value) => {
  source = value
  if ($('#source')) $('#source').value = value
}
export const leaveTools = () => {
  active++
}
const genDefaults = {
  seed: 1,
  procs: 4,
  'arrive-max': 10,
  pages: 16,
  locality: 0.8,
  io: 0.3,
  disk: 0.2,
  'disk-pattern': 'random',
  'burst-min': 3,
  'burst-max': 10,
  'bursts-min': 1,
  'bursts-max': 3,
  'io-len-min': 1,
  'io-len-max': 5,
  resources: 0,
  'resource-pattern': 'cycle',
  rounds: 5,
}
const field = (key, v) =>
  `<label class="field">${key.replaceAll('-', ' ')}<div>${
    typeof v === 'string'
      ? `<select name="${key}">${options(key === 'resource-pattern' ? ['cycle', 'ordered', 'random'] : ['random', 'local'], v)}</select>`
      : `<input type="number" name="${key}" value="${v}" step="any">`
  }</div></label>`

async function editor(title, name) {
  title(
    name,
    btn('save-workload', 'Download', 'download') + btn('editor-run', 'Run workload', 'play', 'primary'),
  )
  $('#view').innerHTML = `<div class="editor">
    ${panel(
      'Workload editor',
      `<div class="row pad"><select id="sample" aria-label="Sample">${options(boot.samples, 'arrivals.txt')}</select>
      ${btn('sample', 'Load', 'folder-open')}<label class="file">Import<input type="file" id="upload" accept=".txt"></label></div>
      <textarea id="source" spellcheck="false" aria-label="Workload text"></textarea>
      <div class="row pad">Run with demo settings for <select id="target">${options(
        ['cpu', 'sync', 'memory', 'disk', 'detection', 'deadlock'],
        'cpu',
        {
          cpu: 'CPU Scheduling',
          sync: 'Synchronization',
          memory: 'Virtual Memory',
          disk: 'Disk Scheduling',
          detection: 'Deadlock Detection',
          deadlock: 'Deadlock Recovery',
        },
      )}</select></div>`,
    )}
    ${panel(
      'Generator',
      `<form class="form pad">${Object.entries(genDefaults)
        .map(([k, v]) => field(k, v))
        .join('')}</form>`,
      btn('generate', 'Generate', 'wand-sparkles'),
    )}</div>`
  $('#source').oninput = (e) => (source = e.target.value)
  $('#upload').onchange = async (e) => {
    const file = e.target.files[0]
    if (file?.size > 256000) return toast('Maximum file size is 256 KB')
    if (file) setSource(await file.text())
  }
  icons()
  if (!source) await toolAction('sample')
  else setSource(source)
}
const recoveryLab = (name, count, question) => [
  'E3 · ' + name,
  'deadlock-every',
  'recover',
  ['avg_detect_delay', 'lost_work', 'avg_turnaround', 'cpu_idle', 'deadlocks', 'kills', 'ticks'],
  count,
  question,
]
const labs = {
  quantum: [
    'CPU · Quantum sensitivity',
    'quantum',
    'sched',
    ['context_switches', 'avg_response', 'page_faults'],
    5,
    'How does the time slice affect Round Robin and MLFQ? Both use 12 frames and LRU.',
  ],
  locality: [
    'Disk · Random and local requests',
    'disk-pattern',
    'disk',
    ['head_movement', 'avg_disk_wait', 'avg_fault_service'],
    5,
    'Compare four disk policies with random and nearby file requests. Paging stays on. The head starts at cylinder 100, moving up.',
  ],
  io: [
    'E1 · I/O and scheduling',
    'io',
    'sched',
    ['avg_waiting', 'avg_response', 'context_switches', 'utilization'],
    30,
    'How does I/O probability affect the six schedulers?',
  ],
  belady: [
    'E2 · Belady’s anomaly',
    'frames',
    'replace',
    ['page_faults', 'fault_rate', 'evictions'],
    1,
    'Can adding a frame increase the number of page faults?',
  ],
  frames: [
    'E2 · Frame pressure',
    'frames',
    'replace',
    ['fault_rate', 'utilization', 'page_faults', 'frame_waits'],
    5,
    'When do six processes stop thrashing as frames increase?',
  ],
  procs: [
    'E2 · Process count',
    'procs',
    'replace',
    ['utilization', 'fault_rate', 'page_faults'],
    5,
    'How many three-page processes fit in twelve frames?',
  ],
  deadlock: recoveryLab(
    'Two resources',
    1,
    'When does the detector discover the deadlock formed at tick 12?',
  ),
  recover_textbook: recoveryLab(
    'Textbook §8.6.2',
    1,
    'How much CPU work does each victim policy discard?',
  ),
  philosophers: recoveryLab(
    'Five philosophers',
    1,
    'Does detection frequency affect lost work when all five processes tie?',
  ),
  shifted: recoveryLab(
    'Shifted philosophers',
    60,
    'How does delay change when all five arrivals move together? The first copy arrives at tick 0.',
  ),
  cycle: recoveryLab(
    'Cyclic requests',
    60,
    'How does background CPU work affect the cost of delayed recovery?',
  ),
  ordered: recoveryLab(
    'Ordered control',
    60,
    'Does acquiring the same resources in ascending order avoid deadlock?',
  ),
}
const cpuLab = (name, count, question) => [
  'E3 · ' + name,
  'deadlock-every',
  'cpus',
  ['avg_turnaround', 'avg_detect_delay', 'lost_work', 'utilization', 'kills', 'ticks'],
  count,
  question,
]
Object.assign(labs, {
  rings: cpuLab(
    'One deadlock on 1 to 8 CPUs',
    60,
    'Does the detection interval matter more with more CPUs? Checks are free and victims do not run again. Min-work.',
  ),
  repeated_cost0: cpuLab(
    'Repeated deadlocks, free checks',
    60,
    'Eight processes deadlock many times and victims run again. A check takes no time. Min-work.',
  ),
  repeated_cost1: cpuLab(
    'Repeated deadlocks, 1 tick per check',
    60,
    'The same workloads, but each check uses one tick of CPU 0. Which interval is best? Min-work.',
  ),
})
const units = {
  quantum: 'Base quantum (ticks)',
  head_movement: 'Head movement (cylinders)',
  avg_disk_wait: 'Disk wait (ticks)',
  avg_fault_service: 'Fault service (ticks)',
  avg_waiting: 'Waiting time (ticks)',
  avg_response: 'Response time (ticks)',
  utilization: 'CPU utilization (%)',
  page_faults: 'Page faults',
  fault_rate: 'Fault rate',
  frame_waits: 'Frame waits',
  avg_detect_delay: 'Detection delay (ticks)',
  lost_work: 'Lost CPU work (ticks)',
  cpu_idle: 'Idle CPU time (ticks)',
  avg_turnaround: 'Turnaround time (ticks)',
  context_switches: 'Context switches',
  deadlocks: 'Deadlocks',
  kills: 'Victims',
  ticks: 'Elapsed ticks',
  evictions: 'Evictions',
  io: 'I/O probability',
  frames: 'Frames',
  procs: 'Processes',
  'deadlock-every': 'Detection interval (ticks)',
}
function selectLab() {
  active++
  scenario = $('#scenario').value
  lab = labs[scenario]
  logs = []
  output = []
  $('#setup').innerHTML = `<p>${lab[5]}</p><div class="row pad">
    <label ${lab[4] === 1 ? 'hidden' : ''}>${scenario === 'shifted' ? 'Copies' : 'Seeds 1 to'} <input type="number" min="1" max="${Math.max(30, lab[4])}" id="seeds" value="${lab[4]}"></label>
    <select id="metric" aria-label="Metric">${options(lab[3], lab[3][0], units)}</select>
    ${boot.saved.includes(scenario) ? btn('saved', 'Load project CSV', 'folder-open') : ''}
    <span class="spacer"></span><span id="progress"></span>${btn('cancel', 'Stop', 'square')}</div>`
  $('#metric').onchange = draw
  $('#results').innerHTML = ''
  busy(false)
  icons()
}
function experiments(title, name) {
  title(name, btn('sweep', 'Run sweep', 'play', 'primary'))
  const keys = Object.keys(labs)
  $('#view').innerHTML =
    panel(
      'Experiment',
      '<div id="setup"></div>',
      `<select aria-label="Experiment" id="scenario">${options(keys, 'io', Object.fromEntries(keys.map((k) => [k, labs[k][0]])))}</select>`,
    ) + '<div id="results"></div>'
  $('#scenario').onchange = selectLab
  selectLab()
}
function busy(on) {
  $('[data-action=cancel]').hidden = !on
  $('[data-action=sweep]').disabled = on
  $('#seeds').disabled = on || lab[4] === 1
  if ($('[data-action=saved]')) $('[data-action=saved]').disabled = on
}
async function sweep(saved) {
  const seeds = saved ? 1 : +$('#seeds').value
  const limit = +$('#seeds').max
  if (!Number.isInteger(seeds) || seeds < 1 || seeds > limit)
    throw Error(`Choose a count from 1 to ${limit}.`)
  const epoch = ++active
  logs = []
  output = []
  busy(true)
  $('#results').innerHTML = ''
  try {
    for (let seed = 1; seed <= seeds; seed++) {
      $('#progress').textContent = saved ? 'Reading CSV…' : 'Batch ' + seed + ' / ' + seeds
      const result = await api('experiment', { experiment: scenario, seed, saved })
      if (epoch !== active) return
      logs.push(result)
      output.push(...result.rows)
      draw()
      terminal(logs)
    }
    $('#progress').textContent = 'Complete'
  } finally {
    if (epoch === active) busy(false)
  }
}
function draw() {
  if (!output.length) return
  const [, x, group] = lab,
    metric = $('#metric').value
  const categorical = x === 'disk-pattern'
  const xx = [...new Set(output.map((r) => r[x]))]
  if (!categorical) xx.sort((a, b) => +a - +b)
  const groups = [...new Set(output.map((r) => r[group]))]
  const series = groups.map((g, i) => ({
    name: group === 'cpus' ? g + (g === '1' ? ' CPU' : ' CPUs') : g.toUpperCase(),
    type: categorical ? 'bar' : 'line',
    barMaxWidth: 46,
    symbolSize: group === 'recover' && i === 0 ? 12 : 7,
    symbol: group === 'recover' && i === 1 ? 'rect' : 'emptyCircle',
    lineStyle: { width: 2.5, type: group === 'recover' && i === 1 ? 'dashed' : 'solid' },
    data: xx.map((n) => {
      const vals = output
        .filter((r) => r[x] === n && r[group] === g && r[metric] && Number.isFinite(+r[metric]))
        .map((r) => +r[metric])
      return [
        categorical ? n : +n,
        vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4) : null,
      ]
    }),
  }))
  const sampleColumn = scenario === 'shifted' ? ['shift'] : lab[4] === 1 ? [] : ['seed']
  $('#results').innerHTML =
    panel(
      units[metric] + ' · mean across runs',
      '<div id="plot"></div>',
      ib('png', 'download', 'Download PNG'),
    ) +
    panel(
      output.length + ' runs',
      table(
        [...sampleColumn, x, group, ...lab[3]],
        output.map((r) => [...sampleColumn, x, group, ...lab[3]].map((k) => esc(r[k]))),
      ),
      btn('lab-csv', 'CSV', 'download'),
    )
  plot({
    legend: { type: 'scroll', textStyle: { color: '#35435b' } },
    grid: { left: 82, right: 32, top: 45, bottom: 55 },
    xAxis: categorical
      ? { ...axis, type: 'category', data: xx }
      : { ...axis, type: 'value', min: +xx[0], max: +xx.at(-1), name: units[x] },
    yAxis: { ...axis, type: 'value', name: units[metric], nameGap: 55 },
    series,
  })
  icons()
}
function checks(title, name) {
  title(name, btn('validate', 'Run make test', 'play', 'primary'))
  $('#view').innerHTML =
    panel(
      'Test suite',
      '<div id="checks"></div>',
      `<input type="search" id="test-search" placeholder="Search checks" aria-label="Search checks">
      <select aria-label="Test status" id="filter">${options(['All', 'PASS', 'FAIL', 'SKIP'], 'All')}</select>`,
    ) +
    panel(
      'Hand-computed checks',
      '<div class="markers">' +
        boot.checks.map((k) => btn('check', esc(k), 'file-text', '', `data-file="${esc(k)}"`)).join('') +
        '</div>',
    )
  $('#filter').onchange = filter
  $('#test-search').oninput = filter
  filter()
  icons()
}
function filter() {
  const query = $('#test-search').value.trim().toLowerCase()
  const rows = tests.filter(
    ([state, label]) =>
      ($('#filter').value === 'All' || state === $('#filter').value) &&
      label.toLowerCase().includes(query),
  )
  $('#checks').innerHTML = tests.length
    ? '<div class="chips">' +
      ['PASS', 'FAIL', 'SKIP'].map((k) => k + ' ' + tests.filter(([s]) => s === k).length).join(' · ') +
      '</div>' +
      table(
        ['Status', 'Check'],
        rows.map(([s, n]) => [`<b class="${s}">${s}</b>`, esc(n)]),
      )
    : '<p>Run the repository test suite to see individual checks here.</p>'
}
export const toolsPage = (mode, name, title) =>
  ({ workload: editor, experiment: experiments, validate: checks })[mode](title, name)
export async function toolAction(a, b) {
  const epoch = active
  if (['generate', 'sample', 'sweep', 'saved', 'validate'].includes(a)) $('#notice').textContent = ''
  if (a === 'generate') {
    const data = Object.fromEntries(new FormData($('form')))
    for (const k in data) if (typeof genDefaults[k] === 'number') data[k] = Number(data[k])
    const r = await api('generate', data)
    if (epoch === active) {
      terminal(r)
      setSource(r.output)
    }
  }
  if (a === 'sample') {
    const r = await api('sample', { name: $('#sample').value })
    if (epoch === active) setSource(r.text)
  }
  if (a === 'save-workload') download('custom.txt', source)
  if (a === 'sweep' || a === 'saved') return sweep(a === 'saved')
  if (a === 'cancel') {
    active++
    busy(false)
    $('#progress').textContent = 'Stopped'
  }
  if (a === 'lab-csv') download(scenario + '.csv', csv(output))
  if (a === 'check')
    modal(
      esc(b.dataset.file) + '.md',
      '<pre>' + esc((await api('check', { name: b.dataset.file })).text) + '</pre>',
    )
  if (a === 'validate') {
    b.disabled = true
    $('#checks').innerHTML = '<p>Running make test…</p>'
    try {
      const r = await api('validate')
      tests = r.tests
      if (epoch !== active) return
      terminal(r)
      filter()
      if (r.status || !tests.length)
        throw Error('Test suite returned an error. Open Terminal to inspect the output.')
    } finally {
      b.disabled = false
    }
  }
}
