// Remote Gate's own tabs: Connect (everyone: the machines shared with you), Servers and Access (administrators), and the
// server settings in Configuration. They reuse the platform's Infrastructure Center and Remote Access screens, and like
// Monitoring and Configuration they start with their own bar (no title card), so the bars line up across tabs.
import { lazyLoad } from '@/lib/lazyLoad'
import { Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, MonitorSmartphone } from 'lucide-react'
import { Skeleton } from '@/components/ui/kit'
import { SubTabs, useSub } from '@/components/ui/SubTabs'
import { infra, type ServerRow } from '@/features/infra/api'
import { ServerDialog } from '@/features/infra/ServerDialog'

const RemoteTab = lazyLoad(() => import('@/features/remote/RemoteTab').then((m) => ({ default: m.RemoteTab })))
const InfraCenter = lazyLoad(() => import('@/features/infra/InfraCenter').then((m) => ({ default: m.InfraCenter })))
const AccessView = lazyLoad(() => import('@/features/infra/AccessView').then((m) => ({ default: m.AccessView })))
const SettingsView = lazyLoad(() => import('@/features/infra/InfraCenter').then((m) => ({ default: m.SettingsView })))

const wait = <Skeleton rows={3} />

const MyActivity = lazyLoad(() => import('@/features/remote/MyActivity').then((m) => ({ default: m.MyActivity })))

/** Connect: the machines shared with you, and your own sessions, refused attempts and actions (My activity). */
export function ConnectTab() {
  const [view, setView] = useSub<'connect' | 'activity'>('gate-connect', ['connect', 'activity'], 'connect')
  return (
    <SubTabs id="gate-connect" label="Connect views" value={view} onChange={setView}
      tabs={[{ id: 'connect', label: 'Connect', icon: MonitorSmartphone }, { id: 'activity', label: 'My activity', icon: History }]}>
      {/* the connect view stays mounted: open terminals and desktops keep running while My activity is shown */}
      <div hidden={view !== 'connect'}><Suspense fallback={wait}><RemoteTab embedded /></Suspense></div>
      {view === 'activity' && <Suspense fallback={wait}><MyActivity /></Suspense>}
    </SubTabs>
  )
}

export function ServersTab({ active = true }: { active?: boolean }) {
  return (
    <Suspense fallback={wait}><InfraCenter active={active} views={['servers', 'alerts']} /></Suspense>
  )
}

export function AccessTab() {
  return (
    <Suspense fallback={wait}><AccessView /></Suspense>
  )
}

/** Configuration › Servers: collection intervals, retention, session recording and the other Infrastructure settings. */
export function GateSettings() {
  const settings = useQuery({ queryKey: ['infra', 'settings'], queryFn: infra.settings, staleTime: 15000 })
  const servers = useQuery({ queryKey: ['infra', 'servers'], queryFn: infra.servers, staleTime: 10000 })
  const [edit, setEdit] = useState<ServerRow | null>(null)
  const list = servers.data ?? []
  return (
    <Suspense fallback={wait}>
      <SettingsView data={settings.data} servers={list} onEdit={setEdit} />
      <ServerDialog open={edit != null} onOpenChange={(o) => { if (!o) setEdit(null) }} edit={edit} servers={list} hasLocal={list.some((s) => s.transport === 'local')} />
    </Suspense>
  )
}
