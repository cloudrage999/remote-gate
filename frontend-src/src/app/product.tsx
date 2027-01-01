// The ONE file a product edits to become itself: its name, its mark, and the tabs it adds to the platform's own
// (Home, Team Workspace, Monitoring, Configuration, Admin Panel, Logs). Everything else in the shell reads from here.
import { lazyLoad } from '@/lib/lazyLoad'
import { createElement, Suspense, type ComponentType } from 'react'
import { History, KeyRound, Network, Server, type LucideIcon } from 'lucide-react'

export const PRODUCT = {
  /** Shown in the sidebar, the top bar, the sign-in page and the browser tab. `accent` is the coloured part. */
  name: 'Remote', accent: 'Gate',
  tagline: 'One secure gate to every server and desktop',
  icon: Network as LucideIcon,
}

export interface ProductTab {
  id: string
  label: string
  icon: LucideIcon
  /** Alt+letter shortcut; must not clash with the platform's (h, t, m, c, a, l). */
  letter: string
  adminOnly?: boolean
  /** The tab's module, loaded on first visit (and prefetched while the browser is idle). */
  load: () => Promise<Record<string, ComponentType<any>>>
  /** The component exported by that module. */
  component: string
  /** Pass `active` to the component (for tabs that pause their polling while hidden). */
  wantsActive?: boolean
  /** One line saying what the tab is for, shown where an administrator turns tabs on and off for a person. */
  hint?: string
}

const gate = () => import('@/features/gate/tabs')

/** The product's own tabs, shown after Home in this order. */
export const PRODUCT_TABS: ProductTab[] = [
  { id: 'connect', label: 'Connect', icon: Network, letter: 'r', load: gate, component: 'ConnectTab', hint: 'Terminals, files and desktops shared with them' },
  { id: 'servers', label: 'Servers', icon: Server, letter: 's', adminOnly: true, load: gate, component: 'ServersTab', wantsActive: true },
  { id: 'access', label: 'Access', icon: KeyRound, letter: 'x', adminOnly: true, load: gate, component: 'AccessTab' },
  { id: 'sessions', label: 'Sessions', icon: History, letter: 'e', adminOnly: true, load: () => import('@/features/gate/Sessions'), component: 'SessionsTab' },
]

const GateSettingsLazy = lazyLoad(() => gate().then((m) => ({ default: m.GateSettings })))
const GateSettings = () => createElement(Suspense, { fallback: null }, createElement(GateSettingsLazy))

/** Optional: the product's own block at the top of Home (its "start here": recent work, favourites, quick actions).
 *  Loaded lazily, like a tab. */
export const PRODUCT_HOME: (() => Promise<{ default: ComponentType }>) | null = null

/** Optional: the product's own sections in Configuration (administrators), shown before Settings and Secrets. */
export const PRODUCT_SETTINGS: { id: string; label: string; icon: LucideIcon; Component: ComponentType }[] = [
  { id: 'servers', label: 'Servers', icon: Server, Component: GateSettings },
]

/** Optional: Quick-tour steps for the product's own tabs. `find` matches visible text in the tab; `sel` is a CSS selector. */
export const PRODUCT_TOURS: Record<string, { title: string; text: string; sel?: string; find?: RegExp }[]> = {}
