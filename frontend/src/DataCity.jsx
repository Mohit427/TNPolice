import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { label, LIGHT, stage, sun, tower, towerMaterial } from './city'
import { calm } from './motion'

const MAX = 36

/** The checked websites as a city. Height is the score, light is the level. Drag to turn, click to open. */
export default function DataCity({ sites, level, onFail }) {
  const canvas = useRef(), only = useRef(level), tip = useRef()
  const [hot, setHot] = useState(null)
  only.current = level
  const key = sites.map(s => `${s.id}:${s.level}:${Math.round(s.score)}`).join()
  useEffect(() => {
    const el = canvas.current, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 2, .1, 200)
    scene.add(new THREE.HemisphereLight('#7fd0df', '#2b1838', 1.3))
    const dusk = new THREE.DirectionalLight('#ff9a74', 2.4); dusk.position.set(-12, 12, -14); scene.add(dusk)
    const glow = sun(13); glow.position.set(4.5, 2.2, -16); scene.add(glow)
    const list = sites.slice(0, MAX), cols = Math.max(3, Math.ceil(Math.sqrt(list.length * 3.4))), rows = Math.ceil(list.length / cols), G = 2.35
    const land = new THREE.Group(); scene.add(land)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(cols * G + 1.4, .3, rows * G + 1.4), new THREE.MeshStandardMaterial({ color: '#12384c', roughness: .6, metalness: .3 })); slab.position.y = -.16; land.add(slab)
    const blocks = list.map((s, i) => {
      const r = Math.floor(i / cols), n = Math.min(cols, list.length - r * cols), h = .5 + s.score / 100 * 5.2
      const mat = towerMaterial(LIGHT[s.level], '#1d3e58', .8, i + 2); mat.emissiveIntensity = 1.2
      const t = tower(1.45, h, 1.45, mat); t.position.set((i % cols - (n - 1) / 2) * G, 0, (rows / 2 - .5 - r) * G); t.scale.y = calm() ? 1 : .02
      t.userData = s; land.add(t)
      const f = label(s.level === 'Unclear' ? '?' : String(Math.round(s.score)), { color: '#fff', size: 64, weight: 750 })
      const cap = new THREE.Sprite(new THREE.SpriteMaterial({ map: f.map, depthTest: false })); cap.scale.set(.78 * f.ratio, .78, 1); land.add(cap)
      return { t, cap, ratio: f.ratio, h, i, mat }
    })
    // Tallest at the back, so nothing important hides
    const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(9, 9), v = new THREE.Vector3()
    let spin = .32, want = .32, drag = null, moved = 0, over = null, age = 0
    const frame = (dt, t) => {
      age += dt
      if (!drag && !over && !calm()) want = .32 + Math.sin(t * .22) * .16 + turn
      spin += (want - spin) * (1 - Math.exp(-dt * 7)); land.rotation.y = spin
      const dist = Math.max(16.5, (cols * G / 2 + 1.2) * 1.12 / (.2867 * camera.aspect) + rows * 1.6)
      camera.position.set(0, dist * .42, dist); camera.lookAt(0, 1.9, 0); camera.updateMatrixWorld()
      const big = Math.min(2, Math.max(1, 640 / el.clientWidth)) // keep scores readable on a phone
      for (const b of blocks) {
        b.cap.scale.set(.78 * b.ratio * big, .78 * big, 1)
        const up = calm() ? 1 : Math.max(.02, 1 - Math.exp(-Math.max(0, age - b.i * .035) * 5)); b.t.scale.y = up
        const off = only.current && b.t.userData.level !== only.current
        b.mat.emissiveIntensity += ((off ? .12 : b.t === over ? 2.4 : 1.2) - b.mat.emissiveIntensity) * .2
        b.cap.position.set(b.t.position.x, b.h * up + .3 + .32 * big, b.t.position.z); b.cap.material.opacity = off ? .2 : 1
      }
      ray.setFromCamera(mouse, camera)
      const hit = drag && moved > 5 ? null : ray.intersectObjects(blocks.map(b => b.t))[0]?.object || null
      if (hit !== over) { over = hit; setHot(hit?.userData || null); el.style.cursor = hit ? 'pointer' : 'grab' }
      if (over && tip.current) { v.set(0, over.geometry.parameters.height, 0).applyMatrix4(over.matrixWorld).project(camera); tip.current.style.transform = `translate(${Math.max(90, Math.min(el.clientWidth - 150, (v.x + 1) / 2 * el.clientWidth))}px, ${Math.max(70, (1 - v.y) / 2 * el.clientHeight - 24)}px)` }
    }
    let turn = 0
    const put = e => { const r = el.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1)) }
    const down = e => { drag = { x: e.clientX, w: want }; moved = 0; put(e); el.setPointerCapture(e.pointerId) }
    const move = e => { put(e); if (drag) { moved = Math.max(moved, Math.abs(e.clientX - drag.x)); want = drag.w + (e.clientX - drag.x) * .008 } }
    const up = e => { if (drag && moved > 5) turn = want - .32; else if (drag) { ray.setFromCamera(mouse, camera); const h = ray.intersectObjects(blocks.map(b => b.t))[0]; if (h) location.hash = `#/websites/${h.object.userData.id}` } drag = null }
    const leave = () => mouse.set(9, 9)
    const on = { pointerdown: down, pointermove: move, pointerup: up, pointerleave: leave }
    let stop
    try { stop = stage(el, scene, camera, frame) } catch { onFail(); return }
    Object.entries(on).forEach(([k, f]) => el.addEventListener(k, f))
    return () => { Object.entries(on).forEach(([k, f]) => el.removeEventListener(k, f)); stop() }
  }, [key])
  return <div className="datacity"><canvas ref={canvas} role="img" aria-label={`City of ${sites.length} websites by risk score. The same websites are listed on the Websites page.`} />
    {hot && <p className="tip" ref={tip}><b>{hot.domain}</b>{hot.level === 'Unclear' ? 'Could not be read' : `${hot.level} risk, ${Math.round(hot.score)}`}<small>{hot.final_type || hot.ai_type}</small></p>}</div>
}
