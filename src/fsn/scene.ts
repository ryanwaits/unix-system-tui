// A file system, and where fsn puts it: each directory is a slab on the floor with its files
// standing on top (taller for bigger files), and its subdirectories in a row further back, joined
// to it by wires. Two sources: a real directory on disk, or the park from the film (`--park`),
// whose names come from its screens (0:43–1:37).

import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

export interface FsNode {
  id: number
  name: string
  kind: "dir" | "file"
  parent: FsNode | null
  children: FsNode[]
  /** Center on the floor. */
  x: number
  z: number
  /** Footprint across (x) and deep (z). */
  w: number
  d: number
  /** Height of the slab (dir) or block (file) top above the floor. */
  top: number
  /** Where it is on disk; absent in the park, and for a "+N more" stand-in. */
  path?: string
  /** Bytes, for files on disk. */
  size?: number
}

type Spec = { [name: string]: Spec } | string[]

const TREE: Spec = {
  Aviation: ["Helipad_Log", "Flight_Plans", "Weather", "Fuel", "Manifest"],
  Zoology: {
    Hatchery: ["Incubator_1", "Incubator_2", "Incubator_3", "Hatch_Log"],
    Paddocks: ["Raptor_Pen", "T-Rex", "Brachiosaur", "Triceratops", "Dilophosaur", "Gallimimus"],
  },
  Research: {
    Genome: ["Frog_DNA", "Amber_Samples", "Sequencing", "Gene_Gaps", "Lysine"],
  },
  "Physical.Security": [
    "Armory",
    "Chemical",
    "Bio_Lab",
    "Embryo_Storage",
    "Fence",
    "Hammond_Lodge",
    "Helipad",
    "Main_Gate",
    "Perimeter",
    "Pharmaceutical",
    "T-Rex",
    "Raptor_Pen",
    "Video",
    "Visitors_Center",
  ],
  Personnel: [
    "access_2",
    "access_7",
    "access_8",
    "access_9",
    "access_16",
    "personnel_0",
    "personnel_2",
    "personnel_19",
    "personnel_25",
    "personnel_26",
  ],
  Telephone: ["Mainland", "Ship", "Lodge", "Control"],
  Tour: ["Vehicles", "Route", "Narration", "Gift_Shop"],
  Systems: {
    nedry: ["whte_rbt.obj", "dodgson.txt", "barbasol.can", "jp_kernel"],
  },
}

const CELL = 3.4
const FILE = 2.3
/** Slab height: chunky boxes, as fsn drew them, with the files small on top. */
const SLAB = 2.6
const ROW_GAP = 26
const SIDE_GAP = 4

export interface Scene {
  root: FsNode
  nodes: FsNode[]
}

function createNodes() {
  const nodes: FsNode[] = []
  const make = (name: string, kind: FsNode["kind"], parent: FsNode | null): FsNode => {
    const node: FsNode = { id: nodes.length, name, kind, parent, children: [], x: 0, z: 0, w: 0, d: 0, top: 0 }
    nodes.push(node)
    parent?.children.push(node)
    return node
  }
  return { nodes, make }
}

function finish(root: FsNode, nodes: FsNode[]): Scene {
  sizeSlabs(root)
  place(root, -span(root) / 2, 0)
  return { root, nodes }
}

/** The park from the film. */
export function buildPark(): Scene {
  const { nodes, make } = createNodes()
  const fill = (dir: FsNode, spec: Spec) => {
    if (Array.isArray(spec)) {
      for (const name of spec) make(name, "file", dir)
      return
    }
    for (const [name, sub] of Object.entries(spec)) fill(make(name, "dir", dir), sub)
  }
  const root = make("park", "dir", null)
  fill(root, TREE)
  // Every dir gets a few small files of its own, so no slab is bare.
  for (const dir of nodes.filter((n) => n.kind === "dir" && n.children.every((c) => c.kind === "dir"))) {
    for (const name of ["README", "index", ".config"]) make(name, "file", dir)
  }
  return finish(root, nodes)
}

// What a project tree never shows, and how much of it a scene takes, so a big repo stays quick.
const SKIP = new Set([".git", "node_modules", ".DS_Store", ".next", ".turbo", ".cache", ".vercel"])
const MOST_DEPTH = 5
const MOST_FILES = 36
const MOST_DIRS = 14
const MOST_NODES = 1500

