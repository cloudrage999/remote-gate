// Remote Access > Administration > Audit: everything that happened in Remote Access, newest first. Sessions opened, closed,
// ended or refused; file actions during sessions; recordings watched; and every administrator change to servers, grants,
// networks and settings. Filtered by kind and text, exported as CSV (the export itself is audited).
import { useEffect, useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Ban, Download, FileText, KeyRound, LogIn, Search, ShieldCheck, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorBox, Kpi, Seg, Skeleton } from '@/components/ui/kit'
import { apiDownload, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { when } from './Sessions'

export interface AuditEvent { id: number; user_id: number | null; username: string; event: string; severity: string; detail: string; ip: string; at: number }
type Kind = 'all' | 'sessions' | 'files' | 'policy' | 'denied'

const CAT: Record<'session' | 'file' | 'policy' | 'refused', { icon: LucideIcon; cls: string }> = {
  session: { icon: LogIn, cls: 'bg-indigo-50 text-indigo-800 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200' },
  file: { icon: FileText, cls: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-200' },
  policy: { icon: KeyRound, cls: 'bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-200' },
  refused: { icon: Ban, cls: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-200' },
}
// what each audit entry is, in words
export const EVENT: Record<string, [string, keyof typeof CAT]> = {
  remote_session_open: ['Session opened', 'session'], remote_session_close: ['Session closed', 'session'],
  remote_session_ended: ['Session ended (access gone)', 'refused'], remote_session_end_requested: ['Ended by an administrator', 'policy'],
  remote_session_denied: ['Attempt refused', 'refused'], remote_session_failed: ['Connection failed', 'refused'],
  remote_file_download: ['File downloaded', 'file'], remote_file_upload: ['File uploaded', 'file'], remote_file_delete: ['File deleted', 'file'],
  remote_file_rename: ['File renamed', 'file'], remote_file_mkdir: ['Folder created', 'file'], remote_file_transfer: ['Copied between servers', 'file'],
  remote_file_moved: ['Moved between servers', 'file'], remote_recording_viewed: ['Recording watched', 'policy'],
  remote_access_granted: ['Access granted', 'policy'], remote_access_revoked: ['Access removed', 'policy'], remote_access_networks: ['Networks changed', 'policy'],
  remote_history_exported: ['History exported', 'policy'], infra_server_added: ['Server added', 'policy'], infra_server_changed: ['Server changed', 'policy'],
  infra_server_removed: ['Server removed', 'policy'], infra_host_key_approved: ['Host key approved', 'policy'], infra_settings: ['Settings changed', 'policy'],
}
export function EventChip({ e }: { e: string }) {
  const [label, cat] = EVENT[e] ?? [e.replace(/^remote_|^infra_/, '').replace(/_/g, ' '), 'session' as const]
  const C = CAT[cat]
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', C.cls)}><C.icon className="h-3 w-3" aria-hidden />{label}</span>
}

export function AuditView() {
  const [q, setQ] = useState('')
  const [deb, setDeb] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  useEffect(() => { const t = window.setTimeout(() => setDeb(q.trim()), 250); return () => window.clearTimeout(t) }, [q])
  const filt = `&kind=${kind}${deb ? `&q=${encodeURIComponent(deb)}` : ''}`
  const aq = useInfiniteQuery({
    queryKey: ['infra', 'access', 'audit', deb, kind],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => apiFetch<{ events: AuditEvent[] }>(`/api/infra/access/audit?limit=200${filt}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => (last.events.length === 200 ? last.events[last.events.length - 1].at : undefined),
    refetchInterval: 20000,
  })
  const rows = useMemo(() => aq.data?.pages.flatMap((p) => p.events) ?? [], [aq.data])
  const count = useMemo(() => {
    const c = { session: 0, file: 0, policy: 0, refused: 0 }
    for (const r of rows) c[(EVENT[r.event]?.[1] ?? 'session')]++
    return c
  }, [rows])
  const exportCsv = async () => {
    try { await apiDownload(`/api/infra/access/audit?format=csv&limit=10000${filt}`, 'remote-access-audit.csv'); toast.success('Audit exported') } catch (e) { toast.error((e as Error).message) }
  }
  if (aq.error) return <ErrorBox error={aq.error} retry={() => void aq.refetch()} />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Session events" icon={LogIn} value={aq.data ? count.session : '…'} sub="in the list below" accent="#6366f1" />
        <Kpi label="File actions" icon={FileText} value={aq.data ? count.file : '…'} accent="#f59e0b" />
        <Kpi label="Policy changes" icon={ShieldCheck} value={aq.data ? count.policy : '…'} sub="servers, grants, networks, settings" accent="#a855f7" />
        <Kpi label="Refused or failed" icon={Ban} value={aq.data ? count.refused : '…'} tone={count.refused ? 'text-rose-700' : 'text-gray-900'} accent="#f43f5e" />
      </div>
      <div className="card-neo overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="relative w-72 max-w-full"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-gray-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Person, server, file or detail" aria-label="Search the audit" className="h-9 ps-8" /></div>
          <Seg label="Show" value={kind} onChange={setKind} options={[{ id: 'all', label: 'Everything' }, { id: 'sessions', label: 'Sessions' }, { id: 'files', label: 'File actions' }, { id: 'policy', label: 'Policy changes' }, { id: 'denied', label: 'Refused & failed' }]} />
          <span className="ms-auto text-xs text-gray-500">{rows.length} entr{rows.length === 1 ? 'y' : 'ies'}</span>
          <Button size="sm" variant="outline" onClick={() => void exportCsv()} disabled={!rows.length}><Download className="h-3.5 w-3.5" />Export CSV</Button>
        </div>
        {!aq.data ? <Skeleton rows={5} className="p-4" /> : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-gray-500">{deb || kind !== 'all' ? 'Nothing matches.' : 'Nothing yet. Every session, file action and change will be listed here.'}</p>
        ) : (
          <div className="max-h-[62vh] overflow-auto">
            <table className="w-full text-sm" data-remote-audit>
              <thead className="sticky top-0 z-10 bg-muted text-start text-[11px] font-bold uppercase tracking-wider text-gray-500">
                <tr>{['When', 'Person', 'What', 'Detail'].map((h) => <th key={h} className="px-3 py-2 text-start">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">{when(r.at)}</td>
                    <td className="px-3 py-2 font-semibold text-gray-900">{r.username || '—'}</td>
                    <td className="px-3 py-2"><EventChip e={r.event} /></td>
                    <td className="px-3 py-2 text-xs text-gray-700"><span className="break-all">{r.detail}</span>{r.ip && <span className="ms-2 font-mono text-[11px] text-gray-400">{r.ip}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {aq.hasNextPage && <div className="border-t border-border p-3 text-center"><Button size="sm" variant="outline" disabled={aq.isFetchingNextPage} onClick={() => void aq.fetchNextPage()}>Older entries</Button></div>}
      </div>
    </div>
  )
}
