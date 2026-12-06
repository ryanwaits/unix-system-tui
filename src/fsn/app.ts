// fsn, the 3D file system navigator from the "It's a UNIX system!" scene, as a tui app.
// Click a directory or file to fly to it, right-click or Esc to go back, wheel or arrows to move.

import { drawShader, type Frame, fill, type Key, matchesShortcut, text } from "tui"
import { type Camera, mix, NO_ID, Raster, scale, type Vec3 } from "./raster.ts"
import { type FsNode, pathOf, type Scene } from "./scene.ts"

// Palette sampled from the film's screens (ref/frames/detail), lifted for a terminal.
const SKY_HORIZON = 0x23946a
const SKY_TOP = 0x072018
const FLOOR = 0x040306
const SLAB = 0xd9646c
const BLOCK = 0x5cb8ea
const WIRE = 0x4fe3d0
const ICON = 0xe6f2fb
const SPOT = 0xf1e3c4
const CURSOR = 0xe78ad6
const DIR_LABEL = 0x5fe8d6
const FILE_LABEL = 0x6e1f2c

let scene: Scene = {
  root: { id: 0, name: "", kind: "dir", parent: null, children: [], x: 0, z: 0, w: 0, d: 0, top: 0 },
  nodes: [],
}
const raster = new Raster()

let cam: Camera = { x: 0, y: 14, z: 40, yaw: 0, pitch: -0.32 }
let flight: { from: Camera; to: Camera; start: number; duration: number; arc: number; lean: number } | null = null
let current: FsNode = scene.root
let selected: FsNode | null = null
let hovered = NO_ID
let mouse: { x: number; y: number } | null = null
let message = ""
/** The app's clock in ms, from the last frame: flights are timed on it, so tests can advance it. */
let clock = 0

// ── camera ─────────────────────────────────────────────────────────────────────

// Every view is a drone's, as fsn flew in the film: low over the slab tops, looking down at an
// angle, so the horizon stays on screen and the slabs stand up as boxes. Never straight down.
/** How far below level the camera looks. */
const VIEW_PITCH = -0.32

/** A drone's view: `back` in front of a point on the floor and `up` above it, looking along -z. */
function droneView(x: number, z: number, back: number, up: number): Camera {
  return { x, y: up, z: z + back, yaw: 0, pitch: VIEW_PITCH }
}

/** Behind the root, back far enough that its row of subdirectories spreads across the view. */
function homeView(): Camera {
  const root = scene.root
  const subs = root.children.filter((c) => c.kind === "dir")
  if (subs.length === 0) return droneView(root.x, root.z, root.d / 2 + 20, root.top + 9)
  const left = Math.min(...subs.map((s) => s.x - s.w / 2))
  const right = Math.max(...subs.map((s) => s.x + s.w / 2))
  // Close in, as the film's camera is: a wide row runs off the edges, the rest a flight away.
  const half = Math.min((right - left) / 2, 38)
  const center = Math.max(left + half, Math.min(right - half, root.x))
  const rowZ = Math.max(...subs.map((s) => s.z))
  // Half that across over tan(34°) (half the field of view): it fills the width.
  const back = Math.max(20, half / Math.tan((34 * Math.PI) / 180) - (root.z - rowZ))
  return droneView(center, root.z, back, root.top + 12)
}

function dirView(dir: FsNode): Camera {
  if (dir === scene.root) return homeView()
  // In front of the slab and above it, far enough back that it fills about two thirds of the width.
  return droneView(dir.x, dir.z, dir.d / 2 + 7 + dir.w * 0.75, dir.top + 8 + dir.w * 0.12)
}

function fileView(file: FsNode): Camera {
  return droneView(file.x, file.z, 14, file.top + 6.5)
}

