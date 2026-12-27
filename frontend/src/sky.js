import * as THREE from 'three'

/* Real sunlight for Chennai: where the sun is at a given minute, and how the air scatters its light.
   The same sums run on the graphics card (the whole sky) and here (the light that falls on the city). */

const RAD = Math.PI / 180, LAT = 13.06 * RAD, LON = 80.27
/** Direction to the sun at `minute` of the day (IST) on 27 December. x is east, y is up, z is south. */
export function sunAt(minute) {
  const dec = -23.33 * RAD, eot = -1.2, solar = minute + (LON - 82.5) * 4 + eot, h = (solar / 4 - 180) * RAD
  const alt = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(h))
  const east = -Math.cos(dec) * Math.sin(h), north = Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.sin(LAT) * Math.cos(h)
  // The air bends light, so a low sun looks about half a degree higher than it is
  const seen = alt + .0096 / (1 + Math.max(0, alt / RAD + 1) * .55), k = Math.cos(seen) / Math.hypot(east, north)
  return new THREE.Vector3(east * k, Math.sin(seen), -north * k)
}

const RE = 6371e3, RA = 6431e3, HR = 8000, HM = 1300, SUN = 20
const BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [.65e-6, 1.88e-6, .085e-6], BM = 9e-6
const shell = (y, dy, R) => { const b = y * dy, c = y * y - R * R, d = b * b - c; return d < 0 ? -1 : -b + Math.sqrt(d) }
const thin = h => [Math.exp(-h / HR), Math.exp(-h / HM), Math.max(0, 1 - Math.abs(h - 25e3) / 15e3)]
const pass = o => [0, 1, 2].map(i => Math.exp(-(BR[i] * o[0] + BM * 1.1 * o[1] + BO[i] * o[2])))

/** How much sunlight is left after crossing the air, seen from height h. */
export function sunlight(sun, h = 60) {
  const y = RE + h, b = y * sun.y, dip = b < 0 ? Math.sqrt(Math.max(0, y * y - b * b)) - RE : 1e6
  const n = 24, l = shell(y, sun.y, RA), o = [0, 0, 0]
  for (let i = 0; i < n; i++) { const s = (i + .5) / n, t = l * s * s, w = l * 2 * s / n, r = Math.sqrt(y * y + t * t + 2 * t * b); thin(Math.max(0, r - RE)).forEach((d, j) => { o[j] += d * w }) }
  const up = Math.min(1, Math.max(0, dip / 1200 + .5)) // the ground hides the sun softly
  return pass(o).map(v => v * SUN * up)
}

