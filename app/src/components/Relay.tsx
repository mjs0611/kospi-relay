import { useEffect, useRef, type ReactNode } from 'react'
import { observe, swipeStep } from '../lib/motion'
import type { RelayDay } from '../lib/types'
import OrderBook from './OrderBook'
import Percent from './Percent'

function dateKo(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${'일월화수목금토'[d.getUTCDay()]}요일`
}

export default function Relay({ day, controls, move, source, busy, waiting }: {
  day: RelayDay; controls: ReactNode; move: (step: number) => void; source: () => void; busy: boolean; waiting: boolean
}) {
  const f = day.freq
  const night = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = night.current!
    return observe(el, entry => {
      el.parentElement?.classList.toggle('reading-day', entry.boundingClientRect.top < 0 && entry.intersectionRatio < .65)
    }, .65)
  }, [])
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  return (
    <article className={`sheet${waiting ? ' waiting' : ''}`} aria-label={`${day.date} 릴레이`} aria-busy={busy}
      onPointerDown={event => {
        start.current = null
        if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button,.book-track')) return
        start.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerCancel={() => { start.current = null }}
      onPointerUp={event => {
        const from = start.current
        start.current = null
        if (!from || from.id !== event.pointerId) return
        const step = swipeStep(event.clientX - from.x, event.clientY - from.y)
        if (step) move(step)
      }}>
      <section ref={night} className="night" aria-labelledby="ny-title">
        <div className="pager">{controls}</div>
        {day.head && <p className="cond" aria-hidden={waiting}>{day.head.cond}</p>}
        <div className="panel" aria-hidden={waiting}>
          <h2 className="lab" id="ny-title">뉴욕 지표</h2>
          {day.ny ? <OrderBook markup={day.ny} kind="ny" date={day.date} /> : <p className="book-note">비교할 뉴욕 자료가 없어요</p>}
        </div>
      </section>
      <section className="day" aria-hidden={waiting} aria-labelledby="kr-title">
        <p className="stamp"><time dateTime={day.date}>{dateKo(day.date)}</time> <b>{day.status === 'pending' ? '자료 대기' : day.status === 'done' ? '마감 반영' : day.status === 'closed' ? '휴장' : '시가 반영'}</b></p>
        {f && f.n >= 30 && <p className="cap">2021년부터 비슷한 밤 {f.n}번</p>}
        {day.head && <p className="claim">{day.head.claim || '이날 코스피 시가'}</p>}
        <h2 className="lab" id="kr-title">다음 날 코스피 시가</h2>
        {day.kr ? <OrderBook markup={day.kr} kind="kr" date={day.date} /> : <p className="book-note">비교할 코스피 자료가 없어요</p>}
        {day.tail && <p className="tail">{day.tail.split(/([+-]?\d+(?:\.\d+)?%)/).map((text, i) => i % 2 ? <Percent key={i} text={text} /> : text)}</p>}
        {day.source_note && <button className="text-button source-note" aria-haspopup="dialog" onClick={source} disabled={busy}>뉴욕 자료 기준 보기</button>}
      </section>
    </article>
  )
}
