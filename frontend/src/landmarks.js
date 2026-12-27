import * as THREE from 'three'

/* Six Chennai landmarks, built piece by piece from real shapes: every arch is an opening with depth, every column stands on its own.
   Each piece knows when it arrives, so the buildings put themselves together as the camera comes near.
   Sizes: Ripon Building 85 x 32 m with a 43 m tower, LIC Building 54 m, Chennai Central clock tower 41 m, lighthouse 46 m. */

export const SITES3D = ['ripon', 'central', 'lic', 'chepauk', 'police', 'light']
const M = { plaster: 0, brick: 1, concrete: 2, glass: 3, tile: 4, cloth: 5, paint: 6, grass: 7, seats: 8, clock: 9, dark: 10, pole: 11, slab: 12 }
const D = Math.PI / 180, rand = (a, b, c) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s) }

class Builder {
  constructor(id, tall) { this.id = id; this.tall = tall; this.m = new THREE.Matrix4(); this.a = { position: [], normal: [], aC: [], aM: [], aB: [], aO: [], aU: [] }; this.cache = new Map(); this.color = new THREE.Color(); this.shift = 0; this.end = 9 }
  /** Runs `fn` with the origin moved and turned. */
  at(x, y, z, turn, fn) { const old = this.m; this.m = old.clone().multiply(new THREE.Matrix4().makeRotationY(-turn).setPosition(x, y, z)); fn(); this.m = old }
  shape(key, make) { let g = this.cache.get(key); if (!g) { g = make(); if (g.index) g = g.toNonIndexed(); this.cache.set(key, g) } return g }
  add(g, x, y, z, color, mat, o = {}) {
    const m = this.m.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)).setPosition(x, y, z)), nm = new THREE.Matrix3().getNormalMatrix(m), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, v = new THREE.Vector3()
    v.set(0, (o.mid ?? 0), 0).applyMatrix4(m); const O = [v.x, v.y, v.z], seed = rand(...O), born = o.born ?? Math.min(.86, .06 + Math.max(0, O[1]) / this.tall * .72 + seed * .08 + this.shift)
    this.color.set(color)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.a.position.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.a.normal.push(v.x, v.y, v.z)
      this.a.aC.push(this.color.r, this.color.g, this.color.b); this.a.aM.push(mat, seed); this.a.aB.push(born, o.gone ?? this.end, this.id); this.a.aO.push(...O); this.a.aU.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
    }
  }
  /** Box with its foot at y. */
  box(w, h, d, x, y, z, color, mat, o) { this.add(this.shape(`b${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`, () => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0)), x, y, z, color, mat, { mid: h / 2, ...o }) }
  drum(r1, r2, h, x, y, z, color, mat, sides = 14, o) { this.add(this.shape(`c${r1},${r2},${h},${sides}`, () => new THREE.CylinderGeometry(r2, r1, h, sides).translate(0, h / 2, 0)), x, y, z, color, mat, { mid: h / 2, ...o }) }
  /** A round column with a base, a slight taper and a capital. */
  column(r, h, x, y, z, color, mat = M.plaster) { this.add(this.shape(`k${r},${h}`, () => new THREE.LatheGeometry([[0, 0], [r * 1.5, 0], [r * 1.5, r * .5], [r * 1.15, r * .7], [r, r], [r * .97, h * .4], [r * .84, h - r * 1.6], [r * 1.05, h - r * 1.4], [r * 1.35, h - r * .6], [r * 1.6, h - r * .5], [r * 1.6, h], [0, h]].map(p => new THREE.Vector2(...p)), 12)), x, y, z, color, mat, { mid: h / 2 }) }
  dome(r, h, x, y, z, color, mat, sides = 20) { this.add(this.shape(`d${r},${h},${sides}`, () => new THREE.SphereGeometry(r, sides, 9, 0, 7, 0, Math.PI / 2).scale(1, h / r, 1)), x, y, z, color, mat, { mid: h / 2 }) }
  /** One bay of wall, w wide and h high, with an arched opening right through it. `point` makes the arch pointed. */
  arch(w, h, open, foot, spring, depth, x, y, z, color, mat, point) {
    this.add(this.shape(`a${[w, h, open, foot, spring, depth, point]}`, () => {
      const s = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map(p => new THREE.Vector2(...p))), q = new THREE.Path(), r = open / 2
      q.moveTo(-r, foot); q.lineTo(-r, spring)
      if (point) { q.quadraticCurveTo(-r, spring + r * .9, 0, spring + r * 1.5); q.quadraticCurveTo(r, spring + r * .9, r, spring) } else q.absarc(0, spring, r, Math.PI, 0, true)
      q.lineTo(r, foot); q.closePath(); s.holes.push(q)
      return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 7 }).translate(0, 0, -depth)
    }), x, y, z, color, mat, { mid: h / 2 })
  }
  /** Raised moulding that follows an arch. */
  hood(open, spring, t, x, y, z, color, mat, point) {
    this.add(this.shape(`h${[open, spring, t, point]}`, () => {
      const s = new THREE.Shape(), r = open / 2, R = r + t; const curve = (p, k, back) => { if (point) { const f = back ? -1 : 1; p.quadraticCurveTo(-k * f, spring + k * .9, 0, spring + k * 1.5); p.quadraticCurveTo(k * f, spring + k * .9, k * f, spring) } else p.absarc(0, spring, k, back ? 0 : Math.PI, back ? Math.PI : 0, !back) }
      s.moveTo(-R, spring - .1); s.lineTo(-R, spring); curve(s, R); s.lineTo(R, spring - .1); s.lineTo(r, spring - .1); s.lineTo(r, spring); curve(s, r, true); s.lineTo(-r, spring - .1); s.closePath()
      return new THREE.ExtrudeGeometry(s, { depth: .22, bevelEnabled: false, curveSegments: 7 })
    }), x, y, z, color, mat, { mid: spring })
  }
  /** A row of small posts under a rail. */
  rail(L, x, y, z, color, mat, turn = 0, h = 1.05) { this.at(x, y, z, turn, () => { this.box(L, .16, .34, 0, 0, 0, color, mat); this.box(L, .18, .36, 0, h - .18, 0, color, mat); const n = Math.max(2, Math.round(L / .55)); this.add(this.shape(`r${L.toFixed(1)},${h}`, () => { const p = [], q = [], g = new THREE.CylinderGeometry(.09, .13, h - .3, 5, 1, true).toNonIndexed(); for (let i = 0; i < n; i++) { const X = -L / 2 + (i + .5) * L / n; for (let j = 0; j < g.attributes.position.count; j++) { p.push(g.attributes.position.getX(j) + X, g.attributes.position.getY(j) + h / 2, g.attributes.position.getZ(j)); q.push(g.attributes.normal.getX(j), g.attributes.normal.getY(j), g.attributes.normal.getZ(j)) } } const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(q, 3)); return o }), 0, 0, 0, color, mat, { mid: h / 2 }) }) }
  gable(w, h, d, x, y, z, color, mat, o) { this.add(this.shape(`g${w},${h},${d}`, () => new THREE.ExtrudeGeometry(new THREE.Shape([[-w / 2, 0], [w / 2, 0], [0, h]].map(p => new THREE.Vector2(...p))), { depth: d, bevelEnabled: false }).translate(0, 0, -d)), x, y, z, color, mat, { mid: h / 2, ...o }) }
  /** Scaffolding in front of a face. It goes up first and comes down when the wall is done. */
  scaffold(L, H, x, y, z, turn) {
    this.at(x, y, z, turn, () => { const n = Math.round(L / 3), f = Math.floor(H / 3)
      for (let i = 0; i <= n; i++) for (let j = 0; j < f; j++) for (const d of [0, 1.3]) this.box(.13, 3, .13, -L / 2 + i * L / n, j * 3, d, '#8d8f90', M.pole, { born: j / f * .5 + rand(i, j, d) * .03, gone: .97 - j / f * .1 })
      for (let j = 1; j <= f; j++) { const o = { born: j / f * .5 + .02, gone: .97 - j / f * .1 }; this.box(L, .1, 1.3, 0, j * 3, .65, '#a98f63', M.pole, o); this.box(L, .09, .09, 0, j * 3 + 1, 1.35, '#8d8f90', M.pole, o) } })
  }
  mesh(mat, depth) {
    const g = new THREE.BufferGeometry(), size = { aM: 2, aU: 2 }; for (const [k, v] of Object.entries(this.a)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, size[k] ?? 3))
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.customDepthMaterial = depth; g.computeBoundingSphere(); g.boundingSphere.radius += 30; return m
  }
}

