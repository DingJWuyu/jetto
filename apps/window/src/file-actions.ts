import { shell, type WebContents } from 'electron'
import { at } from '../../../ui/src/bridge.ts'
import { Refusal, unavailable } from './contract.ts'
import { realpath, stat } from './disk.ts'
import { installed } from './editor-places.ts'
import { asText, chosen, command, launch, place } from './editors.ts'
import { find, plain } from './files.ts'
import type { Folders } from './folders.ts'
import { opening } from './opening.ts'
import { outside } from './outside.ts'

const manager = process.platform === 'win32' ? 'Explorer' : process.platform === 'darwin' ? 'Finder' : 'The file manager'
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
const number = (n: unknown): n is number | undefined => n === undefined || (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff)
const gone = () => new Refusal("This file isn't there anymore.")

async function show(path: string, select: boolean, failure: string) {
  try {
    if (select) return shell.showItemInFolder(path)
    const error = await shell.openPath(path)
    if (error) throw error
  } catch (e) { throw new Refusal(failure, e) }
}

export async function openLink(address: string, seen: (line: string) => boolean) {
  const url = URL.parse(address)
  if (!url || !['http:', 'https:', 'mailto:'].includes(url.protocol)) return
  if (!seen('url ' + url.href)) await shell.openExternal(url.href)
}

export function fileActions(page: WebContents, folders: Folders, offscreen: boolean) {
  const { seen } = outside(folders.data, offscreen)

  // The interface stays here. A frame cannot send its parent to an outside address.
  const ours = (url: string) => url.split('#')[0] === at.page
  page.on('will-navigate', event => {
    if (event.initiator === page.mainFrame && ours(page.getURL()) && !ours(event.url)) {
      event.preventDefault()
      void openLink(event.url, seen).catch(() => {})
    }
  })
  page.setWindowOpenHandler(({ url, referrer }) => {
    // Chromium omits the referrer for our custom scheme. Embedded frames have no popup permission.
    if (ours(page.getURL()) && (!referrer.url || ours(referrer.url))) void openLink(url, seen).catch(() => {})
    return { action: 'deny' }
  })

  return {
    open_url(args: unknown) {
      if (!object(args) || typeof args.url !== 'string') throw unavailable
      return openLink(args.url, seen)
    },
    async show_in_folder(args: unknown) {
      if (!object(args)) throw unavailable
      const { project, task, path } = args
      if (path !== undefined && typeof path !== 'string') throw unavailable
      const top = typeof project === 'string' && task === undefined ? folders.project(project) :
        typeof task === 'string' && project === undefined ? folders.task(task) : undefined
      if (!top) throw new Refusal("This project or task isn't there.")
      const found = path?.trim() ? await find(top, path) : await realpath(top).then(plain, () => undefined)
      if (!found || (!path?.trim() && !(await stat(found).catch(() => undefined))?.isDirectory())) throw gone()
      if (!seen('show ' + found)) await show(found, path !== undefined, manager + " can't open this.")
    },
    async editors(): Promise<[string, string][]> {
      return (await installed()).map(e => [e.id, e.name])
    },
    async open_in_editor(args: unknown) {
      if (!object(args)) throw unavailable
      const { task, path, own, with: id, line, column } = args
      if (typeof task !== 'string' || typeof path !== 'string' || (own !== undefined && typeof own !== 'boolean') ||
          (id != null && typeof id !== 'string') || !number(line) || !number(column)) throw unavailable
      const top = folders.task(task)
      const file = top && await opening(top, path)
      if (!file) throw gone()
      const failure = 'No program opens this file.'
      if (own && file.own) {
        if (!seen('own ' + file.path)) await show(file.path, false, failure)
        return
      }
      const at = place(line, column)
      const where = at ? ' at ' + at.line + (at.column ? ':' + at.column : '') : ''
      if (seen('edit ' + file.kind + ' ' + file.path + where)) return
      if (id !== 'windows' && file.editor) {
        const editor = chosen(await installed(), id)
        const open = editor && command(editor, file.path, at)
        if (open && await launch(open)) return
      }
      if (file.kind === 'plain') return show(file.path, false, failure)
      if (file.kind === 'notepad' && await asText(file.path)) return
      await show(file.path, true, failure)
    },
  }
}