function flyTo(to: Camera, now: number, duration?: number) {
  // A flight takes over from steering: drop its momentum, and ignore keys still held from before
  // (a terminal reports a key held a moment after it's let go) until they're released.
  motion.forward = 0
  motion.turn = 0
  motion.strafe = 0
  motion.climb = 0
  steeringHeld = true
  const distance = Math.hypot(to.x - cam.x, to.y - cam.y, to.z - cam.z)
  flight = {
    from: { ...cam },
    to,
    start: now,
    // Unhurried, as fsn moved in the film.
    duration: duration ?? Math.min(3.6, 1.2 + distance / 40) * 1000,
    // A drone's flight: a low hop over the slab tops, and a turn into the way it's going.
    arc: Math.min(distance * 0.03, 2.5),
    lean: leanFor(to),
  }
}

/** How far a flight to `to` turns toward its heading on the way, as a drone banks into a move. */
function leanFor(to: Camera) {
  const dx = to.x - cam.x
  const dz = to.z - cam.z
  if (Math.hypot(dx, dz) < 8) return 0
  const heading = Math.atan2(-dx, -dz)
  const facing = (cam.yaw + to.yaw) / 2
  const off = Math.atan2(Math.sin(heading - facing), Math.cos(heading - facing))
  // Backing away doesn't turn around: only a move broadly forward leans into it.
  if (Math.abs(off) > 1.4) return 0
  return Math.max(-0.25, Math.min(0.25, off * 0.35))
}

function stepFlight(now: number) {
  if (!flight) return
  const t = Math.min(1, (now - flight.start) / flight.duration)
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
  const { from, to } = flight
  let turn = to.yaw - from.yaw
  turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  cam = {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e + Math.sin(Math.PI * e) * flight.arc,
    z: from.z + (to.z - from.z) * e,
    yaw: from.yaw + turn * e + Math.sin(Math.PI * e) * flight.lean,
    pitch: from.pitch + (to.pitch - from.pitch) * e,
  }
  if (t >= 1) flight = null
}

// Free flight, as fsn flew: the keys steer how fast the camera wants to go, and the camera eases
// toward that, so forward and turn together sweep a smooth diagonal arc, and letting go glides.
const motion = { forward: 0, strafe: 0, turn: 0, climb: 0 }
/** Forward speed in units a second (scaled by height, so high up covers ground faster), turn in radians, climb in units. */
const TOP_SPEED = { forward: 12, strafe: 8, turn: 0.7, climb: 8 }
let lastTime = 0
/** Set when a flight starts: keys held from before it don't steer until let go. */
let steeringHeld = false

function steer(frame: Frame) {
  const dt = Math.min(0.1, Math.max(0, (frame.time - lastTime) / 1000))
  lastTime = frame.time
  const held = (...keys: string[]) => (keys.some((k) => frame.held(k)) ? 1 : 0)
  const want = {
    forward: held("up", "w") - held("down", "s"),
    // A and D slide sideways, as a drone trucks along a row; the arrows turn.
    strafe: held("d") - held("a"),
    turn: held("left") - held("right"),
    climb: held("pageup", "e") - held("pagedown", "c"),
  }
  const steering = want.forward !== 0 || want.strafe !== 0 || want.turn !== 0 || want.climb !== 0
  if (steeringHeld) {
    if (steering) return
    steeringHeld = false
  }
  // A fresh press takes over from a flight in progress.
  if (steering) flight = null
  // Speeding up eases in; letting go settles a little quicker, so a glide ends where you meant.
  const ease = (wanted: number) => 1 - Math.exp(-dt * (wanted ? 4 : 6))
  const altitude = Math.max(1, Math.min(2.5, cam.y / 10))
  motion.forward += (want.forward * TOP_SPEED.forward * altitude - motion.forward) * ease(want.forward)
  motion.strafe += (want.strafe * TOP_SPEED.strafe - motion.strafe) * ease(want.strafe)
  motion.turn += (want.turn * TOP_SPEED.turn - motion.turn) * ease(want.turn)
  motion.climb += (want.climb * TOP_SPEED.climb - motion.climb) * ease(want.climb)
  const still =
    Math.abs(motion.forward) < 0.01 &&
    Math.abs(motion.strafe) < 0.01 &&
    Math.abs(motion.turn) < 0.001 &&
    Math.abs(motion.climb) < 0.01
  if (flight || still) return
  const yaw = cam.yaw + motion.turn * dt
  cam = {
    ...cam,
    yaw,
    // Forward is (-sin, -cos) of the yaw; right is (cos, -sin).
    x: cam.x + (-Math.sin(yaw) * motion.forward + Math.cos(yaw) * motion.strafe) * dt,
    z: cam.z + (-Math.cos(yaw) * motion.forward - Math.sin(yaw) * motion.strafe) * dt,
    y: Math.max(1.5, Math.min(160, cam.y + motion.climb * dt)),
  }
  if (Math.abs(motion.forward) > 0.5) assist(dt, want.climb !== 0)
}