function ripon() {
  const k = new Builder(0, 46), W = '#ece8de', T = '#dcd6c8', P = M.plaster, w = 4.05, F = [5.2, 5, 4.4], n = 21, L = n * w
  // Arcades on three floors, with rooms set back behind them
  const face = (count, off) => { let y = 0; F.forEach((h, f) => { for (let i = 0; i < count; i++) { const x = (i - (count - 1) / 2) * w; k.arch(w, h, f === 2 ? 1.9 : 2.5, f ? .95 : .1, f === 2 ? 2.3 : 2.75, .7, x, y, off, W, P); k.hood(f === 2 ? 1.9 : 2.5, f === 2 ? 2.3 : 2.75, .22, x, y, off, T, P); k.box(.55, h, .32, x - w / 2, y, off + .14, T, P); if (f) k.rail(f === 2 ? 1.9 : 2.5, x, y + .1, off - .35, W, P, 0, .9); k.box(1.5, 2.7, .1, x, y + .2, off - 3.4, '#4f3a29', M.glass) }
      k.box(count * w + 1, .5, 1.1, 0, y + h - .3, off, T, P); k.box(count * w, .18, 3.4, 0, y + h - .25, off - 1.9, W, P); k.box(count * w, h - .3, .3, 0, y, off - 3.65, '#d8d0be', P); y += h })
    k.box(count * w + 1.6, .45, 1.7, 0, y, off, T, P); k.rail(count * w, 0, y + .45, off + .1, W, P); for (let i = 0; i <= count; i += 3) k.box(.8, 1.7, .8, (i - count / 2) * w, y + .45, off + .1, T, P) }
  k.at(-313, 0, -2291, -11 * D, () => {
    face(n, 0); k.at(0, 0, -32, Math.PI, () => face(n, 0)); for (const s of [-1, 1]) k.at(s * L / 2, 0, -16, -s * Math.PI / 2, () => face(8, 0))
    k.box(L - 8, .4, 24, 0, 14.6, -16, '#b9b2a2', M.slab); k.box(L - 14, 2.6, 8, 0, 14.8, -16, W, P); k.box(L + 3, .7, 35, 0, -.3, -16, '#a8a294', M.concrete, { born: .01 })
    // Pavilions at both ends and a deep porch in the middle
    for (const s of [-1, 1]) k.at(s * (L / 2 - 4), 0, 2.2, 0, () => { let y = 0; F.forEach(h => { for (const q of [-1, 1]) { k.arch(4.4, h, 2.3, .1, h - 2.3, .8, q * 2.2, y, 0, W, P); k.hood(2.3, h - 2.3, .22, q * 2.2, y, 0, T, P) } k.box(9.6, .5, 1.2, 0, y + h - .3, 0, T, P); for (const q of [-1, 0, 1]) k.box(.6, h, .4, q * 4.3, y, .15, T, P); for (const q of [-1, 1]) k.box(.7, h, 2.2, q * 4.3, y, -1.2, W, P); y += h }); k.box(10.4, .5, 4, 0, y, -1.2, T, P); k.gable(10.2, 2.9, 3, 0, y + .5, .4, W, P); k.box(8.6, .5, 7, 0, y, -4, W, P); k.dome(2.6, 2.6, 0, y + 1.6, -4.4, '#cfc8b8', P) })
    k.at(0, 0, 4.6, 0, () => { for (const q of [-1, 0, 1]) { k.arch(4.3, 5.8, 3, 0, 3.4, .9, q * 4.3, 0, 0, W, P); k.hood(3, 3.4, .28, q * 4.3, 0, 0, T, P) } for (const q of [-1.5, -.5, .5, 1.5]) { k.column(.38, 5.4, q * 4.3, 0, .75, W); k.column(.32, 4.6, q * 4.3, 6.4, .3, W) } k.box(14.4, .7, 5.4, 0, 5.7, -1.6, T, P); k.rail(13, 0, 6.4, .5, W, P); k.box(14.2, .7, 5, 0, 11, -1.8, T, P); k.gable(14.4, 3.4, 4.4, 0, 11.7, .5, W, P); for (const s of [-1, 1]) k.at(s * 6.3, 0, -2.2, -s * Math.PI / 2, () => k.arch(4.3, 5.8, 2.6, 0, 3.4, .8, 0, 0, 0, W, P)); k.box(17, .5, 2.4, 0, 0, 2, '#b5afa2', M.concrete) })
    // Tower: square stages, clock, open belfry, dome
    k.at(0, 0, -5.4, 0, () => {
      const side = f => { for (let q = 0; q < 4; q++) k.at(0, 0, 0, q * Math.PI / 2, f) }
      k.box(9.6, 6.5, 9.6, 0, 14.4, 0, W, P); side(() => { k.box(10.4, .6, .8, 0, 20.6, 4.7, T, P); for (const s of [-1, 1]) k.box(1.1, 6.6, .5, s * 4.3, 14.4, 4.85, T, P); for (const s of [-1, 1]) { k.box(1.3, 3, .1, s * 1.7, 16.3, 4.82, '#1d2226', M.glass); k.hood(1.3, 3.2, .25, s * 1.7, 16, 4.8, T, P) } })
      k.box(8.4, 7.2, 8.4, 0, 21.2, 0, W, P); side(() => { k.box(9.4, .55, .8, 0, 28.2, 4.2, T, P); for (const s of [-1, 1]) k.box(.9, 7, .45, s * 3.8, 21.2, 4.25, T, P); k.add(k.shape('ring', () => new THREE.TorusGeometry(1.62, .17, 8, 32)), 0, 25, 4.3, T, P); k.add(k.shape('face', () => new THREE.CircleGeometry(1.5, 32)), 0, 25, 4.27, '#f1ead8', M.clock) })
      side(() => { k.arch(7.4, 5.4, 1.5, .3, 3.1, .6, 0, 28.8, 3.7, W, P); for (const s of [-1, 1]) { k.box(.62, 5.4, .5, s * 3.45, 28.8, 3.75, T, P); k.column(.24, 5, s * 1.35, 28.8, 3.95, W) } k.box(8.4, .55, .9, 0, 34.1, 3.7, T, P); k.rail(6.6, 0, 34.6, 3.7, W, P, 0, .9) }); k.box(7, 5, 5.6, 0, 29, -.3, '#3b3833', M.dark)
      for (const a of [-1, 1]) for (const b of [-1, 1]) { k.box(1, 1.9, 1, a * 3.7, 34.5, b * 3.7, W, P); k.dome(.62, .9, a * 3.7, 36.4, b * 3.7, T, P, 10) }
      k.drum(3, 2.8, 2.6, 0, 34.6, 0, W, P, 8); for (let i = 0; i < 8; i++) k.column(.2, 2.3, Math.cos(i * Math.PI / 4) * 2.9, 34.7, Math.sin(i * Math.PI / 4) * 2.9, T); k.drum(3.3, 3.3, .4, 0, 37.2, 0, T, P, 16); k.dome(2.75, 3.6, 0, 37.6, 0, '#d5d0c4', P); k.drum(.5, .35, 1, 0, 41, 0, T, P, 8); k.drum(.12, .03, 2, 0, 42, 0, '#8f7a3c', M.paint, 6)
    })
    k.scaffold(L * .4, 18, -L * .27, 0, 1.4, 0); k.scaffold(12, 36, 0, 0, -.2, 0); k.scaffold(30, 18, L / 2 + 1, 0, -16, -Math.PI / 2)
  })
  return k
}

