// Remote Access > My activity (everyone): your own sessions and attempts, how they ended or why they were refused, and what you
// did during them (files downloaded, uploaded, moved). The same records administrators see, limited to you.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Ban, Clock3, Download, History, Server } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorBox, Kpi, Panel, Seg, Skeleton } from '@/components/ui/kit'
import { apiDownload, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { dur, KindBadge, OutcomeBadge, when, type Outcome, type Sess, type Week } from './Sessions'
import { EventChip, type AuditEvent } from './Audit'

export function MyActivity() {
  const [oc, setOc] = useState<'all' | Outcome>('all')
  const h = useQuery({ queryKey: ['remote', 'history', oc], queryFn: () => apiFetch<{ sessions: Sess[]; week: Week }>(`/api/remote/history?limit=200${oc !== 'all' ? `&outcome=${oc}` : ''}`), refetchInterval: 15000 })
  const a = useQuery({ queryKey: ['remote', 'activity'], queryFn: () => apiFetch<{ events: AuditEvent[] }>('/api/remote/activity?limit=100'), refetchInterval: 20000 })
  const actions = useMemo(() => (a.data?.events ?? []).filter((e) => e.event.startsWith('remote_file_')), [a.data])
  const wk = h.data?.week
  const exportCsv = async () => {
    try { await apiDownload('/api/remote/history?format=csv&limit=2000', 'my-remote-sessions.csv'); toast.success('Your session history was exported') } catch (e) { toast.error((e as Error).message) }
  }
  if (h.error) return <ErrorBox error={h.error} retry={() => void h.refetch()} />
  const rows = h.data?.sessions ?? []
  return (
    <div className="space-y-4" data-my-activity>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="My sessions · 7 days" icon={History} value={wk ? wk.n : '…'} accent="#6366f1" />
        <Kpi label="Time connected · 7 days" icon={Clock3} value={wk ? dur(wk.secs) : '…'} accent="#10b981" />
        <Kpi label="Servers used · 7 days" icon={Server} value={wk ? wk.servers : '…'} accent="#0ea5e9" />
        <Kpi label="Refused / failed · 7 days" icon={Ban} value={wk ? `${wk.denied} / ${wk.failed}` : '…'} tone={wk && wk.denied + wk.failed ? 'text-rose-700' : 'text-gray-900'} accent="#f43f5e" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="My sessions" icon={History} tone="from-indigo-500 to-violet-500" info="Every session you opened and every attempt that was refused, newest first."
          actions={<div className="flex flex-wrap items-center gap-2">
            <Seg label="Outcome" value={oc} onChange={setOc} options={[{ id: 'all', label: 'All' }, { id: 'ok', label: 'Connected' }, { id: 'denied', label: 'Refused' }, { id: 'failed', label: 'Failed' }, { id: 'ended', label: 'Ended' }]} />
            <Button size="sm" variant="outline" onClick={() => void exportCsv()} disabled={!rows.length}><Download className="h-3.5 w-3.5" />Export CSV</Button></div>}>
          {!h.data ? <Skeleton rows={4} /> : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">{oc === 'all' ? 'No session yet. Open one in Connect.' : 'Nothing matches.'}</p>
          ) : (
            <div className="max-h-[56vh] overflow-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-muted text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <tr>{['When', 'Server', 'Kind', 'Outcome', 'Length', 'Why it ended / was refused'].map((x) => <th key={x} className="px-3 py-2 text-start">{x}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/30">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">{when(s.started)}</td>
                      <td className="px-3 py-2"><div className="font-semibold text-gray-900">{s.server}</div>{s.host && <div className="font-mono text-[11px] text-gray-500">{s.host}</div>}</td>
                      <td className="px-3 py-2"><KindBadge p={s.protocol} /></td>
                      <td className="px-3 py-2"><OutcomeBadge o={s.outcome} /></td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700">{s.outcome === 'denied' ? '—' : s.ended ? dur(s.ended - s.started) : <span className="font-bold text-emerald-700">open</span>}</td>
                      <td className={cn('px-3 py-2 text-xs', s.outcome === 'denied' || s.outcome === 'failed' ? 'font-semibold text-rose-700' : 'text-gray-500')}>{!s.ended ? '—' : s.end_reason === 'closed' ? 'Closed' : s.end_reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="What I did" icon={Download} tone="from-amber-500 to-orange-500" info="Files you downloaded, uploaded, renamed, deleted or copied between servers.">
          {!a.data ? <Skeleton rows={3} /> : actions.length === 0 ? <p className="py-10 text-center text-sm text-gray-500">No file action yet.</p> : (
            <ul className="max-h-[56vh] space-y-2 overflow-auto pe-1">
              {actions.map((e) => (
                <li key={e.id} className="rounded-xl border border-border bg-surface px-3 py-2">
                  <div className="flex items-center gap-2"><EventChip e={e.event} /><span className="ms-auto whitespace-nowrap text-[11px] tabular-nums text-gray-500">{when(e.at)}</span></div>
                  <div className="mt-1 break-all font-mono text-[11px] text-gray-700">{e.detail}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