/** The folder slab most nearly straight ahead, within a cone, and how far it is; or null. */
function ahead() {
  const fx = -Math.sin(cam.yaw)
  const fz = -Math.cos(cam.yaw)
  let best: FsNode | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (const node of scene.nodes) {
    if (node.kind !== "dir" || far(node)) continue
    const dx = node.x - cam.x
    const dz = node.z - cam.z
    const along = dx * fx + dz * fz
    // Ahead of you, not under you: a slab you're passing over is behind your gaze already.
    if (along <= node.d / 2 + 2) continue
    const angle = Math.atan2(Math.abs(dx * fz - dz * fx), along)
    if (angle > 0.6) continue
    // Near and centered wins: an off-axis slab has to be much closer to beat one dead ahead.
    const score = Math.hypot(dx, dz) * (1 + angle * 3)
    if (score < bestScore) {
      bestScore = score
      best = node
    }
  }
  return best
}

/**
 * Flight assist: while you steer, the camera tips its gaze and eases its height toward a good
 * look at the slab ahead, the way clicking it would frame it. Camera work only: it never turns
 * for you (the arc stays yours) and never selects anything (that's always a click).
 */
function assist(dt: number, climbing: boolean) {
  const target = ahead()
  const blend = 1 - Math.exp(-dt * 2.5)
  if (!target) {
    cam = { ...cam, pitch: cam.pitch + (VIEW_PITCH - cam.pitch) * blend }
    return
  }
  const distance = Math.hypot(target.x - cam.x, target.z - cam.z)
  const range = Math.max(45, target.w * 3)
  const near = Math.max(0, Math.min(1, 1 - distance / range))
  const ideal = dirView(target)
  // Look at a point a little past the slab's middle, so its files stand up in view; never so
  // steeply that the horizon (and where you're going) leaves the screen.
  const pitch = Math.max(-0.6, Math.min(0.1, Math.atan2(target.top - cam.y, Math.max(1, distance + target.d * 0.3))))
  cam = {
    ...cam,
    pitch: cam.pitch + (pitch - cam.pitch) * blend * (0.4 + near),
    y: climbing ? cam.y : cam.y + (ideal.y - cam.y) * blend * near,
  }
}

/** A nudge forward or back, from the wheel: it glides out like a held key let go. */
function nudge(amount: number) {
  flight = null
  motion.forward += amount * Math.max(1, Math.min(2.5, cam.y / 10))
}

// ── navigation ────────────────────────────────────────────────────────────────

function open(node: FsNode, now: number) {
  if (node.kind === "dir") {
    current = node
    selected = null
    message = ""
    flyTo(dirView(node), now)
    return
  }
  if (selected === node) {
    message = ""
    fsn.onOpen(node)
    return
  }
  current = node.parent as FsNode
  selected = node
  message = "click again or Enter to open"
  flyTo(fileView(node), now)
}

function back(now: number) {
  message = ""
  if (selected) {
    selected = null
    flyTo(dirView(current), now)
  } else if (current.parent) {
    current = current.parent
    flyTo(dirView(current), now)
  } else {
    flyTo(homeView(), now)
  }
}