function central() {
  const k = new Builder(1, 48), R = '#94503f', S = '#d6cab2', C = '#5b332a', B = M.brick, P = M.plaster, w = 4.2
  const row = (count, off, floors = 2) => { for (let f = 0; f < floors; f++) { const y = f * 6.2, h = 6.2, o = f ? 2 : 2.9, sp = f ? 3.1 : 3.4
    for (let i = 0; i < count; i++) { const x = (i - (count - 1) / 2) * w; k.arch(w, h, o, f ? 1.2 : 0, sp, .8, x, y, off, R, B, true); k.hood(o, sp, .3, x, y, off, S, P, true); k.box(.5, h, .5, x - w / 2, y, off + .2, i % 2 ? R : S, i % 2 ? B : P); k.box(o, 4.6, .1, x, y + .3, off - (f ? .6 : 3), '#20262a', M.glass); if (f) k.box(.14, 3.8, .16, x, y + 1.2, off - .5, S, P) }
    k.box(count * w + .8, .45, 1.2, 0, y + h - .2, off, S, P); k.box(count * w, .22, .9, 0, y + 3.1, off - .33, S, P) } }
  const tower = (x, z, s, stages, cap) => k.at(x, 0, z, 0, () => { let y = 0
    stages.forEach((h, i) => { const r = s - i * .5; k.box(r - .6, h, r - .6, 0, y, 0, R, B); for (let q = 0; q < 4; q++) k.at(0, y, 0, q * Math.PI / 2, () => { k.arch(r, h, r * .3, h * .22, h * .56, .5, 0, 0, r / 2, R, B, true); k.hood(r * .3, h * .56, .25, 0, 0, r / 2, S, P, true); k.box(r * .28, h * .5, .1, 0, h * .22, r / 2 - .28, '#1d2226', M.glass); for (const a of [-1, 1]) k.box(.9, h, .9, a * r / 2, 0, r / 2, i % 2 ? S : R, i % 2 ? P : B); k.box(r + 1.3, .5, .9, 0, h - .3, r / 2, S, P) }); y += h })
    const r = s - stages.length * .5
    for (const a of [-1, 1]) for (const b of [-1, 1]) { k.box(1, 2.2, 1, a * r / 2, y, b * r / 2, S, P); k.drum(.7, .02, 2.2, a * r / 2, y + 2.2, b * r / 2, C, M.tile, 6) }
    k.add(k.shape(`p${r},${cap}`, () => new THREE.ConeGeometry(r * .68, cap, 4, 1).rotateY(Math.PI / 4).translate(0, cap / 2, 0)), 0, y + .2, 0, C, M.tile, { mid: cap / 2 }); k.drum(.12, .03, 2.4, 0, y + cap, 0, '#4b4338', M.paint, 6); return y })
  k.at(112, 0, -2386, -9 * D, () => {
    k.at(0, 0, 10, 0, () => row(26, 0)); k.at(0, 0, -10, Math.PI, () => row(26, 0)); for (const s of [-1, 1]) k.at(s * 54.6, 0, 0, -s * Math.PI / 2, () => row(4, 0))
    k.box(108, .4, 19, 0, 0, 0, '#8d8577', M.concrete, { born: .01 }); k.box(107, 12, 12.4, 0, .2, 0, '#6d5b4a', P); k.box(109, .4, 19, 0, 12.3, 0, '#9a9080', M.slab)
    for (const s of [-1, 1]) { k.rail(46, s * 29, 12.6, 10, S, P); k.at(s * 30, 0, 0, Math.PI / 2, () => k.gable(15, 5, 44, 0, 12.6, 22, C, M.tile)) }
    tower(-54, 9, 7.6, [7.5, 7, 6], 8); tower(54, 9, 7.6, [7.5, 7, 6], 8); tower(-27, 11, 6.4, [7, 6.5, 5], 6); tower(27, 11, 6.4, [7, 6.5, 5], 6); tower(-6, 11.5, 9.4, [8, 7.5, 7, 9], 10)
    k.at(-6, 0, 11.5, 0, () => { for (let q = 0; q < 4; q++) k.at(0, 0, 0, q * Math.PI / 2, () => { k.add(k.shape('ring', () => new THREE.TorusGeometry(2, .24, 8, 32)), 0, 27.4, 4.35, S, P); k.add(k.shape('face', () => new THREE.CircleGeometry(1.9, 32)), 0, 27.4, 4.3, '#f1ead8', M.clock) }) })
    k.at(0, 0, 14.6, 0, () => { for (let i = -4; i <= 4; i++) { k.arch(4, 5, 2.9, 0, 2.6, .6, 8 + i * 4, 0, 2.6, R, B, true); k.hood(2.9, 2.6, .28, 8 + i * 4, 0, 2.6, S, P, true) } k.box(37, .5, 6, 8, 5, 0, S, P); k.rail(36, 8, 5.5, 2.4, S, P) })
    k.scaffold(40, 15, 24, 0, 18.4, 0); k.scaffold(11, 33, -6, 0, 17, 0)
  })
  return k
}

