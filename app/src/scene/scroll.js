// Without enhancement the two sections are ordinary, consecutive reading stops.
export function installScene(root) {
  if (!window.matchMedia || !window.ResizeObserver || !window.requestAnimationFrame) return
  const stage = root.querySelector('.horizon')
  const bar = document.querySelector('.view-status, .site-header')
  const company = document.querySelector('.dx-bar')
  const link = root.querySelector('.to-seoul')
  const morning = root.querySelector('.morning')
  const copies = [...root.querySelectorAll('.scene-copy')]
  const cells = [...root.querySelectorAll('.ten i')]
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  for (const part of root.querySelectorAll('.morning svg [fill]')) {
    part.style.setProperty('--day-fill', part.getAttribute('fill'))
  }
  const clamp = n => Math.max(0, Math.min(1, n))
  let top, distance, frame, last
  function paint() {
    frame = 0
    if (!distance) return
    const p = clamp((top - root.getBoundingClientRect().top) / distance)
    if (last === p) return
    last = p
    const phase = (a, b) => clamp((p - a) / (b - a))
    const style = stage.style
    const sunrise = phase(.45, .65)
    style.setProperty('--night-sky', 1 - phase(.15, .45))
    style.setProperty('--day-sky', 1 - (1 - sunrise) ** 3)
    style.setProperty('--light', sunrise * 100 + '%')
    style.setProperty('--moon', phase(0, .35) * 100 + '%')
    style.setProperty('--sun', 110 - 80 * phase(.36, .58) + '%')
    style.setProperty('--ny', phase(.16, .59) ** 2 * 102 + '%')
    style.setProperty('--se', (1 - phase(.26, .52)) * 102 + '%')
    // Slide the text out intact so its contrast never depends on a fade.
    style.setProperty('--leave', -100 * phase(.36, .46) ** 2 + '%')
    style.setProperty('--enter', 22 * (1 - phase(.59, .72)) + 'px')
    stage.dataset.phase = p < .46 ? 'night' : p < .59 ? 'dawn' : 'day'
    stage.dataset.shortcut = p < .25 ? 'show' : 'hide'
    cells.forEach((cell, i) => cell.style.setProperty('--grow', .15 + .85 * phase(.59 + i * .026, .67 + i * .026)))
  }
  function scroll() {
    if (!frame && distance) frame = requestAnimationFrame(paint)
  }
  function resize() {
    last = undefined
    top = bar.offsetHeight
    const offset = company?.offsetHeight || 0
    // The company bar scrolls away before the stage sticks.
    const room = window.innerHeight - top
    root.style.setProperty('--room', room + 'px')
    root.style.setProperty('--company', offset + 'px')
    root.style.setProperty('--top', top + 'px')
    stage.style.setProperty('--copy-end', copies[0].offsetHeight + 'px')
    const fits = copies.every(copy => copy.offsetHeight + 128 <= room)
    distance = !reduced.matches && fits ? Math.floor(window.innerHeight * .84 - offset) : 0
    root.style.setProperty('--travel', distance + 'px')
    paint()
    root.classList.toggle('moving', !!distance)
  }
  function jump(event) {
    event.preventDefault()
    if (distance && stage.dataset.shortcut === 'hide' && document.activeElement !== link) return
    const target = distance ? root.getBoundingClientRect().top + distance : morning.getBoundingClientRect().top
    window.scrollTo(0, Math.ceil(window.scrollY + target - top))
    paint()
    morning.focus({ preventScroll: true })
  }
  const observer = new ResizeObserver(resize)
  if (company) observer.observe(company)
  for (const el of [bar, ...copies]) observer.observe(el)
  window.addEventListener('resize', resize)
  window.addEventListener('scroll', scroll, { passive: true })
  reduced.addEventListener?.('change', resize)
  link.addEventListener('click', jump)
  resize()
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', scroll)
    reduced.removeEventListener?.('change', resize)
    link.removeEventListener('click', jump)
    root.classList.remove('moving')
  }
}
