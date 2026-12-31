import { type BrowserWindow, dialog } from 'electron'
import { basename, extname } from 'node:path'
import { Refusal, unavailable } from './contract.ts'
import type { Folders } from './folders.ts'
import { outside } from './outside.ts'
import { picked } from './picked.ts'
import { keepChosen, picture } from './pictures.ts'
import { onlyName, put, sameName } from './save-file.ts'
import { drive, trace } from './test.ts'

export function dialogs(win: BrowserWindow, folders: Folders, offscreen: boolean, last: ReturnType<typeof picked>) {
  const { data } = folders, { seen } = outside(data, offscreen)
  if (drive && process.platform === 'darwin') win.on('sheet-begin', () => trace('Sheet on this window.'))
  const answers: { folder?: string; files?: string[]; save?: (string | null)[] } =
    drive && offscreen && process.env.JETTO_TEST_DIALOGS ? JSON.parse(process.env.JETTO_TEST_DIALOGS) : {}

  async function choose(name: string, kind?: 'Picture' | 'Markdown') {
    if (win.isDestroyed()) return null
    if (offscreen) return answers.save?.shift() ?? null
    const filters = kind && [{ name: kind, extensions: [kind === 'Picture' ? extname(name).slice(1) : 'md'] }]
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: name, filters, properties: ['showOverwriteConfirmation'] })
    return win.isDestroyed() || canceled ? null : filePath ?? null
  }

  async function save(name: string, content: string | Uint8Array, kind: 'Picture' | 'Markdown') {
    if (seen('save ' + name) && !answers.save) return name
    const to = await choose(name, kind)
    if (!to) return null
    try {
      await put(to, content)
      return basename(to)
    } catch (e) {
      throw new Refusal("Jetto can't save it there. Is the file open in another program?", e)
    }
  }

  return {
    async pick_folder() {
      if (offscreen) return answers.folder ?? null
      // On a Mac `createDirectory` is the button New Folder. The other systems have one anyway.
      const { canceled, filePaths: [path] } = await dialog.showOpenDialog(win, { defaultPath: last.from('folder'), properties: ['openDirectory', 'createDirectory'] })
      if (win.isDestroyed() || canceled || !path) return null
      last.keep('folder', path)
      return path
    },
    async pick_files() {
      if (offscreen) return keepChosen(data, answers.files ?? [])
      const { canceled, filePaths } = await dialog.showOpenDialog(win, { defaultPath: last.from('files'), properties: ['openFile', 'multiSelections'] })
      if (win.isDestroyed() || canceled || !filePaths[0]) return []
      last.keep('files', filePaths[0])
      return keepChosen(data, filePaths)
    },
    save_as(args: unknown) {
      if (!args || typeof args !== 'object' || !('name' in args) || typeof args.name !== 'string') throw unavailable
      return choose(sameName(args.name))
    },
    async save_picture(args: unknown) {
      if (!args || typeof args !== 'object' || !('src' in args) || typeof args.src !== 'string') throw unavailable
      const found = await picture(folders, args.src)
      if (!found) throw new Refusal("This picture isn't there anymore.")
      return save(found.name, found.bytes, 'Picture')
    },
    save_text(args: unknown) {
      if (!args || typeof args !== 'object' || !('name' in args) || typeof args.name !== 'string' ||
          !('text' in args) || typeof args.text !== 'string') throw unavailable
      return save(onlyName(args.name), args.text, 'Markdown')
    },
  }
}
