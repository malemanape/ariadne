// The pixel look (docs/design/spec.md): draw the scene small into a target, then snap every pixel to the palette
// with a 4x4 Bayer dither, darken depth edges into outlines, and scale up crisp with `image-rendering: pixelated`.
import * as THREE from 'three'
import { PALETTE } from './palette'

const FRAGMENT = `
  #define N ${PALETTE.length}
  uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res; uniform vec3 pal[N];
  uniform float spread; uniform float edge;
  varying vec2 vUv;
  vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  float bayer(vec2 p) {
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return m[int(mod(p.x, 4.0)) + int(mod(p.y, 4.0)) * 4] / 16.0;
  }
  void main() {
    vec3 c = toSRGB(clamp(texture2D(tColor, vUv).rgb, 0.0, 1.0)) + (bayer(gl_FragCoord.xy) - 0.5) * spread;
    vec3 best = pal[0]; float bd = 1e9;
    for (int i = 0; i < N; i++) {
      vec3 d = c - pal[i];
      float dist = dot(d * d, vec3(2.0, 4.0, 3.0));
      if (dist < bd) { bd = dist; best = pal[i]; }
    }
    float d = texture2D(tDepth, vUv).r;
    vec2 px = 1.0 / res;
    float far = max(max(texture2D(tDepth, vUv + vec2(px.x, 0.0)).r, texture2D(tDepth, vUv - vec2(px.x, 0.0)).r),
                    max(texture2D(tDepth, vUv + vec2(0.0, px.y)).r, texture2D(tDepth, vUv - vec2(0.0, px.y)).r));
    gl_FragColor = vec4(far - d > edge ? pal[0] : best, 1.0);  // an edge in front of something farther: outline
  }`

// Depth jump (world units) that draws an outline; the shader compares depth as a share of the camera's range.
const EDGE_UNITS = 0.8

// One rendered pixel in CSS pixels, the same everywhere; on a high-density screen it covers more device pixels.
const PIXEL = 1.5

export function createPixelRenderer(container: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: false })
  renderer.setPixelRatio(1)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.BasicShadowMap  // hard-edged shadows suit pixels
  Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' })
  container.appendChild(renderer.domElement)

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  target.depthTexture = new THREE.DepthTexture(1, 1)
  const post = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: target.texture }, tDepth: { value: target.depthTexture }, res: { value: new THREE.Vector2(1, 1) },
      pal: { value: PALETTE.map((h) => new THREE.Color(h).convertLinearToSRGB()) }, spread: { value: 0.07 }, edge: { value: 0.004 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: FRAGMENT,
  })
  const postScene = new THREE.Scene()
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post))
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  let detail = 1

  function resize(w: number, h: number) {
    const sw = Math.max(1, Math.floor(w / PIXEL)), sh = Math.max(1, Math.floor(h / PIXEL))
    renderer.setSize(sw, sh, false)
    target.setSize(sw, sh)
    post.uniforms.res.value.set(sw, sh)
  }

  return {
    renderer,
    resize,
    setEdge(scale: number) { detail = scale },  // what's in view is built this much smaller: outline smaller steps
    render(scene: THREE.Scene, camera: THREE.OrthographicCamera) {
      // Zoomed far out one pixel spans more than that on flat ground: grow the threshold, or everything turns to outline.
      const unitsPerPixel = (camera.top - camera.bottom) / camera.zoom / target.height
      post.uniforms.edge.value = Math.max(EDGE_UNITS * detail, unitsPerPixel * 4) / (camera.far - camera.near)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(postScene, postCamera)
    },
    dispose() {
      target.dispose()
      post.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
