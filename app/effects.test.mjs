import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as jsx from 'react/jsx-runtime'
import React from 'react'
import ShallowRenderer from 'react-shallow-renderer'
import { renderToStaticMarkup } from 'react-dom/server'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
function load(path, imports = {}, globals = {}) {
  const exports = {}
  const js = ts.transpileModule(read(path), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } })
  const modules = { 'react/jsx-runtime': jsx, ...imports }
  new Function('exports', 'require', ...Object.keys(globals), js.outputText)(exports, key => modules[key], ...Object.values(globals))
  return exports
}
const seed = JSON.parse(read('src/seed.json'))
const storage = new Map()
const data = load('src/lib/data.ts', { '../seed.json': seed }, {
  localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
})
const origin = 'https://kospi.ditoaxis.com'
const ait = sdk => load('src/lib/ait.ts', { './data': data, '@apps-in-toss/web-framework': sdk })

const { default: Relay } = load('src/components/Relay.tsx', {
  react: React, './OrderBook': () => null, './Percent': ({ text }) => text,
})

function openApp(t, { target = seed.date, dates = [], latest = seed } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const effects = []
  const request = Promise.withResolvers()
  const { default: App } = load('src/App.tsx', {
    react: { ...React, useEffect: fn => effects.push(fn) },
    './lib/data': { cachedLatest: () => seed, dateFromPath: () => target, fetchDay: () => request.promise,
      fetchLatest: async () => latest, fetchIndex: async () => dates },
    './components/Relay': Relay, './components/BottomSheet': ({ children }) => children,
    './components/BannerAd': () => null, './components/TdsButton': () => null,
  }, { history: { pushState() {} } })
  const renderer = new ShallowRenderer()
  renderer.render(jsx.jsx(App, {}))
  const cleanups = effects.splice(0).map(run => run())
  t.after(() => cleanups.forEach(fn => fn?.()))
  const tree = () => renderer.getRenderOutput()
  const card = () => React.Children.toArray(tree().props.children).find(el => el.props.className === 'card').props.children
  return { request, card, html: () => renderToStaticMarkup(tree()) }
}

test('짧은 요청은 기존 카드를 유지하고 긴 요청은 고정 줄 안에서만 알린다', async t => {
  const app = openApp(t, { target: '2026-12-25', latest: { ...seed, date: '2026-12-29' } })
  await new Promise(setImmediate)
  t.mock.timers.tick(199)
  const before = renderToStaticMarkup(app.card())
  assert.match(before, /class="sheet"/)
  t.mock.timers.tick(1)
  const skeleton = renderToStaticMarkup(app.card())
  assert.match(skeleton, /class="sheet waiting"/)
  assert.equal(skeleton.replace('sheet waiting', 'sheet').replaceAll('aria-hidden="true"', 'aria-hidden="false"'), before)
  assert.match(app.html(), /class="view-status"><p role="status">.*12\/25<\/time> 불러오는 중.*<\/p><\/div><div class="card"/)
  app.request.resolve({ ...seed, date: '2026-12-25' })
  await new Promise(setImmediate)
  assert.doesNotMatch(app.html(), /sheet waiting|불러오는 중/)
  assert.match(app.html(), /최근 자료 보기/)
})

test('최신 날짜 딥링크와 빠른 응답에는 최근 자료 버튼이나 뒤늦은 스켈레톤이 없다', async t => {
  const app = openApp(t)
  assert.doesNotMatch(app.html(), /최근 자료 보기/)
  app.request.resolve(seed)
  await new Promise(setImmediate)
  t.mock.timers.tick(300)
  assert.doesNotMatch(app.html(), /최근 자료 보기|sheet waiting/)
})

test('시가 구분이 없으면 목록과 접근성 이름에 자료 없음을 표시한다', async t => {
  const app = openApp(t, { target: null, dates: [{ d: '2026-12-25', z: null }, { d: '2026-12-24', z: 'up' }] })
  t.mock.timers.tick(1200)
  await new Promise(setImmediate)
  assert.match(app.html(), /aria-label="2026년 12월 25일, 시가 자료 없음"/)
  assert.match(app.html(), /<span>시가 자료 없음<\/span>/)
  assert.match(app.html(), /<span>시가 상승<\/span>/)
})