// ── drawing ───────────────────────────────────────────────────────────────────

function sky(up: number) {
  return mix(SKY_HORIZON, SKY_TOP, Math.min(1, up * 3.2))
}

/** Dims far things toward the floor color, so the horizon reads as depth. */
function fog(color: number, x: number, z: number) {
  const distance = Math.hypot(x - cam.x, z - cam.z)
  return mix(color, FLOOR, Math.min(0.8, Math.max(0, (distance - 110) / 170)))
}

function box(node: FsNode, bottom: number, color: number) {
  const x0 = node.x - node.w / 2
  const x1 = node.x + node.w / 2
  const z0 = node.z - node.d / 2
  const z1 = node.z + node.d / 2
  const y0 = bottom
  const y1 = node.top
  const lit = scale(fog(color, node.x, node.z), hovered === node.id ? 1.25 : 1)
  // An axis-aligned box only shows the faces on the camera's side of it.
  if (cam.y > y1)
    raster.polygon(
      [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      lit,
      node.id,
    )
  if (cam.z > z1)
    raster.polygon(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      scale(lit, 0.78),
      node.id,
    )
  if (cam.z < z0)
    raster.polygon(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      scale(lit, 0.7),
      node.id,
    )
  if (cam.x < x0)
    raster.polygon(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      scale(lit, 0.6),
      node.id,
    )
  if (cam.x > x1)
    raster.polygon(
      [
        [x1, y0, z0],
        [x1, y0, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      scale(lit, 0.6),
      node.id,
    )
}

/** A little stack of paper on a file's lid, like fsn's file icons. */
function icon(file: FsNode) {
  if (Math.hypot(file.x - cam.x, file.z - cam.z) > 45) return
  const y = file.top + 0.02
  for (const [dx, dz] of [
    [-0.18, 0.12],
    [0.12, -0.1],
  ] as const) {
    const cx = file.x + dx
    const cz = file.z + dz
    raster.polygon(
      [
        [cx - 0.45, y, cz - 0.55],
        [cx + 0.45, y, cz - 0.55],
        [cx + 0.45, y, cz + 0.55],
        [cx - 0.45, y, cz + 0.55],
      ],
      fog(ICON, file.x, file.z),
      file.id,
    )
  }
}

function spotlight(file: FsNode) {
  const slab = file.parent as FsNode
  const y = slab.top + 0.02
  const disc: Vec3[] = []
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    disc.push([file.x + Math.cos(a) * 2.1, y, file.z + Math.sin(a) * 2.1])
  }
  raster.polygon(disc, SPOT, file.id)
}

function beam(file: FsNode) {
  const rx = Math.cos(cam.yaw)
  const rz = -Math.sin(cam.yaw)
  const top: Vec3 = [file.x, file.top + 40, file.z]
  const y = (file.parent as FsNode).top + 0.02
  const corners: Vec3[] = [
    [top[0] - rx * 0.4, top[1], top[2] - rz * 0.4],
    [top[0] + rx * 0.4, top[1], top[2] + rz * 0.4],
    [file.x + rx * 2.1, y, file.z + rz * 2.1],
    [file.x - rx * 2.1, y, file.z - rz * 2.1],
  ]
  // Just its edges: a translucent fill reads as grey murk over the black floor at this size.
  raster.line(corners[0] as Vec3, corners[3] as Vec3, SPOT, 0.55)
  raster.line(corners[1] as Vec3, corners[2] as Vec3, SPOT, 0.55)
}

/** Past the fog: not worth drawing, which keeps a big tree quick. */
function far(node: FsNode) {
  return Math.hypot(node.x - cam.x, node.z - cam.z) > 300
}

function render() {
  raster.begin(cam, sky, FLOOR)
  for (const node of scene.nodes) {
    if (node.kind === "dir" && !far(node)) box(node, 0, SLAB)
  }
  if (selected) spotlight(selected)
  for (const node of scene.nodes) {
    if (node.kind !== "file" || far(node)) continue
    box(node, (node.parent as FsNode).top, BLOCK)
    icon(node)
  }
  raster.keepBase()
  for (const node of scene.nodes) {
    if (node.kind === "dir" && node.parent) {
      const parent = node.parent
      raster.line(
        [parent.x, 0.05, parent.z - parent.d / 2],
        [node.x, 0.05, node.z + node.d / 2],
        fog(WIRE, node.x, node.z),
      )
    }
  }
  if (selected) beam(selected)
  raster.finish()
  // The film's crosshair in the middle, and the pointer.
  const cx = raster.width >> 1
  const cy = raster.height >> 1
  for (let i = -4; i <= 4; i++) {
    raster.plot(cx + i, cy, 0xffffff, 0.7)
    raster.plot(cx, cy + i, 0xffffff, 0.7)
  }
  if (mouse) {
    const { x, y } = mouse
    const arrow = ["#", "##", "###", "####", "#####", "##", "#.#"]
    arrow.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === "#") raster.plot(x + dx, y + dy, CURSOR)
    })
  }
}

