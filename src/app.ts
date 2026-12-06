// The whole demo: fsn's 3D file system over a real directory (or the film's park with `--park`),
// and a viewer for the files it opens.

import { type AppOptions, type Key, matchesShortcut } from "tui"
import { fsn } from "./fsn/app.ts"
import { buildFromDisk, buildPark } from "./fsn/scene.ts"
import { viewer } from "./fsn/viewer.ts"

export interface DemoOptions {
  /** The directory to fly over; ignored when `park` is set. */
  root: string
  /** The park from the film instead of a directory. */
  park: boolean
}

export function createDemo(options: DemoOptions): AppOptions {
  let clock = 0
  viewer.close()
  fsn.load(options.park ? buildPark() : buildFromDisk(options.root))
  fsn.onOpen = (file) => viewer.open(file, clock)
  return {
    fps: 60,
    mouse: true,
    // Steering reads which keys are down every frame, for smooth flight.
    heldKeys: true,
    view: (frame) => {
      clock = frame.time
      fsn.view(frame)
      viewer.view(frame)
    },
    keys: (key: Key) => {
      if (matchesShortcut(key, "q") || matchesShortcut(key, "ctrl+c")) process.exit(0)
      return viewer.isOpen() ? viewer.keys(key) : fsn.keys(key)
    },
  }
}