test('기준일은 지표별로 나누고 대기와 기존 게시값 표시를 보존한다', async t => {
  const app = openApp(t)
  const source_note = '뉴욕 자료 기준 · SOXX 2026-12-23 (기존 게시값) · QQQ 자료 대기 · SPY 기준일 미확인'
  app.request.resolve({ ...seed, source_note })
  await new Promise(setImmediate)
  app.card().props.source()
  const html = app.html()
  assert.match(html, /<dt>SOXX<\/dt><dd><span>2026-12-23<\/span> \(기존 게시값\)<\/dd>/)
  assert.match(html, /<dt>QQQ<\/dt><dd><span>자료 대기<\/span><\/dd>/)
  assert.match(html, /<dt>SPY<\/dt><dd><span>기준일 미확인<\/span><\/dd>/)
})

test('기준일 일부를 해석할 수 없으면 원문 전체를 보여준다', async t => {
  const app = openApp(t)
  const source_note = '뉴욕 자료 기준 · SOXX 2026-12-23 · 다른 형식'
  app.request.resolve({ ...seed, source_note })
  await new Promise(setImmediate)
  app.card().props.source()
  assert.ok(app.html().includes('<p>' + source_note + '</p>'))
})

test('최신 자료와 날짜, 목록, 공유 이미지, 시드는 모두 최종 도메인으로 요청한다', async t => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url.split('?')[0])
    return { ok: true, json: async () => url.includes('index.json') ? [seed.date] : seed }
  })
  await data.fetchLatest()
  await data.fetchDay(seed.date)
  assert.deepEqual(await data.fetchIndex(), [{ d: seed.date, z: null }])
  await ait({ getTossShareLink: (_, url) => urls.push(url), share() {} }).shareRelay(seed)
  assert.deepEqual(urls, ['latest.json', 'days/' + seed.date + '.json', 'index.json', seed.date + '/relay.png'].map(p => origin + '/' + p))
  assert.ok(read('scripts/gen-seed.mjs').includes(origin + '/latest.json'))
})

test('공유 취소는 복사나 성공으로 바뀌지 않는다', async () => {
  let copies = 0
  const sdk = { share() { throw new DOMException('cancel', 'AbortError') }, setClipboardText() { copies++ } }
  assert.equal(await ait(sdk).shareRelay(seed), 'cancelled')
  assert.equal(copies, 0)
})

test('늦은 갱신과 다른 날짜의 응답은 기존 기록을 바꾸지 않는다', async t => {
  let response = { ...seed, date: '2030-10-15' }
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => response }))
  await data.fetchLatest()
  response = seed
  await assert.rejects(data.fetchLatest(), /Invalid latest date/)
  await assert.rejects(data.fetchDay('2030-10-15'), /Unexpected date/)
  response = { ...seed, date: '2030-10-16' }
  const controller = new AbortController()
  const late = data.fetchLatest(controller.signal)
  controller.abort()
  await assert.rejects(late)
  assert.equal(data.cachedLatest().date, '2030-10-15')
  assert.deepEqual([...storage.keys()], ['relay:latest:v1'])
})

test('공유창 열기와 복사를 구분하고 다른 날짜로 이동하면 공유를 중단한다', async () => {
  const sdk = { share() {}, setClipboardText() {} }
  assert.equal(await ait(sdk).shareRelay(seed), 'opened')
  assert.equal(await ait(sdk).shareRelay(seed, () => false), 'cancelled')
  sdk.share = () => { throw Error('unsupported') }
  assert.equal(await ait(sdk).shareRelay(seed), 'copied')
  sdk.setClipboardText = () => { throw Error('unavailable') }
  assert.equal(await ait(sdk).shareRelay(seed), 'failed')
})

const motion = load('src/lib/motion.ts')
test('세로와 대각선 스크롤은 날짜를 넘기지 않는다', () => {
  assert.equal(motion.swipeStep(60, 5), 1)
  assert.equal(motion.swipeStep(-60, 5), -1)
  for (const delta of [[55, 58], [75, 150], [50, 0]]) assert.equal(motion.swipeStep(...delta), 0)
})

