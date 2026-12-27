import * as THREE from 'three'
import deposit from './assets/deposit.jpg'
import { label, LIGHT, stage, sun, tower, towerMaterial } from './city'

const ROW = 8.2, HALF = 6.4
// Where the walk stops: camera position, where it looks. One stop per section of the page.
const STOPS = [
  { at: [0, 2.6, 13], to: [0, 4.6, -20] },
  { at: [-1.2, 3, -9], to: [3.2, 5, -34] },
  { at: [-1.5, 4.2, -25], to: [2.2, 5.2, -40] },
  { at: [-3.2, 6.5, -46], to: [-.4, 6.4, -66] },
  { at: [-3.4, 4.6, -50], to: [-.6, 5, -66] },
  { at: [0, 34, 34], to: [0, 2, -34] },
]
const ease = x => x * x * (3 - 2 * x)

export function buildStreet(canvas, { sites, calm, onFind }) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 1, .1, 260)
  scene.fog = new THREE.FogExp2('#0f3a4d', .0135)
  scene.add(new THREE.HemisphereLight('#6fc3d6', '#2b1838', 1.15))
  const dusk = new THREE.DirectionalLight('#ff8f6b', 2.1); dusk.position.set(6, 14, -60); scene.add(dusk)
  const glow = sun(74); glow.position.set(0, 15, -170); scene.add(glow)

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 320), new THREE.MeshStandardMaterial({ color: '#0d2c3e', roughness: .55, metalness: .35 }))
  ground.rotation.x = -Math.PI / 2; ground.position.z = -70; scene.add(ground)
  const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(.16, 1.7), new THREE.MeshBasicMaterial({ color: '#ffbe4f', transparent: true, opacity: .55 }), 40)
  const m4 = new THREE.Matrix4().makeRotationX(-Math.PI / 2)
  for (let i = 0; i < 40; i++) { m4.setPosition(0, .02, 14 - i * 4); dash.setMatrixAt(i, m4) }
  scene.add(dash)

  const plain = [towerMaterial('#ffd99a', '#1a4a63', .42, 3), towerMaterial('#8fe3e0', '#164259', .36, 7), towerMaterial('#ffb38a', '#233f63', .34, 11)]
  let s = 17
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280
  const signs = []
  sites.forEach(([name, tell], i) => {
    const side = i % 2 ? 1 : -1, z = -Math.floor(i / 2) * ROW - 3
    const w = 6.2, d = 6.4, h = 7 + rnd() * 9
    const mat = tell ? towerMaterial('#ff8296', '#3a2f52', .5, i + 2) : plain[i % 3]
    const t = tower(w, h, d, mat); t.position.set(side * (HALF + w / 2), 0, z); scene.add(t)
    const back = tower(8, 10 + rnd() * 14, 7, plain[(i + 1) % 3]); back.position.set(side * (HALF + 13 + rnd() * 2), 0, z + rnd() * 3); scene.add(back)
    const face = label(name, { size: 60, color: '#a9f3ea', plate: 'rgba(5,26,44,.9)' }), hit = tell && label(name, { color: '#fff', sub: tell, plate: '#d92c54', size: 60 })
    const H = .98, y = i === 9 ? 10.6 : 3 + (i * 7 % 5) * 1.15
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: face.map, transparent: true, side: THREE.DoubleSide, depthWrite: false }))
    const size = (f, k) => { const W = Math.min(5.4, H * k * f.ratio); sign.scale.set(W, W / f.ratio, 1); sign.position.set(side * (HALF - .15 - W / 2), y, z + d / 2 + .3) }
    size(face, 1); scene.add(sign)
    signs.push({ sign, tell, face, hit, size, name, mat, found: false, light: 0 })
  })

  // The scam page itself, on a billboard across the street
  const shot = new THREE.TextureLoader().load(deposit, t => { t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true })
  const board = new THREE.Group(); board.position.set(3.7, 5.6, -37); board.rotation.y = -.28; scene.add(board)
  board.add(new THREE.Mesh(new THREE.BoxGeometry(8.6, 5.7, .3), new THREE.MeshStandardMaterial({ color: '#0a2136', roughness: .4 })))
  const page = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 5.3), new THREE.MeshBasicMaterial({ map: shot, fog: false })); page.position.z = .17; board.add(page)
  for (const x of [-3, 3]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(.3, 3.2, .3), plain[1]); leg.position.set(x, -4.3, 0); board.add(leg) }

  // The score tower: its height is the live score from the switches beside it
  const score = tower(5.4, 1, 5.4, towerMaterial('#ffffff', '#24324f', .72, 5)); score.position.set(1.8, 0, -64); scene.add(score)
  const top = new THREE.PointLight('#ff5470', 60, 26); scene.add(top)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5, .16, 12, 72), new THREE.MeshBasicMaterial({ color: '#4be3cf', transparent: true, opacity: 0 })); ring.rotation.x = Math.PI / 2; ring.position.set(1.8, 0, -64); scene.add(ring)
  const rings = [ring, ring.clone(), ring.clone()]; rings.slice(1).forEach(r => { r.material = ring.material; scene.add(r) })
  let goal = 81, high = .1, sealed = false, seal = 0

  const torch = new THREE.SpotLight('#ffd08a', 900, 90, .2, .55, 1.5); scene.add(torch, torch.target)
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(.25, .12), aim = new THREE.Vector2(.25, .12), v = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3()
  let p = 0, q = 0, held = false
  const frame = (dt, t) => {
    if (!held && !calm) aim.set(Math.sin(t * .5) * .55, .12 + Math.sin(t * .83) * .2)
    mouse.lerp(aim, 1 - Math.exp(-dt * 12)); q += (p - q) * (calm ? 1 : 1 - Math.exp(-dt * 4.5))
    const x = q * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(x)), k = ease(x - i), a = STOPS[i], b = STOPS[i + 1]
    eye.set(...a.at).lerp(v.set(...b.at), k); look.set(...a.to).lerp(v.set(...b.to), k)
    // A narrow window shows less to each side, so step back a little
    if (camera.aspect < 1) eye.z += 4
    board.visible = camera.aspect >= 1 // on a phone it would sit behind the text
    if (!calm) { eye.x += mouse.x * .5; eye.y += mouse.y * .25 }
    camera.position.copy(eye); camera.lookAt(look); camera.updateMatrixWorld()
    ray.setFromCamera(mouse, camera)
    torch.position.copy(camera.position); torch.position.y -= .4; torch.target.position.copy(camera.position).addScaledVector(ray.ray.direction, 30)
    torch.intensity = q > .9 ? 0 : 900
    for (const n of signs) {
      v.copy(n.sign.position).project(camera)
      const off = Math.hypot((v.x - mouse.x) * camera.aspect, v.y - mouse.y), near = v.z < 1 && camera.position.distanceTo(n.sign.position) < 46
      const lit = near ? Math.max(0, 1 - off / .34) : 0
      n.light += (lit - n.light) * (1 - Math.exp(-dt * 10))
      if (n.tell && !n.found && held && off < .13 && near && q < .5) { n.found = true; n.sign.material.map = n.hit.map; n.sign.material.needsUpdate = true; n.size(n.hit, 1.5); n.mat.emissiveIntensity = 2.4; onFind(n.name) }
      // Signs make way for the text on the left, and fade as the camera passes them
      const far = camera.position.distanceTo(n.sign.position), clear = Math.min(1, Math.max(0, (far - 8) / 5)) * (q > .1 ? v.x < .12 ? .16 : 1 : v.y < .14 && (v.x < -.04 || camera.aspect < 1) ? .06 : 1)
      n.sign.material.opacity = (q > .86 ? Math.max(0, 1 - (q - .86) * 12) * .4 : n.found ? 1 : .7 + n.light * .3) * clear
    }
    high += (Math.max(.6, goal / 100 * 15) - high) * (1 - Math.exp(-dt * 6)); score.scale.y = high; score.material.emissiveMap.repeat.y = high
    seal += ((sealed ? 1 : 0) - seal) * (1 - Math.exp(-dt * 3))
    top.position.set(1.8, high + 2, -60); top.color.set(sealed ? '#4be3cf' : goal >= 90 ? LIGHT.Critical : goal >= 60 ? LIGHT.High : goal >= 30 ? LIGHT.Medium : LIGHT.Low)
    score.material.emissive.lerp(top.color, .12); score.material.emissiveIntensity = 1.3 - seal * 1.05
    ring.material.opacity = seal
    rings.forEach((r, n) => { r.position.set(1.8, seal * (1.5 + n * high * .38), -64); r.rotation.z = t * (.3 + n * .1) })
  }
  const stop = stage(canvas, scene, camera, frame)
  return {
    scroll: x => { p = Math.max(0, Math.min(1, x)) },
    point: (x, y) => { held = true; aim.set(x / innerWidth * 2 - 1, -(y / innerHeight * 2 - 1)) },
    score: n => { goal = n }, seal: on => { sealed = on }, stop,
  }
}
