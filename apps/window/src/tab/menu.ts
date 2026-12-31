import { clipboard, Menu, type MenuItemConstructorOptions as Item, type WebContents } from 'electron'
import { drive } from '../test.ts'
import type { Display } from './display.ts'
import type { input } from './input.ts'
import type { navigation } from './navigation.ts'
import { savePicture } from './project.ts'

export function menu(place: Display, page: WebContents, keys: ReturnType<typeof input>,
    go: ReturnType<typeof navigation>, seen: (line: string) => boolean) {
  page.on('context-menu', (event, p) => {
    event.preventDefault()
    const { win } = place
    const visible = () => win === place.win && place.visible()
    if (!visible()) return
    const items: Item[] = [], edit = p.editFlags, history = page.navigationHistory
    const add = (label: string, act: () => void, enabled = true) => {
      items.push({ label, enabled, click: () => { if (visible() && page.getURL() === p.pageURL) act() } })
    }
    const line = () => { if (items.length) items.push({ type: 'separator' }) }
    if (p.isEditable) {
      for (const word of p.dictionarySuggestions.slice(0, 5)) add(word.replaceAll('&', '&&'), () => page.replaceMisspelling(word))
      line()
      add('Cut', () => page.cut(), edit.canCut)
      add('Copy', () => page.copy(), edit.canCopy)
      add('Paste', () => page.paste(), edit.canPaste)
      add('Select all', () => page.selectAll(), edit.canSelectAll)
    } else if (p.selectionText) add('Copy', () => page.copy(), edit.canCopy)
    if (p.linkURL) {
      line()
      add('Open link', () => go.link(p.linkURL, true), /^https?:/i.test(p.linkURL))
      add('Copy link', () => clipboard.writeText(p.linkURL))
    }
    if (p.hasImageContents) {
      line()
      add('Copy picture', () => page.copyImageAt(p.x, p.y))
      add('Save picture as…', () => savePicture(page, p.srcURL, visible), /^(https?|data|blob):/i.test(p.srcURL))
    }
    line()
    add('Back', () => keys.step(true), history.canGoBack())
    add('Forward', () => keys.step(false), history.canGoForward())
    add('Reload', () => void keys.reload().catch(() => {}))
    add('Print', keys.print)
    line()
    add('Inspect', () => keys.tools(p.x, p.y))
    const menu = Menu.buildFromTemplate(items)
    const labels = menu.items.flatMap(item => item.type === 'separator' ? [] : [item.label])
    if (!seen('Browser menu ' + JSON.stringify(labels))) menu.popup({ window: win })
    else if (drive) {
      const label = process.env.JETTO_TEST_TAB_OPEN === '1' ? 'Open link' :
        process.env.JETTO_TEST_TAB_SAVE === '1' ? 'Save picture as…' : undefined
      const chosen = label && menu.items.find(item => item.label === label)
      if (chosen?.enabled) chosen.click({}, win, page)
    }
  })
}
