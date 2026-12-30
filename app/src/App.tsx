import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { graniteEvent } from '@apps-in-toss/web-framework'
import { animate } from './lib/motion'
import BottomSheet from './components/BottomSheet'
import Relay from './components/Relay'
import BannerAd from './components/BannerAd'
import { cachedLatest, dateFromPath, fetchDay, fetchIndex, fetchLatest } from './lib/data'
import { haptic, shareRelay } from './lib/ait'
import type { DayRef, RelayDay } from './lib/types'

const TdsButton = lazy(() => import('./components/TdsButton'))

// TDS 청크가 어떤 이유로든 죽어도 앱 전체가 백지가 되지 않게 — 같은 치수의 일반 버튼으로 강등
class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function fmt(d: string) { return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` }
function fullDate(d: string) { return `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` }
function dateKo(iso: string) {
  const d = new Date(iso)
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${'일월화수목금토'[d.getUTCDay()]}요일`
}
const direction = { up: '상승', flat: '보합', down: '하락' }

function SourceNote({ note }: { note: string }) {
  const parts = note.replace(/^뉴욕 자료 기준\s*·\s*/, '').split('·')
  const rows = []
  for (const part of parts) {
    const match = part.trim().match(/^(SOXX|QQQ|SPY)\s+(\d{4}-\d{2}-\d{2}|자료 대기|기준일 미확인)( \(기존 게시값\))?$/)
    if (!match) return <p>{note}</p>
    const [, name, date, reused] = match
    rows.push(<div key={name}><dt>{name}</dt><dd><span>{date}</span>{reused}</dd></div>)
  }
  return <dl className="source-dates">{rows}</dl>
}

type Origin = { date: string; top: number; y: number; list: boolean; box: DOMRect; parent: Origin | null }

