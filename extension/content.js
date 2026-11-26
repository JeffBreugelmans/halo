// Halo look and grab: runs in each page. Draws the gaze dot while Jeff holds
// the touchpad, outlines the image under it (or nearest it: head pose is
// coarse), and on release hands that image to the extension's worker.
(() => {
  if (window.__haloGrab) return
  window.__haloGrab = true

  const RADIUS = 60 // px around the dot that an image may overlap
  const Z = '2147483647'
  const dot = document.createElement('div')
  const box = document.createElement('div')
  for (const [el, css] of [
    [dot, `position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:3px solid #39ff88;box-shadow:0 0 0 2px rgba(0,0,0,.45);pointer-events:none;z-index:${Z};display:none;transition:left 40ms linear,top 40ms linear`],
    [box, `position:fixed;border:3px solid #39ff88;border-radius:4px;box-shadow:0 0 0 2px rgba(0,0,0,.45);pointer-events:none;z-index:${Z};display:none`],
  ]) { el.style.cssText = css; el.setAttribute('aria-hidden', 'true') }
  const mount = () => { if (!dot.isConnected) document.documentElement.append(dot, box) }

  let current = null // { el, kind, rect }
  let seq = -1

  /** Screen fractions from the tracker → this page's viewport. */
  function toViewport(u, v) {
    const border = Math.max(0, (window.outerWidth - window.innerWidth) / 2)
    const top = Math.max(0, window.outerHeight - window.innerHeight - border)
    return { x: u * screen.width - window.screenX - border, y: v * screen.height - window.screenY - top }
  }

  const bgUrl = el => {
    const m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle(el).backgroundImage || '')
    return m?.[1] || null
  }

  /** The image an element is, if any. */
  function imageOf(el) {
    if (!el || el === dot || el === box) return null
    if (el instanceof HTMLImageElement && (el.currentSrc || el.src)) return { el, kind: 'img' }
    if (el instanceof HTMLPictureElement) { const i = el.querySelector('img'); return i ? { el: i, kind: 'img' } : null }
    if (el instanceof SVGElement) { const s = el.ownerSVGElement ? outerSvg(el) : el; return s instanceof SVGSVGElement ? { el: s, kind: 'svg' } : null }
    if (el instanceof HTMLCanvasElement) return { el, kind: 'canvas' }
    if (el instanceof HTMLElement && bgUrl(el)) return { el, kind: 'bg' }
    return null
  }
  const outerSvg = el => { let s = el; while (s.ownerSVGElement) s = s.ownerSVGElement; return s }

  /** The largest image overlapping a circle around (x, y). */
  function pick(x, y) {
    const seen = new Set()
    const found = []
    const consider = el => {
      for (let e = el, up = 0; e && up < 4; e = e.parentElement, up++) {
        const im = imageOf(e)
        if (im && !seen.has(im.el)) { seen.add(im.el); found.push(im) }
      }
    }
    const pts = [[0, 0]]
    for (let a = 0; a < 8; a++) pts.push([Math.cos(a * Math.PI / 4) * RADIUS * 0.7, Math.sin(a * Math.PI / 4) * RADIUS * 0.7])
    for (const [dx, dy] of pts) for (const el of document.elementsFromPoint(x + dx, y + dy)) consider(el)
    // Images under an overlay (a link or a transparent div on top) still count.
    for (const el of document.querySelectorAll('img, svg, picture, canvas')) {
      const r = el.getBoundingClientRect()
      if (r.right > x - RADIUS && r.left < x + RADIUS && r.bottom > y - RADIUS && r.top < y + RADIUS) consider(el)
    }
    let best = null
    for (const im of found) {
      const r = im.el.getBoundingClientRect()
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0)
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)
      if (w < 12 || h < 12) continue
      // Overlap the circle's box at all, then the largest visible one wins.
      const ox = Math.min(r.right, x + RADIUS) - Math.max(r.left, x - RADIUS)
      const oy = Math.min(r.bottom, y + RADIUS) - Math.max(r.top, y - RADIUS)
      if (ox <= 0 || oy <= 0) continue
      // A page-sized background is a backdrop, not the thing he looked at.
      if (im.kind === 'bg' && w * h > 0.6 * innerWidth * innerHeight) continue
      const area = w * h
      if (!best || area > best.area) best = { ...im, rect: r, area }
    }
    return best
  }

  function show(x, y) {
    mount()
    dot.style.display = 'block'
    dot.style.left = `${x}px`
    dot.style.top = `${y}px`
    current = pick(x, y)
    if (!current) { box.style.display = 'none'; return }
    const r = current.rect
    Object.assign(box.style, { display: 'block', left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 2}px`, height: `${r.height + 2}px`, borderColor: '#39ff88' })
  }

  function describe(im) {
    const el = im.el
    const base = { page: location.href, title: document.title.slice(0, 120), w: Math.round(im.rect.width), h: Math.round(im.rect.height) }
    if (im.kind === 'img') return { ...base, src: el.currentSrc || el.src, alt: (el.alt || el.title || '').slice(0, 120) }
    if (im.kind === 'bg') return { ...base, src: new URL(bgUrl(el), location.href).href, alt: (el.getAttribute('aria-label') || el.title || '').slice(0, 120) }
    if (im.kind === 'canvas') { try { return { ...base, src: el.toDataURL('image/png'), alt: '' } } catch { return null } }
    const svg = el.cloneNode(true)
    if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    if (!svg.getAttribute('width')) svg.setAttribute('width', String(Math.round(im.rect.width)))
    if (!svg.getAttribute('height')) svg.setAttribute('height', String(Math.round(im.rect.height)))
    const text = new XMLSerializer().serializeToString(svg)
    const label = el.getAttribute('aria-label') || el.querySelector('title')?.textContent || ''
    return { ...base, src: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`, alt: label.slice(0, 120) }
  }

  function release() {
    dot.style.display = 'none'
    const im = current
    current = null
    const p = im && describe(im)
    if (!p) { box.style.display = 'none'; chrome.runtime.sendMessage({ type: 'pick', pick: { seq, none: true } }); return }
    box.style.borderColor = '#ffffff'
    setTimeout(() => { box.style.display = 'none' }, 900)
    chrome.runtime.sendMessage({ type: 'pick', pick: { seq, ...p } })
  }

  chrome.runtime.onMessage.addListener(m => {
    if (m?.t !== 'gaze') return
    if (m.holding) {
      seq = m.seq
      const { x, y } = toViewport(m.u, m.v)
      show(x, y)
    } else if (m.seq === seq) release()
  })
})()
