// Sessions (administrators): every remote session and refused attempt with its recording, who is connected now, the audit of
// everything done in remote access, and the command lines typed in remote terminals. The views themselves live in
// features/remote (the same ones the platform's Remote Access uses).
import { lazyLoad } from '@/lib/lazyLoad'
import { Suspense } from 'react'
import { History, ShieldCheck, SquareTerminal } from 'lucide-react'
import { SubTabs, useSub } from '@/components/ui/SubTabs'
import { Skeleton } from '@/components/ui/kit'

const SessionsView = lazyLoad(() => import('@/features/remote/Sessions').then((m) => ({ default: m.SessionsView })))
const AuditView = lazyLoad(() => import('@/features/remote/Audit').then((m) => ({ default: m.AuditView })))
const CommandsView = lazyLoad(() => import('@/features/remote/Commands').then((m) => ({ default: m.CommandsView })))

type View = 'sessions' | 'audit' | 'commands'

export function SessionsTab() {
  const [view, setView] = useSub<View>('gate-sessions', ['sessions', 'audit', 'commands'], 'sessions')
  return (
    <SubTabs id="gate-sessions" label="Session views" value={view} onChange={setView}
      tabs={[
        { id: 'sessions', label: 'Sessions', icon: History },
        { id: 'audit', label: 'Audit', icon: ShieldCheck },
        { id: 'commands', label: 'Commands', icon: SquareTerminal },
      ]}>
      <Suspense fallback={<Skeleton rows={4} />}>
        {view === 'sessions' ? <SessionsView /> : view === 'audit' ? <AuditView /> : <CommandsView />}
      </Suspense>
    </SubTabs>
  )
}
