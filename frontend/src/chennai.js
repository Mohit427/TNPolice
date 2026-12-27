import * as THREE from 'three'
import groundUrl from './assets/chennai/ground.jpg'
import mapUrl from './assets/chennai/map.json?url'
import shadeUrl from './assets/chennai/shade.jpg'
import surfaceUrl from './assets/chennai/surfaces.jpg'
import treeUrl from './assets/chennai/trees.webp'
import { AIR } from './sky'

/* Central Chennai from OpenStreetMap: building outlines, roads, water, sand, parks and trees.
   Units are metres. x runs east, z runs south, and 0,0 is 13.0610 N 80.2745 E.
   Heights come from the map where it has them and are estimated from the outline where it does not.
   Surfaces are photographs: a satellite picture for the ground and roofs, and close-up photos for walls, roads and sand. */

const PHOTO = `
uniform sampler2D uGround, uShade; uniform sampler2DArray uSurf;
vec3 surf(float n, vec2 p){ return texture(uSurf, vec3(p, n)).rgb * 3.3333; }
vec3 sat(vec2 p){ return mix(vec3(.13, .128, .112), texture2D(uGround, vec2((p.x + 4000.) / 8000., .5 - p.y / 10000.)).rgb * .4545, smoothstep(5000., 4600., abs(p.y)) * smoothstep(4000., 3700., abs(p.x))); }
float open(vec2 p){ return texture2D(uShade, vec2((p.x + 1500.) / 3000., .5 - p.y / 6000.)).r; }
`
const load = (url, o = {}) => new THREE.TextureLoader().loadAsync(url).then(t => Object.assign(t, { colorSpace: THREE.SRGBColorSpace, anisotropy: 4 }, o))
/** The strip of close-up photos, as numbered layers that each repeat on their own. */
async function surfaces() {
  const img = (await load(surfaceUrl)).image, S = 512, n = img.height / S, c = document.createElement('canvas'); c.width = S; c.height = img.height
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
  const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, S, img.height).data.buffer), S, S, n)
  return Object.assign(t, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 6, needsUpdate: true })
}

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
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vG;\n${AIR}${PHOTO}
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
  col = mix(vec3(dot(vC, vec3(.3, .55, .15))), vC, k < 3.5 ? .72 : 1.);
  if (k < 7.5) {
    float tall = step(3.5, k) * step(k, 5.5), fl = max(1., floor(H / (tall > .5 ? 4.8 : 3.4) + .2)), fh = H / fl, want = k < .5 ? 3.1 : k < 1.5 ? 2.5 : k > 5.5 ? 2.1 : 4.3;
    float n = max(1., floor(L / want + .35)); vec2 c = vP / vec2(L / n, fh), id = floor(c), f = fract(c), w = fwidth(c) * .75, sz = vec2(L / n, fh);
    float r = h1(id + seed * 57.), near = 1. - smoothstep(.22, .6, max(w.x, w.y)), up = vP.y / H;
    // Glass sits 22 cm behind the wall: shift it by the viewing angle, and what is left over is the side of the opening
    vec3 T = vec3(vG.z, 0., -vG.x); vec2 f2 = f + clamp(vec2(dot(V, T), V.y) / max(.18, -dot(V, vG)) * .22, -.7, .7) / sz * near;
    float shop = step(vP.y, fh) * step(.5, k) * step(k, 1.5), arch = step(3.5, k) * step(k, 5.5);
    float blank = k > 1.5 && k < 3.5 || L < 2. || (k < .5 && h1(vec2(seed, L)) < .28) ? 0. : 1.;
    // Photographed plaster, concrete or brick, with mould and rain streaks where Chennai's walls get them
    vec2 q0 = vP + seed * 41.; float skin = k > 3.5 && k < 4.5 ? 3. : k > 5.5 ? 2. : seed < .5 ? 0. : seed < .8 ? 1. : 2.;
    col *= mix(vec3(1.), surf(skin, q0 / (skin > 2.5 ? 1.1 : skin > .5 ? 4.6 : 3.1)), k > 4.5 && k < 5.5 ? .4 : .85);
    float dirt = clamp(smoothstep(.4, .9, streak + up * .3) * .55 + smoothstep(.5, .95, grime) * .45 + smoothstep(2.2, 0., vP.y) * .4, 0., 1.) * (k > 4.5 && k < 5.5 ? .35 : 1.);
    col = mix(col, col * surf(1., q0 / vec2(6.5, 9.)) * vec3(.5, .49, .45), dirt * .85);
    float shut = mix(open(vW.xz + vG.xz * 2.2), 1., 1. - exp(-vP.y / (5. + H * .35))); col *= shut;
    float lit = step(1. - uLit * (k < .5 ? .34 : .26), r) , band = 0., win = 0., hole = 0., frame = 0., ledge = 0., shade = 0.; vec3 glassy = vec3(.045, .06, .07);
    if (k > 5.5 && k < 6.5) { // tall concrete fins with glass between them
      hole = bx(f, vec4(.2, .1, .8, .8), w); win = hole * bx(f2, vec4(.2, .1, .8, .8), w); ledge = 1. - bx(f, vec4(.14, -1., .86, 2.), w); }
    else if (arch > .5) {
      vec2 q = (f - vec2(.5, .56)) * sz, q2 = (f2 - vec2(.5, .56)) * sz; float R = .27 * sz.x, A = fwidth(q.x) + .02, lo = k < 4.5 ? .2 : .06;
      hole = max(bx(f, vec4(.23, lo, .77, .57), w), (1. - smoothstep(R - A, R + A, length(q))) * step(0., q.y));
      win = hole * max(bx(f2, vec4(.23, lo, .77, .57), w), (1. - smoothstep(R - A, R + A, length(q2))) * step(0., q2.y));
      frame = max(bx(f, vec4(.16, .04, .84, .57), w), (1. - smoothstep(R * 1.3 - A, R * 1.3 + A, length(q))) * step(0., q.y)) - hole; ledge = bx(f, vec4(-1., .93, 2., 1.1), w); }
    else {
      float wide = k > .5 ? .4 : .24 + .1 * h1(vec2(seed, 3.));
      vec4 op = vec4(.5 - wide, k > .5 ? .24 : .3, .5 + wide, .78); hole = bx(f, op, w); win = hole * bx(f2, op, w); frame = bx(f, vec4(.47 - wide, .26, .53 + wide, .82), w) - hole;
      // Curtains, frames, a middle bar, and the iron grille most homes have
      vec2 g2 = (f2 - op.xy) / (op.zw - op.xy); float bars = k > .5 ? step(.94, fract(g2.x * 2. + .03)) : max(step(.9, fract(g2.x * 2. + .05)), step(.78, fract(g2.x * 11.)) * step(.4, h1(vec2(seed, 5.))) * .7);
      if (h1(id + 3.) < .4 && g2.x + h1(id + 1.) > .65) glassy = vec3(.3, .27, .22) * (.6 + .5 * h1(id + 8.));
      glassy = mix(glassy, vec3(.28, .26, .22), bars * near);
      ledge = bx(f, vec4(.42 - wide, .82, .58 + wide, .88), w); shade = bx(f, vec4(.42 - wide, .66, .58 + wide, .82), w); band = bx(f, vec4(-1., .955, 2., 1.2), w);
      // Some flats have a deep balcony with a rail, some have an air conditioner under the window
      float bal = step(.72, h1(vec2(id.x, seed * 9.))) * step(k, .5) * step(.5, id.y);
      float bay = bx(f, vec4(.08, .06, .92, .86), w); hole = mix(hole, bay, bal); win = mix(win, bay * bx(f2, vec4(.08, .06, .92, .86), w), bal); frame *= 1. - bal;
      float rail = bal * bx(f, vec4(.05, .04, .95, .36), w); win *= 1. - rail; hole *= 1. - rail; ledge = max(ledge * (1. - bal), rail);
      float ac = step(.8, h1(id + seed * 13.)) * (1. - bal) * bx(f, vec4(.56, .1, .84, .27), w); ledge = max(ledge, ac * blank);
    }
    if (shop > .5) { // shutters and sign boards along the street
      float s = h1(vec2(id.x, seed * 31.)); win = 0.; hole = 0.; frame = 0.; shade = 0.; ledge = 0.; band = 0.;
      float sh = bx(f, vec4(.05, .02, .95, .66), w), sg = bx(f, vec4(.02, .7, .98, .95), w); vec3 tone = .5 + .5 * cos(6.28 * (s + vec3(0., .33, .62)));
      col = mix(col, mix(vec3(.24, .25, .26), tone * .4, .3) * (.8 + .2 * sin(vP.y * 40.) * near), sh); col = mix(col, tone * .6 + .08, sg);
      em += tone * vec3(1.1, .9, .7) * sg * uLit * step(.45, s) * .75 + vec3(1., .72, .4) * sh * uLit * step(.72, s) * .7; }
    win *= blank; hole *= blank; frame *= blank; ledge *= mix(1., blank, step(.1, shade + frame)); shade *= blank;
    vec3 trim = k > 3.5 && k < 4.5 ? vec3(.74, .68, .58) : k > .5 && k < 1.5 ? col * .75 : vec3(.62, .6, .55);
    col = mix(col, trim, clamp(frame, 0., 1.)); col = mix(col, k > 3.5 && k < 4.5 ? trim : min(col * 1.25 + .05, vec3(.86)), clamp(ledge + band * .5, 0., 1.)); col *= 1. - .45 * shade * near;
    float inner = max(0., hole - win) * near; col *= 1. - inner * (f2.y > .74 ? .72 : .42); // the sides of the opening are in shade
    float g = mix(.3 * blank, win, near); col = mix(col, glassy * shut, g);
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
    // Roofs take their colour from the satellite picture, and their surface from close-up photos
    vec2 p = vW.xz; float n1 = texture2D(uNoise, p / 23. + seed).r; vec3 above = sat(p);
    if (k < 10.5) { col = mix(col * .72, above * 1.45, .62) * mix(vec3(1.), surf(4., p / 7.3 + seed) * .5 + surf(4., p.yx / 17. - seed) * .5, .85); col *= mix(vec3(1.), surf(1., p.yx / 11. + seed), smoothstep(.35, .8, n1) * .8); }
    else if (k < 11.5) col = mix(col, above * 1.3, .3) * surf(5., vP / 3.4);
    else if (k < 12.5) col = mix(col, above * 1.3, .5) * surf(6., vec2(p.x * .98 - p.y * .2, p.y * .98 + p.x * .2) / 3.) * (.7 + .5 * n1);
    else col *= .8 + .35 * n1;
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
  /** What sticks out of a wall: a sunshade over each row of windows, and balconies. Points go round the outline. */
  trim(ring, H, kind, seed, paint, r) {
    const fl = Math.max(1, Math.floor(H / 3.4 + .2)), fh = H / fl, shade = r() < .62, wide = .35 + r() * .3
    const slab = (a, b, y1, y2, out) => { // a strip along the wall from a to b
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L * out, nz = (b[0] - a[0]) / L * out, A = [a[0] + nx, a[1] + nz], B = [b[0] + nx, b[1] + nz], I = [seed, 5, 2, L], uv = [[0, 3], [L, 3], [L, 3.5], [0, 3.5]]
      this.wall(...A, ...B, y1, y2, 2, seed); this.wall(...a, ...A, y1, y2, 2, seed); this.wall(...B, ...b, y1, y2, 2, seed)
      this.quad([A[0], y2, A[1]], [B[0], y2, B[1]], [b[0], y2, b[1]], [a[0], y2, a[1]], [0, 1, 0], uv, I); this.quad([a[0], y1, a[1]], [b[0], y1, b[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], [0, -1, 0], uv, I)
    }
    ring.forEach((p, i) => {
      const a = ring[(i + 1) % ring.length], L = Math.hypot(p[0] - a[0], p[1] - a[1]); if (L < 3.4) return
      const at = t => [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]
      this.color.set(paint)
      for (let f = kind ? 1 : 0; f < fl; f++) if (shade) slab(at(0), at(1), f * fh + fh * .82, f * fh + fh * .86, wide)
      if (!kind && L > 6 && r() < .55) { const w = Math.min(.42, 1.5 / L), m = .25 + r() * .5; this.color.multiplyScalar(.92); for (let f = 1; f < fl; f++) slab(at(Math.max(0, m - w)), at(Math.min(1, m + w)), f * fh, f * fh + 1, 1.15) }
    })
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
// The scanned trees in trees.webp: half width of the picture, height of its middle (m), and how large to plant them
const KINDS = [[15.83, 9.73, .4, .32], [3.15, 2.28, 1.5, 1.1], [3.67, 2.51, 1.4, 1], [7.62, 6.1, .65, .4]]
/** Each tree is a picture of a scanned tree, taken from the side nearest to the camera, that always faces it. */
function trees(U, list, map) {
  const all = []; for (let i = 0; i < list.length; i += 3) { const x = list[i] / 5, z = list[i + 1] / 5, h = hash(x, z); if (Math.hypot(x - 527, z + 211) > 94) all.push([x, z, list[i + 2] ? 3 : h < .5 ? 0 : h < .78 ? 1 : 2, hash(z, x)]) }
  const decl = 'attribute vec4 aTree, aKind; varying vec4 vA; varying float vMix, vTint; uniform vec3 uSun; uniform float uRise;', uTrees = { value: map }
  const spin = `vec3 at = vec3(aTree.x, aKind.y * aTree.w, aTree.y), to = cameraPosition - at, vr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), vu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), vf = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    float turn = fract((atan(to.x, to.z) + aKind.w) / 6.2831853) * 8., i0 = floor(turn), row = .25 * (3. - aTree.z); vMix = smoothstep(.35, .65, turn - i0);
    vA = vec4((i0 + uv.x) / 8., row + uv.y * .25, (mod(i0 + 1., 8.) + uv.x) / 8., row + uv.y * .25); vTint = aKind.z;`
  const grow = 'vec3 transformed = at + (vr * position.x + vu * position.y) * aKind.x * aTree.w * smoothstep(.6, 1., uRise);'
  const mat = new THREE.MeshLambertMaterial({ alphaTest: .3, alphaToCoverage: true })
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, { uTrees })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; ' + decl).replace('#include <beginnormal_vertex>', spin + ' vec3 objectNormal = normalize(vr * position.x * .9 + vu * (position.y * .8 + .3) + vf * .55);').replace('#include <begin_vertex>', grow + ' vW = transformed;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#ifdef USE_SHADOWMAP\nworldPosition.xyz += uSun * aKind.x * aTree.w * 1.15;\n#endif') // so a tree does not shade its own picture
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec4 vA; varying float vMix, vTint; uniform sampler2D uTrees;\n' + AIR)
      .replace('#include <color_fragment>', 'vec4 tx = mix(texture2D(uTrees, vA.xy), texture2D(uTrees, vA.zw), vMix); vec3 V = normalize(vW - cameraPosition); diffuseColor = vec4(tx.rgb * mix(vec3(.62, 1.2, .8), vec3(.95, 1.45, .9), vTint), tx.a);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * uSunCol * vec3(.5, 1., .4) * .09 * pow(max(0., dot(V, uSun)), 4.) + uGlow * uLit * diffuseColor.rgb * vec3(1., .62, .3) * .5 * exp(-vW.y / 5.);')
      .replace('#include <opaque_fragment>', 'outgoingLight = haze(outgoingLight, vW);\n#include <opaque_fragment>')
  }
  const dark = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, alphaTest: .4 })
  dark.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uTrees, uRise: U.uRise, uSun: U.uSun })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + decl).replace('#include <begin_vertex>', spin + grow)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vA; varying float vMix, vTint; uniform sampler2D uTrees;').replace('#include <map_fragment>', 'diffuseColor.a = texture2D(uTrees, vA.xy).a;')
  }
  const quad = new THREE.PlaneGeometry(2, 2)
  return chunked(all, 500, i => i).map(part => {
    const g = new THREE.InstancedBufferGeometry(), put = (n, f) => g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(part.flatMap(f)), 4)); g.index = quad.index; g.attributes = { ...quad.attributes }; g.instanceCount = part.length
    put('aTree', ([x, z, k, h]) => [x, z, k, KINDS[k][2] + h * KINDS[k][3]]); put('aKind', ([x, z, k, h]) => [KINDS[k][0], KINDS[k][1], hash(x * 3, z), h * 40])
    const mx = part.reduce((a, b) => a + b[0], 0) / part.length, mz = part.reduce((a, b) => a + b[1], 0) / part.length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(mx, 6, mz), Math.max(...part.map(b => Math.hypot(b[0] - mx, b[1] - mz))) + 16)
    const m = new THREE.Mesh(g, mat); m.customDepthMaterial = dark; m.castShadow = m.receiveShadow = true; return m
  })
}