/** Light arriving from one direction of the sky. */
function skylight(dir, sun) {
  const y = RE + 60, l = shell(y, dir.y, RA), n = 14, mu = dir.dot(sun), o = [0, 0, 0], sum = [0, 0, 0]
  const pr = .0597 * (1 + mu * mu) + .045, pm = .0796 * (1 - .5776) / Math.pow(1.5776 - 1.52 * mu, 1.5), p = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const s = (i + .5) / n, t = l * s * s, w = l * 2 * s / n
    p.set(dir.x * t, y + dir.y * t, dir.z * t); const r = p.length(), d = thin(Math.max(0, r - RE)); d.forEach((v, j) => { o[j] += v * w })
    const lit = sunlight({ y: p.dot(sun) / r }, r - RE), a = pass(o)
    for (let c = 0; c < 3; c++) sum[c] += a[c] * lit[c] * (d[0] * BR[c] * pr + d[1] * BM * pm) * w
  }
  return sum
}
const DIRS = [[0, 1, 0], [.8, .5, .3], [-.8, .5, -.3], [.3, .5, -.8], [-.3, .5, .8]].map(d => new THREE.Vector3(...d).normalize())
export function ambient(sun) {
  const a = [0, 0, 0]; for (const d of DIRS) skylight(d, sun).forEach((v, i) => { a[i] += v / DIRS.length }); return a
}

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const v3 = a => `vec3(${a.map(x => x.toExponential(4)).join(',')})`
const FRAG = `
varying vec2 vUv; uniform vec3 uSun, uAmb; uniform float uNight;
const float RE = 6371e3, RA = 6431e3;
const vec3 BR = ${v3(BR)}, BO = ${v3(BO)}; const float BM = ${BM.toExponential(3)};
float shell(float y, float dy, float R){ float b = y * dy; return -b + sqrt(max(0., b * b - y * y + R * R)); }
vec3 thin(float h){ return vec3(exp(-h / ${HR}.), exp(-h / ${HM}.), max(0., 1. - abs(h - 25e3) / 15e3)); }
vec3 pass(vec3 o){ return exp(-(BR * o.x + BM * 1.1 * o.y + BO * o.z)); }
vec3 sunlight(float y, float dy){
  float b = y * dy, dip = b < 0. ? sqrt(max(0., y * y - b * b)) - RE : 1e6, l = shell(y, dy, RA); vec3 o = vec3(0.);
  for (int i = 0; i < 12; i++) { float s = (float(i) + .5) / 12., t = l * s * s; o += thin(max(0., sqrt(y * y + t * t + 2. * t * b) - RE)) * l * 2. * s / 12.; }
  return pass(o) * ${SUN}. * clamp(dip / 1200. + .5, 0., 1.);
}
void main(){
  float a = (vUv.x - .5) * 6.2831853, e = vUv.y * vUv.y, c = sqrt(max(0., 1. - e * e));
  vec3 d = vec3(sin(a) * c, e, -cos(a) * c), o = vec3(0.), sum = vec3(0.);
  float y = RE + 60., l = shell(y, d.y, RA), mu = dot(d, uSun);
  float pr = .0597 * (1. + mu * mu) + .045, pm = .0796 * (1. - .5776) / pow(1.5776 - 1.52 * mu, 1.5);
  for (int i = 0; i < 32; i++) {
    float s = (float(i) + .5) / 32., t = l * s * s, w = l * 2. * s / 32.;
    vec3 p = vec3(d.x * t, y + d.y * t, d.z * t); float r = length(p); vec3 k = thin(max(0., r - RE)); o += k * w;
    sum += pass(o) * sunlight(r, dot(p, uSun) / r) * (k.x * BR * pr + k.y * BM * pm) * w;
  }
  // Light that has bounced more than once fills in the low sky all the way round
  sum += uAmb * (.12 + .75 * exp(-e * 5.));
  // Night is never black over a city: a little starlight, and the glow of its own lamps low down
  sum += vec3(.0022, .0036, .0075) + vec3(.012, .0068, .0032) * exp(-e * 7.) * uNight;
  gl_FragColor = vec4(sum, 1.);
}`

/** The sky as a small picture that everything else can look up: haze, reflections and the dome itself. */
export function skyPicture() {
  const target = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping })
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uSun: { value: new THREE.Vector3() }, uNight: { value: 0 }, uAmb: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false })
  const scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad)
  return {
    map: target.texture,
    draw(r, sun, night, amb) { mat.uniforms.uAmb.value.fromArray(amb); mat.uniforms.uSun.value.copy(sun); mat.uniforms.uNight.value = night; const was = r.getRenderTarget(); r.setRenderTarget(target); r.render(scene, cam); r.setRenderTarget(was) },
    dispose() { target.dispose(); mat.dispose(); quad.geometry.dispose() },
  }
}

/** Shader code to read that picture. */
export const AIR = `
uniform sampler2D uSky, uNoise; uniform vec3 uSun, uSunCol, uAmb; uniform float uGlow, uLit, uTime, uHaze;
vec3 air(vec3 d){ return texture2D(uSky, vec2(atan(d.x, -d.z) * .1591549 + .5, sqrt(clamp(d.y, .008, 1.)) * .992 + .004)).rgb; }
vec3 haze(vec3 col, vec3 at){ vec3 d = at - cameraPosition; float l = length(d); d /= l;
  // Looking down, the haze is lit from all sides and not only from the sunrise
  vec3 a = mix(uAmb * 1.25 + uSunCol * .006, air(d), exp(min(d.y, 0.) * 9.)); return mix(col, a, 1. - exp(-l * uHaze)); }
`