// ── labels, as terminal text laid over the pixels ───────────────────────────────

function quantize(color: number) {
  return color & 0xf8f8f8
}

const hex = (color: number): `#${string}` => `#${color.toString(16).padStart(6, "0")}`

function labels(frame: Frame) {
  const columns = frame.rect.columns
  const rows = raster.height / 2
  const taken = new Uint8Array(columns * rows)
  const wanted: { text: string; at: Vec3; color: number; near: number }[] = []
  for (const node of scene.nodes) {
    if (node.kind === "dir") {
      wanted.push({ text: node.name, at: [node.x, 0, node.z + node.d / 2 + 1.8], color: DIR_LABEL, near: 0 })
    } else {
      const slab = node.parent as FsNode
      wanted.push({ text: node.name, at: [node.x, slab.top, node.z + node.d / 2 + 0.55], color: FILE_LABEL, near: 48 })
    }
  }
  // Nearest first, so close labels win any overlap.
  const placed = wanted
    .map((label) => ({
      label,
      s: raster.screen(label.at),
      distance: Math.hypot(label.at[0] - cam.x, label.at[2] - cam.z),
    }))
    .filter((p) => p.s !== null && (p.label.near === 0 ? p.distance < 170 : p.distance < p.label.near))
    .sort((a, b) => a.distance - b.distance)
  for (const { label, s } of placed) {
    const [sx, sy, depth] = s as [number, number, number]
    if (raster.covered(sx, sy, depth)) continue
    const row = Math.floor(sy / 2)
    const start = Math.round(sx - label.text.length / 2)
    if (row < 0 || row >= rows || start < 0 || start + label.text.length > columns) continue
    let free = true
    for (let c = start - 1; c <= start + label.text.length && free; c++) if (taken[row * columns + c]) free = false
    if (!free) continue
    for (let i = 0; i < label.text.length; i++) {
      const column = start + i
      taken[row * columns + column] = 1
      const under = mix(raster.getBase(column, row * 2), raster.getBase(column, row * 2 + 1), 0.5)
      text(frame, column, row, label.text[i] as string, { fg: hex(label.color), bg: hex(quantize(under)) })
    }
  }
}

/** The picture into the cells as tui half-blocks, two pixels to each, with tui's ordered dither. */
function present(frame: Frame) {
  drawShader(
    frame,
    { x: 0, y: 0, columns: raster.width, rows: raster.height / 2 },
    (x, y) => raster.pixels[y * raster.width + x] as number,
  )
}

