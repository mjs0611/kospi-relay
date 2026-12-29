import { useLayoutEffect, useRef, type ReactNode } from 'react'

export default function BottomSheet({ title, children, close, restore }: {
  title: string; children: ReactNode; close: () => void; restore?: { date: string; top: number }
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const start = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current!
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    el.showModal()
    if (restore) {
      el.querySelector('.sheet-body')!.scrollTop = restore.top
      el.querySelector<HTMLButtonElement>(`[data-date="${restore.date}"]`)?.focus({ preventScroll: true })
    }
    return () => { el.close(); document.documentElement.style.overflow = overflow }
  }, [restore])

  return <dialog className="bottom" ref={ref} aria-labelledby="sheet-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      if (event.target === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }}>
    <div className="sheet-header">
      <div className="handle" aria-hidden="true"
        onPointerDown={event => {
          start.current = event.clientY
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            ref.current!.style.transform = `translateY(${Math.max(0, event.clientY - start.current)}px)`
          }
        }}
        onPointerCancel={() => { ref.current!.style.transform = '' }}
        onPointerUp={event => {
          ref.current!.style.transform = ''
          if (event.clientY - start.current > 56) close()
        }} />
      <h2 id="sheet-title">{title}</h2>
      <button className="text-button" onClick={close}>닫기</button>
    </div>
    <div className="sheet-body">{children}</div>
  </dialog>
}
