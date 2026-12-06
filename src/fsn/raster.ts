// A tiny software rasterizer: flat-shaded polygons and lines in 3D, with a depth buffer and a pick
// buffer (which object covers each pixel). One sample per pixel, for the crisp stepped look of a
// low-res screen. The output is `columns` across and `rows * 2` down: two pixels to a terminal cell.

export type Vec3 = readonly [number, number, number]

export interface Camera {
  x: number
  y: number
  z: number
  /** Turn left/right in radians; 0 looks down -z. */
  yaw: number
  /** Look up/down in radians; positive looks up. */
  pitch: number
}

const NEAR = 0.3
const FOV = (68 * Math.PI) / 180
/** The most a tall picture spans up and down. */
const TALL_FOV = (52 * Math.PI) / 180

export const NO_ID = -1

export class Raster {
  /** Output size, in pixels. */
  width = 0
  height = 0
  /** The finished picture, one color per output pixel. */
  pixels = new Int32Array(0)
  /** The picture before overlays (wires, beam, cursor): what labels take their background from. */
  base = new Int32Array(0)

  private color = new Int32Array(0)
  /** 1 / view depth; bigger is nearer, 0 is empty. */
  private depth = new Float32Array(0)
  private ids = new Int32Array(0)
  private focal = 1

  private cosYaw = 1
  private sinYaw = 0
  private cosPitch = 1
  private sinPitch = 0
  private cam: Camera = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.pixels = new Int32Array(width * height)
    this.base = new Int32Array(width * height)
    this.color = new Int32Array(width * height)
    this.depth = new Float32Array(width * height)
    this.ids = new Int32Array(width * height)
  }

  /** Starts a frame from `cam`: sky above the horizon, floor below, nothing in depth or picks. */
  begin(cam: Camera, sky: (up: number) => number, floor: number) {
    this.cam = cam
    this.cosYaw = Math.cos(cam.yaw)
    this.sinYaw = Math.sin(cam.yaw)
    this.cosPitch = Math.cos(cam.pitch)
    this.sinPitch = Math.sin(cam.pitch)
    // FOV across a wide picture; a tall one (a portrait terminal) zooms in to fill its height instead
    // of showing mostly sky and floor.
    this.focal = Math.max(this.width / 2 / Math.tan(FOV / 2), this.height / 2 / Math.tan(TALL_FOV / 2))
    this.depth.fill(0)
    this.ids.fill(NO_ID)
    // The sky depends only on the row: how far up the ray through that row points.
    for (let y = 0; y < this.height; y++) {
      const cy = (this.height / 2 - (y + 0.5)) / this.focal
      const up = (cy * this.cosPitch + this.sinPitch) / Math.hypot(cy, 1)
      this.color.fill(up > 0 ? sky(up) : floor, y * this.width, (y + 1) * this.width)
    }
  }

  /** World point to view space: x right, y up, -z forward. */
  private toView(p: Vec3): [number, number, number] {
    const dx = p[0] - this.cam.x
    const dy = p[1] - this.cam.y
    const dz = p[2] - this.cam.z
    const x = dx * this.cosYaw - dz * this.sinYaw
    const z1 = dx * this.sinYaw + dz * this.cosYaw
    const y = dy * this.cosPitch + z1 * this.sinPitch
    const z = -dy * this.sinPitch + z1 * this.cosPitch
    return [x, y, z]
  }

  /** View point to pixel coordinates and 1/depth; null when behind the near plane. */
  private project(v: readonly number[]): [number, number, number] | null {
    const w = -(v[2] as number)
    // A little slack: points clipped onto the near plane can land a rounding error in front of it.
    if (w < NEAR * 0.99) return null
    return [
      this.width / 2 + ((v[0] as number) / w) * this.focal,
      this.height / 2 - ((v[1] as number) / w) * this.focal,
      1 / w,
    ]
  }

  /** World point to output pixels and 1/depth, or null when behind the camera. */
  screen(p: Vec3): [number, number, number] | null {
    return this.project(this.toView(p))
  }

  /** A convex polygon, flat colored; `alpha` < 1 blends and leaves depth and picks alone. */
  polygon(points: readonly Vec3[], color: number, id: number = NO_ID, alpha = 1) {
    const clipped = clipNear(points.map((p) => this.toView(p)))
    if (clipped.length < 3) return
    const screen = clipped.map((v) => this.project(v) as [number, number, number])
    const a = screen[0] as [number, number, number]
    for (let i = 1; i + 1 < screen.length; i++) {
      this.triangle(
        a,
        screen[i] as [number, number, number],
        screen[i + 1] as [number, number, number],
        color,
        id,
        alpha,
      )
    }
  }

  private triangle(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    color: number,
    id: number,
    alpha: number,
  ) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (Math.abs(area) < 1e-6) return
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
    const inv = 1 / area
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5
        const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) * inv
        const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) * inv
        const w2 = 1 - w0 - w1
        if (w0 < 0 || w1 < 0 || w2 < 0) continue
        const depth = w0 * a[2] + w1 * b[2] + w2 * c[2]
        const at = y * this.width + x
        if (depth <= (this.depth[at] as number)) continue
        if (alpha >= 1) {
          this.depth[at] = depth
          this.color[at] = color
          this.ids[at] = id
        } else {
          this.color[at] = mix(this.color[at] as number, color, alpha)
        }
      }
    }
  }

  /** A line in 3D, `width` output pixels wide, hidden behind nearer geometry. */
  line(from: Vec3, to: Vec3, color: number, alpha = 1, width = 1) {
    const thickness = Math.max(1, Math.round(width))
    let a = this.toView(from)
    let b = this.toView(to)
    const limit = -NEAR
    if (a[2] > limit && b[2] > limit) return
    if (a[2] > limit) a = lerp3(b, a, (b[2] - limit) / (b[2] - a[2]))
    else if (b[2] > limit) b = lerp3(a, b, (a[2] - limit) / (a[2] - b[2]))
    const p = this.project(a)
    const q = this.project(b)
    if (!p || !q) return
    const steps = Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])))
    if (steps > 30000) return
    const half = Math.floor(thickness / 2)
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps
      const cx = Math.floor(p[0] + (q[0] - p[0]) * t) - half
      const cy = Math.floor(p[1] + (q[1] - p[1]) * t) - half
      const depth = p[2] + (q[2] - p[2]) * t
      for (let y = cy; y < cy + thickness; y++) {
        for (let x = cx; x < cx + thickness; x++) {
          if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue
          const at = y * this.width + x
          if (depth * 1.002 < (this.depth[at] as number)) continue
          this.color[at] = alpha >= 1 ? color : mix(this.color[at] as number, color, alpha)
        }
      }
    }
  }

  /** Keeps the picture so far in `base`: the picture before overlays. */
  keepBase() {
    this.base.set(this.color)
  }

  /** Copies the picture into `pixels`: the finished picture, ready for overlays. */
  finish() {
    this.pixels.set(this.color)
  }

  /** Paints an output pixel, over the finished picture. */
  plot(x: number, y: number, color: number, alpha = 1) {
    const px = x | 0
    const py = y | 0
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return
    const at = py * this.width + px
    this.pixels[at] = alpha >= 1 ? color : mix(this.pixels[at] as number, color, alpha)
  }

  getBase(x: number, y: number) {
    const px = Math.max(0, Math.min(this.width - 1, x | 0))
    const py = Math.max(0, Math.min(this.height - 1, y | 0))
    return this.base[py * this.width + px] as number
  }

  private sample(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return -1
    return (y | 0) * this.width + (x | 0)
  }

  /** Whether something nearer than `depth` (1 / view depth) covers the output pixel. */
  covered(x: number, y: number, depth: number) {
    const at = this.sample(x, y)
    return at >= 0 && (this.depth[at] as number) > depth * 1.03
  }

  /** Which object covers the output pixel, or `NO_ID`. */
  pick(x: number, y: number) {
    const at = this.sample(x, y)
    return at < 0 ? NO_ID : (this.ids[at] as number)
  }
}