function lic() {
  const k = new Builder(2, 60), G = '#b6b0a3', C = M.concrete, L = 49, W = 19.6, n = 23, floors = 13, fh = 3.55, y0 = 6.4, top = y0 + (floors - 1) * fh + .4
  k.at(-911.8, 0, -353.5, 140 * D, () => {
    k.box(L + 14, .5, W + 16, 3, 0, 0, '#8f8a80', C, { born: .01 }); k.box(L - 1.2, top, W - 3, 0, .2, 0, '#2a2f33', M.dark)
    for (const s of [0, Math.PI]) k.at(0, 0, 0, s, () => k.at(0, 0, W / 2, 0, () => {
      for (let i = 0; i <= n; i++) { const x = -L / 2 + .9 + i * (L - 1.8) / n; for (let f = 0; f < 3; f++) k.box(.34, (top - y0) / 3, 1.15, x, y0 + f * (top - y0) / 3, -.45, '#c2bcae', C) }
      for (let f = 0; f < floors; f++) { const y = y0 + f * fh; k.box(L - 1.6, .5, .5, 0, y, -.95, '#a39d90', C); if (f === floors - 1) break; for (let i = 0; i < n; i++) { const x = -L / 2 + .9 + (i + .5) * (L - 1.8) / n, a = (L - 1.8) / n - .34; k.box(a, .85, .16, x, y + .45, -1.05, '#94907f', C); k.box(a, 2.2, .08, x, y + 1.3, -1.12, '#2b3b44', M.glass); k.box(a, .07, .16, x, y + 2.7, -1.04, '#c9c9c4', M.paint) } }
      for (let i = 0; i < 9; i++) k.box(.9, y0, .9, -L / 2 + 2 + i * (L - 4) / 8, 0, -.8, G, C); k.box(L - 2, 4.6, .1, 0, .8, -3.4, '#24323a', M.glass); k.box(L, 1, 1.4, 0, y0 - 1, -.5, G, C) }))
    // Solid end walls, in pours of concrete one floor high
    for (const s of [-1, 1]) { for (let f = 0; f < floors; f++) k.box(1, f ? fh - .05 : y0 - .05, W, s * (L / 2 - .4), f ? y0 + (f - 1) * fh : 0, 0, G, C); for (const q of [-1, 1]) k.box(1.3, top + 1.6, .8, s * (L / 2 - .4), 0, q * (W / 2 - .2), '#c9c3b5', C, { born: .8 * .5 }) }
    k.box(L, .6, W, 0, top, 0, '#a9a396', M.slab); for (const s of [-1, 1]) k.box(L, 1.5, .4, 0, top + .5, s * (W / 2 - .2), G, C)
    k.box(17, 4.6, 9, -9, top + .5, 0, '#bdb7a9', C); k.box(7, 6.6, 7, 13, top + .5, 0, '#a8a295', C); for (let i = 0; i < 7; i++) k.box(1.6, 1.7, .2, -15 + i * 2.1, top + 2, 4.6, '#29343a', M.glass); k.box(21, .4, 11, -9, top + 5, 0, '#c9c3b5', C)
    for (let i = 0; i < 5; i++) k.box(1.8, 1.4, 1.3, 2 + i * 2.3, top + .6, -5, '#d4d4cf', M.paint); k.drum(.12, .05, 9, 13, top + 7, 0, '#b63c2c', M.paint, 6)
    // The low block along Anna Salai, with a deep canopy
    k.at(6, 0, W / 2 + 7, 0, () => { k.box(50, 7.4, 11, 0, 0, 0, '#c8c2b4', C); for (let i = 0; i < 14; i++) { k.box(2.7, 2.2, .1, -22 + i * 3.4, 4.2, 5.5, '#26353d', M.glass); k.box(.35, 3, .8, -23.8 + i * 3.4, 3.9, 5.8, G, C) } k.box(52, .6, 14, 0, 7.4, 1, '#b2ac9e', M.slab); k.box(46, 2.6, .1, 0, .6, 5.52, '#1e2a30', M.glass); k.box(16, .45, 6, -8, 3.4, 8.4, '#cbc5b7', C); for (const s of [-1, 1]) k.box(.4, 3.4, .4, -8 + s * 7.4, 0, 10.8, G, C) })
    k.scaffold(L, 54, 0, 0, W / 2 + .4, 0); k.scaffold(W, 54, L / 2 + .4, 0, 0, -Math.PI / 2)
  })
  return k
}

