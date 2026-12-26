export const $ = (selector) => document.querySelector(selector)
export const boot = JSON.parse($('#boot').textContent)
export const colors = [
  '#52e1bf',
  '#a78aff',
  '#62afff',
  '#ffbb65',
  '#fa8398',
  '#53d6ef',
  '#dc89ed',
  '#a5d779',
]
export const color = (id) => colors[(+id - 1) % colors.length] || '#9aa8bb'
export const esc = (value) =>
  String(value ?? '—').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
export const icon = (name) => `<i data-lucide="${name}"></i>`
export const icons = () => lucide.createIcons()
export const btn = (action, label, symbol = '', style = '', extra = '') =>
  `<button type="button" data-action="${action}" class="${style}" ${extra}>${symbol ? icon(symbol) : ''}${label}</button>`
export const ib = (action, symbol, title) =>
  btn(action, '', symbol, 'icon', `aria-label="${title}" title="${title}"`)
export const options = (values, current, labels = {}) =>
  values
    .map(
      (v) =>
        `<option value="${esc(v)}" ${v == current ? 'selected' : ''}>${esc(labels[v] ?? v)}</option>`,
    )
    .join('')
export const table = (
  headers,
  rows,
) => `<div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
export const chip = (id) => `<span class="chip" style="--c:${color(id)}">P${+id}</span>`
export const panel = (label, body, tools = '', cls = '') =>
  `<article class="${cls}"><div class="row panel-head"><h3>${label}</h3>${tools}</div>${body}</article>`
export const toast = (msg) => {
  const el = $('#toast')
  el.textContent = msg
  el.hidden = false
  clearTimeout(el.timer)
  el.timer = setTimeout(() => (el.hidden = true), 2600)
}
export async function api(name, data = {}) {
  const response = await fetch('/api/' + name + '/', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': $('[name=csrfmiddlewaretoken]').value,
    },
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Server returned ' + response.status + '. Check the Django console.')
  const obj = await response.json()
  if (!response.ok) throw Error(obj.error)
  return obj
}
export function modal(title, body) {
  $('#modal').innerHTML = `<div class="row"><h2>${title}</h2>${ib('close', 'x', 'Close')}</div>${body}`
  if (!$('dialog').open) $('dialog').showModal()
  icons()
}
export function download(name, text) {
  const a = document.createElement('a')
  a.download = name
  a.href =
    typeof text === 'string' ? URL.createObjectURL(new Blob([text], { type: 'text/plain' })) : text.url
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function csv(rows) {
  if (!rows.length) return ''
  const keys = Object.keys(rows[0])
  const quote = (v) =>
    '"' +
    String(v ?? '')
      .replace(/^[=+@\t\r]|^-(?!\d)/, "'$&")
      .replaceAll('"', '""') +
    '"'
  return [keys, ...rows.map((row) => keys.map((k) => row[k]))]
    .map((row) => row.map(quote).join(','))
    .join('\r\n')
}
export function terminal(result) {
  $('#terminal pre').textContent = [result]
    .flat()
    .map((r) => '$ ' + r.command + '\n' + r.output)
    .join('\n')
}
let chart
export function plot(opts) {
  if (chart?.getDom() !== $('#plot')) {
    chart?.dispose()
    chart = echarts.init($('#plot'))
  }
  chart.setOption(
    {
      animation: false,
      color: colors,
      textStyle: { fontFamily: 'Inter', color: '#adbacb' },
      grid: { left: 60, right: 32, top: 40, bottom: 55 },
      tooltip: { trigger: 'axis', renderMode: 'richText' },
      ...opts,
    },
    true,
  )
}
export function savePlot() {
  if (chart)
    download('ossim-chart.png', { url: chart.getDataURL({ pixelRatio: 2, backgroundColor: '#151c26' }) })
}
window.addEventListener('resize', () => chart?.resize())
export const axis = {
  axisLine: { lineStyle: { color: '#394552' } },
  splitLine: { lineStyle: { color: '#273240' } },
  axisLabel: { color: '#9caabd' },
  nameLocation: 'middle',
  nameGap: 32,
}
