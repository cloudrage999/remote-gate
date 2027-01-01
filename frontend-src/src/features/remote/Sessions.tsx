// Remote Access > Administration > Sessions: who is connected right now, every session and refused attempt so far, and the
// recordings, played back here. Terminal recordings are asciicast v2 (what the terminal showed, never the keystrokes); desktop
// recordings are the Guacamole stream guacd wrote, replayed by the same client that draws live desktops.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Activity, Ban, CircleDot, Clock3, Download, FastForward, FolderOpen, History, Monitor, Pause, Play, Search, SkipBack, TerminalSquare, TriangleAlert, Users, Video } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SubTabs, TabBadge, useSub } from '@/components/ui/SubTabs'
import { ErrorBox, Kpi, Seg, Skeleton } from '@/components/ui/kit'
import { apiDownload, apiFetch, apiText } from '@/lib/api'
import { cn } from '@/lib/utils'
import { LiveSessions } from '@/features/infra/AccessView'
import { BG, FG, FONT, Row } from '@/features/infra/Terminal'
import { Screen } from '@/features/infra/vt'
import { encode, GuacClient, Parser } from './guac'

export type Outcome = 'ok' | 'ended' | 'failed' | 'denied'
export interface Sess {
  id: string; user_id: number | null; username: string; server_id: number | null; server: string; host: string; protocol: 'ssh' | 'rdp' | 'vnc' | 'files'
  client_ip: string; started: number; ended: number | null; end_reason: string; outcome: Outcome; bytes_out: number; bytes_in: number
  recording?: '' | 'terminal' | 'desktop' | 'deleted' | 'missing'
}
export interface Week { n: number; people: number; secs: number; recorded: number; denied: number; failed: number; servers: number }
interface Hist { sessions: Sess[]; week: Week }

export const KIND: Record<string, { label: string; tone: string; icon: typeof Monitor }> = {
  ssh: { label: 'Terminal', tone: 'bg-slate-700 text-white', icon: TerminalSquare },
  rdp: { label: 'Desktop', tone: 'bg-sky-600 text-white', icon: Monitor },
  vnc: { label: 'VNC', tone: 'bg-violet-600 text-white', icon: Monitor },
  files: { label: 'Files', tone: 'bg-amber-500 text-white', icon: FolderOpen },
}
export const OUTCOME: Record<Outcome, { label: string; cls: string }> = {
  ok: { label: 'Connected', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200' },
  ended: { label: 'Ended', cls: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-200' },
  failed: { label: 'Failed', cls: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-200' },
  denied: { label: 'Refused', cls: 'bg-gray-100 text-gray-700 ring-gray-300 dark:bg-white/10 dark:text-gray-200' },
}
export const dur = (s: number) => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
const clock = (s: number) => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}` }
export const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`
export const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function OutcomeBadge({ o }: { o: Outcome }) {
  const O = OUTCOME[o] ?? OUTCOME.ok
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', O.cls)}>{O.label}</span>
}
export function KindBadge({ p }: { p: string }) {
  const K = KIND[p] ?? KIND.ssh
  return <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold', K.tone)}><K.icon className="h-3 w-3" aria-hidden />{K.label}</span>
}

type View = 'history' | 'live'

export function SessionsView() {
  const [view, setView] = useSub<View>('rem-sessions', ['history', 'live'], 'history')
  const live = useQuery({ queryKey: ['infra', 'access', 'sessions'], queryFn: () => apiFetch<{ sessions: unknown[] }>('/api/infra/access/sessions'), refetchInterval: 10000 })
  const settings = useQuery({ queryKey: ['infra', 'settings'], queryFn: () => apiFetch<{ record_sessions: boolean; keep_recordings_days: number }>('/api/infra/settings'), staleTime: 15000 })
  const rec = settings.data?.record_sessions
  return (
    <div className="space-y-4">
    <SubTabs id="rem-sessions" label="Session views" value={view} onChange={setView}
      right={settings.data && (
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('app:navigate', { detail: 'configuration' }))}
          title="Change in Configuration › Servers"
          className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold', rec ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-border bg-surface text-gray-500')}>
          <CircleDot className={cn('h-3.5 w-3.5', rec && 'animate-pulse motion-reduce:animate-none')} />
          {rec ? `Recording on · kept ${settings.data.keep_recordings_days} days` : 'Recording off'}
        </button>)}
      tabs={[
        { id: 'history', label: 'History', icon: History },
        { id: 'live', label: 'Live now', icon: Activity, badge: <TabBadge n={live.data?.sessions.length ?? 0} tone="info" /> },
      ]} />
      {view === 'live' ? <LiveSessions /> : <HistoryView />}
    </div>
  )
}