function chepauk() {
  const k = new Builder(3, 52), C = M.concrete, N = 40, ring = (i, r) => [Math.cos(i / N * 2 * Math.PI) * r, Math.sin(i / N * 2 * Math.PI) * r]
  const tris = (list, x, y, z, color, mat, mid, key) => k.add(k.shape(key, () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(2), 3)); g.computeVertexNormals(); return g }), x, y, z, color, mat, { mid })
  k.at(527, 0, -211, 0, () => {
    k.add(k.shape('pitch', () => new THREE.CircleGeometry(66, 72).rotateX(-Math.PI / 2)), 0, .25, 0, '#4b7a33', M.grass, { born: .01 }); k.box(3.2, .08, 22, 0, .26, 0, '#b9a479', M.paint, { born: .1 }); k.add(k.shape('rope', () => new THREE.RingGeometry(61.6, 62, 72).rotateX(-Math.PI / 2)), 0, .3, 0, '#f2f2ee', M.paint, { born: .1 })
    for (let i = 0; i < N; i++) { const a = (i + .5) / N * 2 * Math.PI, pav = i % 10 === 4
      k.at(Math.cos(a) * 68, 0, Math.sin(a) * 68, a - Math.PI / 2, () => { // z points away from the pitch
        const seat = ['#d9b52c', '#2c62a4', '#d9b52c', '#e6e3da'][Math.floor(i / 2) % 4]
        for (let t = 0; t < 9; t++) { const r = t * 1.05, w = 2 * (68 + r + 1) * Math.tan(Math.PI / N); k.box(w + .1, 1 + t * .62, 1.1, 0, 0, r, '#a9a498', C, { born: .06 + t * .025 }); k.box(w - .9, .42, .5, 0, 1 + t * .62, r - .1, seat, M.seats, { born: .5 + t * .012 + i / N * .2 }) }
        for (let t = 0; t < 10; t++) { const r = 10.5 + t * 1.05, w = 2 * (68 + r + 1) * Math.tan(Math.PI / N); k.box(w + .1, .75, 1.15, 0, 8.4 + t * .74, r, '#b3aea2', C, { born: .3 + t * .02 }); if (!pav) k.box(w - .9, .42, .5, 0, 9.15 + t * .74, r - .1, seat, M.seats, { born: .56 + t * .012 + i / N * .2 }) }
        const w = 2 * 90 * Math.tan(Math.PI / N); for (const s of [-1, 1]) { k.box(.6, 16.5, 1.1, s * w / 2, 0, 21.2, '#c4beb1', C); k.box(.45, 1.1, 12, s * w / 2, 7.2, 15.5, '#aaa598', C) }
        for (const y of [4.2, 8.4, 12.6]) { k.box(w, .5, .6, 0, y, 21.4, '#c4beb1', C); k.box(w - 1, 1, .1, 0, y + .5, 21.5, '#8f9ea6', M.paint) } k.box(w - 1, 3.4, .1, 0, .3, 19.4, '#262c30', M.glass); k.box(w, 1.3, .3, 0, 16.2, 21.6, '#cdc7ba', C); if (pav) k.box(w - 1, 3, .1, 0, 9.4, 13, '#26343c', M.glass) }) }
    // Tent roofs: white cloth pulled up to a mast and down to the corners
    const S = 7; for (let i = 0; i < 20; i++) { if (i % 5 === 2) continue; const a = (i + .5) / 20 * 2 * Math.PI
      k.at(Math.cos(a) * 80, 0, Math.sin(a) * 80, a - Math.PI / 2, () => {
        const W = 2 * 92 * Math.tan(Math.PI / 20) * .98, Dp = 25, f = (u, v) => { const x = u * W / 2 * (1 - .12 * (1 - v) / 2) * (1 - .1 * (1 - v * v)), z = v * Dp / 2 * (1 - .1 * (1 - u * u)), r = Math.min(1, Math.hypot(u, v) / 1.1); return [x, 19.5 + 9.5 * (1 - r) ** 1.9 + 2.2 * (u * u * v * v), z] }, T = []
        for (let p = 0; p < S; p++) for (let q = 0; q < S; q++) { const g = t => t / S * 2 - 1, A = f(g(p), g(q)), B = f(g(p + 1), g(q)), E = f(g(p + 1), g(q + 1)), F = f(g(p), g(q + 1)); T.push([A, E, B], [A, F, E]) }
        k.shift = .12; tris(T, 0, 0, 0, '#f3f1ea', M.cloth, 24, 'tent'); k.shift = 0
        k.drum(.32, .2, 30.5, 0, 0, .2, '#dfe2e2', M.paint, 8); for (const [x, z] of [[-1, 1], [1, 1]]) k.drum(.2, .16, 21.4, x * W * .485, 0, 12.2, '#dfe2e2', M.paint, 6) }) }
    for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * 2 * Math.PI + .1; k.at(Math.cos(a) * 99, 0, Math.sin(a) * 99, a + Math.PI / 2, () => { // floodlights
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.box(.28, 46, .28, x * 1.1, 0, z * 1.1, '#b9bec0', M.paint, { born: .35 }); for (let y = 2; y < 46; y += 3.1) for (const s of [-1, 1]) { k.box(2.9, .14, .14, 0, y, s * 1.1, '#b9bec0', M.paint, { rz: s * .7, born: .3 + y * .009 }); k.box(.14, .14, 2.9, s * 1.1, y, 0, '#b9bec0', M.paint, { rx: s * .7, born: .3 + y * .009 }) }
      for (let q = 0; q < 6; q++) for (let p = 0; p < 9; p++) k.box(.95, .95, .3, (p - 4) * 1.12, 45 + q * 1.12, 1.2, '#fff6e0', M.clock + 4, { born: .82 }) ; k.box(10.6, 7, .2, 0, 44.8, .9, '#6f7679', M.paint) }) }
  })
  return k
}