/** Soft glow around each street lamp while it is dark. */
function halos(U, at) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'uniform float uLit; varying float vF; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); float d = -p.z; gl_Position = projectionMatrix * p; gl_PointSize = uLit > .01 ? clamp(2600. / d, 2.5, 46.) : 0.; vF = exp(-d / 1500.); }', fragmentShader: 'uniform float uLit; varying float vF; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r * r * 26.) * .9 + pow(max(0., 1. - r), 3.) * .16; gl_FragColor = vec4(vec3(1., .72, .4) * a * uLit * vF, 1.); }' }))
  m.renderOrder = 3; return m
}

export async function buildChennai(U, route) {
  const [map, ground, shade, skins, leaves] = await Promise.all([fetch(mapUrl).then(a => a.json()), load(groundUrl), load(shadeUrl, { colorSpace: THREE.NoColorSpace }), surfaces(), load(treeUrl)])
  Object.assign(U, { uGround: { value: ground }, uShade: { value: shade }, uSurf: { value: skins } })
  const off = (x, z) => Math.sqrt(route.reduce((a, [p, q]) => Math.min(a, (p - x) ** 2 + (q - z) ** 2), 1e12)) // metres from the flight path
  const city = new THREE.Group(), r = rnd(11)
  const wallMat = painted(U, { attrs: 'attribute vec3 aC; attribute vec2 aP; attribute vec4 aI; varying vec3 vC; varying vec2 vP; varying vec4 vI; uniform float uClock;', vert: 'vC = aC; vP = aP; vI = aI;', begin: RISE, paint: WALLS })
  const tiles = new Map(), tanks = [], heads = [], tile = (x, z) => { const k = `${Math.floor(x / 420)},${Math.floor(z / 420)}`; if (!tiles.has(k)) tiles.set(k, new Kit()); return tiles.get(k) }
  const total = PLASTER.reduce((a, b) => a + b[1], 0)
  for (const [h10, st, mark, outer, ...inner] of map.b) {
    if (mark === 3 || mark === 5) continue
    let H = h10 / 10; if (mark === 2) H = 50
    const o = ring(outer), hs = inner.map(ring), seed = r(), k = tile(...o[0]); let w = r() * total, area = 0; o.forEach((p, i) => { const q = o[(i + 1) % o.length]; area += p[0] * q[1] - q[0] * p[1] }); area = Math.abs(area / 2)
    const paint = mark === 1 || mark === 4 ? '#e9e4d8' : mark === 2 ? '#b9b2a2' : st === 3 ? '#8f949a' : PLASTER.find(p => (w -= p[1]) <= 0)?.[0] ?? '#cfc4ae', kind = mark === 1 || mark === 4 ? 5 : mark === 2 ? 6 : st
    const roof = mark === 4 ? '#a05a42' : st === 3 ? '#8b9298' : ROOF[Math.floor(r() * (area < 260 && H < 9 ? 5 : 3))], rk = roof === '#a85a3f' || mark === 4 ? 11 : st === 3 ? 12 : 10
    const away = off(...o[0]), lip = st !== 3 && rk === 10 && area > 45 && area < 9000 && away < 330 ? .9 : 0
    if (away < 230 && kind < 2 && H > 5) k.trim(o, H + lip, kind, seed, paint, r)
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
  const N2 = 'vec2 t1 = mat2(.8, .6, -.6, .8) * vW.xz, t2 = mat2(.38, -.92, .92, .38) * vW.xz; float a = texture2D(uNoise, vW.xz / 830.).r, b = texture2D(uNoise, t1 / 171.).r * .6 + texture2D(uNoise, t2 / 67.).r * .4, c = texture2D(uNoise, t1 / 19.).r * .5 + texture2D(uNoise, t2 / 31.).r * .5, g = texture2D(uNoise, t2 / 6.).a, sky = .12 + .88 * open(vW.xz);'
  const land = new THREE.PlaneGeometry(90000, 90000); land.rotateX(-Math.PI / 2)
  layer(land, painted(U, { ...flat, paint: N2 + `
    col = sat(vW.xz); float leafy = smoothstep(.004, .03, col.g - col.r);
    vec3 soil = surf(10., t1 / 23.) * mix(vec3(1.), surf(10., t2 / 7.7), .6), grass = surf(11., t2 / 13.) * mix(vec3(1.), surf(11., t1 / 4.3), .5);
    col *= mix(soil, grass, leafy) * sky; em += uGlow * uLit * vec3(.05, .03, .014) * (.4 + b) * sky;` }), -9)
  layer(areas(map.sand), painted(U, { ...flat, paint: N2 + 'col = mix(vec3(.4, .31, .2), sat(vW.xz) * 1.4, .8) * mix(vec3(1.), surf(9., t1 / 27.) * .5 + surf(9., t2 / 11.) * .5, .8) * mix(vec3(1.), surf(10., t2 / 61.), .3) * (.9 + .2 * b) * sky;' }), -8)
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
  layer(strips(pave), painted(U, { ...flat, attrs: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;', paint: N2 + 'col = vec3(.24, .22, .195) * surf(8., vec2(vQ.x, vQ.y * vQ.w) / 2.1) * (.72 + .5 * c) * sky; em += uGlow * uLit * vec3(1., .62, .3) * .05;' }), -5)
  const lamps = 'float sp = 32., u = fract(vQ.x / sp) - .5, y = vQ.y * vQ.w, pool = exp(-(u * u * sp * sp + (y - vQ.w) * (y - vQ.w)) / 62.); em += uGlow * uLit * vec3(1., .6, .27) * (.045 + .34 * pool) * step(.5, vT) * (.75 + .5 * c);'
  layer(strips(road.filter(a => a[0] < 9).sort((a, b) => a[0] - b[0]).map(span)), painted(U, { ...flat, attrs: 'attribute vec4 aQ; attribute float aT; varying vec4 vQ; varying float vT;', vert: 'vQ = aQ; vT = aT;', paint: N2 + `
    col = mix(vec3(.085, .083, .082), vec3(.145, .14, .135), b * .6 + a * .3) * surf(7., t1 / 24.) * mix(vec3(1.), surf(4., t2 / 6.), .45) * (.8 + .3 * c); if (vT < .5) col = mix(col, vec3(.17, .155, .135) * surf(10., t1 / 9.), .55);
    float yy = vQ.y * vQ.w, tr = smoothstep(.5, 0., abs(abs(abs(yy) - vQ.w * .5) - .85)); col *= 1. - .22 * tr; // tyre tracks
    col = mix(col, vec3(.045), smoothstep(.72, .8, texture2D(uNoise, vec2(vQ.x / 60., yy / 9.)).r) * .5); // tar patches
    float ends = smoothstep(9., 13., min(vQ.x, vQ.z - vQ.x)) * step(.5, vT), px = fwidth(yy), wear = smoothstep(.25, .5, c);
    float mid = (1. - smoothstep(.09, .09 + px, abs(yy))) * step(.5, fract(vQ.x / 7.)), edge = 1. - smoothstep(.08, .08 + px, abs(abs(yy) - vQ.w + .45));
    float zebra = step(.5, fract(yy / 1.1)) * step(9., min(vQ.x, vQ.z - vQ.x)) * step(min(vQ.x, vQ.z - vQ.x), 12.5) * step(1.5, vT) * step(40., vQ.z);
    col = mix(col, vec3(.62, .6, .55), max(max(mid, edge) * ends, zebra * .8) * wear * min(1., .25 / max(px, .1) + .35)); col *= mix(1., sky, .8);` + lamps }), -4)
  layer(strips(road.filter(a => a[0] === 9).map(span)), painted(U, { ...flat, attrs: 'attribute vec4 aQ; varying vec4 vQ;', vert: 'vQ = aQ;', paint: N2 + 'float yy = abs(vQ.y * vQ.w); col = vec3(.17, .145, .125) * surf(10., t1 / 5.) * (.6 + .7 * g) * (.8 + .3 * c); col = mix(col, vec3(.2, .19, .18), step(fract(vQ.x / .65), .35) * step(yy, 1.2) * .7); col = mix(col, vec3(.36, .33, .31), step(abs(yy - .84), .06));' }), -4)

  city.add(...trees(U, map.t, leaves))

  // Street lamps on the big roads, and fishing boats on the sand
  const posts = [], glow = []; for (const [k, w, p] of road) { if (k !== 2) continue; let s = 16, along = 0; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); while (s < along + l) { const t = (s - along) / l, dx = (p[i][0] - p[i - 1][0]) / l, dz = (p[i][1] - p[i - 1][1]) / l; posts.push([p[i - 1][0] + dx * l * t - dz * (w / 2 + .8), p[i - 1][1] + dz * l * t + dx * (w / 2 + .8), Math.atan2(-dz, dx)]); s += 32 } along += l } }
  const post = join([[new THREE.CylinderGeometry(.07, .12, 8.6, 5).translate(0, 4.3, 0), 0], [new THREE.BoxGeometry(.09, .09, 2.2).translate(0, 8.55, -1.05), 0], [new THREE.BoxGeometry(.34, .16, .8).translate(0, 8.5, -2.1), 1]])
  city.add(...instances(post, painted(U, { attrs: 'attribute float aTag; varying float vT;', vert: 'vT = aTag;', paint: 'col = vec3(.3, .31, .32); em += uGlow * vT * uLit * vec3(3.2, 2., .95);' }), posts, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a }))
  for (const [x, z, a] of posts) glow.push(x - Math.sin(a) * 2.1, 8.3, z - Math.cos(a) * 2.1)
  city.add(halos(U, glow))
  const hull = new THREE.CylinderGeometry(1.05, .55, 1, 12, 1).toNonIndexed(), ha = hull.attributes.position; for (let i = 0; i < ha.count; i++) { const x = ha.getX(i) * 3.6; ha.setXYZ(i, x, ha.getY(i) * .8 + .4 + x * x * .035, ha.getZ(i)) } hull.computeVertexNormals()
  const boats = []; for (let i = 0; i < 46; i++) { const z = 700 + i * 36 + r() * 20; boats.push([shoreX(shore[0], z) - 42 - r() * 26, z, r()]) } for (let i = 0; i < 9; i++) boats.push([1400 + r() * 1500, 900 + r() * 2600, r(), 1])
  const hulls = instances(join([[hull, 0]]), solid, boats, (o, [x, z, c, sea], col) => { o.position.set(x, sea ? -.2 : 0, z); o.rotation.y = sea ? c * 6 : c * .5 - .2; o.scale.setScalar(sea ? 1.7 : 1.1); col.set(['#2f6d9c', '#c9502f', '#e0b43a', '#3d8a6b', '#e4ded0'][Math.floor(c * 5)]) }, 9000); city.add(...hulls)

  return { city, traffic: traffic(U, road, r), roads: road, dispose() { [ground, shade, skins, leaves].forEach(t => t.dispose()); city.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); o.dispose?.() }) } }
}
function shoreX(line, z) { let best = 900, d = 1e9; for (const p of line) if (p[0] < 1700 && Math.abs(p[1] - z) < d) { d = Math.abs(p[1] - z); best = p[0] } return best }

