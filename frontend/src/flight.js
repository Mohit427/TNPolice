import * as THREE from 'three'
import deposit from './assets/deposit.jpg'
import { buildChennai, noise } from './chennai'
import { label, LIGHT } from './city'
import { tr } from './lang'
import { AIR, ambient, skyPicture, sunAt, sunlight } from './sky'

// The flight: when (in sections of the page), where the camera is, and what it looks at
const PATH = [
  [0, [-404, 34, -2178], [-300, 24, -2306]],
  [.28, [-190, 40, -2235], [60, 18, -2375]],
  [.52, [20, 34, -2292], [116, 19, -2386]],
  [.8, [165, 60, -1860], [60, 10, -1380]],
  [1, [95, 52, -1400], [-300, 14, -860]],
  [1.35, [-330, 58, -850], [-840, 28, -400]],
  [1.6, [-640, 50, -500], [-906, 30, -350]],
  [2, [-776, 46, -196], [-906, 31, -350]],
  [2.3, [-600, 84, -190], [-300, 40, -260]],
  [2.6, [60, 92, -400], [470, 18, -230]],
  [3, [338, 70, -372], [527, 34, -211]],
  [3.35, [800, 60, -390], [890, 14, 60]],
  [3.6, [748, 44, 1660], [500, 12, 2080]],
  [4, [598, 27, 2020], [478, 13, 2098]],
  [4.5, [640, 48, 2215], [545, 26, 2352]],
  [5, [420, 43, 2293], [604, 37, 2368]],
]
const START = 381, END = 505 // 6:21 to 8:25 AM: the sun comes up on the way
// Each landmark puts itself together over this stretch of the flight. The first one starts when the page opens.
const BUILD = [null, [.02, .5], [1.2, 1.85], [2.2, 2.85], [3.42, 3.92], [4.1, 4.8]]
export const PLACES = [[0, 'Ripon Building'], [.28, 'Chennai Central'], [.62, 'Cooum River'], [.95, 'Periyar Bridge'], [1.25, 'Anna Salai'], [1.8, 'LIC Building'], [2.5, 'Wallajah Road'], [2.85, 'Chepauk Stadium'], [3.35, 'Kamarajar Salai'], [3.85, 'Police headquarters'], [4.55, 'Marina Lighthouse']]

/** Smooth path through the keys, at any t. */
const slope = PATH.map((k, i) => { const a = PATH[Math.max(0, i - 1)], b = PATH[Math.min(PATH.length - 1, i + 1)]; return [1, 2].map(j => k[j].map((_, c) => (b[j][c] - a[j][c]) / (b[0] - a[0]))) })
function along(t, j, out) {
  let i = PATH.findIndex(k => k[0] > t); i = i < 0 ? PATH.length - 2 : Math.max(0, i - 1)
  const a = PATH[i], b = PATH[i + 1], h = b[0] - a[0], s = Math.min(1, (t - a[0]) / h), s2 = s * s, s3 = s2 * s
  return out.fromArray(a[j].map((p, c) => (2 * s3 - 3 * s2 + 1) * p + (s3 - 2 * s2 + s) * h * slope[i][j - 1][c] + (3 * s2 - 2 * s3) * b[j][c] + (s3 - s2) * h * slope[i + 1][j - 1][c]))
}
export const route = Array.from({ length: 101 }, (_, i) => { const v = along(i / 20, 1, new THREE.Vector3()); return [v.x, v.z] })