function status(frame: Frame) {
  const row = frame.rect.rows - 1
  const bar = { x: 0, y: row, columns: frame.rect.columns, rows: 1 }
  fill(frame.cells, bar, frame.styles.style({ bg: "#0b0b10" }))
  const hover = scene.nodes[hovered]
  const where = ` fsn  ${pathOf(selected ?? current)}${hover ? `   ▸ ${hover.name}` : ""}${message ? `   ${message}` : ""}`
  text(frame, 0, row, where, { fg: "#5fe8d6", bg: "#0b0b10" })
  const help = "click fly · arrows/ws fly · a/d slide · e/c climb · esc back · q quit "
  if (where.length + help.length < frame.rect.columns) {
    text(frame, frame.rect.columns - help.length, row, help, { fg: "#5a6270", bg: "#0b0b10" })
  }
}

// ── app ───────────────────────────────────────────────────────────────────────

let started = false

function view(frame: Frame) {
  clock = frame.time
  if (!started) {
    started = true
    flyTo(homeView(), clock, 2600)
  }
  stepFlight(clock)
  steer(frame)
  raster.resize(frame.rect.columns, Math.max(2, (frame.rect.rows - 1) * 2))
  render()
  present(frame)
  labels(frame)
  status(frame)
}

/** What the pointer picks in a terminal cell: its top pixel's object, else its bottom pixel's. */
function pickCell(x: number, y: number) {
  const top = raster.pick(x, y * 2)
  return top !== NO_ID ? top : raster.pick(x, y * 2 + 1)
}

function onMouse(key: Key) {
  const at = key.mouse
  if (!at) return false
  const now = clock
  mouse = { x: at.x, y: at.y * 2 }
  const id = pickCell(at.x, at.y)
  hovered = id
  if (at.action === "press" && at.button === "left" && id !== NO_ID) open(scene.nodes[id] as FsNode, now)
  if (at.action === "press" && at.button === "right") back(now)
  if (at.action === "scroll-up") nudge(14)
  if (at.action === "scroll-down") nudge(-14)
  return true
}

/** Shows `next` from its root, flying in from high above. */
function load(next: Scene) {
  scene = next
  current = scene.root
  selected = null
  hovered = NO_ID
  message = ""
  // Already among the platforms: the first flight is a short glide in from a little further back.
  const home = homeView()
  cam = { ...home, z: home.z + 40, y: home.y + 1.5 }
  started = false
}

/** Goes to a node by its path (`/root/src/app.ts`), as clicking it would: for scripts and tests. */
function go(path: string) {
  const node = scene.nodes.find((n) => pathOf(n) === path)
  if (!node) throw new Error(`fsn: no node at ${path}`)
  open(node, clock)
}

/** The fsn screen: its view, its keys, and what opening a file does (set by the app). */
export const fsn = {
  view,
  load,
  go,
  /** A terminal cell where the pointer picks a node (by path), or null when none does: for scripts and tests. */
  where: (path: string) => {
    const node = scene.nodes.find((n) => pathOf(n) === path)
    const at = node && raster.screen([node.x, node.top, node.z])
    if (!node || !at) return null
    // The cell nearest its projected center that actually picks it: a slab's middle is under its files.
    const cx = Math.floor(at[0])
    const cy = Math.floor(at[1] / 2)
    for (let r = 0; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
          if (pickCell(cx + dx, cy + dy) === node.id) return { x: cx + dx, y: cy + dy }
        }
      }
    }
    return null
  },
  /** Where the camera is now: for scripts and tests. */
  camera: (): Readonly<Camera> => cam,
  onOpen: (_file: FsNode) => {},
  keys: (key: Key): boolean => {
    if (key.name === "mouse") return onMouse(key)
    const now = clock
    if (matchesShortcut(key, "enter") && selected) {
      message = ""
      fsn.onOpen(selected)
    } else if (matchesShortcut(key, "escape") || matchesShortcut(key, "backspace")) back(now)
    // Steering keys are read as held, every frame (see steer); here they only count as handled.
    else if (
      ["up", "down", "left", "right", "pageup", "pagedown", "w", "a", "s", "d", "e", "c"].some((k) =>
        matchesShortcut(key, k),
      )
    ) {
    } else if (matchesShortcut(key, "h")) {
      current = scene.root
      selected = null
      flyTo(homeView(), now)
    } else return false
    return true
  },
}
