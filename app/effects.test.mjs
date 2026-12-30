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

const { default: Scene, tenCells } = load('src/scene/Scene.tsx', {
  react: React, './ny.svg?raw': read('src/scene/ny.svg'), './se.svg?raw': read('src/scene/se.svg'),
})
const { default: Relay } = load('src/components/Relay.tsx', {
  react: React, '../scene/Scene': Scene, './OrderBook': ({ kind, markup }) => markup && 'book-' + kind, './Percent': ({ text }) => text,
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
  assert.match(skeleton, /class="view evening" aria-hidden="true"/)
  assert.match(skeleton, /class="to-seoul" href="#seoul" tabindex="-1"/)
  assert.equal(skeleton.replace('sheet waiting', 'sheet'), before.replaceAll('aria-hidden="false"', 'aria-hidden="true"').replace('tabindex="0"', 'tabindex="-1"'))
  assert.match(app.html(), /class="pager">.*role="status">.*12\/25<\/time> 불러오는 중.*다음<\/button>/)
  app.request.resolve({ ...seed, date: '2026-12-25' })
  await new Promise(setImmediate)
  assert.doesNotMatch(app.html(), /sheet waiting|불러오는 중/)
  assert.match(app.html(), /최근 자료 보기/)
})

test('한 날짜 줄에서 이동하고 밝은 상세에는 제목 반복 없이 두 지표와 실제 경로를 둔다', async t => {
  const app = openApp(t, { target: null, latest: { ...seed, date: '2026-12-30', status: 'pending' } })
  await new Promise(setImmediate)
  const html = app.html()
  assert.match(html, /class="pager"><button[^>]*>이전<\/button>.*12월 30일 수요일<\/time>.*<button[^>]*>다음<\/button>/)
  assert.equal(html.match(/class="pager"/g).length, 1)
  assert.doesNotMatch(html, /class="(night|cond|claim|panel)"|2026년 12월 30일 기록/)
  const details = html.split('자세히 보기')[1]
  assert.match(details, /뉴욕 지표.*book-ny.*다음 날 코스피 시가.*book-kr.*뉴욕 자료 기준 보기.*공유하기.*지난 밤들.*정보 제공용/)
  assert.ok(details.includes(seed.tail))
  assert.ok(!details.includes(seed.head.cond) && !details.includes(seed.head.claim))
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
  const css = read('src/index.css') + read('src/scene/scene.css')
  for (const rule of ['dawn 4.6s', '.moving .horizon{position:sticky', '.moving .morning svg', '.moving .evening svg', '.view-status{position:sticky', 'pointer-events:none',
    '.moving .horizon{height:calc(100dvh - var(--top))}', '.scene-copy .together{white-space:nowrap',
    'prefers-reduced-transparency:reduce', 'prefers-reduced-motion:reduce', 'scale(.95)', '.waiting :is(.stamp span,.order-book,.book-note,.tail)::after',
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

const scene = (overrides, latest = true) => renderToStaticMarkup(jsx.jsx(Scene, { latest, day: { ...seed, ...overrides }, waiting: false }))

test('열 칸은 반올림한 백분율이 아닌 표본 수의 나머지 순으로 배분한다', () => {
  assert.deepEqual(tenCells({ up: 184, flat: 280, down: 99, n: 563 }),
    ['up','up','up','flat','flat','flat','flat','flat','down','down'])
  for (let up = 0; up <= 40; up++) for (let flat = 0; flat <= 40 - up; flat++) {
    const cells = tenCells({ up, flat, down: 40 - up - flat, n: 40 })
    assert.equal(cells.length, 10)
    assert.ok(Math.abs(cells.filter(z => z === 'up').length - up / 4) < 1)
  }
})

test('종가 절댓값, 보합 경계와 결측 지수를 구분한다', () => {
  const us = { SOXX: [.07, -.009], QQQ: [0, .008], SPY: [0, .003] }
  assert.match(scene({ us }), /반도체 주식이 내렸어요.*data-tone="down">-0.90%/)
  us.SOXX = null
  assert.match(scene({ us }), /나스닥100이 올랐어요.*data-tone="up">\+0.80%/)
  us.QQQ = [0, -.00304]
  assert.doesNotMatch(scene({ us }), /뉴욕이 잠잠했어요/)
  us.SOXX = [0, 0]
  assert.match(scene({ us }), /뉴욕이 잠잠했어요.*나스닥100.*data-tone="flat">-0.30%/)
  assert.match(scene({ us: {} }), /뉴욕 자료를 기다리고 있어요/)
  assert.match(scene({ us: {} }, false), /비교할 뉴욕 자료가 없어요/)
  assert.match(scene({ us: {}, freq: null }), /비교할 뉴욕 자료가 없어요/)
})

test('개장 전에는 기록만, 이후에는 시가와 마감 순으로 실제 결과를 표시한다', () => {
  assert.match(scene({ freq: { n: 40, up: 5, flat: 7, down: 28 } }), /올라서 12%.*그대로 18%/)
  const pending = scene({ status: 'pending' })
  assert.ok(pending.replace(/<[^>]+>/g, '').includes(seed.head.claim))
  assert.match(pending, /<span class="together">10번 중 6번<\/span>/)
  assert.match(pending, /<span class="together">예측은 아니에요\.<\/span>/)
  assert.match(pending, /서울 아침 보기/)
  assert.doesNotMatch(pending, /data-match="true"/)
  const open = scene({ status: 'filled', open: .0082 })
  assert.match(open, /코스피는 .*\+0.82%<\/strong>로<\/span> 시작했어요/)
  assert.match(open, /data-tone="up" data-match="true"/)
  assert.match(open, /예측은 아니에요/)
  const done = scene({ status: 'done', open: .0082, close: -.013 })
  assert.match(done, /-1.30%<\/strong>로<\/span> 마감했어요/)
  assert.match(done, /data-tone="down" data-match="true"/)
  assert.match(scene({ status: 'closed', freq: null }), /<h2>휴장<\/h2>/)
  assert.doesNotMatch(scene({ freq: { n: 29 } }), /class="ten"/)
})

function mockScene(companyHeight = 0) {
  const events = {}
  const node = () => ({
    style: { setProperty(k, v) { this[k] = v } }, dataset: {},
    addEventListener(k, fn) { events[k] = fn }, removeEventListener(k) { delete events[k] },
  })
  const media = { ...node(), matches: false }
  const window = { ...node(), innerHeight: 800, scrollY: 0, ResizeObserver: class { observe() {} disconnect() {} },
    matchMedia: () => media, scrollTo(x, y) { this.scrollY = y }, requestAnimationFrame(fn) { fn() } }
  const stage = node(), link = node(), copy = { offsetHeight: 320 }, cells = Array.from({ length: 10 }, node)
  const hill = { ...node(), getAttribute: key => key === 'fill' ? '#6fa58b' : null }
  const document = { querySelector: s => ({ offsetHeight: s === '.dx-bar' ? companyHeight : 48 }) }
  let moving, focused
  const morning = { focus() { focused = true }, getBoundingClientRect: () => ({ top: 800 - window.scrollY }) }
  const root = { ...node(), getBoundingClientRect: () => ({ top: 48 + companyHeight - window.scrollY }),
    classList: { toggle(_, v) { moving = v }, remove() { moving = false } },
    querySelector: s => ({ '.horizon': stage, '.to-seoul': link, '.morning': morning }[s]),
    querySelectorAll: s => ({ '.ten i': cells, '.scene-copy': [copy], '.morning svg [fill]': [hill] }[s]) }
  const { installScene } = load('src/scene/scroll.js', {}, {
    window, document,
    ResizeObserver: window.ResizeObserver, requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame() {},
  })
  const cleanup = installScene(root)
  function seek(p) {
    window.scrollY = companyHeight + parseFloat(root.style['--travel']) * p
    events.scroll()
    return stage.style
  }
  return { window, document, link, root, events, stage, copy, media, cells, hill, cleanup, seek, get moving() { return moving }, get focused() { return focused } }
}

test('스크롤로 사라지는 웹 회사 줄은 고정 장면 높이에서 빼지 않는다', () => {
  const { window, root, events, cleanup } = mockScene(49)
  for (const height of [844, 750, 844]) {
    window.innerHeight = height
    window.scrollY = 0
    events.resize()
    assert.equal(parseFloat(root.style['--room']) + parseFloat(root.style['--top']), height)
    events.click({ preventDefault() {} })
    assert.ok(window.scrollY > 0 && window.scrollY <= height * .9)
  }
  cleanup()
})

test('앱과 웹에서 노을은 35% 이상, 글 없는 구간은 15% 이하이고 도시가 이어진다', t => {
  for (const offset of [0, 49]) {
    const { seek, stage, cleanup } = mockScene(offset)
    let empty = 0, twilight = 0, lowest = 0
    for (let i = 0; i <= 1000; i++) {
      const style = seek(i / 1000)
      const phase = stage.dataset.phase
      if (i === 0 || i === 1000) assert.equal(phase, i === 0 ? 'night' : 'day')
      if (phase === 'dawn') empty++
      if (style['--night-sky'] < .95 && style['--day-sky'] < .95) twilight++
      lowest = Math.max(lowest, Math.min(parseFloat(stage.style['--ny']), parseFloat(stage.style['--se'])))
    }
    assert.ok(twilight >= 350, `중간 하늘 ${twilight / 10}%`)
    assert.ok(empty <= 150, `글 없는 구간 ${empty / 10}%`)
    assert.ok(lowest <= 40, `두 도시가 모두 ${lowest}% 내려감`)
    t.diagnostic(`${offset ? '웹' : '앱'} 중간 하늘 ${twilight / 10}%, 글 없음 ${empty / 10}%`)
    assert.equal(seek(.15)['--night-sky'], 1)
    assert.ok(seek(.2)['--night-sky'] < 1)
    assert.ok(seek(.45)['--day-sky'] < 1e-9)
    assert.equal(seek(.65)['--day-sky'], 1)
    cleanup()
  }
})

test('높이 844px에서 60px씩 내려도 노을과 산 위의 해를 함께 지난다', () => {
  const { window, events, stage, cleanup } = mockScene(49)
  window.innerHeight = 844
  events.resize()
  let sunset = 0, sunrise = 0
  for (window.scrollY = 0; window.scrollY < 844; window.scrollY += 60) {
    events.scroll()
    const sky = stage.style
    if (sky['--night-sky'] < .95 && sky['--day-sky'] < .95) sunset++
    if (sky['--day-sky'] < .5 && parseFloat(sky['--se']) < 66 && parseFloat(sky['--sun']) < 90) sunrise++
  }
  assert.ok(sunset >= 4 && sunrise >= 1)
  cleanup()
})

test('달이 진 뒤 해가 산 위로 떠오르고 아침 글 다음에 열 칸이 찬다', () => {
  const { seek, stage, cells, hill, cleanup } = mockScene()
  assert.equal(hill.style['--day-fill'], '#6fa58b')
  assert.equal(parseFloat(seek(.36)['--leave']), 0)
  assert.ok(parseFloat(seek(.4)['--leave']) < 0)
  assert.ok(parseFloat(seek(.46)['--leave']) <= -100)
  assert.ok(parseFloat(seek(.36)['--moon']) >= 100)
  assert.ok(parseFloat(seek(.36)['--sun']) >= 100)
  assert.ok(parseFloat(seek(.45)['--sun']) < 100)
  assert.equal(stage.dataset.phase, 'night')
  assert.ok(parseFloat(seek(.45)['--light']) < 1e-9)
  seek(.5)
  assert.equal(stage.dataset.phase, 'dawn')
  for (let i = 500; i <= 610; i++) {
    seek(i / 1000)
    if (stage.dataset.phase === 'day') break
    assert.equal(cells[0].style['--grow'], .15)
  }
  assert.equal(stage.dataset.phase, 'day')
  assert.ok(parseFloat(stage.style['--sun']) < 50)
  seek(.61)
  assert.ok(cells[0].style['--grow'] > .15)
  assert.equal(seek(.65)['--light'], '100%')
  seek(.919)
  assert.ok(cells.every(cell => cell.style['--grow'] === 1))
  cleanup()
})

test('서울 바로가기는 산보다 먼저 숨고 기존 초점만 유지한다', () => {
  const mock = mockScene()
  const { document, link, seek, stage, events, cleanup } = mock
  assert.match(read('src/scene/scene.css'), /\.moving .*\[data-shortcut=hide\] \.to-seoul:not\(:focus\)\{visibility:hidden;pointer-events:none\}/)
  assert.ok(parseFloat(seek(.25)['--se']) >= 100)
  assert.equal(stage.dataset.shortcut, 'hide')
  events.click({ preventDefault() {} })
  assert.ok(!mock.focused)
  seek(0)
  assert.equal(stage.dataset.shortcut, 'show')
  document.activeElement = link
  seek(.5)
  events.click({ preventDefault() {} })
  assert.ok(mock.focused)
  cleanup()
})

test('전환 구간, 바로가기, 역방향, 동작 줄이기와 큰 글자의 정적 배치', () => {
  const mock = mockScene()
  const { window, events, stage, copy, media, cells, cleanup } = mock
  assert.equal(stage.dataset.phase, 'night')
  mock.seek(.5)
  assert.equal(stage.dataset.phase, 'dawn')
  mock.seek(.1)
  events.click({ preventDefault() {} })
  assert.ok(mock.focused && window.scrollY <= 720)
  assert.equal(stage.dataset.phase, 'day')
  assert.ok(cells.every(cell => cell.style['--grow'] === 1))
  window.scrollY = 0
  events.scroll()
  assert.equal(stage.dataset.phase, 'night')
  media.matches = true
  events.change()
  assert.equal(mock.moving, false)
  events.click({ preventDefault() {} })
  assert.equal(window.scrollY, 752)
  media.matches = false
  copy.offsetHeight = 730
  events.resize()
  assert.equal(mock.moving, false)
  cleanup()
  assert.deepEqual(events, {})
})

test('밤과 아침의 본문과 등락색은 노을이 섞여도 대비가 4.5 이상이다', t => {
  const css = read('src/scene/scene.css')
  const rgb = hex => hex.match(/../g).map(x => parseInt(x, 16))
  function light(color) {
    const [r, g, b] = color.map(x => x <= 10 ? x / 3294.6 : ((x / 255 + .055) / 1.055) ** 2.4)
    return .2126 * r + .7152 * g + .0722 * b + .05
  }
  const overlay = css.match(/\.evening::after\{[^}]*#(\w{8})/)[1]
  const [r,g,b,a] = rgb(overlay)
  const night = rgb(css.match(/\.evening::before\{[^}]*#(\w{6})\)/)[1])
    .map((v, i) => Math.ceil(v + ([r,g,b][i] - v) * a / 255))
  const stops = selector => css.split(selector)[1].split('}')[0].match(/#[a-f0-9]{6}/gi).map(x => rgb(x.slice(1)))
  const dawn = stops('.moving .horizon{position:sticky')
  const day = stops('.morning::before{background:')
  const bounds = (colors, fn) => colors[0].map((_, i) => fn(...colors.map(c => c[i])))
  const mix = (base, over, alpha) => base.map((v, i) => v + (over[i] - v) * alpha)
  const palette = view => {
    const rule = css.split('.' + view + '{color:')[1].split('}')[0]
    const colors = rule.replace('white', '#ffffff').match(/#[a-f0-9]{6}/gi)
    assert.equal(colors.length, 4)
    return colors.map(color => light(rgb(color.slice(1))))
  }
  const bright = Math.min(...palette('evening')), dark = Math.max(...palette('morning'))
  const dayMin = bounds(day, Math.min), dayMax = bounds(day, Math.max)
  let minimum = Math.min(bright / light(night), light(dayMin) / dark)
  const { stage, copy, seek, cleanup } = mockScene()
  assert.equal(stage.style['--copy-end'], copy.offsetHeight + 'px')
  assert.match(css, /#[a-f0-9]{6} var\(--copy-end\)/)
  const nightMax = bounds(stops('.evening::before{background:'), Math.max)
  const duskMax = bounds(dawn.slice(0, 2), Math.max), duskMin = bounds(dawn, Math.min)
  for (let i = 0; i <= 1000; i++) {
    const style = seek(i / 1000)
    const n = style['--night-sky'], d = style['--day-sky']
    if (stage.dataset.phase === 'night') {
      const sky = mix(mix(duskMax, nightMax, n), [r,g,b], n * a / 255)
      minimum = Math.min(minimum, bright / light(mix(sky, dayMax, d).map(Math.ceil)))
    } else if (stage.dataset.phase === 'day') {
      assert.equal(n, 0)
      minimum = Math.min(minimum, light(mix(duskMin, dayMin, d).map(Math.floor)) / dark)
    }
  }
  cleanup()
  t.diagnostic(`최저 대비 ${minimum.toFixed(2)}:1`)
  assert.ok(minimum >= 4.5)
})
