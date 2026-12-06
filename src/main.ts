#!/usr/bin/env bun
// fsn [path] [--park] — fly over a directory (default: the current one) as fsn.
import { resolve } from "node:path"
import { runApp } from "tui"
import { createDemo } from "./app.ts"

const args = process.argv.slice(2)
const park = args.includes("--park")
const root = resolve(args.find((arg) => !arg.startsWith("--")) ?? process.cwd())

runApp(createDemo({ root, park }))
