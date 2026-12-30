// Runs in the isolated world. The title and the sidebar can trade corners or be replaced while navigating.
import { webFrame } from 'electron'
import type { Bridge } from '../../../ui/src/bridge.ts'
import { zoom } from './contract.ts'

function rgb(css: string) {
  return css.match(/[\d.]+/g)!.map(Number)
}
const hex = (values: number[]) => '#' + values.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('')

export function beforeDrawing(bridge: Bridge) {
  // Chromium may still have its default zoom when the first layout reads innerWidth.
  try {
    const saved = JSON.parse(localStorage.getItem('zoom') ?? '1')
    if (zoom(saved) && saved !== webFrame.getZoomFactor()) webFrame.setZoomFactor(saved)
  } catch { /* The page can still open without its settings. */ }

  // A press on the bar takes the focus from nothing: neither from the message box nor from the button a closing menu hands it to.
  addEventListener('mousedown', event => {
    if (event.target instanceof Element && event.target.matches('[data-tauri-drag-region]')) event.preventDefault()
  }, true)
  // A double click on the name of a chat edits it, so the system can't have that press. A drag moves the window from here.
  addEventListener('pointerdown', down => {
    if (down.button || !(down.target instanceof Element) || !down.target.matches('h1[data-tauri-drag-region]')) return
    // The window notes at the press where it stands. One quick move can be all there is before the release.
    const drag = (first: boolean) => void bridge.call('window', { do: 'drag', first }).catch(() => {})
    let going = false
    drag(true)
    const follow = (now: PointerEvent) => {
      if (going ||= Math.hypot(now.screenX - down.screenX, now.screenY - down.screenY) >= 4) drag(false)
    }
    // A Mac that is busy can say of the last move that the button is already up. The release after it still counts.
    // One that never comes is over at the next press.
    const move = (now: PointerEvent) => { if (now.buttons & 1) follow(now) }
    const up = (now: PointerEvent) => { follow(now); end() }
    const end = () => {
      removeEventListener('pointermove', move, true)
      removeEventListener('pointerup', up, true)
      removeEventListener('pointercancel', end, true)
      removeEventListener('pointerdown', end, true)
    }
    addEventListener('pointermove', move, true)
    addEventListener('pointerup', up, true)
    addEventListener('pointercancel', end, true)
    addEventListener('pointerdown', end, true)
  }, true)
  const ready = new MutationObserver(() => {
    const html = document.documentElement
    if (!html) return
    ready.disconnect()
    html.dataset.electron = process.platform
  })
  ready.observe(document, { childList: true })
  addEventListener('DOMContentLoaded', () => follow(bridge), { once: true })
}

function follow(bridge: Bridge) {
  const root = document.documentElement, windows = process.platform === 'win32'
  const shades = document.getElementsByClassName('scrim')
  let last = '', bar: Element | null, count = 0
  function measure() {
    if (!bar?.isConnected) {
      size.disconnect()
      bar = document.querySelector('.lights, .title, .side-t')
      if (!bar) return
      size.observe(bar)
    }
    const height = bar.getBoundingClientRect().height
    if (!height) return
    const back = hex(rgb(getComputedStyle(document.body).backgroundColor))
    let ink = rgb(getComputedStyle(document.querySelector('.win') ?? bar).color)
    count = shades.length
    // A panel begins below the title. Only a veil over the buttons should dim them.
    const cover = windows && count ? document.elementFromPoint(innerWidth - 1, height / 2)?.closest('.scrim') : null
    if (cover) {
      const shade = rgb(getComputedStyle(cover).backgroundColor)
      const alpha = shade[3] ?? 1
      ink = ink.map((v, i) => shade[i] * alpha + v * (1 - alpha))
    }
    const selected = localStorage.getItem('theme')
    const theme = !selected || selected === '"system"' ? 'system' : root.dataset.theme === 'light' ? 'light' : 'dark'
    const sign = hex(ink), now = `${height} ${back} ${sign} ${theme}`
    if (now === last) return
    last = now
    void bridge.call('title_bar', { height, back, sign, theme }).catch(() => { last = '' })
  }

  const size = new ResizeObserver(measure)
  new MutationObserver(measure).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-skin', 'data-contrast', 'style'] })
  new MutationObserver(() => {
    if (!bar?.isConnected || (windows && count !== shades.length)) measure()
  }).observe(document.body, { childList: true, subtree: true })
  matchMedia('(forced-colors: active)').addEventListener('change', measure)
  measure()
}
