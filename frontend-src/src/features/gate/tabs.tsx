// Remote Gate's own tabs: Connect (everyone: the machines shared with you), Servers and Access (administrators), and the
// server settings in Configuration. They reuse the platform's Infrastructure Center and Remote Access screens, and like
// Monitoring and Configuration they start with their own bar (no title card), so the bars line up across tabs.
import { lazy, Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Skeleton } from '@/components/ui/kit'
import { infra, type ServerRow } from '@/features/infra/api'
import { ServerDialog } from '@/features/infra/ServerDialog'

const RemoteTab = lazy(() => import('@/features/remote/RemoteTab').then((m) => ({ default: m.RemoteTab })))
const InfraCenter = lazy(() => import('@/features/infra/InfraCenter').then((m) => ({ default: m.InfraCenter })))
const AccessView = lazy(() => import('@/features/infra/AccessView').then((m) => ({ default: m.AccessView })))
const SettingsView = lazy(() => import('@/features/infra/InfraCenter').then((m) => ({ default: m.SettingsView })))

const wait = <Skeleton rows={3} />

export function ConnectTab() {
  return (
    <Suspense fallback={wait}><RemoteTab embedded /></Suspense>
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
