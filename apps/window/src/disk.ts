// Electron's own `fs` shows an .asar archive as a folder. A user's file is what it is on the disk.
import type * as Fs from 'node:fs'

const fs = process.getBuiltinModule(process.versions.electron ? 'original-fs' : 'node:fs') as typeof Fs
export const { createReadStream, statSync } = fs
export const { copyFile, link, lstat, mkdir, mkdtemp, open, readlink, realpath, rename, rm, stat, unlink } = fs.promises
