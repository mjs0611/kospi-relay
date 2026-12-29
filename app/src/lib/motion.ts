export function swipeStep(dx: number, dy: number) {
  return Math.abs(dx) >= 52 && Math.abs(dx) > Math.abs(dy) * 1.6 ? Math.sign(dx) : 0
}

export function animate(node: Element, frames: Keyframe[], duration = 340) {
  if (document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  try {
    return node.animate(frames, { duration, easing: 'cubic-bezier(.22,1,.36,1)' })
  } catch { /* 최종 모습이 기본값 */ }
}

// 소수점을 기준으로 자릿수를 맞춘다. 부호와 단위는 즉시 바뀐다.
export function changedDigit(before: string, after: string, i: number) {
  const old = before[before.length - after.length + i]
  return /[0-9]/.test(after[i]) && old !== after[i] ? old || ' ' : null
}

// 한 번 그린 그래프는 관찰을 끝내고 장면 전환은 계속 관찰한다.
export function observe(el: Element, update: (entry: IntersectionObserverEntry) => boolean | void, threshold: number, reset?: () => void) {
  let observer: IntersectionObserver | undefined
  try {
    observer = new IntersectionObserver(entries => {
      if (entries.some(update)) observer?.disconnect()
    }, { threshold })
    observer.observe(el)
  } catch { /* 관찰을 지원하지 않으면 정적인 본문을 유지한다. */ }
  return () => { observer?.disconnect(); reset?.() }
}
