'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity, Bell, Bot, Boxes, Building, ChartColumn, ClipboardCheck, Factory, FileText, Gauge, Inbox, LayoutDashboard, LifeBuoy, LogOut, Map as MapIcon, MapPin, Menu, Network, Plug, Settings, ShoppingCart, Siren, Video, Wrench, X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { REVIEWER_ROLES, STAFF_ROLES, useAuth } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { ago, titleCase } from '@/lib/format';
import { useWorkspace } from '@/lib/workspace';
import { Button, Dialog, EmptyState, inputClass } from './ui';

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** Roles that see this entry. Undefined: everybody. */
  roles?: string[];
  /** Menu position from the pack manifest; it also decides the section. */
  order?: number;
}

// Sections of the menu, by the order the packs give their entries.
const SECTIONS: { label: string; below: number }[] = [
  { label: 'Daily work', below: 100 },
  { label: 'Operations', below: 300 },
  { label: 'Industry', below: 700 },
  { label: 'Platform', below: Infinity },
];

/** Icons the industry-pack manifests may name (checked by the manifest contract test). */
export const ICONS: Record<string, typeof LayoutDashboard> = {
  'layout-dashboard': LayoutDashboard,
  inbox: Inbox,
  boxes: Boxes,
  siren: Siren,
  bot: Bot,
  settings: Settings,
  'life-buoy': LifeBuoy,
  gauge: Gauge,
  'file-text': FileText,
  'clipboard-check': ClipboardCheck,
  activity: Activity,
  map: MapIcon,
  factory: Factory,
  wrench: Wrench,
  building: Building,
  'map-pin': MapPin,
  'shopping-cart': ShoppingCart,
  'bar-chart': ChartColumn,
  plug: Plug,
  video: Video,
  network: Network,
};

/**
 * Fallback navigation, used only when the workspace (which the tenant's industry
 * packs define) cannot be loaded: the TITAN v2 menu, derived from the roles in the
 * token. Either way the services enforce access themselves.
 */