function police() {
  const k = new Builder(4, 26), W = '#efebe1', T = '#ddd6c6', P = M.plaster, w = 4.5
  k.at(471.6, 0, 2092, -88.5 * D, () => { // the front faces the sea
    const L = 171, n = 38, front = 15.5
    k.box(L + 6, .8, 34, 0, 0, 0, '#a9a394', M.concrete, { born: .01 }); k.box(L - 2, 12, 22, 0, .6, -3, W, P); k.box(L, .5, 30, 0, 12.7, 0, '#b1a892', M.slab)
    for (const s of [-1, 1]) k.at(0, 0, 0, s > 0 ? 0 : Math.PI, () => { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * w; if (s > 0 && Math.abs(x) < 15) continue
      k.arch(w, 6.2, 2.9, 0, 3.4, .7, x, .8, front, W, P); k.hood(2.9, 3.4, .24, x, .8, front, T, P); k.column(.33, 4.9, x - w / 2, 7.4, front - .1, W); k.rail(w - .8, x, 7.2, front - .1, W, P, 0, 1); k.box(1.5, 3.2, .1, x, 1.2, 8.1, '#5d4733', M.glass); k.box(1.5, 3, .1, x, 7.8, 8.1, '#5d4733', M.glass); if (s > 0) k.hood(1.5, 3, .2, x, 7.8, 8.1, T, P) }
      k.box(L, .55, 1.2, 0, 6.8, front, T, P); k.box(L, .3, 8, 0, 6.8, front - 4, W, P); k.box(L + 1, .9, 1.4, 0, 12.2, front, T, P); k.rail(L, 0, 13.1, front, W, P); for (let i = 0; i <= n; i += 2) k.box(.7, 1.6, .7, (i - n / 2) * w, 13.1, front, T, P) })
    for (const s of [-1, 1]) k.at(s * L / 2, 0, 0, -s * Math.PI / 2, () => { for (let i = 0; i < 7; i++) { k.arch(4.4, 6.2, 2.4, 0, 3.4, .7, (i - 3) * 4.4, .8, 0, W, P); k.arch(4.4, 5.4, 2, .8, 2.9, .7, (i - 3) * 4.4, 7.2, 0, W, P) } k.box(32, .9, 1.4, 0, 12.2, 0, T, P) })
    // Portico: tall columns under a pediment
    k.at(0, 0, front + 5, 0, () => { for (let i = 0; i < 8; i++) { k.column(.72, 11.2, -13.3 + i * 3.8, 1.4, 0, W); if (i % 7 === 0) k.column(.72, 11.2, -13.3 + i * 3.8, 1.4, -4.4, W) } k.box(29.6, 1.7, 6.6, 0, 12.6, -2.4, T, P); k.box(30.8, .5, 7.4, 0, 14.3, -2.4, W, P); k.gable(30.4, 5.2, 7, 0, 14.8, 1, W, P); k.gable(25, 3.8, .3, 0, 15.3, 1.15, T, P); k.gable(31.6, 5.6, 20, 0, 14.9, -5.9, '#9c5a42', M.tile); for (let i = 0; i < 6; i++) k.box(30 + i * .7, .24, 3.2 + i * .7, 0, 1.2 - i * .22, .6 + i * .35, '#c1baab', M.concrete); for (let i = -2; i <= 2; i++) { k.box(2, 4.4, .1, i * 5.2, 1.6, -12, '#5d4733', M.glass); k.box(1.8, 3, .1, i * 5.2, 7.9, -12, '#5d4733', M.glass) } })
    for (const s of [-1, 1]) k.at(0, 0, 0, s * Math.PI / 2, () => k.gable(24, 5, 66, 0, 13.2, 84, '#9c5a42', M.tile))
    k.drum(.14, .06, 14, 0, 20, front - 2, '#e8e8e4', M.paint, 8); k.scaffold(54, 15, -48, 0, front + .8, 0); k.scaffold(54, 15, 48, 0, front + .8, 0)
  })
  return k
}

function light() {
  const k = new Builder(5, 48), R = '#b32a1e', W = '#ece8df', P = M.plaster, s = 9.2, bands = 9, h = 37.8 / bands
  const tri = (S, H, c = .9) => k.shape(`t${S},${H},${c}`, () => { const r = S / Math.sqrt(3), v = [0, 1, 2].map(i => new THREE.Vector2(Math.cos(i * 120 * D + 90 * D) * r, Math.sin(i * 120 * D + 90 * D) * r)), q = v.flatMap((a, i) => { const b = v[(i + 1) % 3], d = b.clone().sub(a).normalize(), z = v[(i + 2) % 3].clone().sub(a).normalize(); return [a.clone().addScaledVector(z, c), a.clone().addScaledVector(d, c)] }); return new THREE.ExtrudeGeometry(new THREE.Shape(q), { depth: H, bevelEnabled: false }).rotateX(-Math.PI / 2) })
  k.at(533.9, 0, 2355.6, 29 * D, () => {
    // Three-storey round block at the foot
    k.at(0, 0, 7.5, 0, () => { for (let f = 0; f < 3; f++) { k.drum(8.6, 8.6, 3.5, 0, f * 3.7, 0, W, P, 36); k.drum(9.5, 9.5, .35, 0, f * 3.7 + 3.4, 0, '#cfc9bb', M.concrete, 36); for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * Math.PI; k.at(Math.cos(a) * 8.6, f * 3.7, Math.sin(a) * 8.6, a - Math.PI / 2, () => { k.box(2.3, 1.6, .16, 0, 1.1, 0, '#22303a', M.glass); k.box(2.6, .14, .7, 0, 2.8, .3, '#cfc9bb', M.concrete) }) } } k.drum(9.5, 9.5, 1, 0, 11.2, 0, W, P, 36); k.drum(9.2, 9.2, .1, 0, 12.2, 0, '#a7a193', M.slab, 36) })
    for (let i = 0; i < bands; i++) { k.add(tri(s, h), 0, i * h, 0, i % 2 ? W : R, P, { mid: h / 2 }); for (let q = 0; q < 3; q++) k.at(0, i * h, 0, q * 120 * D, () => { const d = s / 2 / Math.sqrt(3); for (const x of [-1.5, 0, 1.5]) { k.box(.75, 1.7, .14, x, 1.4, d + .02, '#1f2a31', M.glass); k.box(1, .14, .4, x, 3.2, d + .15, i % 2 ? '#cfc9bb' : '#8f2219', P) } }) }
    for (let q = 0; q < 3; q++) k.at(0, 0, 0, q * 120 * D + Math.PI, () => k.box(.9, 38.6, .9, 0, 0, s / Math.sqrt(3) - .6, '#d9d3c5', M.concrete, { born: .4 }))
    // Viewing gallery behind its mesh, then the radar floor and the lantern
    k.add(tri(s + 4, .55, 1.4), 0, 37.8, 0, '#d6d0c2', M.concrete, { mid: .3 }); k.add(tri(s - 1.4, 3), 0, 38.3, 0, W, P, { mid: 1.5 }); k.add(tri(s + 3.4, .4, 1.4), 0, 41.3, 0, '#d6d0c2', M.concrete, { mid: .2 })
    for (let q = 0; q < 3; q++) k.at(0, 0, 0, q * 120 * D, () => { const z = (s + 3.6) / 2 / Math.sqrt(3), L = s + 1; for (let i = 0; i <= 14; i++) k.box(.09, 3, .09, -L / 2 + i * L / 14, 38.3, z, '#c9ced0', M.paint); for (const y of [38.8, 39.4, 40, 40.6]) k.box(L, .07, .07, 0, y, z, '#c9ced0', M.paint); k.rail(L - .6, 0, 41.7, z, '#e2ddd0', P); k.box(3, 1.5, .12, 0, 39, (s - 1.4) / 2 / Math.sqrt(3) + .03, '#1f2a31', M.glass) })
    k.drum(1.9, 1.9, 1.1, 0, 41.7, 0, R, P, 16); k.drum(1.6, 1.6, 2, 0, 42.8, 0, '#9fc3cc', M.glass, 16); for (let i = 0; i < 8; i++) k.box(.1, 2, .1, Math.cos(i * Math.PI / 4) * 1.66, 42.8, Math.sin(i * Math.PI / 4) * 1.66, '#e6e2d8', M.paint); k.dome(2, 1.3, 0, 44.8, 0, R, P, 16); k.drum(.08, .03, 2.4, 0, 46, 0, '#d8d8d4', M.paint, 6)
    for (let q = 0; q < 3; q++) k.scaffold(9, 39, -Math.sin(q * 120 * D) * 3.2, 0, Math.cos(q * 120 * D) * 3.2, q * 120 * D)
  })
  return k
}