const SKY = `varying vec3 vD; uniform vec3 uCloud; uniform float uTop; ${AIR}
void main(){
  vec3 d = normalize(vD), col = air(d); float mu = dot(d, uSun);
  // The sun: half a degree wide, darker at its edge, squashed a little by the air near the sea
  vec3 q = d - uSun; q.y *= 1.12; float r = length(q) / .0082, disc = 1. - smoothstep(.94, 1.06, r);
  float limb = .45 + .55 * sqrt(max(0., 1. - r * r)); float over = smoothstep(-.0015, .0015, d.y);
  float g = acos(clamp(mu, -1., 1.));
  col += uSunCol * over * (disc * limb * 5. + .45 * exp(-g * 38.) + .06 * exp(-g * 9.));
  // High thin cloud, lit from below before the sun is up
  if (d.y > .015) { vec2 p = d.xz / (d.y + .11); vec2 w = vec2(uTime * .0011, uTime * .0004);
    float n = texture2D(uNoise, p * vec2(.09, .045) + w).r * .6 + texture2D(uNoise, p * vec2(.31, .13) + w * 1.7).r * .3 + texture2D(uNoise, p * vec2(1.1, .5) + w * 2.).r * .14;
    float c = smoothstep(.5, .82, n) * smoothstep(.015, .16, d.y); vec3 lit = uCloud * (.03 + .1 * pow(max(0., mu), 3.) + .25 * pow(max(0., mu), 40.)) + uAmb * .9;
    col = mix(col, lit, c * .62); }
  vec3 s = floor(d * 330.); float st = fract(sin(dot(s, vec3(12.9, 78.2, 37.7))) * 43758.5); col += uGlow * uTop * step(.9975, st) * smoothstep(.1, .5, d.y) * .5 * (.6 + .4 * sin(uTime * 2. + st * 9e3)) * smoothstep(.6, .2, length(fract(d * 330.) - .5));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export async function buildFlight(canvas, { sites, calm, onFind, onMove }) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  r.toneMapping = THREE.AgXToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 2, 60000), sky = skyPicture(), grain = noise()
  const U = Object.fromEntries(Object.entries({ uSky: sky.map, uNoise: grain, uSun: new THREE.Vector3(0, 1, 0), uSunCol: new THREE.Vector3(), uAmb: new THREE.Vector3(), uCloud: new THREE.Vector3(), uGlow: 1, uLit: 1, uTop: 1, uTime: 0, uHaze: 1 / 3400, uRise: calm ? 2 : 0, uClock: START }).map(([k, value]) => [k, { value }]))
  const { city, marks, traffic, roads, dispose } = await buildChennai(U, route); scene.add(city, traffic.mesh)

  const dome = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 24), new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthTest: false, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: SKY }))
  dome.renderOrder = -20; dome.frustumCulled = false; scene.add(dome)
  const sun = new THREE.DirectionalLight('#fff', 1), air = new THREE.HemisphereLight('#fff', '#fff', 1); scene.add(sun, sun.target, air)
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0012; sun.shadow.normalBias = .5
  Object.assign(sun.shadow.camera, { left: -430, right: 430, top: 300, bottom: -300, near: 10, far: 3600 }); sun.shadow.camera.updateProjectionMatrix()

  // Time of day. Everything lit follows from where the sun is.
  let minute = START, drawn = -1, fixed = null
  const light = () => {
    if (Math.abs(minute - drawn) < .04) return; drawn = minute
    const s = sunAt(minute), dark = Math.min(1, Math.max(0, (.02 - s.y) / .09)); 
    const glow = ambient(s); sky.draw(r, s, dark, glow)
    const direct = sunlight(s), amb = glow.map((v, i) => v + [.004, .0046, .0072][i]); U.uSun.value.copy(s); U.uSunCol.value.fromArray(direct); U.uAmb.value.fromArray(amb); U.uCloud.value.fromArray(sunlight(s, 9000)); U.uClock.value = minute
    sun.color.setRGB(...direct.map(v => v / 20)); sun.intensity = 20 * Math.min(1, Math.max(0, (s.y + .004) / .02)); sun.visible = direct[0] > .02
    air.color.setRGB(...amb); air.groundColor.setRGB(...amb.map((v, i) => v * .3 + direct[i] * Math.max(0, s.y) * .05)); air.intensity = Math.PI * 1.35
    // Eyes adapt: the darker it is, the more the picture is lifted
    const bright = amb[1] * .8 + direct[1] * (.012 + Math.max(0, s.y) * .22), ex = .26 / (bright + .012) ** .86 * (1 + 1.5 * Math.min(1, Math.max(0, s.y * 1.8 - .1)))
    r.toneMappingExposure = ex; U.uGlow.value = 1 / ex; U.uLit.value = Math.min(1, Math.max(0, (.012 - s.y) / .06)); U.uTop.value = dark; stale = true
  }

  // Scam sites hang over the streets as signs, on a line to the ground. They belong to no building.
  const n0 = sites.length, signs = [], v = new THREE.Vector3(), w = new THREE.Vector3(), side = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
  const flatMat = o => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...o })
  sites.forEach(([name, tell], i) => {
    const t = .2 + i / n0 * 2.05; along(t, 1, v); along(t + .06, 1, w).sub(v).setY(0).normalize(); side.crossVectors(w, UP)
    const off = (i % 3 === 2 ? -1 : 1) * (26 + (i * 13 % 26)), face = label(name, { size: 60, color: '#a9f3ea', plate: 'rgba(5,26,44,.88)' }), hit = tell && label(name, { color: '#fff', sub: tr(tell), plate: '#d92c54', size: 60 })
    const g = new THREE.Group(); g.position.set(v.x + side.x * off, 0, v.z + side.z * off); const y = 30 + i * 7 % 19
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flatMat({ map: face.map })); sign.position.y = y; sign.renderOrder = 5
    const line = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, y - 3, 5).translate(0, (y - 3) / 2, 0), flatMat({ color: '#7fe9dd', opacity: .5 }))
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 130, 24, 1, true).translate(0, 65, 0), flatMat({ color: '#ff3d66', blending: THREE.AdditiveBlending, opacity: 0 }))
    const wave = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 64).rotateX(-Math.PI / 2), flatMat({ color: '#ff3d66', blending: THREE.AdditiveBlending, opacity: 0, depthTest: false })); wave.position.y = .5
    g.add(sign, line, beam, wave); scene.add(g); const size = (f, h) => sign.scale.set(h * f.ratio, h, 1); size(face, 4.4)
    signs.push({ g, sign, line, beam, wave, tell, hit, size, name, light: 0, at: -1 })
  })
  const shot = new THREE.TextureLoader().load(deposit, t => { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true })
  const card = (W, H) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), flatMat({ map: shot, transparent: false, depthWrite: true })), b = new THREE.Mesh(new THREE.BoxGeometry(W + 1.4, H + 1.4, 1), new THREE.MeshBasicMaterial({ color: '#071a2c', toneMapped: false })); b.position.z = -.6; g.add(b, m); scene.add(g); return g }

  // Someone reports a loss: reports rise from homes along the river and gather over Anna Salai
  const hub = new THREE.Vector3(-105, 62, -1105), homes = [], bow = []
  for (let i = 0; i < 34; i++) { const a = i * 2.4, d = 90 + (i * 53 % 230); homes.push(new THREE.Vector3(hub.x - 60 + Math.cos(a) * d, 12, hub.z + 40 + Math.sin(a) * d)) }
  const bowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uOn: { value: 0 } }, vertexShader: 'attribute float aS; varying vec2 vU; varying float vS; void main(){ vU = uv; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 vU; varying float vS; uniform float uTime, uOn; void main(){ float q = fract(uTime * .22 + vS), h = smoothstep(q - .3, q, vU.x) * step(vU.x, q); gl_FragColor = vec4(mix(vec3(.25, .9, .85), vec3(1., .75, .3), h) * (.16 + h * 1.5) * uOn, 1.); }' })
  homes.forEach((h, i) => { const mid = h.clone().lerp(hub, .5); mid.y = 105 + i % 5 * 9; const g = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(h, mid, hub), 28, .42, 5); g.setAttribute('aS', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(i * .618 % 1), 1)); const m = new THREE.Mesh(g, bowMat); scene.add(m); bow.push(m) })
  const board = card(46, 30); board.position.copy(hub); board.lookAt(95, 52, -1400)

  // The score tower stands on the pitch at Chepauk: 100 points is 95 metres of glass
  const T = [527, -211]
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flatMat({})); mark.renderOrder = 7; scene.add(mark)
  const tint = new THREE.Color(), tone = new THREE.Color('#ff5470')
  let goal = 81, high = 0, shown = -1
  const levels = [[90, 'Critical'], [60, 'High'], [30, 'Medium'], [0, 'Low']], level = n => levels.find(l => n >= l[0])[1]

  // You make the call: the case file waits outside headquarters and is stamped when you confirm
  const file = card(22, 14.4); file.position.set(548, 36, 2016); file.lookAt(662, 38, 1950)
  const st = label(tr('Confirmed as fraud'), { size: 64, color: '#04211f', plate: '#5fe8d8' }), stamp = new THREE.Mesh(new THREE.PlaneGeometry(3.9 * st.ratio, 3.9), flatMat({ map: st.map, opacity: 0 })); stamp.position.z = 1.2; stamp.renderOrder = 8; file.add(stamp)
  const halo = [0, 1, 2].map(i => { const m = new THREE.Mesh(new THREE.TorusGeometry(17, .28, 8, 96), flatMat({ color: '#5fe8d8', opacity: 0, blending: THREE.AdditiveBlending })); m.rotation.x = Math.PI / 2; m.position.copy(file.position); scene.add(m); return m })
  let sealed = false, seal = 0

  // Real place names, and the lighthouse beam
  const names = [['Ripon Building', -313, 52, -2291], ['Chennai Central', 105, 58, -2377], ['LIC Building', -912, 60, -353], ['Police headquarters', 489, 25, 2165], ['University of Madras', 760, 42, -470]].map(([t, x, y, z]) => { const l = label(tr(t), { size: 48, weight: 600, color: '#fff' }), m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flatMat({ map: l.map })); m.position.set(x, y, z); m.userData = { ratio: l.ratio, text: t }; m.renderOrder = 4; scene.add(m); return m })
  const ray = new THREE.Mesh(new THREE.ConeGeometry(34, 620, 24, 1, true).translate(0, -310, 0).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uLit: U.uLit }, vertexShader: 'varying float vL; void main(){ vL = length(position) / 620.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vL; uniform float uLit; void main(){ gl_FragColor = vec4(vec3(1., .9, .68) * .2 * uLit * pow(1. - vL, 2.2), 1.); }' }))
  ray.position.set(534, 44, 2356); scene.add(ray)

  const torch = new THREE.SpotLight('#ffd08a', 1, 0, .13, .7, 0); scene.add(torch, torch.target)
  const caster = new THREE.Raycaster(), mouse = new THREE.Vector2(.3, .1), aim = new THREE.Vector2(.3, .1), eye = new THREE.Vector3(), look = new THREE.Vector3(), spot = new THREE.Vector3(1e9, 0, 0)
  let p = 0, q = 0, held = false, stale = true, count = 0, last = 0, T0 = 0
  const frame = (dt, t) => {
    U.uTime.value = t; if (!calm) { T0 += dt; U.uRise.value = Math.min(2, T0 / 1.7) }
    if (!held && !calm) aim.set(.35 + Math.sin(t * .5) * .4, .1 + Math.sin(t * .83) * .2)
    mouse.lerp(aim, 1 - Math.exp(-dt * 12)); q += (p - q) * (calm ? 1 : 1 - Math.exp(-dt * 3.2))
    const x = q * 5, k = x - Math.sin(x * 2 * Math.PI) / (2 * Math.PI) * .75 // lingers at each stop
    minute += ((fixed ?? START + (END - START) * q) - minute) * (calm ? 1 : 1 - Math.exp(-dt * 5)); light()
    frameUp(k); along(k, 1, eye); along(k, 2, look); const wide = camera.aspect >= 1
    if (!calm) { eye.y += Math.sin(t * .5) * .5 + mouse.y * 2; look.x += mouse.x * 2 }
    camera.position.copy(eye); camera.lookAt(look); camera.updateMatrixWorld(); dome.position.copy(eye)
    if (!calm) traffic.move(dt)
    BUILD.forEach((b, i) => marks.set(i, calm ? 2 : b ? Math.min(1.05, Math.max(0, (k - b[0]) / (b[1] - b[0]) * 1.05)) : Math.min(1.05, T0 / 7))); marks.move(t)
    // Sunlight and shadows follow the camera
    w.copy(look).sub(eye).setY(0).normalize(); w.multiplyScalar(300).add(eye).setY(0)
    if (stale || w.distanceTo(spot) > 12 || (sun.visible && ++count % 3 === 0 && !calm)) { if (w.distanceTo(spot) > 12) spot.copy(w); sun.target.position.copy(spot); sun.position.copy(spot).addScaledVector(U.uSun.value, 1900); sun.target.updateMatrixWorld(); r.shadowMap.needsUpdate = sun.visible; stale = false }

    caster.setFromCamera(mouse, camera); torch.position.copy(eye); torch.position.y -= 1; torch.target.position.copy(eye).addScaledVector(caster.ray.direction, 100)
    torch.intensity = U.uGlow.value * 5.5 * (.12 + .88 * U.uLit.value) * (k > 1.4 ? 0 : 1)
    // Signs and place names behind the text step back while there is text to read
    const read = Math.max(0, 1 - Math.abs(k - Math.round(k)) / .16), clear = (x, y) => 1 - .9 * read * (Math.abs(x) < .64 && Math.abs(y) < .75 ? 1 : 0)
    for (const n of signs) {
      n.sign.quaternion.copy(camera.quaternion); n.sign.getWorldPosition(v); const far = eye.distanceTo(v); v.project(camera)
      const off = Math.hypot((v.x - mouse.x) * camera.aspect, v.y - mouse.y), near = v.z < 1 && far < 520
      n.light += ((near ? Math.max(0, 1 - off / .34) : 0) - n.light) * (1 - Math.exp(-dt * 10))
      if (n.tell && n.at < 0 && held && off < .13 && near && k < 2.6) { n.at = t; n.sign.material.map = n.hit.map; n.size(n.hit, 8.4); n.line.material.color.set('#ff3d66'); onFind(n.name) }
      // Signs keep a readable size, make way for the text, and fade as the camera passes
      const grow = Math.min(3.2, Math.max(1, far / 130)); if (n.at < 0) n.size({ ratio: n.sign.material.map.image.width / n.sign.material.map.image.height }, 3.2 * grow); else n.size(n.hit, 5.2 * grow)
      const o = near ? Math.min(1, Math.max(0, (far - 45) / 40)) * Math.min(1, (520 - far) / 120) * (wide ? clear(v.x, v.y) : k > .3 || v.y < .1 ? .12 : 1) * (k > 2.7 ? 0 : 1) : 0
      n.g.visible = o > .01; n.sign.material.opacity = o * (n.at >= 0 ? 1 : .72 + n.light * .28); n.line.material.opacity = o * .5
      const a = n.at < 0 ? 0 : Math.min(1, (t - n.at) / 1.1); n.beam.material.opacity = a ? o * (.12 + .5 * (1 - a)) : 0; n.beam.scale.set(1 + (1 - a), Math.max(.01, a), 1 + (1 - a)); n.wave.scale.setScalar(1 + a * 120); n.wave.material.opacity = a && a < 1 ? (1 - a) * .9 : 0
    }
    const on = (a, b, f = .3) => Math.min(1, Math.max(0, Math.min((k - a) / f, (b - k) / f)))
    const re = on(.55, 1.4); bowMat.uniforms.uOn.value = re * (.55 + .45 * U.uLit.value); bow.forEach(m => { m.visible = re > 0 }); board.visible = re > 0 && wide && read < .5; board.scale.setScalar(Math.max(.01, re)); board.position.y = hub.y + Math.sin(t * .8)
    const sc = on(2.5, 3.6, .25); mark.visible = sc > 0
    marks.set(6, sc ? high : 0)
    if (sc) {
      high += (Math.max(1, Math.round(goal / 5)) * .1 - high) * (1 - Math.exp(-dt * 5)); const lv = level(goal); marks.tone(tone.lerp(tint.set(LIGHT[lv]), .1))
      if (shown !== goal) { shown = goal; mark.material.map?.dispose(); const l = label(`${goal} ${tr(lv)}`, { size: 72, color: '#fff', plate: 'rgba(5,20,36,.86)' }); mark.material.map = l.map; mark.material.needsUpdate = true; mark.scale.set(9 * l.ratio, 9, 1) }
      mark.position.set(T[0], high * 47.5 + 14, T[1]); mark.quaternion.copy(camera.quaternion)
    }
    const fi = on(3.6, 4.45, .2); file.visible = fi > 0 && wide && (read < .5 || seal > .01); file.scale.setScalar(Math.max(.01, fi)); file.position.y = 36 + Math.sin(t) * .5
    seal += ((sealed ? 1 : 0) - seal) * (1 - Math.exp(-dt * 7)); stamp.material.opacity = seal; stamp.scale.setScalar(1 + (1 - seal) * 3); stamp.rotation.z = -.16 + (1 - seal) * .6; stamp.position.z = 1.2 + (1 - seal) * 14
    halo.forEach((m, i) => { m.visible = file.visible && seal > .01; m.material.opacity = seal * .8; m.position.y = file.position.y - 11 + i * 11 + Math.sin(t * 1.4 + i) * 1.5; m.scale.setScalar((1.6 - seal * .6) * fi) })
    for (const m of names) { const far = eye.distanceTo(m.position), h = far * .021; m.quaternion.copy(camera.quaternion); m.scale.set(h * m.userData.ratio, h, 1); v.copy(m.position).project(camera); m.material.opacity = Math.min(1, Math.max(0, (far - 70) / 60)) * Math.min(1, Math.max(0, (900 - far) / 200)) * clear(v.x, v.y) * (wide ? .92 : 0); m.visible = m.material.opacity > .01 }
    ray.rotation.y = t * .9; ray.visible = U.uLit.value > .01
    if (Math.abs(t - last) > .12) { last = t; const place = PLACES.findLast(a => a[0] <= k)?.[1] ?? PLACES[0][1]; onMove({ x: eye.x, z: eye.z, turn: Math.atan2(look.x - eye.x, -(look.z - eye.z)), place, minute, k }) }
  }

  // Draw loop: sharp when there is time for it, coarser when the graphics chip falls behind
  // While there is text to read, the landmark stands beside it or below it
  const ASIDE = [[.22, -.2], [0, 0], [.385, 0], [.39, 0], [.05, -.24], [.42, .02]]
  const frameUp = k => { const a = canvas.clientWidth, b = canvas.clientHeight; if (!a) return; if (a <= b) return camera.setViewOffset(a, b, 0, b * .13, a, b)
    const i = Math.max(0, Math.min(5, Math.round(k))), e = Math.max(0, 1 - Math.abs(k - i) / .36), s = e * e * (3 - 2 * e); camera.setViewOffset(a, b, ASIDE[i][0] * a * s, ASIDE[i][1] * b * s, a, b) }
  let sharp = Math.min(devicePixelRatio, 1.5), slow = 0, id = 0, then = 0, seen = true, dead = false
  const fit = () => { const { clientWidth: a, clientHeight: b } = canvas; if (!a || !b) return; r.setPixelRatio(sharp); r.setSize(a, b, false); camera.aspect = a / b; camera.fov = a < b ? 64 : 50; camera.updateProjectionMatrix() }
  const ro = new ResizeObserver(fit); ro.observe(canvas); fit()
  const tick = now => {
    id = 0; if (dead || !seen || document.hidden) { then = 0; return }
    const gap = then ? (now - then) / 1000 : .016; then = now
    if (gap < .25 && now > 5000) { slow += gap > .024 ? 1 : -.5; slow = Math.max(0, slow); if (slow > 45 && sharp > .7) { sharp *= .85; slow = 0; fit() } }
    frame(Math.min(.05, gap), now / 1000); r.render(scene, camera); id = requestAnimationFrame(tick)
  }
  const wake = () => { if (!id && !dead) id = requestAnimationFrame(tick) }
  const io = new IntersectionObserver(e => { seen = e[0].isIntersecting; wake() }); io.observe(canvas); document.addEventListener('visibilitychange', wake)
  await r.compileAsync(scene, camera); wake()
  return {
    scroll: a => { p = Math.max(0, Math.min(1, a)) },
    point: (a, b) => { held = true; aim.set(a / innerWidth * 2 - 1, -(b / innerHeight * 2 - 1)) },
    /** Draws the words in the scene again, in the language now on screen. */
    words() {
      for (const m of names) { const l = label(tr(m.userData.text), { size: 48, weight: 600, color: '#fff' }); m.material.map.dispose(); m.material.map = l.map; m.userData.ratio = l.ratio }
      for (const n of signs) if (n.tell) { const l = label(n.name, { color: '#fff', sub: tr(n.tell), plate: '#d92c54', size: 60 }); if (n.at >= 0) n.sign.material.map = l.map; n.hit.map.dispose(); n.hit = l }
      const l = label(tr('Confirmed as fraud'), { size: 64, color: '#04211f', plate: '#5fe8d8' }); stamp.material.map.dispose(); stamp.material.map = l.map; stamp.geometry.dispose(); stamp.geometry = new THREE.PlaneGeometry(3.9 * l.ratio, 3.9); shown = -1
    },
    score: n => { goal = n }, seal: on => { sealed = on }, time: m => { fixed = m }, info: () => ({ ...r.info.render, sharp }),
    map: roads.filter(a => a[0] === 2).map(a => 'M' + a[2].map(p => p.map(Math.round)).join('L')).join(''),
    // For taking test pictures: one exact moment, without the draw loop
    still(a, m, n = 40) { dead = true; p = q = a; fixed = m ?? null; T0 = 9; for (let i = 0; i < n; i++) frame(.05, i * .05 + 9); r.shadowMap.needsUpdate = true; r.render(scene, camera) },
    stop() { dead = true; cancelAnimationFrame(id); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake); dispose(); sky.dispose(); grain.dispose(); scene.traverse(o => { o.geometry?.dispose(); [o.material].flat().forEach(m => { m?.map?.dispose(); m?.dispose?.() }) }); r.dispose() },
  }
}
