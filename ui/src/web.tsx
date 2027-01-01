import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import './web.css'
import { tell, useOnce } from './ask'
import { type At, isLocal, lastAt, openLink, setLast, sites, sWeb, wanted } from './browse'
import { putText } from './composer'
import { shortcutLabel } from './command'
import { B, clock, cx, Icon, Menu, type MenuItem } from './kit/kit'
import { shownText } from './shown'
import { agentName, shell, useSignal } from './store'
import type { Id, Task } from './types'
import { isLight, say, ui, useLayer, useUi } from './ui'
import { ask, type Line, type Page, pageOf, sPage } from './webpage'
import { Pointing } from './webpoint'

/// The browser tab of a task. Its native view lies above everything drawn by the interface.
/// So this only says where it stands, and puts a picture in its place while something of ours lies over it.

const SIZES = { full: null, tablet: [820, 1180], phone: [390, 844] } as const
const WISH: Record<string, string> = { camera: 'use your camera', microphone: 'use your microphone', place: 'know where you are', notifications: 'show notifications', clipboard: 'read what you copied', sensors: 'use the sensors of this computer', files: 'change a file of yours', fonts: 'see which fonts you have', midi: 'use your MIDI devices' }
const FILES: Record<string, string> = { file: 'change', files: 'change files in', folder: 'read the files in' }
const WHY: Record<string, string> = { nobody: 'Nothing answers at this address.', slow: 'It took too long to answer.', cut: 'The connection was cut off.', name: 'This name isn’t known on this computer.', answer: 'What answers there isn’t a website.', other: 'Something went wrong with this address.', crashed: 'The page stopped.' }
const hostOf = (u: string) => { try { return new URL(u).host } catch { return u } }
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`)

/// Whether something of ours lies over this place. Menus, windows and messages, whatever they are made with.
function covered(el: HTMLElement) {
  const r = el.getBoundingClientRect(), N = 6
  if (r.width < 4 || r.height < 4) return false
  for (const t of document.querySelectorAll('.toast')) { const b = t.getBoundingClientRect(); if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) return true }
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const top = document.elementsFromPoint(r.left + 2 + ((r.width - 4) * i) / N, r.top + 2 + ((r.height - 4) * j) / N).find((e) => !(e as HTMLElement).dataset.pretend)
    if (top && !el.contains(top) && !top.contains(el) && !top.closest('.grip')) return true
  }
  return false
}

function area(box: HTMLElement) {
  const r = box.getBoundingClientRect(), d = devicePixelRatio, x = Math.round(r.left * d), y = Math.round(r.top * d)
  return { x, y, width: Math.round(r.right * d) - x, height: Math.round(r.bottom * d) - y }
}

/// Keeps the page where `el` is. Gives whether a picture has to stand there now.
function usePlace(task: Task, p: Page, el: React.RefObject<HTMLDivElement | null>, on: boolean, behind: boolean) {
  const [still, setStill] = useState(false), now = useRef({ on, behind, still: false, sent: '', busy: false, until: 0 })
  now.current.on = on; now.current.behind = behind
  useLayoutEffect(() => {
    const s = now.current; let frame = 0, gone = false, late = 0
    const send = (what: string, f: () => void) => { if (s.sent !== what) { s.sent = what; f() } }
    const look = () => {
      frame = 0; if (gone) return
      const box = el.current; if (!box) return
      if (!s.on || document.hidden) { send('none', () => void ask(task, { do: 'place', at: null })); return }
      // While you point at its picture, it goes on drawing out of sight, so that it can scroll.
      if (s.behind) { send('aside', () => void ask(task, { do: 'aside' })); return }
      if (covered(box)) {
        if (s.still || s.busy) return
        // The page goes on showing until its picture is there, so nothing flashes.
        s.busy = true
        void p.shoot().finally(() => { s.busy = false; if (gone || !covered(box)) { again(); return } s.still = true; setStill(true); requestAnimationFrame(() => requestAnimationFrame(() => { if (s.still && !gone) send('aside', () => void ask(task, { do: 'aside' })) })) })
        return
      }
      const at = area(box)
      send(JSON.stringify(at), () => void ask(task, { do: 'place', at }))
      if (s.still) { s.still = false; setTimeout(() => { if (!s.still && !gone) setStill(false) }, 80) }
      // While the panel slides or grows, on every frame.
      if (performance.now() < s.until) again()
    }
    const again = () => { frame ||= requestAnimationFrame(look) }
    const moving = () => { s.until = performance.now() + 500; again() }
    const big = (n: Node) => n instanceof Element && (n.matches('.menu,.dialog,.scrim,.toast,[role=dialog],[role=listbox],[role=menu]') || !!n.querySelector('.menu,.dialog,.scrim,.toast,[role=listbox]'))
    // A chat that is being written changes all the time. What can lie over the page is looked at right away, the rest now and then.
    const seen = new MutationObserver((all) => { if (all.some((m) => [...m.addedNodes, ...m.removedNodes].some(big))) look(); else late ||= window.setTimeout(() => { late = 0; again() }, 200) })
    const sizes = new ResizeObserver(again)
    sizes.observe(el.current!); seen.observe(document.body, { childList: true, subtree: true })
    const warm = (e: Event) => { if ((e.target as Element).closest?.('[aria-haspopup]') && !el.current?.contains(e.target as Node)) void p.shoot() }
    for (const n of ['resize', 'focus', 'blur'] as const) addEventListener(n, moving)
    for (const n of ['transitionrun', 'animationstart', 'transitionend', 'animationend', 'visibilitychange'] as const) document.addEventListener(n, moving)
    document.addEventListener('pointerdown', warm, true)
    p.follow = look; look()
    return () => {
      gone = true; cancelAnimationFrame(frame); clearTimeout(late); seen.disconnect(); sizes.disconnect()
      for (const n of ['resize', 'focus', 'blur'] as const) removeEventListener(n, moving)
      for (const n of ['transitionrun', 'animationstart', 'transitionend', 'animationend', 'visibilitychange'] as const) document.removeEventListener(n, moving)
      document.removeEventListener('pointerdown', warm, true); p.follow = null
      void ask(task, { do: 'place', at: null }); s.sent = ''
    }
  }, [task.id, task.project, task.folder])
  useLayoutEffect(() => { p.follow?.() })
  return still
}

export default function Web({ task }: { task: Task }) {
  useSignal(sPage); useSignal(sWeb); useUi()
  const p = pageOf(task), stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState<string | null>(null), [menu, setMenu] = useState<'size' | 'more' | null>(null), [point, setPoint] = useState(false), [, again] = useReducer((n: number) => n + 1, 0)
  const programs = (task.programs ?? []).filter((x) => x.address), html = sites.get(task.id) ?? []
  const running = programs.find((x) => x.state === 'running')

  // ---------- what to show first
  const go = (at: At) => {
    setPoint(false); setTyped(null)
    p.open(at, window.jetto && !p.alive && frame.current ? area(frame.current) : undefined)
  }
  const want = wanted.get(task.id)
  useEffect(() => {
    if (want && want.n > p.asked) { p.asked = want.n; go({ url: want.url, path: want.path }) }
    let off = false
    const resume = async () => {
      if (p.alive || p.opening || p.error || document.hidden) return
      const [there] = await Promise.all([p.adopt(), p.readLast()])
      if (there || off || p.alive || p.opening || document.hidden) return
      const last = p.url ? (p.file ? { path: p.file } : { url: p.url }) : lastAt(task.id)
      if (last) go(last)
      else if (running) go({ url: running.address! })
      else if (html.length === 1 && !p.needsServer) go({ path: html[0] })
    }
    void resume()
    document.addEventListener('visibilitychange', resume)
    return () => { off = true; document.removeEventListener('visibilitychange', resume) }
  }, [want?.n, running?.id, html.length])
  // What didn't answer runs now.
  const mine = programs.find((x) => p.url && hostOf(x.address!).replace('127.0.0.1', 'localhost') === hostOf(p.url).replace('127.0.0.1', 'localhost'))
  const up = mine?.state === 'running'
  useEffect(() => { if (up && p.error === 'nobody') go({ url: p.url }) }, [up])

  // ---------- its size
  const [box, setBox] = useState([0, 0]), k = ui.zoom
  useLayoutEffect(() => { const el = stage.current!, f = () => setBox([el.clientWidth, el.clientHeight]), ro = new ResizeObserver(f); f(); ro.observe(el); return () => ro.disconnect() }, [])
  const dev = SIZES[p.size], fit = dev ? Math.min(1, (box[0] - 24) / dev[0], (box[1] - 24) / dev[1]) : 1
  const factor = dev ? fit * k * p.zoom : p.zoom
  useEffect(() => { p.fit = dev ? fit * k : 1; if (p.alive) void ask(task, { do: 'zoom', to: factor }) }, [factor, p.alive])
  useEffect(() => { if (p.alive) void ask(task, { do: 'scheme', scheme: p.scheme === 'jetto' ? (isLight() ? 'light' : 'dark') : p.scheme }) }, [p.scheme, p.alive, isLight()])

  const broken = p.error !== null, shown = p.alive && !broken && !p.restoring, still = usePlace(task, p, frame, shown, point)
  useLayer(() => setPoint(false), point, true)

  const submit = () => {
    const t = (typed ?? '').trim(); if (!t) return
    if (/^\d{2,5}$/.test(t)) return go({ url: `http://localhost:${t}/` })
    const file = t.replace(/\\/g, '/').replace(/^\.?\//, '')
    if (/\.html?$/i.test(file) && !/^\w+:/.test(file) && !/^(localhost|127\.|\[)/.test(file)) return go({ path: file })
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : /^(localhost|127\.|\[::1\]|0\.0\.0\.0|[\w-]+\.localhost)/i.test(t) ? `http://${t}` : `https://${t}`
    if (isLocal(url) || /^https?:\/\/0\.0\.0\.0/.test(url)) return go({ url: url.replace('0.0.0.0', 'localhost') })
    if (/^https?:\/\/[^/]+\.[^/]+/.test(url)) { setTyped(null); openLink(url); say('That site opened in your own browser. This tab is for this computer') }
    else say('Type an address such as localhost:3000, or an html file of the project')
  }
  const own = () => { if (p.file) void shell()?.openEditor({ task: task.id, path: p.file, own: true }).catch((e) => say(e?.text ?? 'That didn’t work', { bad: true })); else if (p.url) shell()?.openUrl(p.url) }
  const clear = async () => { if ((await ask(task, { do: 'clear' })) === undefined) return; say('Cookies and saved data of this project’s pages are gone'); void ask(task, { do: 'reload', fresh: true }) }
  const ended = mine?.why ?? programs.find((x) => x.state === 'stopped')?.why
  const fixes = () => { putText.f?.(`Start the website of this project, and tell me its address.${ended ? ` The last time it ended with: ${ended}` : ''}`, []) }

  const sized: MenuItem[] = [['full', 'As wide as the panel', 'monitor'], ['tablet', 'Tablet, 820 × 1180', 'tablet'], ['phone', 'Phone, 390 × 844', 'smartphone']].map(([s, t, icon]) => ({ t, icon: icon as 'monitor', radio: true, on: p.size === s, do: () => p.set({ size: s as Page['size'] }) }))
  const looks: MenuItem[] = [['jetto', 'Page like Jetto'], ['light', 'Light page'], ['dark', 'Dark page']].map(([s, t]) => ({ t, icon: s === 'light' ? 'sun' : s === 'dark' ? 'moon' : 'monitor', radio: true, on: p.scheme === s, do: () => p.set({ scheme: s as Page['scheme'] }) }))
  const none = !p.alive
  const more: MenuItem[] = [
    { t: 'Find in the page', icon: 'search', r: shortcutLabel('Ctrl F'), off: none, do: none ? undefined : () => window.jetto ? p.startFind() : void ask(task, { do: 'find' }) },
    { t: 'Zoom in', icon: 'plus', r: `${Math.round(p.zoom * 100)}%`, off: none, do: () => p.zoomBy(1) }, { t: 'Zoom out', icon: 'minus', off: none, do: () => p.zoomBy(-1) }, ...(p.zoom !== 1 ? [{ t: 'Back to 100%', icon: 'undo-2', do: () => p.zoomBy(0) } as const] : []), null,
    ...looks, null,
    { t: 'Load everything again', icon: 'refresh-cw', off: none, do: none ? undefined : () => void ask(task, { do: 'reload', fresh: true }) },
    { t: 'Developer tools', icon: 'file-code', off: none, do: none ? undefined : () => void ask(task, { do: 'tools' }) },
    { t: 'Open in your own browser', icon: 'external-link', off: !p.url, do: p.url ? own : undefined },
    { t: 'Clear cookies', sub: 'Signs you out of the pages of this project', icon: 'trash', off: none, do: none ? undefined : () => void clear() },
  ]
  const address = p.file ?? (p.url === 'about:blank' ? '' : p.url.replace(/^http:\/\//, '').replace(/^([^/]+)\/$/, '$1'))

  return <div className="web">
    <header className="web-h">
      <B k="gho" icon="arrow-left" lab="Back" off={!p.back} onClick={() => p.back && void ask(task, { do: 'back' })} />
      <B k="gho" icon="arrow-right" lab="Forward" off={!p.forward} onClick={() => p.forward && void ask(task, { do: 'forward' })} />
      {p.loading ? <B k="gho" icon="x" lab="Stop loading" onClick={() => void ask(task, { do: 'stop' })} /> : <B k="gho" icon="refresh-cw" lab="Load again" off={!p.url} onClick={() => { if (p.alive && !broken) void ask(task, { do: 'reload', fresh: false }); else if (p.url) go(p.file ? { path: p.file } : { url: p.url }) }} />}
      <form className="web-a" aria-busy={p.loading} onSubmit={(e) => { e.preventDefault(); submit(); input.current?.blur() }}>
        <input ref={input} aria-label="Address" spellCheck={false} placeholder="localhost:3000 or index.html" value={typed ?? shownText(address)} title={shownText(p.title || p.url)} onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value)} onBlur={() => setTyped(null)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTyped(null); e.currentTarget.blur() } }} /></form>
      <B k="gho" icon="square-mouse-pointer" lab={point ? 'Stop pointing, Esc' : 'Point at something'} aria-pressed={point} className={point ? 'web-on' : undefined} off={none || broken} onClick={() => { if (!none && !broken) setPoint(!point) }} />
      <span className="drop"><B k="gho" icon={p.size === 'phone' ? 'smartphone' : p.size === 'tablet' ? 'tablet' : 'monitor'} lab="Size of the page" aria-haspopup="menu" aria-expanded={menu === 'size'} data-opens={menu === 'size' ? 'on' : undefined} onClick={() => setMenu(menu === 'size' ? null : 'size')} />{menu === 'size' && <Menu label="Size of the page" className="web-m" items={sized} close={() => setMenu(null)} />}</span>
      <span className="drop"><B k="gho" icon="ellipsis" lab="More" aria-haspopup="menu" aria-expanded={menu === 'more'} data-opens={menu === 'more' ? 'on' : undefined} onClick={() => setMenu(menu === 'more' ? null : 'more')} />{menu === 'more' && <Menu label="The page" className="web-m" items={more} close={() => setMenu(null)} />}</span>
    </header>
    {!!p.find && shown && <PageFind p={p} />}
    <div className="web-qs">{p.lines.map((l) => l.what === 'login' ? <Login key={l.key} p={p} l={l} /> : <div key={l.key} className="web-q" role="alert">
      <span>{l.is === 'leaves' ? <>This page wants to open <b>{shownText(l.url!)}</b></> : l.is === 'saved' ? (l.ok ? <>Saved <b>{shownText(l.name!)}</b></> : <><b>{shownText(l.name!)}</b> wasn’t saved</>) : l.is === 'stuck' ? 'The page doesn’t react.' : l.what === 'save' ? <>This page wants to save <b>{shownText(l.name!)}</b>{l.size ? `, ${size(l.size)}` : ''}, from {hostOf(l.from!)}</> : l.name ? <>{hostOf(l.from!)} wants to {FILES[l.what!]} <b>{shownText(l.name)}</b>{l.what === 'file' && '. Allow it, then save there again.'}</> : <>{hostOf(l.from!)} wants to {WISH[l.what!] ?? 'use something of this computer'}</>}</span>
      {l.is === 'leaves' && <B h={26} icon="external-link" onClick={() => { p.drop(l); shell()?.openUrl(l.url!) }}>Open in your browser</B>}
      {l.is === 'asks' && l.what === 'save' && <B h={26} onClick={() => {
        if (window.jetto) p.answer(l, true)
        else void shell()!.saveAs(l.name!).then(path => { if (path) p.answer(l, true, { path }) })
      }}>Save as</B>}
      {l.is === 'asks' && l.what !== 'save' && <B h={26} title="Until the page loads again" onClick={() => p.answer(l, true)}>Allow once</B>}
      {l.is === 'stuck' && <B h={26} onClick={() => { p.drop(l); void ask(task, { do: 'close' }).then(() => go(p.file ? { path: p.file } : { url: p.url })) }}>Start it again</B>}
      <B k="gho" h={26} {...(l.is === 'asks' ? { children: 'No' } : { icon: 'x', lab: 'Close' })} onClick={() => (l.is === 'asks' ? p.answer(l, false) : p.drop(l))} />
    </div>)}</div>
    <div ref={stage} className={cx('web-s', dev && 'dev')}>
      <div ref={frame} className="web-v" style={dev ? { width: dev[0] * fit, height: dev[1] * fit } : undefined}>
        {point ? <Pointing key={p.url} task={task} page={p} done={() => setPoint(false)} />
          : (still || p.restoring || (!p.alive && !broken && p.opening)) && p.picture ? <img className="web-i" src={p.picture.src} alt="The page, as it was a moment ago" draggable={false} /> : null}
        {broken ? <NotThere task={task} p={p} up={up} mine={mine} fixes={fixes} retry={() => go(p.file ? { path: p.file } : { url: p.url })} own={own} again={again} />
          : !p.alive && !p.opening && !p.url && <Begin task={task} html={html} programs={programs} go={go} fixes={fixes} needs={p.needsServer} />}
      </div>
    </div>
  </div>
}