/** The score tower on the pitch at Chepauk: one glass floor for every five points of risk. */
function tower() {
  const k = new Builder(6, 100), C = M.concrete
  k.at(527, 0, -211, 0, () => { for (let f = 0; f < 20; f++) { const y = 1 + f * 4.75, o = { born: f * .1 }
    k.box(21, 4.4, 21, 0, y + .3, 0, '#33474f', M.glass, o); k.box(24, .42, 24, 0, y, 0, '#c9c3b6', C, o); k.box(6, 4.3, 6, 0, y + .4, 0, '#6e6a62', C, o)
    for (let q = 0; q < 4; q++) k.at(0, y, 0, q * Math.PI / 2, () => { k.box(24.3, .3, .3, 0, .06, 12, '#ffffff', 14, o); for (let i = 0; i <= 10; i++) k.box(.16, 4.35, .3, -10.5 + i * 2.1, .4, 10.6, '#aeb6b9', M.paint, o); k.box(.8, 4.4, .8, 11, .4, 11, '#b9b3a6', C, o) }) } })
  return k
}

/** A tower crane next to a site. Its arm turns while the building goes up. */
function crane(id, x, z, H, arm, mat, depth) {
  const y = '#d79a1e', o = (t, g = .985) => ({ born: t, gone: g }), lattice = (k, L, s, put) => { for (let i = 0; i < L; i += 2.4) put(i, s) }
  const a = new Builder(id, H), b = new Builder(id, H)
  a.at(x, 0, z, 0, () => { a.box(5, 1, 5, 0, 0, 0, '#8d887c', M.concrete, o(0)); for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let i = 0; i < H; i += 6) a.box(.2, 6, .2, p * .9, i, q * .9, y, M.paint, o(i / H * .12, .97 - i / H * .04)); lattice(a, H, 0, i => { for (const s of [-1, 1]) { a.box(2.5, .1, .1, 0, i + 1, s * .9, y, M.paint, { ...o(i / H * .12, .97 - i / H * .04), rz: s * .75 }); a.box(.1, .1, 2.5, s * .9, i + 1, 0, y, M.paint, { ...o(i / H * .12, .97 - i / H * .04), rx: s * .75 }) } }) })
  const t = o(.13, .93); b.box(2.4, 1.6, 2.4, 0, 0, 0, y, M.paint, t); b.box(1.5, 2, 1.7, 1.7, .3, 0, '#dfe5e6', M.glass, t); b.box(.3, 7, .3, 0, 1.5, 0, y, M.paint, t)
  for (const [L, s] of [[arm, 1], [13, -1]]) { for (const q of [-.6, .6]) b.box(.16, .16, L, q, 1.6, s * L / 2, y, M.paint, t); b.box(.16, .16, L, 0, 2.7, s * L / 2, y, M.paint, t); for (let i = 0; i < L; i += 1.8) for (const q of [-.3, .3]) b.box(.08, .08, 2.1, q, 2.1, s * (i + .9), y, M.paint, { ...t, rx: .6 }); b.box(.07, .07, Math.hypot(L * .7, 6), 0, 5.4, s * L * .35, '#5b5f60', M.paint, { ...t, rx: s * Math.atan2(5.6, L * .7) }) }
  b.box(2.2, 2.4, 3, 0, .2, -11.6, '#8a857a', M.concrete, t); b.box(.06, H * .5, .06, 0, 1.6 - H * .5, arm * .62, '#3c4143', M.pole, t); b.box(3.2, .5, 1.4, 0, 1 - H * .5, arm * .62, '#a65b34', M.pole, t)
  const top = b.mesh(mat, depth); top.position.set(x, H, z); return [a.mesh(mat, depth), top]
}

export const LAND_BEGIN = `float bb = uB[int(aB.z + .5)], ee = clamp((bb - aB.x) / .1, 0., 1.), gg = clamp((bb - aB.y) / .03, 0., 1.); ee = 1. - pow(1. - ee, 3.);
  transformed = aO + (transformed - aO) * ee * (1. - gg); transformed += (1. - ee) * vec3(fract(aM.y * 13.) * 10. - 5., 16., fract(aM.y * 29.) * 10. - 5.);`