function HistoryView() {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | 'ssh' | 'rdp' | 'vnc' | 'files'>('all')
  const [oc, setOc] = useState<'all' | Outcome>('all')
  const [play, setPlay] = useState<Sess | null>(null)
  const [deb, setDeb] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setDeb(q.trim()), 250); return () => window.clearTimeout(t) }, [q])
  const filt = `${deb ? `&q=${encodeURIComponent(deb)}` : ''}${kind !== 'all' ? `&protocol=${kind}` : ''}${oc !== 'all' ? `&outcome=${oc}` : ''}`
  const hq = useInfiniteQuery({
    queryKey: ['infra', 'access', 'history', deb, kind, oc],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => apiFetch<Hist>(`/api/infra/access/history?limit=100${filt}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.sessions.length === 100 ? last.sessions[last.sessions.length - 1].started : undefined),
    refetchInterval: 15000,
  })
  const rows = useMemo(() => hq.data?.pages.flatMap((p) => p.sessions) ?? [], [hq.data])
  const wk = hq.data?.pages[0]?.week
  const exportCsv = async () => {
    try { await apiDownload(`/api/infra/access/history?format=csv&limit=5000${filt}`, 'remote-sessions.csv'); toast.success('Session history exported') } catch (e) { toast.error((e as Error).message) }
  }
  if (hq.error) return <ErrorBox error={hq.error} retry={() => void hq.refetch()} />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Sessions · 7 days" icon={History} value={wk ? wk.n : '…'} accent="#6366f1" />
        <Kpi label="People · 7 days" icon={Users} value={wk ? wk.people : '…'} accent="#0ea5e9" />
        <Kpi label="Time connected · 7 days" icon={Clock3} value={wk ? dur(wk.secs) : '…'} accent="#10b981" />
        <Kpi label="Refused / failed · 7 days" icon={Ban} value={wk ? `${wk.denied} / ${wk.failed}` : '…'} tone={wk && wk.denied + wk.failed ? 'text-rose-700' : 'text-gray-900'} accent="#f43f5e" />
        <Kpi label="Recorded · 7 days" icon={Video} value={wk ? wk.recorded : '…'} accent="#a855f7" />
      </div>
      <div className="card-neo overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="relative w-72 max-w-full"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-gray-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Person, server, address or reason" aria-label="Find sessions" className="h-9 ps-8" /></div>
          <Seg label="Kind" value={kind} onChange={setKind} options={[{ id: 'all', label: 'All' }, { id: 'ssh', label: 'Terminal' }, { id: 'rdp', label: 'Desktop' }, { id: 'vnc', label: 'VNC' }, { id: 'files', label: 'Files' }]} />
          <Seg label="Outcome" value={oc} onChange={setOc} options={[{ id: 'all', label: 'Any outcome' }, { id: 'ok', label: 'Connected' }, { id: 'denied', label: 'Refused' }, { id: 'failed', label: 'Failed' }, { id: 'ended', label: 'Ended' }]} />
          <span className="ms-auto text-xs text-gray-500">{rows.length} row{rows.length === 1 ? '' : 's'}</span>
          <Button size="sm" variant="outline" onClick={() => void exportCsv()} disabled={!rows.length}><Download className="h-3.5 w-3.5" />Export CSV</Button>
        </div>
        {!hq.data ? <Skeleton rows={4} className="p-4" /> : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-gray-500">{deb || kind !== 'all' || oc !== 'all' ? 'No session matches.' : 'No session yet. Every terminal, desktop and files session, and every refused attempt, will be listed here.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-remote-history>
              <thead className="bg-muted/40 text-start text-[11px] font-bold uppercase tracking-wider text-gray-500">
                <tr>{['When', 'Person', 'Server', 'Kind', 'Outcome', 'From', 'Length', 'Data', 'Why it ended / was refused', ''].map((h) => <th key={h} className="px-3 py-2 text-start">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((s) => { const len = (s.ended ?? Date.now() / 1000) - s.started; return (
                  <tr key={s.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">{when(s.started)}</td>
                    <td className="px-3 py-2 font-semibold text-gray-900">{s.username}</td>
                    <td className="px-3 py-2 text-gray-800"><div>{s.server}</div>{s.host && <div className="font-mono text-[11px] text-gray-500">{s.host}</div>}</td>
                    <td className="px-3 py-2"><KindBadge p={s.protocol} /></td>
                    <td className="px-3 py-2"><OutcomeBadge o={s.outcome} /></td>
                    <td className="px-3 py-2 font-mono text-xs text-gray-600">{s.client_ip || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">{s.outcome === 'denied' ? '—' : s.ended ? dur(len) : <span className="inline-flex items-center gap-1 font-bold text-emerald-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />open · {dur(len)}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-gray-500">{s.protocol === 'ssh' && s.ended && s.outcome !== 'denied' ? `↓ ${bytes(s.bytes_out)} · ↑ ${bytes(s.bytes_in)}` : '—'}</td>
                    <td className={cn('max-w-[22rem] px-3 py-2 text-xs', s.outcome === 'denied' || s.outcome === 'failed' || /administrator|removed|expired|turned off|network/i.test(s.end_reason) ? 'font-semibold text-rose-700' : 'text-gray-500')}>
                      {s.outcome === 'failed' && <TriangleAlert className="me-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />}{s.ended ? (s.end_reason === 'closed' ? 'Closed' : s.end_reason) : '—'}</td>
                    <td className="px-3 py-2 text-end">
                      {s.recording === 'terminal' || s.recording === 'desktop'
                        ? <Button size="sm" variant="outline" disabled={!s.ended} title={s.ended ? 'Play the recording' : 'Playable once the session ends'} onClick={() => setPlay(s)}><Play className="h-3.5 w-3.5" />Play</Button>
                        : s.outcome === 'denied' ? null : <span className="text-[11px] text-gray-400">{s.recording === 'deleted' ? 'recording deleted' : s.recording === 'missing' ? 'no file' : 'not recorded'}</span>}
                    </td>
                  </tr>) })}
              </tbody>
            </table>
          </div>
        )}
        {hq.hasNextPage && <div className="border-t border-border p-3 text-center"><Button size="sm" variant="outline" disabled={hq.isFetchingNextPage} onClick={() => void hq.fetchNextPage()}>Older sessions</Button></div>}
      </div>
      <PlayerDialog sess={play} onClose={() => setPlay(null)} />
    </div>
  )
}

// ---- playback ----------------------------------------------------------------------------------------------------------------------
/** A timeline of events at (idle-compressed) times; `apply(i)` performs event i; `reset()` starts over. */
interface Timeline { times: number[]; apply: (i: number) => void; reset: () => void; total: number }
const IDLE_MAX = 2        // seconds: longer pauses are shortened to this when "Skip idle" is on

function compress(raw: number[], skip: boolean) {
  const out: number[] = []; let shift = 0
  raw.forEach((t, i) => { if (skip && i > 0) { const gap = t - raw[i - 1]; if (gap > IDLE_MAX) shift += gap - IDLE_MAX } out.push(t - shift) })
  return out
}

function usePlayback(tl: Timeline | null) {
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState<'1' | '2' | '4' | '8'>('1')
  const st = useRef({ t: 0, next: 0 })
  const seek = (to: number) => {
    if (!tl) return
    to = Math.max(0, Math.min(tl.total, to))
    if (to < st.current.t) { tl.reset(); st.current.next = 0 }
    while (st.current.next < tl.times.length && tl.times[st.current.next] <= to) tl.apply(st.current.next++)
    st.current.t = to; setT(to)
  }
  useEffect(() => { st.current = { t: 0, next: 0 }; setT(0); setPlaying(true); if (tl) { tl.reset(); seek(0) } }, [tl]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tl || !playing) return
    let raf = 0, last = performance.now()
    const step = (now: number) => {
      const to = st.current.t + ((now - last) / 1000) * Number(speed); last = now
      seek(to)
      if (to >= tl.total) { setPlaying(false); return }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [tl, playing, speed]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { if (tl && !playing && st.current.t >= tl.total) seek(0); setPlaying((p) => !p) }
  return { t, playing, toggle, speed, setSpeed, seek }
}

function Controls({ tl, pb, skip, setSkip }: { tl: Timeline | null; pb: ReturnType<typeof usePlayback>; skip: boolean; setSkip: (v: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" onClick={pb.toggle} disabled={!tl} aria-label={pb.playing ? 'Pause' : 'Play'}>{pb.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{pb.playing ? 'Pause' : 'Play'}</Button>
      <Button size="sm" variant="outline" onClick={() => pb.seek(0)} disabled={!tl} aria-label="Back to the start"><SkipBack className="h-4 w-4" /></Button>
      <input type="range" min={0} max={tl?.total ?? 0} step={0.1} value={pb.t} onChange={(e) => pb.seek(Number(e.target.value))} aria-label="Position"
        className="h-2 min-w-[12rem] flex-1 cursor-pointer accent-[var(--primary,#7c3aed)]" />
      <span className="w-24 text-end font-mono text-xs tabular-nums text-gray-600">{clock(pb.t)} / {clock(tl?.total ?? 0)}</span>
      <Seg label="Speed" value={pb.speed} onChange={pb.setSpeed} options={(['1', '2', '4', '8'] as const).map((s) => ({ id: s, label: `${s}×` }))} />
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-gray-600" title={`Pauses longer than ${IDLE_MAX} s are shortened`}>
        <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="h-4 w-4 accent-[var(--primary,#7c3aed)]" /><FastForward className="h-3.5 w-3.5" />Skip idle</label>
    </div>
  )
}

function PlayerDialog({ sess, onClose }: { sess: Sess | null; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    setText(null); setErr('')
    if (!sess) return
    let gone = false
    apiText(`/api/infra/access/sessions/${sess.id}/recording`)
      .then((t) => { if (!gone) setText(t) }).catch((e: Error) => { if (!gone) setErr(e.message || 'The recording could not be loaded') })
    return () => { gone = true }
  }, [sess])
  return (
    <Dialog open={sess != null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-[min(96vw,1500px)]" bodyClassName="flex min-h-0 flex-1 flex-col gap-3 !p-4">
        <DialogHeader>
          <DialogTitle>{sess ? `${sess.username} on ${sess.server}` : ''}</DialogTitle>
          <DialogDescription>{sess ? `${(KIND[sess.protocol] ?? KIND.ssh).label} session of ${when(sess.started)}${sess.ended ? `, ${dur(sess.ended - sess.started)}` : ''}${sess.client_ip ? `, from ${sess.client_ip}` : ''}. Watching it is written to the audit log.` : ''}</DialogDescription>
        </DialogHeader>
        {err ? <ErrorBox error={new Error(err)} title="The recording could not be played" /> : text == null ? <Skeleton rows={5} />
          : sess?.recording === 'terminal' ? <TerminalPlayer cast={text} /> : <DesktopPlayer stream={text} />}
      </DialogContent>
    </Dialog>
  )
}

function TerminalPlayer({ cast }: { cast: string }) {
  const [skip, setSkip] = useState(true)
  const [, redraw] = useState(0)
  const parsed = useMemo(() => {
    const lines = cast.split('\n').filter(Boolean)
    let head = { width: 80, height: 24 }
    try { head = { ...head, ...JSON.parse(lines[0]) } } catch { /* not a cast header: defaults */ }
    const ev: [number, string, string][] = []
    for (const l of lines.slice(1)) { try { const e = JSON.parse(l); if (Array.isArray(e)) ev.push(e as [number, string, string]) } catch { /* torn last line */ } }
    return { head, ev }
  }, [cast])
  const scr = useRef(new Screen(parsed.head.width, parsed.head.height))
  const tl = useMemo<Timeline>(() => {
    const times = compress(parsed.ev.map((e) => e[0]), skip)
    return {
      times, total: (times[times.length - 1] ?? 0) + 0.5,
      reset: () => { scr.current = new Screen(parsed.head.width, parsed.head.height) },
      apply: (i) => {
        const [, type, data] = parsed.ev[i]
        if (type === 'o') scr.current.write(data)
        else if (type === 'r') { const [c, r] = data.split('x').map(Number); if (c && r) scr.current.resize(c, r) }
        redraw((n) => n + 1)
      },
    }
  }, [parsed, skip])
  const pb = usePlayback(tl)
  const s = scr.current, lh = 18
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-700 p-2.5 shadow-inner" style={{ background: BG, color: FG, fontFamily: FONT, fontSize: 13, fontVariantLigatures: 'none' }}>
        <div className="relative w-max">
          {s.lines.map((cells, y) => <Row key={y} cells={cells} lh={lh} />)}
          {s.cursor && <span aria-hidden className="absolute bg-sky-300/70" style={{ left: `${s.x}ch`, top: s.y * lh, width: '1ch', height: lh }} />}
        </div>
      </div>
      <Controls tl={tl} pb={pb} skip={skip} setSkip={setSkip} />
    </div>
  )
}

function DesktopPlayer({ stream }: { stream: string }) {
  const host = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [skip, setSkip] = useState(true)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [scale, setScale] = useState(1)
  const ins = useMemo(() => {             // every instruction, and the time of the frame it belongs to (guacd's sync timestamps)
    const out: { op: string; args: string[] }[] = [], at: number[] = []
    let t0: number | null = null, cur = 0
    const pending: number[] = []
    try {
      new Parser().feed(stream, (op, args) => {
        out.push({ op, args }); pending.push(out.length - 1)
        if (op === 'sync') { const ms = Number(args[0]); if (t0 == null) t0 = ms; cur = (ms - t0) / 1000; for (const i of pending) at[i] = cur; pending.length = 0 }
      })
    } catch { /* a recording cut off mid-instruction: play what is complete */ }
    for (const i of pending) at[i] = cur
    return { out, at }
  }, [stream])
  const client = useRef<GuacClient | null>(null)
  const tl = useMemo<Timeline>(() => {
    const times = compress(ins.at, skip)
    const fresh = () => {
      client.current?.close()
      const fake = { readyState: 1, send: () => {}, close: () => {}, onmessage: null as ((m: { data: string }) => void) | null, onclose: null, onopen: null }
      const c = new GuacClient(fake as unknown as WebSocket, { onSize: (w, h) => setSize({ w, h }) }, () => {})
      client.current = c
      if (host.current) { host.current.innerHTML = ''; host.current.appendChild(c.display.root) }
      return fake
    }
    let fake = fresh()
    return {
      times, total: (times[times.length - 1] ?? 0) + 0.5,
      reset: () => { fake = fresh() },
      apply: (i) => { const x = ins.out[i]; fake.onmessage?.({ data: encode(x.op, ...x.args) }) },
    }
  }, [ins, skip])
  useEffect(() => () => client.current?.close(), [])
  useEffect(() => {
    const fit = () => { const b = box.current; if (b && size.w) setScale(Math.min(1, (b.clientWidth - 8) / size.w, (b.clientHeight - 8) / size.h)) }
    fit(); const ro = new ResizeObserver(fit); if (box.current) ro.observe(box.current); return () => ro.disconnect()
  }, [size])
  const pb = usePlayback(tl)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div ref={box} className="relative min-h-[50vh] flex-1 overflow-hidden rounded-xl border border-border bg-slate-900">
        <div className="absolute left-1/2 top-1/2" style={{ width: size.w * scale, height: size.h * scale, transform: 'translate(-50%, -50%)' }}>
          <div ref={host} className="origin-top-left" style={{ transform: `scale(${scale})` }} />
        </div>
        {size.w > 0 && <span className="absolute bottom-2 end-2 rounded-md bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-white/80">{size.w}×{size.h}{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ''}</span>}
      </div>
      <Controls tl={tl} pb={pb} skip={skip} setSkip={setSkip} />
    </div>
  )
}
