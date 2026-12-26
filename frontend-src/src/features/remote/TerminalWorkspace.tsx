// Several terminals in one session tab, side by side or stacked, like a tiling terminal (Tilix, Terminator):
// split a pane to the right or down (nested as deep as you like, up to MAX_PANES), drag a divider to resize, zoom one pane
// to the whole area and back (the others stay connected), close a pane, move between panes with the keyboard, and
// optionally type into several terminals at once. Every pane is an ordinary terminal session: its own ticket, its own
// access check, its own audit events. Nothing here gives more access than opening the terminals one by one.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Columns2, FolderOpen, Keyboard, Maximize, Minimize, Radio, Rows2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TerminalView } from '@/features/infra/Terminal'
import { Files } from './Files'

export const MAX_PANES = 8
const GAP = 4                                                     // px between two panes (each side)

export interface TermServer { id: number; name: string; files: boolean; needs_host_key: boolean }
type Pane = { t: 'pane'; id: string; sid: number }
type Split = { t: 'split'; id: string; dir: 'row' | 'col'; ratio: number; a: Node; b: Node }
type Node = Pane | Split

let seq = 0
const nid = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`

function panes(n: Node): Pane[] { return n.t === 'pane' ? [n] : [...panes(n.a), ...panes(n.b)] }
function replace(n: Node, id: string, f: (p: Pane) => Node): Node {
  if (n.t === 'pane') return n.id === id ? f(n) : n
  return { ...n, a: replace(n.a, id, f), b: replace(n.b, id, f) }
}
/** The tree without pane `id`: its sibling takes the place of their split. */
function remove(n: Node, id: string): Node | null {
  if (n.t === 'pane') return n.id === id ? null : n
  if (n.a.t === 'pane' && n.a.id === id) return n.b
  if (n.b.t === 'pane' && n.b.id === id) return n.a
  return { ...n, a: remove(n.a, id) ?? n.a, b: remove(n.b, id) ?? n.b }
}
function setRatio(n: Node, id: string, r: number): Node {
  if (n.t === 'pane') return n
  if (n.id === id) return { ...n, ratio: r }
  return { ...n, a: setRatio(n.a, id, r), b: setRatio(n.b, id, r) }
}

type Rect = { x: number; y: number; w: number; h: number }          // fractions of the workspace
/** Where every pane and every divider goes. Panes are rendered as siblings with stable keys and placed by these rectangles,
 *  so splitting or closing a pane never remounts (reconnects) the terminals that stay. */
function layout(n: Node, r: Rect, out: { panes: { p: Pane; r: Rect }[]; bars: { s: Split; r: Rect }[] }) {
  if (n.t === 'pane') { out.panes.push({ p: n, r }); return out }
  out.bars.push({ s: n, r })
  if (n.dir === 'row') { layout(n.a, { ...r, w: r.w * n.ratio }, out); layout(n.b, { ...r, x: r.x + r.w * n.ratio, w: r.w * (1 - n.ratio) }, out) }
  else { layout(n.a, { ...r, h: r.h * n.ratio }, out); layout(n.b, { ...r, y: r.y + r.h * n.ratio, h: r.h * (1 - n.ratio) }, out) }
  return out
}

/** The pane in direction `d` from pane `from`, by the screen positions of the panes (as Tilix and Terminator do). */
function neighbour(root: HTMLElement | null, from: string, d: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): string | null {
  if (!root) return null
  const els = [...root.querySelectorAll<HTMLElement>('[data-pane]')].filter((e) => e.offsetParent)
  const me = els.find((e) => e.dataset.pane === from)?.getBoundingClientRect()
  if (!me) return null
  const cx = me.left + me.width / 2, cy = me.top + me.height / 2
  let best: string | null = null, bestD = Infinity
  for (const e of els) {
    if (e.dataset.pane === from) continue
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    const ok = d === 'ArrowLeft' ? r.right <= me.left + 2 : d === 'ArrowRight' ? r.left >= me.right - 2 : d === 'ArrowUp' ? r.bottom <= me.top + 2 : r.top >= me.bottom - 2
    if (!ok) continue
    const dist = Math.hypot(x - cx, y - cy)
    if (dist < bestD) { bestD = dist; best = e.dataset.pane! }
  }
  return best
}

export function TerminalWorkspace({ first, servers, maxMb, onPanesChange }: {
  first: TermServer; servers: TermServer[]; maxMb: number; onPanesChange?: (names: string[]) => void
}) {
  const [root, setRoot] = useState<Node>(() => ({ t: 'pane', id: nid(), sid: first.id }))
  const [active, setActive] = useState<string>(() => (root as Pane).id)
  const [zoom, setZoom] = useState<string | null>(null)
  const [sync, setSync] = useState(false)
  const [left, setLeft] = useState<Set<string>>(new Set())        // panes taken out of synchronised input
  const [files, setFiles] = useState<{ sid: number; incoming: { id: number; files: File[] } | null } | null>(null)
  const senders = useRef(new Map<string, (s: string) => void>())
  const [connected, setConnected] = useState<Set<string>>(new Set())
  const box = useRef<HTMLDivElement>(null)
  const list = useMemo(() => panes(root), [root])
  const ssh = servers.filter((s) => !s.needs_host_key)
  const byId = (sid: number) => servers.find((s) => s.id === sid) ?? first
  const focus = (id: string) => { setActive(id); window.setTimeout(() => box.current?.querySelector<HTMLElement>(`[data-pane="${id}"] [aria-label="Terminal"]`)?.focus(), 0) }

  useEffect(() => { onPanesChange?.(list.map((p) => byId(p.sid).name)) }, [list])   // eslint-disable-line react-hooks/exhaustive-deps

  const split = useCallback((id: string, dir: 'row' | 'col') => {
    if (panes(root).length >= MAX_PANES) return
    const fresh = nid()
    setRoot((r) => replace(r, id, (p) => ({ t: 'split', id: nid(), dir, ratio: 0.5, a: p, b: { t: 'pane', id: fresh, sid: p.sid } })))
    setZoom(null); focus(fresh)
  }, [root])                                                                         // eslint-disable-line react-hooks/exhaustive-deps
  const close = useCallback((id: string) => {
    const all = panes(root)
    if (all.length <= 1) return
    const i = all.findIndex((p) => p.id === id)
    const next = remove(root, id)!
    setRoot(next); setZoom((z) => (z === id ? null : z))
    senders.current.delete(id)
    if (active === id) focus(panes(next)[Math.max(0, i - 1)].id)
  }, [root, active])                                                                 // eslint-disable-line react-hooks/exhaustive-deps
  const change = (id: string, sid: number) => {          // a new session on that server, in the same place
    const fresh = nid()
    setRoot((r) => replace(r, id, (p) => ({ ...p, id: fresh, sid })))
    senders.current.delete(id); focus(fresh)
  }

  // synchronised input: what is typed in a synced pane goes to every connected, synced pane
  const inSync = (id: string) => sync && !left.has(id)
  const route = (from: string) => (s: string) => {
    if (!inSync(from)) { senders.current.get(from)?.(s); return }
    for (const [id, send] of senders.current) if (inSync(id)) send(s)
  }
  const register = (id: string) => (send: ((s: string) => void) | null) => {
    if (send) senders.current.set(id, send); else senders.current.delete(id)
    setConnected((c) => { const n = new Set(c); if (send) n.add(id); else n.delete(id); return n })
  }
  const syncCount = list.filter((p) => inSync(p.id) && connected.has(p.id)).length

  /** Alt+Shift: R split right, D split down, X close, Z zoom, S type in all panes, arrows move between panes. */
  const shortcut = (id: string) => (e: React.KeyboardEvent) => {
    if (!(e.altKey && e.shiftKey) || e.ctrlKey || e.metaKey) return false
    const k = e.key.length === 1 ? e.key.toUpperCase() : e.key
    if (k === 'R') { split(id, 'row'); return true }
    if (k === 'D') { split(id, 'col'); return true }
    if (k === 'X') { close(id); return true }
    if (k === 'Z') { setZoom((z) => (z ? null : id)); focus(id); return true }
    if (k === 'S') { setSync((v) => !v); return true }
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      const n = neighbour(box.current, id, k); if (n) focus(n); return true
    }
    return false
  }

  const many = list.length > 1
  const placed = layout(root, { x: 0, y: 0, w: 1, h: 1 }, { panes: [], bars: [] })
  const renderPane = (n: Pane, r: Rect): React.ReactNode => {
      const srv = byId(n.sid), on = active === n.id, synced = inSync(n.id)
      const hidden = !!zoom && zoom !== n.id
      const pos = zoom === n.id ? { left: 0, top: 0, width: '100%', height: '100%' }
        : { left: `calc(${r.x * 100}% + ${GAP}px)`, top: `calc(${r.y * 100}% + ${GAP}px)`, width: `calc(${r.w * 100}% - ${2 * GAP}px)`, height: `calc(${r.h * 100}% - ${2 * GAP}px)` }
      return (
        <div key={n.id} data-pane={n.id} onMouseDown={() => setActive(n.id)} style={pos}
          className={cn('absolute flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-surface/70 p-2 transition-colors', hidden && 'hidden',
            on && many ? 'border-primary shadow-[0_0_0_2px_rgba(124,58,237,.25)]' : 'border-border', synced && 'ring-2 ring-rose-400/70')}
          onDragOver={(e) => { if (srv.files && e.dataTransfer.types.includes('Files')) e.preventDefault() }}
          onDrop={(e) => { if (!srv.files || !e.dataTransfer.files.length) return; e.preventDefault(); setFiles({ sid: srv.id, incoming: { id: Date.now(), files: Array.from(e.dataTransfer.files) } }) }}>
          <TerminalView key={n.id} serverId={srv.id} serverName={srv.name} remote autoConnect fill compact={many}
            route={route(n.id)} register={register(n.id)} onShortcut={shortcut(n.id)} onFocusPane={() => setActive(n.id)}
            nameSlot={ssh.length > 1 ? (
                <select aria-label="Server of this pane" value={srv.id} onChange={(e) => change(n.id, Number(e.target.value))} title="Open this pane on another server (a new session)"
                  className="h-7 min-w-0 max-w-[10rem] flex-1 rounded-lg border border-border bg-surface px-1 text-xs font-bold text-gray-800">
                  {ssh.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
            ) : undefined}
            actions={<span className="flex flex-wrap items-center gap-1">
              {sync && <button type="button" onClick={() => setLeft((l) => { const x = new Set(l); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x })} aria-pressed={synced}
                title={synced ? 'This pane receives what is typed in the others. Click to take it out.' : 'Click to have this pane receive what is typed in the others'}
                className={cn('inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-[11px] font-bold', synced ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-border text-gray-500')}>
                <Radio className="h-3 w-3" />{synced ? 'in sync' : 'alone'}</button>}
              <PaneBtn label="Split right (Alt+Shift+R)" onClick={() => split(n.id, 'row')} disabled={list.length >= MAX_PANES}><Columns2 className="h-3.5 w-3.5" /></PaneBtn>
              <PaneBtn label="Split down (Alt+Shift+D)" onClick={() => split(n.id, 'col')} disabled={list.length >= MAX_PANES}><Rows2 className="h-3.5 w-3.5" /></PaneBtn>
              {many && <PaneBtn label={zoom === n.id ? 'Show all panes (Alt+Shift+Z)' : 'Zoom this pane (Alt+Shift+Z)'} onClick={() => { setZoom((z) => (z === n.id ? null : n.id)); focus(n.id) }} pressed={zoom === n.id}>
                {zoom === n.id ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}</PaneBtn>}
              {srv.files && <PaneBtn label="Files of this server" onClick={() => setFiles((f) => (f && f.sid === srv.id ? null : { sid: srv.id, incoming: null }))} pressed={files?.sid === srv.id}><FolderOpen className="h-3.5 w-3.5" /></PaneBtn>}
              {many && <PaneBtn label="Close this pane (Alt+Shift+X)" onClick={() => close(n.id)}><X className="h-3.5 w-3.5" /></PaneBtn>}
            </span>} />
        </div>
      )
  }
  const fileSrv = files ? byId(files.sid) : null
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-terminal-workspace>
      {(many || sync) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-gray-600">{list.length} terminals</span>
          <Button size="sm" variant={sync ? 'default' : 'outline'} onClick={() => setSync((v) => !v)} aria-pressed={sync}
            title="Type into several terminals at once (Alt+Shift+S). Each pane can be taken out." className={cn(sync && 'bg-rose-600 hover:bg-rose-700')}>
            <Keyboard className="h-3.5 w-3.5" />{sync ? 'Typing in all panes: on' : 'Type in all panes'}</Button>
          {sync && <span role="status" className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 font-semibold text-rose-800">
            What you type goes to {syncCount} connected terminal{syncCount === 1 ? '' : 's'} at once. Check each one before pressing Enter.</span>}
          <span className="ms-auto hidden text-gray-400 xl:inline">Alt+Shift+R / D split · Alt+Shift+arrows move · Alt+Shift+Z zoom · Alt+Shift+X close</span>
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-3">
        <div ref={box} className="relative min-h-0 min-w-0 flex-1">
          {[...placed.panes].sort((a, b) => (a.p.id < b.p.id ? -1 : 1)).map(({ p, r }) => renderPane(p, r))}
          {!zoom && placed.bars.map(({ s: sp, r }) => <Divider key={sp.id} dir={sp.dir} area={r} ratio={sp.ratio} box={box} onRatio={(v) => setRoot((x) => setRatio(x, sp.id, v))} />)}
        </div>
        {fileSrv && <div className="w-[min(40%,540px)] min-w-[300px] shrink-0">
          <Files key={fileSrv.id} serverId={fileSrv.id} serverName={fileSrv.name} maxMb={maxMb} incoming={files?.incoming ?? null} compact />
        </div>}
      </div>
    </div>
  )
}

function PaneBtn({ label, onClick, disabled, pressed, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={pressed}
      className={cn('grid h-7 w-7 place-items-center rounded-lg border text-gray-600 transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40',
        pressed ? 'border-primary bg-primary/10 text-primary' : 'border-border')}>{children}</button>
  )
}

/** The bar between the two halves of a split; drag it (or use the arrow keys when it has focus) to share the space
 *  differently. Each side keeps at least 15 %. */
function Divider({ dir, area, ratio, box, onRatio }: { dir: 'row' | 'col'; area: Rect; ratio: number; box: React.RefObject<HTMLDivElement>; onRatio: (r: number) => void }) {
  const clamp = (v: number) => Math.min(0.85, Math.max(0.15, v))
  const down = (e: React.PointerEvent) => {
    const el = box.current
    if (!el) return
    e.preventDefault()
    const b = el.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const v = dir === 'row' ? ((ev.clientX - b.left) / b.width - area.x) / area.w : ((ev.clientY - b.top) / b.height - area.y) / area.h
      onRatio(clamp(v))
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const key = (e: React.KeyboardEvent) => {
    const step = (dir === 'row' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']).indexOf(e.key)
    if (step < 0) return
    e.preventDefault(); onRatio(clamp(ratio + (step ? 0.05 : -0.05)))
  }
  const style = dir === 'row'          // the ends are inset so two bars never overlap where they meet
    ? { left: `calc(${(area.x + area.w * ratio) * 100}% - 5px)`, top: `calc(${area.y * 100}% + 8px)`, width: 10, height: `calc(${area.h * 100}% - 16px)` }
    : { top: `calc(${(area.y + area.h * ratio) * 100}% - 5px)`, left: `calc(${area.x * 100}% + 8px)`, height: 10, width: `calc(${area.w * 100}% - 16px)` }
  return (
    <div role="separator" aria-orientation={dir === 'row' ? 'vertical' : 'horizontal'} aria-label="Resize the panes" aria-valuenow={Math.round(ratio * 100)} tabIndex={0}
      onPointerDown={down} onKeyDown={key} style={style}
      className={cn('group absolute z-10 flex items-center justify-center outline-none', dir === 'row' ? 'cursor-col-resize' : 'cursor-row-resize')}>
      <span className={cn('rounded-full bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary', dir === 'row' ? 'h-10 w-1' : 'h-1 w-10')} />
    </div>
  )
}