export const LAND_ATTRS = 'attribute vec3 aC, aB, aO; attribute vec2 aM, aU; varying vec3 vC; varying vec2 vM, vU; varying float vNew; uniform float uB[7]; uniform float uClock; uniform vec3 uTone;'
export const LAND_VERT = 'vC = aC; vM = aM; vU = aU; vNew = smoothstep(0., .02, ee) * (1. - ee);'
export const LAND_PAINT = `
  float k = floor(vM.x + .5), up = abs(vG.y); vec2 q = up > .75 ? vW.xz : vec2(dot(vW.xz, vec2(vG.z, -vG.x)), vW.y); vec3 T = vec3(1.);
  float blotch = texture2D(uNoise, q / vec2(9., 14.)).r, run = texture2D(uNoise, vec2(q.x / 1.7, q.y / 26.)).r, grit = texture2D(uNoise, q * .9).a; col = vC;
  float shut = mix(open(vW.xz + vG.xz * 2.), 1., 1. - exp(-vW.y / 9.)); float wash = 1.;
  if (k < .5) { T = mix(vec3(1.), surf(0., q / 2.6), .5); col *= T; relief = dot(T, vec3(.006)); col = mix(col, col * vec3(.56, .53, .47), clamp(smoothstep(.52, .95, run) * .55 + smoothstep(.55, .95, blotch) * .3 + smoothstep(1.6, 0., vW.y) * .35, 0., 1.)); }
  else if (k < 1.5) { T = surf(3., q / 1.15); col *= T * 1.05; relief = dot(T, vec3(.012)); col *= .82 + .3 * blotch; }
  else if (k < 2.5) { T = surf(2., q / 4.2); col *= mix(vec3(1.), T, .9); relief = dot(T, vec3(.008)); col = mix(col, col * vec3(.5, .49, .46), clamp(smoothstep(.45, .9, run) * .7 + smoothstep(.5, .9, blotch) * .3, 0., 1.)); col *= 1. - .25 * smoothstep(.03, .0, abs(fract(q.y / 1.775) - .5) - .47); }
  else if (k < 3.5) { vec3 R = reflect(V, normalize(vG + (vec3(vM.y, fract(vM.y * 7.), fract(vM.y * 31.)) - .5) * .04)); float F = .06 + .8 * pow(1. - abs(dot(V, vG)), 4.); bool wood = vC.r > vC.b * 1.4; vec2 p = q; float bar = step(.86, fract(q.x * 1.3)) + step(.9, fract(q.y * .9)); float curtain = step(.55, fract(vM.y * 17.)) * smoothstep(.3, .7, fract(vM.y * 5.) + sin(q.x * 9.) * .06);
    col = wood ? vC * surf(0., q / vec2(.8, 6.)) * (.65 + .35 * step(.12, fract(q.y * 5.))) : mix(vC * .5, vec3(.32, .29, .24), curtain * .5) * (1. - .6 * min(bar, 1.)); if (!wood) em += (F + .06) * (air(vec3(R.x, abs(R.y), R.z)) + uSunCol * pow(max(0., dot(R, uSun)), 900.) * 6.);
    em += uGlow * uLit * step(.52, fract(vM.y * 43.)) * mix(vec3(1., .64, .3), vec3(.85, .93, 1.), step(.7, fract(vM.y * 91.))) * .42 * (wood ? .25 : 1.); wash = .2; }
  else if (k < 4.5) { T = surf(5., (up > .15 ? vec2(dot(vW.xz, normalize(vec2(vG.z, -vG.x) + 1e-4)), vW.y / max(.2, sqrt(1. - up * up))) : q) / 2.8); col *= T; relief = dot(T, vec3(.03)); col *= .75 + .4 * blotch; }
  else if (k < 5.5) { float seam = smoothstep(.96, .99, fract(q.x / 2.4)); col *= .93 + .1 * blotch - .12 * seam; em += vC * uSunCol * max(0., -dot(vG, uSun)) * .07; }
  else if (k < 6.5) { col *= .85 + .2 * blotch; vec3 R = reflect(V, vG); em += .08 * air(vec3(R.x, abs(R.y), R.z)); col = mix(col, col * vec3(.6, .45, .35), smoothstep(.7, .95, blotch) * .5); }
  else if (k < 7.5) { col *= surf(11., vW.xz / 7.) * .7 + .3; col *= .88 + .2 * step(.5, fract((vW.x + vW.z * .3) / 11.)); }
  else if (k < 8.5) { float gap = smoothstep(.06, .1, abs(fract(q.x / .55) - .5) * 1.); col *= (.35 + .65 * gap) * (.75 + .4 * h1(floor(vec2(q.x / .55, vW.y * 2.)))); }
  else if (k < 9.5) { vec2 c = (vU - .5) * 2.; float d = length(c), a = fwidth(d) + .01, an = atan(c.x, c.y) / 6.28318, tick = step(.74, d) * step(d, .9) * step(abs(fract(an * 12. + .5) - .5), .07), m = uClock / 60.; vec2 hh = vec2(sin(m / 12. * 6.28318), cos(m / 12. * 6.28318)), mm = vec2(sin(m * 6.28318), cos(m * 6.28318));
    float hand = max(step(abs(c.x * hh.y - c.y * hh.x), .06) * step(0., dot(c, hh)) * step(dot(c, hh), .52), step(abs(c.x * mm.y - c.y * mm.x), .035) * step(0., dot(c, mm)) * step(dot(c, mm), .8)); col = vC * (1. - .92 * max(tick, hand)); em += uGlow * vec3(1., .86, .6) * uLit * .7 * (1. - max(tick, hand)); wash = 0.; }
  else if (k < 10.5) { col *= .35; wash = .3; }
  else if (k < 11.5) { col *= .8 + .3 * grit; wash = .4; }
  else if (k < 12.5) { T = surf(4., q / 5.); col *= T; relief = dot(T, vec3(.01)); col *= .75 + .4 * blotch; }
  else if (k > 13.5) { col = uTone * .5; em += uGlow * uTone * 1.1; wash = 0.; }
  else { em += uGlow * uLit * vec3(1.6, 1.5, 1.25); wash = 0.; }
  if (vG.y < -.3) col *= .55; col *= shut;
  em += uGlow * vC * T * vec3(1., .74, .46) * uLit * .15 * wash * (.35 + .65 * exp(-vW.y / 16.)) * (.7 + .5 * abs(vG.x)); // floodlights at the foot, on until sunrise
  em += uGlow * vec3(.25, .85, .8) * vNew * .35; // a piece glows faintly while it settles
`

export function buildLandmarks(painted, U) {
  U.uB = { value: new Array(7).fill(0) }; U.uTone = { value: new THREE.Vector3(1, .3, .4) }
  const mat = painted(U, { attrs: LAND_ATTRS, begin: LAND_BEGIN, vert: LAND_VERT, paint: LAND_PAINT, side: THREE.DoubleSide })
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = s => { s.uniforms.uB = U.uB; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aB, aO; attribute vec2 aM; uniform float uB[7];').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + LAND_BEGIN) }
  const group = new THREE.Group(), arms = []
  for (const f of [ripon, central, lic, chepauk, police, light, tower]) group.add(f().mesh(mat, depth))
  for (const [id, x, z, H, arm] of [[0, -342, -2268, 52, 34], [1, 150, -2358, 50, 36], [2, -876, -322, 72, 40], [3, 448, -118, 58, 46], [4, 520, 2040, 40, 40], [5, 508, 2378, 60, 26]]) { const [a, b] = crane(id, x, z, H, arm, mat, depth); group.add(a, b); arms.push(b) }
  return { group, move(t) { arms.forEach((a, i) => { a.rotation.y = i * 1.3 + Math.sin(t * .22 + i) * 1.4 }) }, tone(c) { U.uTone.value.set(c.r, c.g, c.b) }, set(i, v) { U.uB.value[i] = v } }
}