/** Sutherland–Hodgman against the near plane, in view space. */
function clipNear(points: [number, number, number][]) {
  const limit = -NEAR
  const out: [number, number, number][] = []
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as [number, number, number]
    const b = points[(i + 1) % points.length] as [number, number, number]
    const aIn = a[2] <= limit
    const bIn = b[2] <= limit
    if (aIn) out.push(a)
    if (aIn !== bIn) out.push(lerp3(a, b, (a[2] - limit) / (a[2] - b[2])))
  }
  return out
}

function lerp3(a: readonly number[], b: readonly number[], t: number): [number, number, number] {
  return [
    (a[0] as number) + ((b[0] as number) - (a[0] as number)) * t,
    (a[1] as number) + ((b[1] as number) - (a[1] as number)) * t,
    (a[2] as number) + ((b[2] as number) - (a[2] as number)) * t,
  ]
}

/** `under` moved toward `color` by `cover`, 0..1. */
export function mix(under: number, color: number, cover: number) {
  const r = ((under >> 16) & 255) + (((color >> 16) & 255) - ((under >> 16) & 255)) * cover
  const g = ((under >> 8) & 255) + (((color >> 8) & 255) - ((under >> 8) & 255)) * cover
  const b = (under & 255) + ((color & 255) - (under & 255)) * cover
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)
}

export function scale(color: number, k: number) {
  const r = Math.min(255, Math.round(((color >> 16) & 255) * k))
  const g = Math.min(255, Math.round(((color >> 8) & 255) * k))
  const b = Math.min(255, Math.round((color & 255) * k))
  return (r << 16) | (g << 8) | b
}