test('자릿수와 부호가 달라도 같은 자리 숫자와 단위는 고정한다', () => {
  const changed = (a, b) => Array.from(b, (_, i) => motion.changedDigit(a, b, i))
  assert.deepEqual(changed('+1.32%', '-1.52%'), [null, null, null, '3', null, null])
  assert.deepEqual(changed('9%', '19%'), [' ', null, null])
  const { default: Percent } = load('src/components/Percent.tsx', {
    react: { useRef: current => ({ current }), useLayoutEffect() {} }, '../lib/motion': motion,
  })
  const [final, visual] = Percent({ text: '+0.32%' }).props.children
  assert.equal(final.props.children, '+0.32%')
  assert.equal(visual.props['aria-hidden'], 'true')
})

test('막대는 첫 노출 뒤 관찰을 멈추고 날짜가 바뀌면 초기화한다', () => {
  let notify, stopped = false, reset = false
  class IntersectionObserver {
    constructor(fn) { notify = fn }
    observe() {}
    disconnect() { stopped = true }
  }
  const { observe } = load('src/lib/motion.ts', {}, { IntersectionObserver })
  const cleanup = observe({}, entry => entry.isIntersecting, 0, () => { reset = true })
  notify([{ isIntersecting: false }])
  assert.equal(stopped, false)
  notify([{ isIntersecting: true }])
  assert.equal(stopped, true)
  cleanup()
  assert.equal(reset, true)
  assert.doesNotThrow(() => motion.observe({}, () => true, 0)())
})

test('시트의 초점 순환과 바깥 누르기, Esc, 손잡이 끌기', () => {
  let closed = 0, focused
  const { default: BottomSheet } = load('src/components/BottomSheet.tsx', {
    react: { useRef: current => ({ current: current ?? { style: {} } }), useLayoutEffect() {} },
  })
  const sheet = BottomSheet({ close: () => closed++ }).props
  const buttons = [0, 1].map(n => ({ focus: () => { focused = n } }))
  const target = { querySelectorAll: () => buttons }
  for (const i of [0, 1]) {
    sheet.onKeyDown({ key: 'Tab', currentTarget: target, target: buttons[i], shiftKey: !i, preventDefault() {} })
    assert.equal(focused, 1 - i)
  }
  sheet.onClick({ target: buttons[0], currentTarget: target })
  const handle = sheet.children[0].props.children[0].props
  handle.onPointerDown({ clientY: 30, currentTarget: { setPointerCapture() {} } })
  handle.onPointerUp({ clientY: 60 })
  assert.equal(closed, 0)
  handle.onPointerUp({ clientY: 120 })
  sheet.onCancel({ preventDefault() {} })
  sheet.onClick({ target, currentTarget: target })
  assert.equal(closed, 3)
})

test('밤과 낮의 움직임, 고정 줄, 좁은 날짜 목록과 접근성 대체 규칙', () => {
  const css = read('src/index.css')
  for (const rule of ['dawn 4.6s', '.reading-day .day', '.view-status{position:sticky', 'pointer-events:none',
    'prefers-reduced-transparency:reduce', 'prefers-reduced-motion:reduce', 'scale(.95)', '.waiting :is(.cond,.panel,.stamp,.cap,.claim,.book-kr,.tail)::after',
    '.dates .tile:first-child{grid-column:1/-1', '.dates{grid-template-columns:1fr}', 'touch-action:pan-y']) {
    assert.ok(css.includes(rule), rule)
  }
  assert.doesNotMatch(css, /infinite/)
  const app = read('src/App.tsx')
  assert.match(app, /최신 자료를 못 받았어요[\s\S]*fullDate\(shown.date\)/)
  assert.match(app, /graniteEvent.addEventListener\('backEvent'/)
  assert.match(app, /window.scrollTo\(0, restore.y\)/)
  assert.match(app, /tile\?\.focus\(\{ preventScroll: true \}\)/)
})

test('동작 줄이기와 백그라운드에서는 이동 효과를 시작하지 않는다', () => {
  let runs = 0
  const node = { animate: () => ++runs }
  const document = { hidden: false }
  const media = { matches: true }
  const { animate } = load('src/lib/motion.ts', {}, { document, window: { matchMedia: () => media } })
  animate(node, [])
  media.matches = false
  document.hidden = true
  animate(node, [])
  assert.equal(runs, 0)
  document.hidden = false
  animate(node, [])
  assert.equal(runs, 1)
  assert.doesNotThrow(() => animate({}, []))
})