function Login({ p, l }: { p: Page; l: Line }) {
  const name = useRef<HTMLInputElement>(null), password = useRef<HTMLInputElement>(null)
  const signIn = () => p.answer(l, true, { name: name.current!.value, password: password.current!.value })
  return <div className="web-q web-login" role="alert" onKeyDown={e => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement) {
      e.preventDefault(); e.stopPropagation(); signIn()
    }
  }}>
    <span>Sign in to <b>{shownText(l.from!)}</b></span>
    <input ref={name} aria-label="Name" placeholder="Name" autoComplete="off" spellCheck={false} />
    <input ref={password} aria-label="Password" placeholder="Password" type="password" autoComplete="off" />
    <B h={26} onClick={signIn}>Sign in</B>
    <B k="gho" h={26} onClick={() => p.answer(l, false)}>No</B>
  </div>
}

type Prog = NonNullable<Task['programs']>[number]
/// The program starts again. The page comes by itself as soon as it runs.
function Start({ task, p }: { task: Id; p: Prog }) {
  const [busy, once] = useOnce()
  return p.state === 'starting' ? <B h={32} off>Starting</B> : <B h={32} icon="play" off={busy} title={p.command ? `Runs: ${shownText(p.command)}` : undefined} onClick={() => once(() => tell({ cmd: 'task.program.start', args: { task, program: p.id } }))}>Start it again</B>
}
function NotThere({ task, p, mine, fixes, retry, own }: { task: Task; p: Page; up: boolean; mine?: Prog; fixes: () => void; retry: () => void; own: () => void; again: () => void }) {
  const pic = p.error === 'nobody' || p.error === 'crashed' ? p.picture : null, stopped = p.error === 'nobody' && !p.file, name = p.file ?? hostOf(p.url)
  return <>{pic && <img className="web-i old" src={pic.src} alt="The page as it was" draggable={false} />}
    <div className="web-n" role="status"><div><h3>{stopped ? `${shownText(name)} isn’t running` : p.error === 'crashed' ? 'This page stopped' : `${shownText(name)} doesn’t open`}</h3>
      <p>{mine?.state === 'stopped' && mine.why ? <code>{shownText(mine.why)}</code> : WHY[p.error!] ?? WHY.other}{pic && pic.at > 0 && <> This is how it looked at {clock(new Date(pic.at).toISOString())}.</>}</p>
      <div className="acts">{stopped && mine?.command && mine.state !== 'running' ? <Start task={task.id} p={mine} /> : <B h={32} icon="refresh-cw" onClick={retry}>Try again</B>}
        {stopped && mine?.state !== 'starting' && <B k="gho" h={32} onClick={fixes}>{mine?.why ? `Let ${agentName(task.agent)} fix it` : `Ask ${agentName(task.agent)} to start it`}</B>}
        {!stopped && <B k="gho" h={32} icon="external-link" onClick={own}>Open in your own browser</B>}</div></div></div></>
}
function Begin({ task, html, programs, go, fixes, needs }: { task: Task; html: string[]; programs: Prog[]; go: (at: At) => void; fixes: () => void; needs: boolean }) {
  const off = programs.filter((x) => x.state !== 'running' && x.command), why = off[0]?.why
  return <div className="web-n"><div><Icon n="globe" z={22} /><h3>{programs.length || needs ? 'The website isn’t running' : 'See the pages of this project'}</h3>
    {why && <p><code>{shownText(why)}</code></p>}
    {needs && !off.length && <p>It starts with a command, and {agentName(task.agent)} can do that.</p>}
    {!needs && !programs.length && !html.length && <p>Type an address above, such as localhost:5173, or the name of an html file.</p>}
    <div className="web-l">{programs.filter((x) => x.state === 'running').map((x) => <B key={x.id} h={32} icon="globe" onClick={() => go({ url: x.address! })}>{shownText(x.name)}</B>)}
      {!needs && html.slice(0, 6).map((f) => <B key={f} h={32} icon="file-code" title={f} onClick={() => go({ path: f })}>{shownText(f)}</B>)}</div>
    <div className="acts">{off[0] && <Start task={task.id} p={off[0]} />}{why && off[0].state !== 'starting' && <B k="gho" h={32} onClick={fixes}>Let {agentName(task.agent)} fix it</B>}{(needs || programs.length > 0) && !off.length && <B h={32} icon="play" onClick={fixes}>Ask {agentName(task.agent)} to start it</B>}{!needs && !programs.length && !html.length && <B h={32} icon="play" onClick={fixes}>Ask {agentName(task.agent)} to start the website</B>}</div></div></div>
}
export { setLast }

