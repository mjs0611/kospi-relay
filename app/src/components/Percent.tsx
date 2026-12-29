import { useLayoutEffect, useRef } from 'react'
import { animate, changedDigit } from '../lib/motion'

export default function Percent({ text }: { text: string }) {
  const previous = useRef(text)
  const visual = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = text
    const running: Animation[] = []
    if (before !== text && /\d%$/.test(before)) {
      visual.current?.querySelectorAll('i').forEach((digit, i) => {
        const old = changedDigit(before, text, i)
        if (old == null) return
        digit.dataset.old = /\d/.test(old) ? old : ''
        const roll = animate(digit, [{ transform: 'translateY(100%)' }, { transform: 'none' }])
        if (roll) running.push(roll)
      })
    }
    return () => running.forEach(a => a.cancel())
  }, [text])
  if (!/\d%$/.test(text)) return text
  return <><span className="sr">{text}</span><span className="digits" ref={visual} aria-hidden="true">
    {Array.from(text, (c, i) => <i key={i}>{c}</i>)}
  </span></>
}