/** Cars, autos and buses that drive on the left along the mapped roads. */
function traffic(U, road, r) {
  const side = new THREE.Shape([[-2.05, .35], [2, .35], [2.08, .75], [1.05, .98], [.45, 1.46], [-1, 1.48], [-1.65, 1.05], [-2.08, .98]].map(p => new THREE.Vector2(...p)))
  const body = new THREE.ExtrudeGeometry(side, { depth: 1.5, bevelSize: .1, bevelThickness: .12, bevelSegments: 2 }).translate(0, 0, -.75), wheels = [-1.3, 1.3].flatMap(x => [-.8, .8].map(z => [new THREE.CylinderGeometry(.33, .33, .2, 10).rotateX(Math.PI / 2).translate(x, .33, z), 4]))
  const lampF = [new THREE.BoxGeometry(.1, .2, .4).translate(2.08, .8, .6), new THREE.BoxGeometry(.1, .2, .4).translate(2.08, .8, -.6)], lampB = [new THREE.BoxGeometry(.1, .2, .4).translate(-2.08, .85, .6), new THREE.BoxGeometry(.1, .2, .4).translate(-2.08, .85, -.6)]
  const geo = join([[body, 0], ...wheels, ...lampF.map(g => [g, 2]), ...lampB.map(g => [g, 3])])
  const mat = painted(U, { attrs: 'attribute float aTag; varying float vT; varying vec3 vL;', vert: 'vT = aTag; vL = position;', paint: 'float pane = vT < .5 ? step(1., vL.y) * step(vL.y, 1.4) * step(vG.y, .75) * step(.07, abs(vL.x + .25)) * step(abs(vL.x), 1.55) : 0.; col = vT > 3.5 ? vec3(.03) : vT < .5 ? mix(vColor.rgb, vec3(.025, .03, .035), pane) : vec3(.4); if (vT > 1.5 && vT < 3.5) em += uGlow * uLit * (vT < 2.5 ? vec3(3.4, 3., 2.3) : vec3(2.2, .12, .06)); if (vT < .5) em += (pane * .5 + .06) * air(vec3(reflect(V, vG).x, abs(reflect(V, vG).y), reflect(V, vG).z));' })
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
