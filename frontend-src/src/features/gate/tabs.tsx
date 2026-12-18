// Remote Gate's own tabs: Connect (everyone: the machines shared with you), Servers and Access (administrators), and the
// server settings in Configuration. They reuse the platform's Infrastructure Center and Remote Access screens.
import { lazy, Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Network, Server } from 'lucide-react'
import { PageHero } from '@/components/ui/PageHero'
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
    <div className="space-y-4">
      <PageHero compact icon={Network} title="Connect"
        subtitle="The servers and desktops shared with you. One click opens a terminal, a desktop or the files, with no password to type." />
      <Suspense fallback={wait}><RemoteTab embedded /></Suspense>
    </div>
  )
}

export function ServersTab({ active = true }: { active?: boolean }) {
  return (
    <div className="space-y-4">
      <PageHero compact icon={Server} title="Servers"
        subtitle="Every machine Remote Gate reaches: its health, processes, services and logs, and the alerts it raised." />
      <Suspense fallback={wait}><InfraCenter active={active} views={['servers', 'alerts']} /></Suspense>
    </div>
  )
}

export function AccessTab() {
  return (
    <div className="space-y-4">
      <PageHero compact icon={KeyRound} title="Access"
        subtitle="Who may open what, on which machine, and until when. People only ever reach the machines listed here." />
      <Suspense fallback={wait}><AccessView /></Suspense>
    </div>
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