export default function App() {
  const initialDate = useRef(dateFromPath())
  const [latest, setLatest] = useState<RelayDay>(() => cachedLatest())
  const [day, setDay] = useState<RelayDay | null>(null)
  const [dates, setDates] = useState<DayRef[]>([])
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState<string | null>(initialDate.current)
  const [slowDate, setSlowDate] = useState<string | null>(null)
  const [dateError, setDateError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState(false)
  const [historyBusy, setHistoryBusy] = useState(true)
  const [sharing, setSharing] = useState(false)
  const [shareResult, setShareResult] = useState<'copied' | 'failed' | null>(null)
  const [loadTds, setLoadTds] = useState(false)
  const [sheet, setSheet] = useState<'source' | 'history' | null>(null)
  const [origin, setOrigin] = useState<Origin | null>(null)
  const [restore, setRestore] = useState<Origin | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const historyButton = useRef<HTMLButtonElement>(null)
  const shift = useRef(0)
  const [refresh, setRefresh] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const returnFocus = useRef<'history' | 'source' | null>(null)
  const dateRequest = useRef(0)
  const shareInFlight = useRef(false)

  useEffect(() => {
    if (!busy) { setSlowDate(null); return }
    const timer = setTimeout(() => setSlowDate(busy), 200)
    return () => clearTimeout(timer)
  }, [busy])

  useEffect(() => {
    let active = true
    const request = ++dateRequest.current

    const want = initialDate.current
    if (want) {
      fetchDay(want).then(data => {
        if (active && request === dateRequest.current) setDay(data)
      }).catch(() => {
        if (active && request === dateRequest.current) setDateError(want)
      }).finally(() => {
        if (active && request === dateRequest.current) setBusy(null)
      })
    }
    // 첫 페인트 뒤에 목록·TDS 청크
    const timer = setTimeout(() => {
      setHistoryBusy(true)
      fetchIndex().then(data => { if (active) setDates(data) }).catch(() => {
        if (active) setHistoryError(true)
      }).finally(() => { if (active) setHistoryBusy(false) })
      setLoadTds(true)
    }, 1200)
    return () => { active = false; clearTimeout(timer); ++dateRequest.current }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const request = dateRequest.current
    fetchLatest(controller.signal).then(data => {
      if (controller.signal.aborted) return
      setLatest(data)
      setStale(false)
      if (refresh && request === dateRequest.current) setDay(null)
    }).catch(() => { if (!controller.signal.aborted) setStale(true) })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false) })
    return () => controller.abort()
  }, [refresh])

  const shown = day ?? latest
  const waiting = busy !== null && busy === slowDate
  const currentDay = useRef(shown)
  currentDay.current = shown
  useLayoutEffect(() => { setShareResult(null) }, [shown])
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [shown.date])
  const index = dates.findIndex(item => item.d === shown.date)
  const previous = dates.find(item => item.d < shown.date)
  const next = index < 0 ? dates.filter(item => item.d > shown.date).pop() : dates[index - 1]

  useLayoutEffect(() => {
    if (!shift.current) return
    const animation = animate(card.current!, [{ transform: `translateX(${shift.current}px)` }, { transform: 'none' }])
    shift.current = 0
    return () => animation?.cancel()
  }, [shown])

  useLayoutEffect(() => {
    if (!origin || restore) return
    const el = card.current!
    window.scrollTo(0, 0)
    el.focus({ preventScroll: true })
    const box = el.getBoundingClientRect()
    const from = origin.box
    const animation = animate(el, [
      { transformOrigin: 'top left', transform: `translate(${from.x - box.x}px,${from.y - box.y}px) scale(${from.width / box.width},${from.height / box.height})` },
      { transformOrigin: 'top left', transform: 'none' }
    ], 380)
    return () => animation?.cancel()
  }, [origin])

  useLayoutEffect(() => {
    if (!restore) return
    window.scrollTo(0, restore.y)
    if (sheet) return
    const tile = document.querySelector<HTMLButtonElement>(`.past [data-date="${restore.date}"]`)
    tile?.focus({ preventScroll: true })
    if (tile) animate(tile, [{ transform: 'translateY(-20px)' }, { transform: 'none' }])
    setRestore(null)
  }, [restore, sheet])

  function openSheet(kind: 'source' | 'history') {
    history.pushState({ kospi: kind }, '')
    setSheet(kind)
  }

  function closeLayer() {
    if (closing.current) return
    closing.current = true
    history.back()
  }

  useLayoutEffect(() => {
    if (!sheet && returnFocus.current) {
      const button = returnFocus.current === 'history' ? historyButton.current : card.current?.querySelector<HTMLButtonElement>('.source-note')
      returnFocus.current = null
      button?.focus({ preventScroll: true })
    }
    if (!sheet && !origin) return
    function dismiss() {
      closing.current = false
      if (sheet) {
        setSheet(null)
        setRestore(null)
        returnFocus.current = sheet
      } else if (origin) {
        ++dateRequest.current
        setDateError(null)
        setBusy(null)
        setOrigin(origin.parent)
        setRestore(origin)
        if (origin.list) setSheet('history')
      }
    }
    function escape(event: KeyboardEvent) {
      if (!sheet && event.key === 'Escape' && !event.repeat) closeLayer()
    }
    window.addEventListener('popstate', dismiss)
    window.addEventListener('keydown', escape)
    let unsubscribe: (() => void) | undefined
    try { unsubscribe = graniteEvent.addEventListener('backEvent', { onEvent: closeLayer }) } catch { /* 브라우저 */ }
    return () => {
      window.removeEventListener('popstate', dismiss)
      window.removeEventListener('keydown', escape)
      unsubscribe?.()
    }
  }, [sheet, origin])

  const doShare = async () => {
    if (busy || refreshing || shareInFlight.current) return
    haptic('tap')
    shareInFlight.current = true
    setSharing(true)
    setShareResult(null)
    const request = dateRequest.current
    try {
      const current = () => request === dateRequest.current && shown === currentDay.current
      const result = await shareRelay(shown, current)
      if (current()) {
        setShareResult(result === 'copied' || result === 'failed' ? result : null)
      }
    } finally { shareInFlight.current = false; setSharing(false) }
  }

  const pick = async (date: string, offset = 0) => {
    haptic('tickWeak')
    const request = ++dateRequest.current
    setShareResult(null)
    setDateError(null)
    if (date === latest.date && !stale) { shift.current = offset; setDay(null); setBusy(null); return }
    if (date === shown.date) { setBusy(null); return }
    setBusy(date)
    try {
      const data = await fetchDay(date)
      if (request === dateRequest.current) { shift.current = offset; setDay(data) }
    } catch {
      if (request === dateRequest.current) setDateError(date)
    } finally {
      if (request === dateRequest.current) setBusy(null)
    }
  }

  const recent = () => {
    if (!stale) { void pick(latest.date); return }
    ++dateRequest.current
    setBusy(null)
    setDateError(null)
    setRefreshing(true)
    setRefresh(v => v + 1)
  }

  const retryHistory = async () => {
    setHistoryBusy(true)
    setHistoryError(false)
    try { setDates(await fetchIndex()) } catch { setHistoryError(true) } finally { setHistoryBusy(false) }
  }
  const move = (step: number) => {
    const target = step > 0 ? previous : next
    if (target && !busy) void pick(target.d, -step * 64)
  }
  const tiles = (all: boolean) => <div className="dates">
    {(all ? dates : dates.slice(0, 5)).map(({ d, z }) => (
      <button key={d} data-date={d} className={`tile ${z ?? ''}`} aria-pressed={d === shown.date}
        aria-label={`${fullDate(d)}, 시가 ${z ? direction[z] : '자료 없음'}`} aria-busy={busy === d}
        onClick={event => {
          const tile = event.currentTarget
          const top = tile.closest('.sheet-body')?.scrollTop ?? 0
          history.pushState({ kospi: 'detail' }, '')
          setOrigin({ parent: origin, date: d, top, y: window.scrollY, list: all, box: tile.getBoundingClientRect() })
          setSheet(null)
          setRestore(null)
          void pick(d)
        }}>
        <time dateTime={d}>{all ? fullDate(d) : fmt(d)}</time>
        <span>시가 {z ? direction[z] : '자료 없음'}</span>
      </button>
    ))}
  </div>
  const copied = shareResult === 'copied'
  const shareDisabled = Boolean(busy) || refreshing || sharing
  const shareLabel = sharing ? '공유 준비 중' : copied ? <span className="checked">복사했어요</span> : '공유하기'
  const shareFallback = <button type="button" className="btn-fallback" disabled={shareDisabled} onClick={doShare}>{shareLabel}</button>

  return (
    <main className="app">
      <div className="view-status">
        <div className="pager">
          <button disabled={!previous || !!busy} onClick={() => move(1)}>이전</button>
          <h1><span className="sr">밤사이 코스피 </span><span role="status">
            <time dateTime={shown.date} style={{ visibility: waiting ? 'hidden' : 'visible' }}>
              <span className="sr">{shown.date.slice(0, 4)}년 </span>{dateKo(shown.date)}
            </time>
            {waiting && <span><time dateTime={busy}>{fmt(busy)}</time> 불러오는 중</span>}
          </span></h1>
          <button disabled={!next || !!busy} onClick={() => move(-1)}>다음</button>
        </div>
        {(refreshing || stale) && <p role="status">
          {refreshing ? '최신 자료를 확인하고 있어요. ' : '최신 자료를 못 받았어요. '}
          {!day && `${fullDate(shown.date)} 저장 자료`}
        </p>}
        {origin && <button className="text-button" onClick={closeLayer}>목록으로</button>}
        {(shown.date < latest.date || stale) && <button className="text-button" disabled={refreshing} onClick={recent}>{stale ? '다시 확인하기' : '최근 자료 보기'}</button>}
      </div>
      {dateError && <div className="date-error">
        <p className="note" role="alert">{fullDate(dateError)} 자료를 불러오지 못했어요. 현재 표시된 자료를 유지했어요.</p>
        <button className="text-button" onClick={() => void pick(dateError)}>다시 불러오기</button>
      </div>}
      <div className="card" tabIndex={-1} ref={card}>
        <Relay day={shown} latest={shown.date === latest.date} busy={!!busy} waiting={waiting} move={move} source={() => openSheet('source')} />
      </div>

      <div className="actions">
        {loadTds ? <Guard fallback={shareFallback}>
          <Suspense fallback={shareFallback}>
            <TdsButton color="dark" display="full" size="xlarge" disabled={shareDisabled} onClick={doShare}>
              {shareLabel}
            </TdsButton>
          </Suspense>
        </Guard> : shareFallback}
        <div className="share-feedback" role="status"><p className="note">{copied ? '공유 문구를 복사했어요.' : shareResult === 'failed' ? '공유가 안 됐어요. 다시 눌러 주세요.' : null}</p></div>
      </div>

      <section className="past" aria-labelledby="past-title">
        <div className="past-header">
          <h2 id="past-title">지난 밤들{index >= 0 && <small> {index + 1} / {dates.length}</small>}</h2>
          {dates.length > 0 && <button ref={historyButton} className="text-button" aria-haspopup="dialog" onClick={() => openSheet('history')}>전체 보기</button>}
        </div>
        {historyBusy ? <div className="dates" aria-hidden="true">{[1,2,3,4,5].map(i => <span className="tile" key={i} />)}</div> : tiles(false)}
        <p className="note" role="status">{historyBusy ? '지난 날짜를 불러오고 있어요.' : historyError ? '지난 날짜 목록을 불러오지 못했어요.' : dates.length === 0 ? '아직 지난 자료가 없어요.' : null}</p>
        {historyError && <button className="text-button" onClick={retryHistory}>목록 다시 불러오기</button>}
      </section>

      {sheet && <BottomSheet title={sheet === 'history' ? '지난 밤들' : '뉴욕 자료 기준'} close={closeLayer} restore={restore ?? undefined}>
        {sheet === 'history' ? tiles(true) : <SourceNote note={shown.source_note ?? ''} />}
      </BottomSheet>}

      <p className="fine">정보 제공용, 투자 판단 자료 아님</p>

      {/* 고지 아래. 카드→공유 동선은 안 끊고, 고지가 콘텐츠와 광고 사이 완충 */}
      <BannerAd />
    </main>
  )
}
