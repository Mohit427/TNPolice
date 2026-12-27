import * as THREE from 'three'
import mapUrl from './assets/chennai.json?url'
import { AIR } from './sky'

/* Central Chennai from OpenStreetMap: building outlines, roads, water, sand, parks and trees.
   Units are metres. x runs east, z runs south, and 0,0 is 13.0610 N 80.2745 E.
   Heights come from the map where it has them and are estimated from the outline where it does not. */

const rnd = s => () => (s = (s * 16807 + 11) % 2147483647) / 2147483647
const hash = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s) }

/** Smooth random noise that tiles: r is fine grain over broad blotches, g and b are its slopes, a is fine grit. */
export function noise() {
  const N = 256, h = new Float32Array(N * N), r = rnd(5)
  for (const [cells, amp] of [[4, .5], [8, .27], [16, .15], [32, .1], [64, .06], [128, .035]]) {
    const g = Float32Array.from({ length: cells * cells }, r), k = N / cells
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const X = x / k, Y = y / k, i = X | 0, j = Y | 0, s = t => t * t * (3 - 2 * t), a = s(X - i), b = s(Y - j), at = (p, q) => g[(q % cells) * cells + p % cells]
      h[y * N + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b)
    }
  }
  const d = new Uint8Array(N * N * 4), c = v => Math.max(0, Math.min(255, v * 255))
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = h[y * N + x], dx = h[y * N + (x + 1) % N] - v, dy = h[((y + 1) % N) * N + x] - v
    d.set([c((v - .55) * 1.9 + .5), c(.5 + dx * 9), c(.5 + dy * 9), c(r())], (y * N + x) * 4)
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true
  return t
}