function PageFind({ p }: { p: Page }) {
  const input = useRef<HTMLInputElement>(null), [text, write] = useState(''), focus = useRef(false)
  const close = () => { focus.current = true; p.set({ find: 0 }) }
  useLayer(close, true)
  useLayoutEffect(() => { input.current?.focus(); input.current?.select() }, [p.find])
  useLayoutEffect(() => {
    void ask(p.task, { do: 'find', focus: 'remember' })
    return () => {
      p.find = 0
      p.match = null
      if (p.alive) void ask(p.task, { do: 'find', focus: focus.current ? 'restore' : undefined })
    }
  }, [p])
  const start = (s: string) => {
    write(s)
    p.set({ match: null })
    void ask(p.task, { do: 'find', text: s })
  }
  const step = (back: boolean) => { if (text) void ask(p.task, { do: 'find', text, back }) }
  const says = !text ? '' : !p.match ? 'Looking' : p.match.of ? `${p.match.at} of ${p.match.of.toLocaleString('en')}` : 'Nothing found'
  return <div className="finder" role="search"><Icon n="search" z={15} />
    <input ref={input} type="text" aria-label="Find in the page" placeholder="Find" value={text} spellCheck={false} autoComplete="off"
      onChange={e => start(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') close()
        else if (e.key === 'Enter' || e.key === 'F3') step(e.shiftKey)
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') step(e.key === 'ArrowUp')
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') e.currentTarget.select()
        else return
        e.preventDefault(); e.stopPropagation()
      }} />
    <small role="status">{says}</small>
    <B k="gho" h={26} icon="arrow-up" lab="Previous, Shift Enter" off={!p.match?.of} onClick={() => step(true)} />
    <B k="gho" h={26} icon="arrow-down" lab="Next, Enter" off={!p.match?.of} onClick={() => step(false)} />
    <B k="gho" h={26} icon="x" lab="Close, Esc" onClick={close} />
  </div>
}
