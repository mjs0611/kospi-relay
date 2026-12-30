import { useEffect, useRef } from 'react'
import type { Freq, RelayDay } from '../lib/types'
import { installScene } from './scroll'
import ny from './ny.svg?raw'
import se from './se.svg?raw'
import './scene.css'

const markets = ['SOXX', 'QQQ', 'SPY'] as const
const names = { SOXX: '반도체 주식', QQQ: '나스닥100', SPY: 'S&P500' }
const zones = ['up', 'flat', 'down'] as const
const labels = { up: '올라서', flat: '그대로', down: '내려서' }
const verbs = { up: '올랐어요', flat: '거의 그대로였어요', down: '내렸어요' }

function quote(value: number) {
  const magnitude = (Math.abs(value) * 100).toFixed(2)
  const zone = Number(magnitude) <= .3 ? 'flat' : value > 0 ? 'up' : 'down'
  return { text: (value < 0 ? '-' : '+') + magnitude + '%', zone } as const
}

// Match the published graph's rounding at exact half percentages.
function percent(count: number, total: number) {
  const value = count / total * 100
  return value % 2 === .5 ? Math.floor(value) : Math.round(value)
}

export function tenCells(f: Freq) {
  const counts = zones.map(z => Math.floor(10 * f[z] / f.n))
  const order = [0, 1, 2].sort((a, b) => (10 * f[zones[b]]) % f.n - (10 * f[zones[a]]) % f.n)
  const left = 10 - counts.reduce((a, b) => a + b)
  for (const i of order.slice(0, left)) counts[i]++
  return zones.flatMap((z, i) => Array(counts[i]).fill(z))
}

function Night({ day, latest }: { day: RelayDay; latest: boolean }) {
  const values = markets.flatMap(key => {
    const value = day.us?.[key]?.[1]
    return value != null && Number.isFinite(value) ? [{ key, value, ...quote(value) }] : []
  })
  if (!values.length) return <h2>{!latest || day.freq === null ? '비교할 뉴욕 자료가 없어요' : '뉴욕 자료를 기다리고 있어요'}</h2>
  const lead = values.reduce((best, v) => Math.abs(v.value) > Math.abs(best.value) ? v : best)
  const quiet = values.length === 3 && lead.zone === 'flat'
  return <>
    <p>{day.head?.cond === '이전에 확인한 뉴욕 자료예요' ? day.head.cond : '지난밤 뉴욕'}</p>
    <h2>{quiet ? '뉴욕이 잠잠했어요' : names[lead.key] + '이 ' + verbs[lead.zone]}</h2>
    {quiet && <p>{names[lead.key]}</p>}
    <strong className="hero-number" data-tone={lead.zone}>{lead.text}</strong>
    <div className="others">{values.filter(v => v !== lead).map(v =>
      <span key={v.key}>{names[v.key]}<b data-tone={v.zone}>{v.text}</b></span>)}</div>
  </>
}

export default function Scene({ day, latest, waiting }: { day: RelayDay; latest: boolean; waiting: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => installScene(ref.current!), [day])
  const f = day.freq
  const chart = f && f.n >= 30 && zones.every(z => Number.isSafeInteger(f[z]) && f[z] >= 0)
    && f.up + f.flat + f.down === f.n
  const closed = day.status === 'done' && Number.isFinite(day.close)
  const value = closed ? day.close : day.status === 'filled' || day.status === 'done' ? day.open : null
  const result = value != null && Number.isFinite(value) ? quote(value) : null
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
  const claim = day.status === 'closed' ? '휴장'
    : f === null ? '비교할 뉴욕 자료가 없어요'
    : !latest && !f?.n ? '비교할 과거 기록이 없어요'
    : day.head?.claim || '자료가 채워지면 통계를 보여드릴게요'
  return <div className="journey" ref={ref}>
    <div className="horizon">
      <section className="view evening" aria-hidden={waiting}>
        <div className="scene-copy"><Night day={day} latest={latest} /></div>
        <div className="land" dangerouslySetInnerHTML={{ __html: ny }} />
        <a className="to-seoul" href="#seoul" tabIndex={waiting ? -1 : 0}>
          {result ? day.date === today ? '오늘 결과 보기' : '이날 결과 보기' : '서울 아침 보기'}
        </a>
      </section>
      <section className="view morning" id="seoul" tabIndex={-1} aria-hidden={waiting}>
        <div className="scene-copy">
          <p>서울 {closed ? '마감' : '아침'}</p>
          {result ? <h2>코스피는 <span className="outcome"><strong className="hero-number" data-tone={result.zone}>{result.text}</strong>로</span> {closed ? '마감' : '시작'}했어요</h2>
            : <h2>{chart && day.status !== 'closed' && '이런 밤 다음 날 '}
              {claim.split(/(\d+번 중 \d+번)/).map((text, i) => i % 2 ? <span key={i} className="together">{text}</span> : text)}
            </h2>}
          {chart && <>
            {result && <p className="comparison-label">비슷한 밤 다음 날 시가</p>}
            <div className="ten" aria-hidden="true">{tenCells(f).map((z, i) => <i key={i} data-tone={z} />)}</div>
            <div className="legend">{zones.map(z => <span key={z} data-tone={z} data-match={z === result?.zone}>
              {labels[z]} {percent(f[z], f.n)}%</span>)}</div>
            <p className="sample">2021년부터 비슷한 밤 {f.n}번을 셌어요. <span className="together">예측은 아니에요.</span></p>
          </>}
        </div>
        <div className="land" dangerouslySetInnerHTML={{ __html: se }} />
      </section>
    </div>
  </div>
}