export const NAV: NavItem[] = [
  { href: '/', label: 'Executive dashboard', icon: LayoutDashboard, roles: STAFF_ROLES },
  { href: '/government/', label: 'Applications', icon: FileText, roles: ['applicant', ...REVIEWER_ROLES, 'tenant_admin', 'auditor'] },
  { href: '/government/inbox/', label: 'Review inbox', icon: ClipboardCheck, roles: [...REVIEWER_ROLES, 'duty_officer', 'incident_commander', 'tenant_admin'] },
  { href: '/iot/', label: 'IoT operations', icon: Activity, roles: STAFF_ROLES },
  { href: '/gis/', label: 'GIS operations', icon: MapIcon, roles: STAFF_ROLES },
  { href: '/ai/', label: 'AI workspace', icon: Bot, roles: STAFF_ROLES },
  { href: '/admin/', label: 'Administration', icon: Settings, roles: ['tenant_admin', 'auditor'] },
  { href: '/dr/', label: 'Disaster recovery', icon: LifeBuoy, roles: ['dr_operator', 'platform_admin', 'tenant_admin'] },
];

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/government/') return pathname.startsWith('/government') && !pathname.startsWith('/government/inbox');
  // Segment boundary: '/work/' must not light up on '/workspace/'.
  const base = href.replace(/\/$/, '');
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** Industry workspace: narrows navigation and dashboards to one pack plus the universal core. */
function WorkspaceSelector() {
  const { info, selected, select } = useWorkspace();
  if (!info || info.workspaces.length < 3) return null;
  return (
    <div className="px-3 pb-2">
      <label htmlFor="workspace-select" className="sr-only">
        Workspace
      </label>
      <select id="workspace-select" value={selected} onChange={(e) => select(e.target.value)} className={inputClass} data-testid="workspace-select">
        {info.workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const count = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => api<{ unread: number }>('/api/notification/notifications/unread-count'), refetchInterval: 30_000, retry: false });
  const list = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => api<any[]>('/api/notification/notifications?limit=30'), enabled: open, retry: false });
  const unread = count.data?.unread ?? 0;

  async function markRead(id: string) {
    await api(`/api/notification/notifications/${id}/read`, { method: 'POST' });
    await client.invalidateQueries({ queryKey: ['notifications'] });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-ink-secondary transition-colors hover:bg-raised hover:text-ink" aria-label={count.isError ? 'Notifications (unavailable)' : `Notifications, ${unread} unread`}>
        <Bell className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {unread > 0 && <span className="font-mono text-xs text-brand-700">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Notifications" footer={<Button onClick={() => setOpen(false)}>Close</Button>}>
        {list.isPending && <p className="text-sm text-ink-muted">Loading…</p>}
        {list.isError && <p role="alert" className="text-sm text-amber-800">Notifications are unavailable right now.</p>}
        {list.data?.length === 0 && <EmptyState title="No notifications" />}
        <ul className="max-h-[55vh] divide-y divide-line overflow-y-auto" tabIndex={0} aria-label="Notifications">
          {list.data?.map((n) => (
            <li key={n.id} className="flex items-start gap-3 py-2.5">
              <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.read ? 'bg-slate-300' : 'bg-brand-600'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className={`text-sm ${n.read ? 'text-ink-muted' : 'font-medium text-ink'}`}>{n.subject}</p>
                <p className="text-sm text-ink-muted">{n.body}</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {titleCase(n.category.replace('.', ' · '))} · {ago(n.created_at)}
                </p>
              </div>
              {!n.read && (
                <Button variant="ghost" onClick={() => void markRead(n.id)}>
                  Mark read
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout, hasRole } = useAuth();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const tenant = useQuery({ queryKey: ['tenant', 'current'], queryFn: () => api<{ name: string }>('/api/tenant/tenants/current'), staleTime: 5 * 60_000, retry: false });
  const workspace = useWorkspace();
  // Navigation from the tenant's active packs, already filtered by role on the server.
  const items: NavItem[] = workspace.info
    ? workspace.navigation.map((n) => ({ href: n.href, label: n.label, icon: ICONS[n.icon] ?? LayoutDashboard, order: n.order }))
    : workspace.isError
      ? NAV.filter((i) => !i.roles || hasRole(...i.roles))
      : [];

  useEffect(() => setMenuOpen(false), [pathname]);

  // Without pack orders (fallback menu) everything sits in one unlabelled section.
  const grouped = SECTIONS.map((section, i) => ({
    label: section.label,
    items: items.filter((it) => (it.order ?? 0) < section.below && (it.order ?? 0) >= (i === 0 ? -Infinity : SECTIONS[i - 1]!.below)),
  })).filter((g) => g.items.length > 0);

  const nav = (
    <nav aria-label="Main" className="flex flex-col px-3 pb-4" aria-busy={!workspace.info && !workspace.isError}>
      {grouped.map((group, gi) => (
        <div key={group.label} className={gi === 0 ? 'mt-2' : 'mt-6'}>
          {workspace.info && <p className="mb-2 px-2.5 text-xs text-ink-muted">{group.label}</p>}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors duration-150 ${active ? 'bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--color-line)]' : 'text-ink-secondary hover:bg-raised hover:text-ink'}`}
                  >
                    <item.icon className={`h-4 w-4 shrink-0 ${active ? 'text-ink' : 'text-ink-muted'}`} strokeWidth={1.5} aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const environment = getConfig().environment;
  const envNote = environment === 'demo' ? 'Demo environment. All records are synthetic.' : `${titleCase(environment)} environment. All records are synthetic.`;
  const wordmark = (
    <Link href="/" className="flex h-14 shrink-0 items-center px-5 text-[17px] font-medium tracking-[0.01em] text-ink">
      TITAN
    </Link>
  );

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-canvas lg:flex">
        {wordmark}
        <WorkspaceSelector />
        {nav}
        <p className="mt-auto px-5 py-4 text-xs leading-4 text-ink-muted">{envNote}</p>
      </aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-canvas shadow-[0_8px_24px_rgba(0,0,0,0.08)]" id="mobile-menu">
            <div className="flex items-center justify-between pr-3">
              {wordmark}
              <button type="button" onClick={() => setMenuOpen(false)} className="rounded-lg p-2 text-ink-secondary hover:bg-raised" aria-label="Close menu">
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <WorkspaceSelector />
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-canvas/95 px-4 backdrop-blur-sm sm:px-8">
          <button type="button" onClick={() => setMenuOpen(true)} className="rounded-lg p-2 text-ink-secondary hover:bg-raised lg:hidden" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="mobile-menu">
            <Menu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink" data-testid="tenant-name">
              {tenant.data?.name ?? (tenant.isError ? 'Tenant unavailable' : '…')}
            </p>
            <p className="truncate text-xs text-ink-muted">{user.department ? `${titleCase(user.department.toLowerCase())} department` : 'Signed in'}</p>
          </div>
          <Notifications />
          <div className="hidden border-l border-line pl-3 text-right sm:block">
            <p className="text-sm text-ink" data-testid="user-name">
              {user.name || user.username}
            </p>
            <p className="text-xs text-ink-muted" data-testid="user-roles" title={user.roles.map(titleCase).join(', ')}>
              {user.roles.length === 0 ? 'No roles' : `${titleCase(user.roles[0])}${user.roles.length > 1 ? ` +${user.roles.length - 1}` : ''}`}
            </p>
          </div>
          <Button variant="ghost" onClick={logout} aria-label="Sign out">
            <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </header>
        <main id="main" tabIndex={-1} className="enter mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 py-8 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
