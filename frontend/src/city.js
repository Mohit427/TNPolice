import * as THREE from 'three'

/* Shared pieces of the 3D city. The front page walks through it, and the Overview draws the real websites with it. */

export const LIGHT = { Critical: '#ff5470', High: '#ff9048', Medium: '#f2c744', Low: '#46cf92', Unclear: '#7f9bb5' }
const FONT = "'Anek Latin Variable', sans-serif"

/** A repeating wall of windows. Lit windows glow in the given colour. */
export function windows(color, lit = .5, seed = 1) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256)
  let s = seed * 9301
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280
  for (let y = 0; y < 12; y++) for (let x = 0; x < 6; x++) {
    if (rnd() > lit) continue
    g.globalAlpha = .35 + rnd() * .65; g.fillStyle = color; g.fillRect(x * 21 + 5, y * 21 + 6, 11, 12)
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function towerMaterial(color, base = '#16405a', lit = .5, seed = 1) {
  return new THREE.MeshStandardMaterial({ color: base, roughness: .72, metalness: .15, emissive: '#ffffff', emissiveMap: windows(color, lit, seed), emissiveIntensity: .9 })
}

/** A box whose windows keep their size however tall it is. Origin at the ground. */
export function tower(w, h, d, material) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0)
  const uv = g.attributes.uv, n = g.attributes.normal
  for (let i = 0; i < uv.count; i++) {
    const side = Math.abs(n.getX(i)) > .5 ? d : w
    if (Math.abs(n.getY(i)) > .5) uv.setXY(i, 0, 0); else uv.setXY(i, uv.getX(i) * side / 3, uv.getY(i) * h / 6)
  }
  return new THREE.Mesh(g, material)
}

export function label(text, { color = '#dff3f5', sub, size = 64, weight = 650, plate } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d')
  g.font = `${weight} ${size}px ${FONT}`
  let w = g.measureText(text).width
  if (sub) { g.font = `600 ${size * .52}px ${FONT}`; w = Math.max(w, g.measureText(sub).width) }
  c.width = Math.ceil(w + size); c.height = Math.ceil(size * (sub ? 2.1 : 1.45))
  if (plate) { g.fillStyle = plate; g.beginPath(); g.roundRect(0, 0, c.width, c.height, size * .22); g.fill() }
  g.textBaseline = 'middle'; g.fillStyle = color
  g.font = `${weight} ${size}px ${FONT}`; g.fillText(text, size / 2, size * .77)
  if (sub) { g.font = `600 ${size * .52}px ${FONT}`; g.fillText(sub, size / 2, size * 1.6) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return { map: t, ratio: c.width / c.height }
}

export function sun(size) {
  const c = document.createElement('canvas'); c.width = c.height = 256
  const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  r.addColorStop(0, 'rgba(255,214,140,1)'); r.addColorStop(.26, 'rgba(255,168,96,1)'); r.addColorStop(.3, 'rgba(255,120,92,.55)'); r.addColorStop(.6, 'rgba(230,90,110,.18)'); r.addColorStop(1, 'rgba(200,80,120,0)')
  g.fillStyle = r; g.fillRect(0, 0, 256, 256)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), fog: false, depthWrite: false }))
  s.scale.setScalar(size)
  return s
}

/** Renderer that follows its canvas size, sleeps when out of sight, and cleans up after itself. */
export function stage(canvas, scene, camera, frame) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  r.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  const fit = () => { const { clientWidth: w, clientHeight: h } = canvas; if (!w || !h) return; r.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix() }
  const ro = new ResizeObserver(fit); ro.observe(canvas); fit()
  let id = 0, last = 0, seen = true, dead = false
  const tick = t => { id = 0; if (dead || !seen || document.hidden) return; frame(Math.min(.05, (t - last) / 1000 || .016), t / 1000); last = t; r.render(scene, camera); id = requestAnimationFrame(tick) }
  const wake = () => { if (!id && !dead) id = requestAnimationFrame(tick) }
  const io = new IntersectionObserver(e => { seen = e[0].isIntersecting; wake() }); io.observe(canvas)
  document.addEventListener('visibilitychange', wake); wake()
  return () => {
    dead = true; cancelAnimationFrame(id); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake)
    scene.traverse(o => { o.geometry?.dispose(); [o.material].flat().forEach(m => { m?.map?.dispose(); m?.emissiveMap?.dispose(); m?.dispose() }) })
    r.dispose()
  }
}