/** A lit, shadowed material whose surface is painted by a few lines of shader code. */
function painted(U, { head = '', vert = '', begin = '', paint, attrs = '', ...opts }) {
  const m = new THREE.MeshLambertMaterial(opts)
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vG; uniform float uTime, uRise; ${attrs}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${begin}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 w4 = vec4(transformed, 1.); vec3 n3 = objectNormal;
        #ifdef USE_INSTANCING
          w4 = instanceMatrix * w4; n3 = mat3(instanceMatrix) * n3;
        #endif
        vW = (modelMatrix * w4).xyz; vG = normalize(mat3(modelMatrix) * n3); ${vert}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vG;\n${AIR}
        float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float bx(vec2 f, vec4 r, vec2 w){ vec2 a = smoothstep(r.xy - w, r.xy + w, f) * (1. - smoothstep(r.zw - w, r.zw + w, f)); return a.x * a.y; }
        ${attrs.replace(/attribute[^;]+;/g, '')}\n${head}`)
      .replace('#include <color_fragment>', `vec3 col = diffuseColor.rgb, em = vec3(0.); vec3 V = normalize(vW - cameraPosition);\n${paint}\ndiffuseColor.rgb = col;`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);') // the ground faces up whichever way its triangles turn
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = em;')
      .replace('#include <opaque_fragment>', 'outgoingLight = haze(outgoingLight, vW);\n#include <opaque_fragment>')
  }
  m.customProgramCacheKey = () => paint + begin + vert
  return m
}

const RISE = 'transformed.y *= smoothstep(0., 1., uRise * 1.6 - distance(position.xz, vec2(-560., -2170.)) / 2600.);'

/* Walls. The kind of building picks the window pattern:
   0 homes, 1 offices and shops, 2 plain plaster, 3 sheds, 4 red brick Gothic, 5 white arcades, 6 LIC's fins, 7 lighthouse bands, 8 clock face
   Above 9 is a roof: 10 concrete, 11 clay tile, 12 metal sheet, 13 slate caps */
const WALLS = `
  float k = floor(vI.z + .5), seed = floor(vI.x * 4096. + .5) / 4096., H = floor(vI.y * 20. + .5) / 20., L = floor(vI.w * 20. + .5) / 20., grime = texture2D(uNoise, (vP + seed * 91.) / vec2(11., 17.)).r, streak = texture2D(uNoise, vec2(vP.x / 5. + seed * 7., vP.y / 60.)).r, grit = texture2D(uNoise, vP * .7).a;
  col = vC;
  if (k < 7.5) {
    float fl = max(1., floor(H / (k > 3.5 && k < 5.5 ? 4.8 : 3.4) + .2)), fh = H / fl, want = k < .5 ? 3.1 : k < 1.5 ? 2.5 : k > 5.5 ? 2.1 : 4.3;
    float n = max(1., floor(L / want + .35)); vec2 c = vP / vec2(L / n, fh), id = floor(c), f = fract(c), w = fwidth(c) * .75, sz = vec2(L / n, fh);
    float r = h1(id + seed * 57.), near = 1. - smoothstep(.22, .6, max(w.x, w.y)), up = vP.y / H;
    float shop = step(vP.y, fh) * step(.5, k) * step(k, 1.5), arch = step(3.5, k) * step(k, 5.5);
    float blank = k > 1.5 && k < 3.5 || L < 2. || (k < .5 && h1(vec2(seed, L)) < .28) ? 0. : 1.;
    // Plaster ages from the top edge and the ground, and runs in streaks below ledges
    float dirt = smoothstep(.42, .95, streak + up * .28) * .5 + smoothstep(.55, .95, grime) * .35 + smoothstep(1.6, 0., vP.y) * .35;
    col *= mix(1., .52, clamp(dirt * (k > 4.5 ? .35 : 1.), 0., 1.)); col *= .93 + .14 * grit;
    float lit = step(1. - uLit * (k < .5 ? .34 : .26), r) , band = 0., win = 0., frame = 0., ledge = 0., shade = 0.; vec3 glassy = vec3(.045, .06, .07);
    if (k > 5.5 && k < 6.5) { // tall concrete fins with glass between them
      win = bx(f, vec4(.2, .1, .8, .8), w); ledge = 1. - bx(f, vec4(.14, -1., .86, 2.), w); }
    else if (arch > .5) {
      vec2 q = (f - vec2(.5, .56)) * sz; float R = .27 * sz.x, A = fwidth(q.x) + .02;
      win = max(bx(f, vec4(.23, k < 4.5 ? .2 : .06, .77, .57), w), (1. - smoothstep(R - A, R + A, length(q))) * step(0., q.y));
      frame = max(bx(f, vec4(.16, .04, .84, .57), w), (1. - smoothstep(R * 1.3 - A, R * 1.3 + A, length(q))) * step(0., q.y)) - win; ledge = bx(f, vec4(-1., .93, 2., 1.1), w); }
    else {
      float wide = k > .5 ? .4 : .24 + .1 * h1(vec2(seed, 3.));
      win = bx(f, vec4(.5 - wide, k > .5 ? .24 : .3, .5 + wide, .78), w); frame = bx(f, vec4(.47 - wide, .26, .53 + wide, .82), w) - win;
      ledge = bx(f, vec4(.42 - wide, .82, .58 + wide, .88), w); shade = bx(f, vec4(.42 - wide, .66, .58 + wide, .82), w); band = bx(f, vec4(-1., .955, 2., 1.2), w);
      // Some flats have a deep balcony with a rail, some have an air conditioner under the window
      float bal = step(.72, h1(vec2(id.x, seed * 9.))) * step(k, .5) * step(.5, id.y);
      win = mix(win, bx(f, vec4(.08, .06, .92, .86), w), bal); frame *= 1. - bal;
      float rail = bal * bx(f, vec4(.05, .04, .95, .36), w); win *= 1. - rail; ledge = max(ledge * (1. - bal), rail);
      float ac = step(.8, h1(id + seed * 13.)) * (1. - bal) * bx(f, vec4(.56, .1, .84, .27), w); ledge = max(ledge, ac * blank);
    }
    if (shop > .5) { // shutters and sign boards along the street
      float s = h1(vec2(id.x, seed * 31.)); win = 0.; frame = 0.; shade = 0.; ledge = 0.; band = 0.;
      float sh = bx(f, vec4(.05, .02, .95, .66), w), sg = bx(f, vec4(.02, .7, .98, .95), w); vec3 tone = .5 + .5 * cos(6.28 * (s + vec3(0., .33, .62)));
      col = mix(col, mix(vec3(.24, .25, .26), tone * .4, .3) * (.8 + .2 * sin(vP.y * 40.) * near), sh); col = mix(col, tone * .6 + .08, sg);
      em += tone * vec3(1.1, .9, .7) * sg * uLit * step(.45, s) * .75 + vec3(1., .72, .4) * sh * uLit * step(.72, s) * .7; }
    win *= blank; frame *= blank; ledge *= mix(1., blank, step(.1, shade + frame)); shade *= blank;
    vec3 trim = k > 3.5 && k < 4.5 ? vec3(.74, .68, .58) : k > .5 && k < 1.5 ? col * .75 : vec3(.62, .6, .55);
    col = mix(col, trim, clamp(frame, 0., 1.)); col = mix(col, k > 3.5 && k < 4.5 ? trim : min(col * 1.25 + .05, vec3(.86)), clamp(ledge + band * .5, 0., 1.)); col *= 1. - .45 * shade * near;
    float g = mix(.3 * blank, win, near); col = mix(col, glassy, g);
    vec3 R = reflect(V, normalize(vG + vec3(r - .5, r * .4 - .2, h1(id.yx + seed) - .5) * .05)); float F = .05 + .7 * pow(1. - abs(dot(V, vG)), 4.) + (k > .5 && k < 1.5 ? .12 : 0.);
    em += g * F * (air(vec3(R.x, abs(R.y), R.z)) + uSunCol * pow(max(0., dot(R, uSun)), 700.) * 5.);
    vec3 lamp = mix(vec3(1., .62, .28), vec3(.75, .9, 1.), step(.62, fract(r * 7.7))) * (.35 + .65 * fract(r * 31.));
    em += uGlow * mix(lamp * lit * win * (.65 + .35 * f.y), vec3(.9, .65, .4) * uLit * .055 * blank, 1. - near);
    em += uGlow * vC * vec3(1., .66, .34) * uLit * .2 * exp(-vP.y / 5.5) * (.6 + .4 * grime); // street lamps wash the lower walls
    if (k > 4.5 && k < 5.5) em += uGlow * vC * vec3(1., .74, .46) * uLit * .22 * (1. - g); // floodlit landmarks
    if (k > 3.5 && k < 4.5) em += uGlow * vC * vec3(1., .7, .45) * uLit * .3 * (1. - g);
  } else if (k < 8.5) { // clock
    vec2 q = vP; float d = length(q), a = fwidth(d) + .01; float dial = 1. - smoothstep(.92 - a, .92 + a, d), an = atan(q.x, q.y) / 6.28318;
    float tick = step(.74, d) * step(d, .86) * step(abs(fract(an * 12. + .5) - .5), .07); float m = uClock / 60.; vec2 hh = vec2(sin(m / 12. * 6.28318), cos(m / 12. * 6.28318)), mm = vec2(sin(m * 6.28318), cos(m * 6.28318));
    float hand = max(step(abs(q.x * hh.y - q.y * hh.x), .06) * step(0., dot(q, hh)) * step(dot(q, hh), .5), step(abs(q.x * mm.y - q.y * mm.x), .04) * step(0., dot(q, mm)) * step(dot(q, mm), .78));
    col = mix(vec3(.2, .12, .08), vec3(.9, .87, .78), dial) * (1. - .9 * max(tick, hand) * dial); em += uGlow * dial * vec3(1., .86, .6) * uLit * .8 * (1. - max(tick, hand));
  } else if (k < 9.5) { // lighthouse: red and white bands
    float b = smoothstep(-.03, .03, sin(vP.y / 5.75 * 3.14159)); col = mix(vec3(.72, .7, .66), vec3(.5, .05, .035), b) * (.82 + .25 * grime);
    float s = bx(fract(vec2(vP.x / L * 1., vP.y / 5.75)), vec4(.42, .3, .58, .62), vec2(.02)); col = mix(col, vec3(.05), s); em += uGlow * col * uLit * .35 * smoothstep(46., 5., vP.y);
  } else {
    float n1 = texture2D(uNoise, vW.xz / 23. + seed).r, n2 = texture2D(uNoise, vW.xz / 4.1).r;
    col *= .62 + .55 * n1; col *= .8 + .3 * n2;
    if (k < 10.5) col = mix(col, vec3(.1, .095, .085), smoothstep(.56, .86, n1 * .6 + n2 * .5) * .75); // rain stains
    else if (k < 11.5) col *= .74 + .26 * smoothstep(-.4, .4, sin(vP.y * 9.)) * smoothstep(-.9, -.3, sin(vP.x * 14.));
    else if (k < 12.5) col *= .82 + .18 * sin((vW.x * .98 - vW.z * .2) * 5.);
    col *= .94 + .12 * grit;
    if (k > 11.5 && k < 12.5) em += .1 * air(reflect(V, vec3(0., 1., 0.)));
  }
`

const PLASTER = [['#d6c9ae', 4], ['#e4dfd3', 5], ['#d3b67f', 3], ['#a9c9a6', 2.2], ['#93b7cc', 2.2], ['#dba28a', 2.4], ['#cf8355', 1.5], ['#e3c876', 2], ['#aaa69e', 2.6], ['#b87a5e', 1], ['#74aa9c', 1.1], ['#c9a3b4', 1]]
const ROOF = ['#a09a8e', '#b8b1a3', '#8a857b', '#a85a3f', '#cbc7bb']

/** Collects walls, roofs and simple solids into one mesh per block of the city. */
class Kit {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.color = new THREE.Color() }
  tri(a, b, c, n, ua, ub, uc, info) { for (const [v, u] of [[a, ua], [b, ub], [c, uc]]) { this.p.push(...v); this.n.push(...n); this.u.push(...u); this.c.push(this.color.r, this.color.g, this.color.b); this.i.push(...info) } }
  quad(a, b, c, d, n, uv, info) { this.tri(a, b, c, n, uv[0], uv[1], uv[2], info); this.tri(a, c, d, n, uv[0], uv[2], uv[3], info) }
  /** An upright wall from one ground point to the next. `out` flips which side faces out. */
  wall(x1, z1, x2, z2, y1, y2, kind, seed, H = y2 - y1, base = y1) {
    const L = Math.hypot(x2 - x1, z2 - z1); if (L < .05) return
    this.quad([x1, y1, z1], [x2, y1, z2], [x2, y2, z2], [x1, y2, z1], [-(z2 - z1) / L, 0, (x2 - x1) / L], [[0, y1 - base], [L, y1 - base], [L, y2 - base], [0, y2 - base]], [seed, H, kind, L])
  }
  flat(ring, holes, y, kind, seed) {
    const pts = ring.map(p => new THREE.Vector2(...p)), hs = holes.map(h => h.map(p => new THREE.Vector2(...p))), all = [...pts, ...hs.flat()]
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts, hs)) {
      let [A, B, C] = [all[a], all[b], all[c]]; if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0) [B, C] = [C, B]
      this.tri([A.x, y, A.y], [B.x, y, B.y], [C.x, y, C.y], [0, 1, 0], [A.x, A.y], [B.x, B.y], [C.x, C.y], [seed, y, kind, 0])
    }
  }
  /** Turned box. x,z is its middle, y its foot. */
  box(x, y, z, w, h, d, turn, kind, roof = 10, seed = .3) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (a, b) => [x + a * c - b * s, z + a * s + b * c], q = [at(-w / 2, d / 2), at(w / 2, d / 2), at(w / 2, -d / 2), at(-w / 2, -d / 2)]
    q.forEach((p, i) => this.wall(...p, ...q[(i + 1) % 4], y, y + h, kind, seed)); if (roof) this.flat(q, [], y + h, roof, seed)
    return at
  }
  /** Round or many-sided solid that narrows from r1 to r2. */
  drum(x, y, z, r1, r2, h, sides, kind, seed = .3, turn = 0) {
    const L = 2 * Math.PI * r1 / sides
    for (let i = 0; i < sides; i++) {
      const a = turn + i / sides * 2 * Math.PI, b = turn + (i + 1) / sides * 2 * Math.PI, m = (a + b) / 2, up = (r1 - r2) / Math.hypot(r1 - r2, h), out = Math.sqrt(1 - up * up)
      const P = (t, r, yy) => [x + Math.cos(t) * r, yy, z + Math.sin(t) * r]
      this.quad(P(b, r1, y), P(a, r1, y), P(a, r2, y + h), P(b, r2, y + h), [Math.cos(m) * out, up, Math.sin(m) * out], [[0, 0], [L, 0], [L, h], [0, h]], [seed, h, kind, L])
    }
  }
  clock(x, y, z, r, turn) { // facing `turn`: 0 is south
    const s = Math.sin(turn), c = Math.cos(turn), P = (a, b) => [x + a * c, y + b, z + a * s]
    this.quad(P(-r, -r), P(r, -r), P(r, r), P(-r, r), [-s, 0, c], [[-1, -1], [1, -1], [1, 1], [-1, 1]], [0, 1, 8, 1])
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n)
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('aP', f(this.u, 2)); g.setAttribute('aC', f(this.c, 3)); g.setAttribute('aI', f(this.i, 4))
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m
  }
}

/** Landmarks modelled by hand, standing on their real outlines. */
function landmarks(k) {
  const set = c => k.color.set(c), D = Math.PI / 180
  // Chennai Central: red brick, white trim, one tall clock tower and smaller capped towers
  { const t = -9 * D, X = 112, Z = -2386, c = Math.cos(t), s = Math.sin(t), at = (a, b) => [X + a * c - b * s, Z + a * s + b * c], red = '#8f2f20'
    const cap = (a, b, w, h, top) => { const [x, z] = at(a, b); set(red); k.box(x, 0, z, w, h, w, t, 4, 0); set('#d8cdb8'); k.box(x, h, z, w + .8, 1, w + .8, t, 2, 10); set('#5a2a22'); k.drum(x, h + 1, z, w * .62, .1, top, 4, 13, .3, t + Math.PI / 4); return [x, z] }
    set(red); k.box(X, 0, Z, 112, 14.4, 20, t, 4, 11); for (const a of [-56, -28, 28, 56]) cap(a, 8, 9, 20, 8)
    const [x, z] = at(-8, 9); cap(-8, 9, 9.5, 34, 11); for (const q of [0, 1, 2, 3]) { const r = t + q * Math.PI / 2; k.clock(x - Math.sin(r) * 4.82, 29.5, z + Math.cos(r) * 4.82, 2.9, r) } }
  // Ripon Building: white, arcaded, with a clock tower over the entrance
  { const t = -11 * D, x = -313, z = -2291, white = '#e9e4d8'; set(white); k.box(x, 0, z, 13, 21, 11, t, 5, 10); k.box(x, 21, z, 8.4, 14, 8.4, t, 5, 0); set('#d9d2c2'); k.box(x, 35, z, 9.6, 1, 9.6, t, 2, 10); set(white)
    for (const q of [0, 1, 2, 3]) { const r = t + q * Math.PI / 2; k.clock(x - Math.sin(r) * 4.3, 31, z + Math.cos(r) * 4.3, 2.4, r) }
    k.drum(x, 36, z, 3.6, 3.4, 3.4, 8, 5); set('#b9b3a4'); for (const [r1, r2, y, h] of [[3.7, 3.2, 39.4, 1.4], [3.2, 1.8, 40.8, 1.5], [1.8, .1, 42.3, 1.6]]) k.drum(x, y, z, r1, r2, h, 12, 13) }
  // The lighthouse on the Marina, 46 m, with its lantern room
  { const x = 534, z = 2356; set('#ffffff'); k.drum(x, 0, z, 6.2, 5.2, 40, 6, 9, .3, .5); set('#d8d2c4'); k.drum(x, 40, z, 6.9, 6.9, 1, 12, 2); k.flat(Array.from({ length: 12 }, (_, i) => [x + Math.cos(i / 6 * Math.PI) * 6.9, z + Math.sin(i / 6 * Math.PI) * 6.9]), [], 41, 10, .2); set('#c43a28'); k.drum(x, 41.2, z, 3.2, 3.2, 1.4, 12, 2); set('#5e6a70'); k.drum(x, 42.6, z, 3, 3, 2.6, 12, 2); set('#a62c1f'); k.drum(x, 45.2, z, 3.6, .2, 2.2, 12, 13) }
  // Police headquarters on the beach road: portico with columns and a pediment towards the sea
  { const x = 489, z = 2101; set('#efeae0'); k.box(x, 0, z, 5, 1.2, 34, 0, 2, 10); for (let i = 0; i < 8; i++) k.drum(x + 1.6, 1.2, z - 15 + i * 4.3, .8, .68, 11, 12, 2); k.box(x, 12.2, z, 5.4, 2, 34, 0, 2, 0)
    const a = [x + 2.7, 14.2, z + 17.4], b = [x + 2.7, 14.2, z - 17.4], c = [x + 2.7, 19.4, z], d = [x - 14, 14.2, z + 17.4], e = [x - 14, 14.2, z - 17.4], f = [x - 14, 19.4, z], I = [.3, 5, 2, 30]
    k.tri(a, b, c, [1, 0, 0], [0, 0], [35, 0], [17, 5], I); set('#a05a42'); const n = Math.hypot(5.2, 17.4); k.quad(d, a, c, f, [0, 17.4 / n, 5.2 / n], [[0, 0], [17, 0], [17, 18], [0, 18]], [.3, 5, 11, 0]); k.quad(b, e, f, c, [0, 17.4 / n, -5.2 / n], [[0, 0], [17, 0], [17, 18], [0, 18]], [.3, 5, 11, 0]) }
  // Chepauk stadium: stands around the pitch under white tent roofs
  { const X = 527, Z = -211, N = 36, P = (i, r) => [X + Math.cos(i / N * 2 * Math.PI) * r, Z + Math.sin(i / N * 2 * Math.PI) * r]
    for (let i = 0; i < N; i++) {
      const o1 = P(i, 88), o2 = P(i + 1, 88), i1 = P(i, 62), i2 = P(i + 1, 62), up = 26 / Math.hypot(26, 15), a = (i + .5) / N * 2 * Math.PI, gap = i % 9 === 4
      set('#cdc7ba'); k.wall(...o2, ...o1, 0, gap ? 8 : 16, 1, .4); set(i % 2 ? '#c9a227' : '#2f6f9c')
      k.quad([i1[0], 1, i1[1]], [i2[0], 1, i2[1]], [o2[0], gap ? 7 : 16, o2[1]], [o1[0], gap ? 7 : 16, o1[1]], [-Math.cos(a) * .5, up, -Math.sin(a) * .5], [[0, 0], [10, 0], [10, 30], [0, 30]], [.2, 16, 12, 0])
      if (gap || i % 3 === 1) continue
      set('#eeeae0'); const t = P(i + .5, 84), q = [P(i - .1, 92), P(i + 1.1, 92), P(i + 1.1, 68), P(i - .1, 68)]
      q.forEach((p, j) => { const r = q[(j + 1) % 4], A = [p[0], 21, p[1]], B = [r[0], 21, r[1]], C = [t[0], 30, t[1]], e1 = new THREE.Vector3(B[0] - A[0], 0, B[2] - A[2]), e2 = new THREE.Vector3(C[0] - A[0], 9, C[2] - A[2]), nn = e1.cross(e2).normalize(); if (nn.y < 0) nn.negate(); k.tri(A, B, C, nn.toArray(), [0, 0], [9, 0], [4, 9], [.1, 9, 13, 0]) })
    } }
}

const ring = q => { const o = []; for (let i = 0; i < q.length; i += 2) o.push([q[i] / 5, q[i + 1] / 5]); return o }

/** A strip that follows a line. aQ holds metres along, share across (-1 to 1), and total length. */
function strips(lines) {
  const p = [], q = [], c = [], ix = []
  for (const [pts, half, tone] of lines) {
    let along = 0; const total = pts.reduce((a, b, i) => i ? a + Math.hypot(b[0] - pts[i - 1][0], b[1] - pts[i - 1][1]) : 0, 0), b0 = p.length / 3
    pts.forEach((b, i) => {
      const a = pts[Math.max(0, i - 1)], d = pts[Math.min(pts.length - 1, i + 1)], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(d[0] - b[0], d[1] - b[1]) || 1
      let nx = -(b[1] - a[1]) / l1 - (d[1] - b[1]) / l2, nz = (b[0] - a[0]) / l1 + (d[0] - b[0]) / l2; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l
      if (i) along += l1
      for (const s of [-1, 1]) { p.push(b[0] + nx * half * s, 0, b[1] + nz * half * s); q.push(along, s, total, half); c.push(tone) }
      if (i) { const v = b0 + i * 2; ix.push(v - 2, v - 1, v, v - 1, v + 1, v) }
    })
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(c, 1))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); return g
}
function areas(polys) {
  const p = [], ix = []
  for (const [outer, ...holes] of polys) {
    const v = [ring(outer), ...holes.map(ring)].map(r => r.map(a => new THREE.Vector2(...a))), b = p.length / 3
    for (const t of THREE.ShapeUtils.triangulateShape(v[0], v.slice(1))) ix.push(...t.map(i => i + b))
    // The open sea runs on past the edge of the map to the horizon
    v.flat().forEach(a => p.push(a.x > 6490 ? 42000 : a.x, 0, a.y < -8990 && a.x > 2000 ? -42000 : a.y > 9490 ? 42000 : a.y))
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); return g
}

const chunked = (items, size, at) => { const m = new Map(); for (const i of items) { const [x, z] = at(i), k = `${Math.floor(x / size)},${Math.floor(z / size)}`; m.has(k) ? m.get(k).push(i) : m.set(k, [i]) } return [...m.values()] }
function instances(geo, mat, list, place, size = 520) {
  const o = new THREE.Object3D(), c = new THREE.Color()
  return chunked(list, size, i => i).map(part => {
    const m = new THREE.InstancedMesh(geo, mat, part.length)
    part.forEach((it, i) => { o.rotation.set(0, 0, 0); o.scale.setScalar(1); c.set('#fff'); place(o, it, c); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c) })
    m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); return m
  })
}
/** Joins simple shapes into one, tagging each vertex with a part number for the shader. */
function join(parts) {
  const p = [], n = [], t = []
  for (const [g, tag] of parts) { const s = g.index ? g.toNonIndexed() : g; p.push(...s.attributes.position.array); n.push(...s.attributes.normal.array); for (let i = 0; i < s.attributes.position.count; i++) t.push(tag) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aTag', new THREE.Float32BufferAttribute(t, 1)); return g
}
function blob(r, y, x, z, s) { const g = new THREE.IcosahedronGeometry(r, 1), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(a, i), k = .8 + .42 * hash(Math.round(v.x * 9) + s, Math.round(v.y * 9) + Math.round(v.z * 9) * 3); a.setXYZ(i, v.x * k + x, v.y * k * .74 + y, v.z * k + z) } const n = []; for (let i = 0; i < a.count; i++) { const v = new THREE.Vector3(a.getX(i) - x, (a.getY(i) - y) * 1.3 + .25 * r, a.getZ(i) - z).normalize(); n.push(...v.toArray()) } g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g }
const shaggy = () => join([[new THREE.CylinderGeometry(.16, .32, 3.6, 5).translate(0, 1.8, 0), 0], [blob(2.7, 5.2, 0, 0, 1), 1], [blob(2, 4.6, 1.9, .7, 2), 1], [blob(1.9, 4.9, -1.5, -1.3, 3), 1]])
function palm() {
  const parts = [[new THREE.CylinderGeometry(.13, .22, 8.6, 5).translate(0, 4.3, 0), 0]]
  for (let i = 0; i < 11; i++) { const g = new THREE.PlaneGeometry(.95, 3.7, 2, 4), a = g.attributes.position; for (let j = 0; j < a.count; j++) { const l = (a.getY(j) + 1.85) / 3.7, x = a.getX(j) * (1 - l * .75); a.setXYZ(j, x, 8.5 + (i % 2 ? .7 : 1.5) * l * 1.3 - l * l * (2.4 + i % 3 * .6) - Math.abs(x) * .55, .1 + l * 3.4) } g.rotateY(i / 11 * 6.283 + i % 2 * .2); g.computeVertexNormals(); parts.push([g, 1]) }
  return join(parts)
}

export async function buildChennai(U) {
  const map = await (await fetch(mapUrl)).json(), city = new THREE.Group(), r = rnd(11)
  const wallMat = painted(U, { attrs: 'attribute vec3 aC; attribute vec2 aP; attribute vec4 aI; varying vec3 vC; varying vec2 vP; varying vec4 vI; uniform float uClock;', vert: 'vC = aC; vP = aP; vI = aI;', begin: RISE, paint: WALLS })
  const tiles = new Map(), tanks = [], heads = [], tile = (x, z) => { const k = `${Math.floor(x / 420)},${Math.floor(z / 420)}`; if (!tiles.has(k)) tiles.set(k, new Kit()); return tiles.get(k) }
  const total = PLASTER.reduce((a, b) => a + b[1], 0)
  for (const [h10, st, mark, outer, ...inner] of map.b) {
    if (mark === 3 || mark === 5) continue
    let H = h10 / 10; if (mark === 2) H = 50
    const o = ring(outer), hs = inner.map(ring), seed = r(), k = tile(...o[0]); let w = r() * total, area = 0; o.forEach((p, i) => { const q = o[(i + 1) % o.length]; area += p[0] * q[1] - q[0] * p[1] }); area = Math.abs(area / 2)
    const paint = mark === 1 || mark === 4 ? '#e9e4d8' : mark === 2 ? '#b9b2a2' : st === 3 ? '#8f949a' : PLASTER.find(p => (w -= p[1]) <= 0)?.[0] ?? '#cfc4ae', kind = mark === 1 || mark === 4 ? 5 : mark === 2 ? 6 : st
    const roof = mark === 4 ? '#a05a42' : st === 3 ? '#8b9298' : ROOF[Math.floor(r() * (area < 260 && H < 9 ? 5 : 3))], rk = roof === '#a85a3f' || mark === 4 ? 11 : st === 3 ? 12 : 10
    const lip = st !== 3 && rk === 10 && area > 45 && area < 9000 ? .9 : 0
    for (const g of [o, ...hs]) {
      // Points run the way round that keeps the outside on the left
      g.forEach((a, i) => { const b = g[(i + 1) % g.length]; k.color.set(paint); k.wall(...b, ...a, st === 3 ? H - 1 : 0, H + lip, kind, seed, H + lip, 0) })
      if (lip) { // a low wall around the roof
        const n = g.length, q = g.map((b, i) => { const a = g[(i + n - 1) % n], c = g[(i + 1) % n], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, nx = -(b[1] - a[1]) / l1 - (c[1] - b[1]) / l2, nz = (b[0] - a[0]) / l1 + (c[0] - b[0]) / l2, l = Math.hypot(nx, nz) || 1; return [b[0] + nx / l * .3, b[1] + nz / l * .3] })
        k.color.set(paint).multiplyScalar(.85); g.forEach((a, i) => { const j = (i + 1) % n; k.wall(...q[i], ...q[j], H, H + lip, 2, seed); k.quad([a[0], H + lip, a[1]], [g[j][0], H + lip, g[j][1]], [q[j][0], H + lip, q[j][1]], [q[i][0], H + lip, q[i][1]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [seed, H, 10, 0]) })
      }
    }
    k.color.set(roof); k.flat(o, hs, H, rk, seed)
    if (lip && !hs.length && mark !== 2) { // water tanks and stair rooms, as on nearly every Chennai roof
      const cx = o.reduce((a, b) => a + b[0], 0) / o.length, cz = o.reduce((a, b) => a + b[1], 0) / o.length, s = Math.sqrt(area)
      const inside = (x, z) => o.reduce((a, b, i) => { const c = o[(i + o.length - 1) % o.length]; return (b[1] > z) !== (c[1] > z) && x < (c[0] - b[0]) * (z - b[1]) / (c[1] - b[1]) + b[0] ? !a : a }, false), t = Math.atan2(o[1][1] - o[0][1], o[1][0] - o[0][0])
      if (area > 80 && inside(cx, cz)) { heads.push([cx, cz, H, t, Math.min(4.2, s * .28), paint]) }
      for (let n = 0; n < (area > 700 ? 4 : area > 180 ? 2 : 1); n++) { const x = cx + (r() - .5) * s * .62, z = cz + (r() - .5) * s * .62; if (inside(x, z)) tanks.push([x, z, H, .7 + r() * .5, r()]) }
    }
  }
  const lm = new Kit(); landmarks(lm); city.add(lm.mesh(wallMat)); for (const k of tiles.values()) city.add(k.mesh(wallMat))
  const top = new Kit(); for (const [x, z, y, t, s, c] of heads) { top.color.set(c); top.box(x, y, z, s, 2.6, s * .8, t, 2, 10, .5) } city.add(top.mesh(wallMat))
  const solid = painted(U, { attrs: 'attribute float aTag; varying float vT;', vert: 'vT = aTag;', begin: 'transformed *= smoothstep(.72, 1., uRise);', paint: 'col = vColor.rgb * (.7 + .5 * texture2D(uNoise, vW.xz * .3 + vW.y * .2).r) * (.86 + .14 * sin(vW.y * 16.));' })
  const tank = join([[new THREE.CylinderGeometry(.92, 1, 1.5, 10).translate(0, 1.25, 0), 0], [new THREE.CylinderGeometry(.35, .92, .3, 10).translate(0, 2.15, 0), 0], [new THREE.BoxGeometry(1.7, .5, 1.7).translate(0, .25, 0), 0]])
  city.add(...instances(tank, solid, tanks, (o, [x, z, y, s, c], col) => { o.position.set(x, y, z); o.scale.setScalar(s); col.set(c < .72 ? '#15171a' : c < .88 ? '#2f5f8f' : '#d8d6cf') }))

  // Everything flat on the ground is drawn in order, lowest first, so nothing flickers
  const layer = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; m.receiveShadow = true; city.add(m); return m }, flat = { depthTest: false, depthWrite: false, side: THREE.DoubleSide }
  const N2 = 'vec2 t1 = mat2(.8, .6, -.6, .8) * vW.xz, t2 = mat2(.38, -.92, .92, .38) * vW.xz; float a = texture2D(uNoise, vW.xz / 830.).r, b = texture2D(uNoise, t1 / 171.).r * .6 + texture2D(uNoise, t2 / 67.).r * .4, c = texture2D(uNoise, t1 / 19.).r * .5 + texture2D(uNoise, t2 / 31.).r * .5, g = texture2D(uNoise, t2 / 6.).a;'
  const land = new THREE.PlaneGeometry(90000, 90000); land.rotateX(-Math.PI / 2)
  layer(land, painted(U, { ...flat, paint: N2 + 'col = mix(vec3(.19, .165, .125), vec3(.36, .32, .26), b) * (.7 + .5 * c); col = mix(col, vec3(.085, .125, .045), smoothstep(.4, .62, a * .45 + b * .35 + c * .25) * .85); col *= .92 + .16 * g; em += uGlow * uLit * vec3(.05, .03, .014) * (.4 + b);' }), -9)
  layer(areas(map.green), painted(U, { ...flat, paint: N2 + 'col = mix(vec3(.07, .105, .035), vec3(.17, .18, .075), b * .7 + a * .3) * (.7 + .5 * c) * (.9 + .2 * g); col = mix(col, vec3(.3, .24, .16), smoothstep(.7, .85, c) * .5);' }), -8)
  layer(areas(map.sand), painted(U, { ...flat, paint: N2 + 'col = mix(vec3(.62, .5, .35), vec3(.8, .68, .5), b) * (.78 + .34 * c); col *= .9 + .2 * g; col = mix(col, col * .8, smoothstep(.55, .75, texture2D(uNoise, t1 / 97.).r) * .5);' }), -8)
  const water = (deep, chop) => new THREE.ShaderMaterial({
    ...flat, uniforms: U, vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vW; ${AIR}
      void main(){ vec3 d = vW - cameraPosition; float l = length(d); d /= l; vec2 p = vW.xz;
        vec2 n = texture2D(uNoise, p / 97. + uTime * vec2(.006, .002)).gb + texture2D(uNoise, p / 31. - uTime * vec2(.013, -.006)).gb + texture2D(uNoise, p / 9. + uTime * vec2(-.02, .035)).gb * .6 - 1.3;
        n += (texture2D(uNoise, p / 900. + uTime * .0006).gb - .5) * .5;
        float calm = 1. / (1. + l * .0016); vec3 N = normalize(vec3(n.x * ${chop}. * .1 * calm, 1., n.y * ${chop}. * .1 * calm)), R = reflect(d, N); R.y = abs(R.y) + .015;
        float F = .02 + .98 * pow(1. - max(0., dot(-d, N)), 5.); F = min(F, .72);
        vec3 col = mix(${deep} * (uAmb * 3.14 + uSunCol * max(0., uSun.y) * .6), air(normalize(R)), F);
        // The path of light the sun lays on the sea
        vec3 H = normalize(uSun - d); float e = mix(900., 160., clamp(l / 5000., 0., 1.)); col += uSunCol * step(-.01, uSun.y) * pow(max(0., dot(H, N)), e) * (.35 + F) * 1.7;
        float crest = smoothstep(.62, .8, texture2D(uNoise, p / 60. + uTime * vec2(-.012, .003)).r * texture2D(uNoise, p / 17. - uTime * .01).r * 1.8); col += crest * (uAmb * 1.5 + uSunCol * .03) * step(8.5, ${chop}.) * calm;
        gl_FragColor = vec4(haze(col, vW), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })
  layer(areas(map.sea), water('vec3(.012, .05, .058)', 9), -7); layer(areas(map.wat), water('vec3(.03, .04, .025)', 3), -7)
  const shore = map.sea.map(s => ring(s[0]).filter(p => p[0] < 6400 && Math.abs(p[1]) < 5200))
  const surf = layer(strips(shore.map(p => [p, 34, 0])), painted(U, { ...flat, transparent: true, attrs: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;', paint: `
    float x = abs(vQ.y) , n = texture2D(uNoise, vW.xz / 38.).r, m = texture2D(uNoise, vW.xz / 7. + uTime * .015).r, t = uTime * .11 + n * 1.3, wet = 1. - smoothstep(.25, .85, x + n * .3), f = 0.;
    for (int i = 0; i < 3; i++) { float q = fract(t + float(i) / 3.), at = mix(.95, .05, q); f = max(f, smoothstep(.13, .0, abs(x - at + (n - .5) * .5)) * sin(q * 3.1416) * smoothstep(.28, .6, m)); }
    col = mix(vec3(.2, .17, .13), vec3(.86), f); em += wet * .25 * air(reflect(V, vec3(0., 1., 0.))) * (1. - f); diffuseColor.a = max(f * .9, wet * .55);` }), -6)
  surf.receiveShadow = true

  const road = map.r.map(([k, w, q]) => [k, w / 5, ring(q)]), span = ([k, w, p]) => [p, w / 2, k]
  const pave = road.filter(a => a[0] < 9 && a[0] > 0).map(([k, w, p]) => [p, w / 2 + 2.6, k])
  layer(strips(pave), painted(U, { ...flat, attrs: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;', paint: N2 + 'vec2 s = fract(vec2(vQ.x, vQ.y * vQ.w) / 1.2); float j = step(.05, s.x) * step(.05, s.y); col = vec3(.29, .27, .24) * (.72 + .4 * c) * mix(.72, 1., j) * (.9 + .15 * g); em += uGlow * uLit * vec3(1., .62, .3) * .05;' }), -5)
  const lamps = 'float sp = 32., u = fract(vQ.x / sp) - .5, y = vQ.y * vQ.w, pool = exp(-(u * u * sp * sp + (y - vQ.w) * (y - vQ.w)) / 62.); em += uGlow * uLit * vec3(1., .6, .27) * (.045 + .34 * pool) * step(.5, vT) * (.75 + .5 * c);'
  layer(strips(road.filter(a => a[0] < 9).sort((a, b) => a[0] - b[0]).map(span)), painted(U, { ...flat, attrs: 'attribute vec4 aQ; attribute float aT; varying vec4 vQ; varying float vT;', vert: 'vQ = aQ; vT = aT;', paint: N2 + `
    col = mix(vec3(.075, .073, .072), vec3(.15, .145, .14), b * .6 + a * .3) * (.75 + .4 * c) * (.85 + .3 * g); if (vT < .5) col = mix(col, vec3(.2, .18, .155), .5);
    float yy = vQ.y * vQ.w, tr = smoothstep(.5, 0., abs(abs(abs(yy) - vQ.w * .5) - .85)); col *= 1. - .22 * tr; // tyre tracks
    col = mix(col, vec3(.045), smoothstep(.72, .8, texture2D(uNoise, vec2(vQ.x / 60., yy / 9.)).r) * .5); // tar patches
    float ends = smoothstep(9., 13., min(vQ.x, vQ.z - vQ.x)) * step(.5, vT), px = fwidth(yy), wear = smoothstep(.25, .5, c);
    float mid = (1. - smoothstep(.09, .09 + px, abs(yy))) * step(.5, fract(vQ.x / 7.)), edge = 1. - smoothstep(.08, .08 + px, abs(abs(yy) - vQ.w + .45));
    float zebra = step(.5, fract(yy / 1.1)) * step(9., min(vQ.x, vQ.z - vQ.x)) * step(min(vQ.x, vQ.z - vQ.x), 12.5) * step(1.5, vT) * step(40., vQ.z);
    col = mix(col, vec3(.62, .6, .55), max(max(mid, edge) * ends, zebra * .8) * wear * min(1., .25 / max(px, .1) + .35));` + lamps }), -4)
  layer(strips(road.filter(a => a[0] === 9).map(span)), painted(U, { ...flat, attrs: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;', paint: N2 + 'float yy = abs(vQ.y * vQ.w); col = vec3(.16, .13, .11) * (.6 + .6 * g) * (.8 + .3 * c); col = mix(col, vec3(.2, .19, .18), step(fract(vQ.x / .65), .35) * step(yy, 1.2) * .7); col = mix(col, vec3(.36, .33, .31), step(abs(yy - .84), .06));' }), -4)

  // Trees: a few hundred are mapped, the rest are planted along the kerbs and in the parks
  const leaf = painted(U, { side: THREE.DoubleSide, attrs: 'attribute float aTag; varying float vT;', vert: 'vT = aTag;', begin: 'transformed *= smoothstep(.6, 1., uRise); transformed.x += aTag * sin(uTime * 1.1 + instanceMatrix[3].x + position.y) * .07;', paint: `
    float n = texture2D(uNoise, vW.xz * .16 + vW.y * .13).r, m = texture2D(uNoise, vec2(vW.x + vW.y, vW.z - vW.y) * .55).r;
    if (vT > .5) { float rim = abs(dot(vG, V)); if (m < .5 - rim * 1.1) discard; col = vColor.rgb * (.35 + 1.1 * n) * (.6 + .75 * m); em += col * uSunCol * .05 * pow(max(0., dot(V, uSun)), 5.); } else col = vec3(.16, .12, .085) * (.6 + .7 * m);` })
  const trees = [[], []]; for (let i = 0; i < map.t.length; i += 3) trees[map.t[i + 2]].push([map.t[i] / 5, map.t[i + 1] / 5])
  city.add(...instances(shaggy(), leaf, trees[0], (o, [x, z], c) => { const h = hash(x, z); o.position.set(x, 0, z); o.rotation.y = h * 6.28; o.scale.set(.8 + h * .8, .85 + hash(z, x) * .7, .8 + h * .8); c.set(h < .33 ? '#3f5a22' : h < .7 ? '#4d6a2b' : '#5d6a2a') }))
  city.add(...instances(palm(), leaf, trees[1], (o, [x, z], c) => { const h = hash(x, z); o.position.set(x, 0, z); o.rotation.y = h * 6.28; o.scale.setScalar(.8 + h * .45); c.set('#5a7430') }))

  // Street lamps on the big roads, and fishing boats on the sand
  const posts = []; for (const [k, w, p] of road) { if (k !== 2) continue; let s = 16, along = 0; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); while (s < along + l) { const t = (s - along) / l, dx = (p[i][0] - p[i - 1][0]) / l, dz = (p[i][1] - p[i - 1][1]) / l; posts.push([p[i - 1][0] + dx * l * t - dz * (w / 2 + .8), p[i - 1][1] + dz * l * t + dx * (w / 2 + .8), Math.atan2(-dz, dx)]); s += 32 } along += l } }
  const post = join([[new THREE.CylinderGeometry(.07, .12, 8.6, 5).translate(0, 4.3, 0), 0], [new THREE.BoxGeometry(.09, .09, 2.2).translate(0, 8.55, -1.05), 0], [new THREE.BoxGeometry(.34, .16, .8).translate(0, 8.5, -2.1), 1]])
  city.add(...instances(post, painted(U, { attrs: 'attribute float aTag; varying float vT;', vert: 'vT = aTag;', paint: 'col = vec3(.3, .31, .32); em += uGlow * vT * uLit * vec3(3.2, 2., .95);' }), posts, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a }))
  const hull = new THREE.CylinderGeometry(1.05, .55, 1, 12, 1).toNonIndexed(), ha = hull.attributes.position; for (let i = 0; i < ha.count; i++) { const x = ha.getX(i) * 3.6; ha.setXYZ(i, x, ha.getY(i) * .8 + .4 + x * x * .035, ha.getZ(i)) } hull.computeVertexNormals()
  const boats = []; for (let i = 0; i < 46; i++) { const z = 700 + i * 36 + r() * 20; boats.push([shoreX(shore[0], z) - 42 - r() * 26, z, r()]) } for (let i = 0; i < 9; i++) boats.push([1400 + r() * 1500, 900 + r() * 2600, r(), 1])
  const hulls = instances(join([[hull, 0]]), solid, boats, (o, [x, z, c, sea], col) => { o.position.set(x, sea ? -.2 : 0, z); o.rotation.y = sea ? c * 6 : c * .5 - .2; o.scale.setScalar(sea ? 1.7 : 1.1); col.set(['#2f6d9c', '#c9502f', '#e0b43a', '#3d8a6b', '#e4ded0'][Math.floor(c * 5)]) }, 9000); city.add(...hulls)

  return { city, traffic: traffic(U, road, r), roads: road, dispose() { city.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); o.dispose?.() }) } }
}
function shoreX(line, z) { let best = 900, d = 1e9; for (const p of line) if (p[0] < 1700 && Math.abs(p[1] - z) < d) { d = Math.abs(p[1] - z); best = p[0] } return best }

/** Cars, autos and buses that drive on the left along the mapped roads. */
function traffic(U, road, r) {
  const body = new THREE.BoxGeometry(4.1, .8, 1.75).translate(0, .75, 0), cab = new THREE.BoxGeometry(2.2, .65, 1.55).translate(-.2, 1.45, 0)
  const lampF = [new THREE.BoxGeometry(.1, .2, .4).translate(2.08, .8, .6), new THREE.BoxGeometry(.1, .2, .4).translate(2.08, .8, -.6)], lampB = [new THREE.BoxGeometry(.1, .2, .4).translate(-2.08, .85, .6), new THREE.BoxGeometry(.1, .2, .4).translate(-2.08, .85, -.6)]
  const geo = join([[body, 0], [cab, 1], ...lampF.map(g => [g, 2]), ...lampB.map(g => [g, 3])])
  const mat = painted(U, { attrs: 'attribute float aTag; varying float vT;', vert: 'vT = aTag;', paint: 'col = vT < .5 ? vColor.rgb : vT < 1.5 ? mix(vColor.rgb * .4, vec3(.03, .04, .05), step(abs(vG.y), .5)) : vec3(.4); if (vT > 1.5) em += uGlow * uLit * (vT < 2.5 ? vec3(3.4, 3., 2.3) : vec3(2.2, .12, .06)); if (vT > .5 && vT < 1.5) em += .15 * air(vec3(reflect(V, vG).x, abs(reflect(V, vG).y), reflect(V, vG).z));' })
  const lanes = road.filter(a => a[0] === 2).map(([, w, p]) => { const at = [0]; for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, at, w, l: at.at(-1) } }).filter(a => a.l > 90)
  const N = 260, m = new THREE.InstancedMesh(geo, mat, N), o = new THREE.Object3D(), c = new THREE.Color(), cars = []; m.castShadow = true; m.frustumCulled = false
  const sum = lanes.reduce((a, b) => a + b.l, 0)
  for (let i = 0; i < N; i++) {
    let x = r() * sum; const lane = lanes.find(a => (x -= a.l) <= 0) ?? lanes[0], t = r(), kind = t < .22 ? 'auto' : t < .32 ? 'bus' : 'car'
    cars.push({ lane, s: r() * lane.l, v: kind === 'bus' ? 8 : 9 + r() * 5, y: (r() < .5 ? -.5 : .22) * lane.w * .5, k: kind === 'auto' ? [.66, 1.15, .74] : kind === 'bus' ? [2.6, 2.1, 1.4] : [1, 1, 1] })
    m.setColorAt(i, c.set(kind === 'auto' ? '#e8b420' : kind === 'bus' ? '#b8302a' : ['#e8e8e6', '#e8e8e6', '#9aa0a6', '#2b2e33', '#7a1f1f', '#274a72'][Math.floor(r() * 6)]))
  }
  return { mesh: m, move(dt) {
    cars.forEach((a, i) => {
      const { p, at, l } = a.lane; a.s = (a.s + a.v * dt) % l; let j = 1; while (j < at.length - 1 && at[j] < a.s) j++
      const t = (a.s - at[j - 1]) / (at[j] - at[j - 1] || 1), dx = p[j][0] - p[j - 1][0], dz = p[j][1] - p[j - 1][1], q = Math.hypot(dx, dz) || 1, grow = Math.min(1, a.s / 6, (l - a.s) / 6)
      o.position.set(p[j - 1][0] + dx * t - dz / q * a.y, 0, p[j - 1][1] + dz * t + dx / q * a.y); o.rotation.y = Math.atan2(-dz, dx); o.scale.set(...a.k.map(v => v * Math.max(.01, grow))); o.updateMatrix(); m.setMatrixAt(i, o.matrix)
    }); m.instanceMatrix.needsUpdate = true
  } }
}
