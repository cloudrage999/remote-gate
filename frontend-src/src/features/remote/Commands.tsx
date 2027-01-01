// Sessions › Commands: the command lines people typed in remote terminals, newest first, for administrators.
// Each person also has their own (Ctrl+Shift+R in a terminal). Lines typed at a password prompt are never kept (infra/commands.py).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Search, SquareTerminal } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import { downloadCsv } from '@/lib/exportKit'
import { infra } from '@/features/infra/api'
import { ErrorBox, Panel, Skeleton } from '@/components/ui/kit'

interface Row { id: number; session_id: string; user_id: number | null; username: string; server_id: number | null; server_name: string; command: string; edited: boolean; at: number }

export function CommandsView() {
  const [q, setQ] = useState('')
  const [server, setServer] = useState('')
  const [who, setWho] = useState('')
  const servers = useQuery({ queryKey: ['infra', 'servers'], queryFn: infra.servers, staleTime: 30000 })
  const r = useQuery({ queryKey: ['remote', 'admin-history', q, server], queryFn: () => apiFetch<{ commands: Row[] }>(`/api/remote/admin/commands?limit=1000${q ? `&q=${encodeURIComponent(q)}` : ''}${server ? `&server_id=${server}` : ''}`), refetchInterval: 15000 })
  const rows = useMemo(() => (r.data?.commands ?? []).filter((x) => !who || x.username === who), [r.data, who])
  const people = useMemo(() => [...new Set((r.data?.commands ?? []).map((x) => x.username))].sort(), [r.data])
  if (r.error) return <ErrorBox error={r.error} retry={() => void r.refetch()} />
  return (
    <Panel title="Commands" icon={SquareTerminal} tone="from-slate-600 to-slate-800"
      info="What people typed at the shell prompt in remote terminals, up to Enter. A line changed with the shell's history or completion (arrow keys, Tab) is kept as typed and marked edited. Anything typed at a password prompt is never kept."
      actions={<div className="flex flex-wrap items-center gap-2">
        <div className="relative"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-gray-400" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a command" aria-label="Find a command" className="h-9 w-48 ps-8" /></div>
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" className="h-9 rounded-xl border border-border bg-surface px-2 text-sm"><option value="">Everybody</option>{people.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        <select value={server} onChange={(e) => setServer(e.target.value)} aria-label="Server" className="h-9 rounded-xl border border-border bg-surface px-2 text-sm"><option value="">Every server</option>{(servers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv([['Time', 'Person', 'Server', 'Command', 'Edited', 'Session'], ...rows.map((x) => [new Date(x.at * 1000), x.username, x.server_name, x.command, x.edited ? 'yes' : '', x.session_id])], 'remote-commands')}><Download className="h-3.5 w-3.5" />CSV</Button>
      </div>}>
      {!r.data ? <Skeleton rows={4} /> : rows.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">No command yet. The lines people type in remote terminals appear here.</p> : (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-border">
          <table className="w-full text-sm" data-remote-commands>
            <thead className="sticky top-0 bg-muted/90 text-[11px] font-bold uppercase tracking-wider text-gray-500"><tr>{['When', 'Person', 'Server', 'Command'].map((h) => <th key={h} className="px-3 py-2 text-start">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{rows.map((x) => (
              <tr key={x.id} className="hover:bg-muted/30">
                <td className="whitespace-nowrap px-3 py-1.5 text-xs text-gray-500">{new Date(x.at * 1000).toLocaleString()}</td>
                <td className="px-3 py-1.5 font-semibold">{x.username}</td>
                <td className="px-3 py-1.5 text-gray-700">{x.server_name}</td>
                <td className="px-3 py-1.5 font-mono text-xs">{x.command}{x.edited && <span className="ms-2 rounded bg-amber-100 px-1 font-sans text-[10px] font-bold text-amber-800" title="changed with the shell's history or completion: kept as typed">edited</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