/** A directory on disk, as deep and wide as the limits above allow. */
export function buildFromDisk(rootPath: string): Scene {
  const { nodes, make } = createNodes()
  const ignored = gitignored(rootPath)
  const root = make(basename(rootPath) || rootPath, "dir", null)
  root.path = rootPath
  const walk = (dir: FsNode, path: string, depth: number) => {
    let entries: { name: string; dir: boolean; size: number }[] = []
    try {
      for (const name of readdirSync(path)) {
        if (SKIP.has(name) || ignored(name)) continue
        // lstat, so a symlink is a file here and never a way out of the tree.
        const stat = lstatSync(join(path, name))
        entries.push({ name, dir: stat.isDirectory(), size: stat.size })
      }
    } catch {
      return
    }
    entries = entries.sort((a, b) => a.name.localeCompare(b.name))
    const fileEntries = entries.filter((e) => !e.dir)
    for (const entry of fileEntries.slice(0, MOST_FILES)) {
      if (nodes.length >= MOST_NODES) return
      const file = make(entry.name, "file", dir)
      file.path = join(path, entry.name)
      file.size = entry.size
    }
    if (fileEntries.length > MOST_FILES) make(`+${fileEntries.length - MOST_FILES} more`, "file", dir)
    if (depth >= MOST_DEPTH) return
    for (const entry of entries.filter((e) => e.dir).slice(0, MOST_DIRS)) {
      if (nodes.length >= MOST_NODES) return
      const sub = make(entry.name, "dir", dir)
      sub.path = join(path, entry.name)
      walk(sub, sub.path, depth + 1)
    }
  }
  walk(root, rootPath, 0)
  return finish(root, nodes)
}

/**
 * Names the root .gitignore hides, as a test: single-segment patterns only (`dist`, `shots-*`),
 * which is enough to keep build output and the like out of the scene.
 */
function gitignored(rootPath: string): (name: string) => boolean {
  let patterns: RegExp[] = []
  try {
    patterns = readFileSync(join(rootPath, ".gitignore"), "utf8")
      .split("\n")
      .map((line) => line.trim().replace(/^\//, "").replace(/\/$/, ""))
      .filter((line) => line && !line.startsWith("#") && !line.startsWith("!") && !line.includes("/"))
      .map(globToRegExp)
  } catch {}
  return (name) => patterns.some((pattern) => pattern.test(name))
}

const files = (dir: FsNode) => dir.children.filter((c) => c.kind === "file")
const dirs = (dir: FsNode) => dir.children.filter((c) => c.kind === "dir")
const columnsOf = (dir: FsNode) => Math.max(2, Math.ceil(Math.sqrt(files(dir).length * 1.5)))

/** Slab footprint from its file grid; file heights from a stable hash of their names. */
function sizeSlabs(dir: FsNode) {
  const list = files(dir)
  const columns = columnsOf(dir)
  const rows = Math.max(1, Math.ceil(list.length / columns))
  dir.w = columns * CELL + 1.2
  dir.d = rows * CELL + 1.2
  dir.top = SLAB
  for (const file of list) {
    file.w = FILE
    file.d = FILE
    // Bigger files stand taller, as in fsn; the park's files get a stable made-up size.
    const grow = file.size === undefined ? (hash(file.name) % 100) / 100 : Math.min(1, Math.log10(file.size + 1) / 6)
    file.top = SLAB + 0.35 + grow * 2.2
  }
  for (const sub of dirs(dir)) sizeSlabs(sub)
}

/** How wide a subtree's row of slabs is. */
function span(dir: FsNode): number {
  const subs = dirs(dir)
  const row = subs.reduce((sum, s) => sum + span(s), 0) + Math.max(0, subs.length - 1) * SIDE_GAP
  return Math.max(dir.w, row)
}

/**
 * Lays a subtree out in the strip from `left`, `span(dir)` wide: its subdirectories in a row
 * behind it, and the slab itself over the middle of them (a tidy tree), so a parent sits between
 * its children however lopsided their subtrees are.
 */
function place(dir: FsNode, left: number, z: number) {
  const width = span(dir)
  dir.z = z
  const subs = dirs(dir)
  let at = left + (width - rowWidth(subs)) / 2
  for (const sub of subs) {
    place(sub, at, z - dir.d / 2 - ROW_GAP - sub.d / 2)
    at += span(sub) + SIDE_GAP
  }
  const first = subs[0]
  const last = subs[subs.length - 1]
  const middle = first && last ? (first.x + last.x) / 2 : left + width / 2
  // Kept inside its own strip, so it never overlaps a neighbor's slab.
  dir.x = Math.max(left + dir.w / 2, Math.min(left + width - dir.w / 2, middle))
  const columns = columnsOf(dir)
  files(dir).forEach((file, i) => {
    file.x = dir.x - dir.w / 2 + 0.6 + CELL * ((i % columns) + 0.5)
    file.z = z - dir.d / 2 + 0.6 + CELL * (Math.floor(i / columns) + 0.5)
  })
}

function rowWidth(subs: FsNode[]) {
  return subs.reduce((sum, s) => sum + span(s), 0) + Math.max(0, subs.length - 1) * SIDE_GAP
}

function hash(value: string) {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619)
  return h >>> 0
}

export function pathOf(node: FsNode): string {
  return node.parent ? `${pathOf(node.parent)}/${node.name}` : `/${node.name}`
}

/** A one-segment glob (`*` and `?`) as a whole-name regular expression. */
function globToRegExp(glob: string) {
  const escaped = glob
    .replace(/[.+^$|(){}[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  return new RegExp(`^${escaped}$`)
}
