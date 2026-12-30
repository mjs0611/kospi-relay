import { useRef } from 'react'
import { swipeStep } from '../lib/motion'
import type { RelayDay } from '../lib/types'
import Scene from '../scene/Scene'
import OrderBook from './OrderBook'
import Percent from './Percent'

export default function Relay({ day, latest, move, source, busy, waiting }: {
  day: RelayDay; latest: boolean; move: (step: number) => void; source: () => void; busy: boolean; waiting: boolean
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  return (
    <article className={`sheet${waiting ? ' waiting' : ''}`} aria-busy={busy}
      onPointerDown={event => {
        start.current = null
        if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('a,button,.book-track')) return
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
      <Scene day={day} latest={latest} waiting={waiting} />
      <section className="details" aria-hidden={waiting}>
        <div className="stamp">
          <h2>자세히 보기</h2>
          <span>{day.status === 'pending' ? '자료 대기' : day.status === 'done' ? '마감 반영' : day.status === 'closed' ? '휴장' : '시가 반영'}</span>
        </div>
        <h3>뉴욕 지표</h3>
        {day.ny ? <OrderBook markup={day.ny} kind="ny" date={day.date} /> : <p className="book-note">비교할 뉴욕 자료가 없어요</p>}
        <h3>다음 날 코스피 시가</h3>
        {day.kr ? <OrderBook markup={day.kr} kind="kr" date={day.date} /> : <p className="book-note">비교할 코스피 자료가 없어요</p>}
        {day.tail && <p className="tail">{day.tail.split(/([+-]?\d+(?:\.\d+)?%)/).map((text, i) => i % 2 ? <Percent key={i} text={text} /> : text)}</p>}
        {day.source_note && <button className="text-button source-note" aria-haspopup="dialog" onClick={source} disabled={busy}>뉴욕 자료 기준 보기</button>}
      </section>
    </article>
  )
}
