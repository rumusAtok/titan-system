/**
 * Names a pack manifest may refer to. A pack cannot introduce behaviour, so everything it names
 * must already exist: these lists are what exists. Used by the pack builder's validation and by
 * tests/contract/pack-manifests.test.ts (which reads the compiled copy), so both agree.
 *
 * Keep in step with: the web application's icon map (apps/web/src/components/shell.tsx ICONS)
 * and pages (apps/web/src/app), and analytics-service's registered datasets.
 */
import { compareVersions, PackManifest } from '@titan/contracts';
import { ROLE_CATALOG } from './access.rules.js';

export const KNOWN_ICONS = [
  'layout-dashboard', 'inbox', 'boxes', 'siren', 'bot', 'settings', 'life-buoy', 'gauge', 'file-text', 'clipboard-check', 'activity',
  'map', 'factory', 'wrench', 'building', 'map-pin', 'shopping-cart', 'bar-chart', 'plug', 'video', 'network',
] as const;

/** Pages of the web application a navigation entry may open. */
export const KNOWN_PAGES: { href: string; label: string }[] = [
  { href: '/', label: 'Executive dashboard' },
  { href: '/workspace/', label: 'Workspace' },
  { href: '/work/', label: 'Work inbox' },
  { href: '/assets/', label: 'Assets' },
  { href: '/twin/', label: 'Digital twin' },
  { href: '/incidents/', label: 'Incidents' },
  { href: '/documents/', label: 'Documents' },
  { href: '/zones/', label: 'Zones and map' },
  { href: '/government/', label: 'Applications' },
  { href: '/government/inbox/', label: 'Review inbox' },
  { href: '/iot/', label: 'IoT operations' },
  { href: '/gis/', label: 'GIS operations' },
  { href: '/video/', label: 'Cameras' },
  { href: '/manufacturing/', label: 'Production equipment' },
  { href: '/facilities/', label: 'Facilities' },
  { href: '/maintenance/', label: 'Maintenance' },
  { href: '/maintenance/calendar/', label: 'Maintenance calendar' },
  { href: '/maintenance/my-work/', label: 'My work (technicians)' },
  { href: '/maintenance/planning/', label: 'Maintenance plans' },
  { href: '/procurement/', label: 'Procurement and stores' },
  { href: '/procurement/sourcing/', label: 'Sourcing and budgets' },
  { href: '/reports/', label: 'Reports' },
  { href: '/integrations/', label: 'Integrations' },
  { href: '/ai/', label: 'AI workspace' },
  { href: '/admin/', label: 'Administration' },
  { href: '/dr/', label: 'Disaster recovery' },
];

/** Analytical datasets registered in analytics-service. */
export const KNOWN_DATASETS = [
  'approval_turnaround', 'pending_tasks', 'incidents_by_severity', 'incidents_by_category', 'sensor_availability', 'water_level_trend',
  'asset_maintenance_status', 'metric_trend', 'maintenance_requests', 'maintenance_work_orders', 'work_order_turnaround',
] as const;

export interface DraftIssue {
  path: string;
  message: string;
}

/** Checks that go beyond the manifest schema: every named thing exists. */
export function referenceIssues(m: PackManifest): DraftIssue[] {
  const issues: DraftIssue[] = [];
  const icons = new Set<string>(KNOWN_ICONS);
  const pages = new Set(KNOWN_PAGES.map((p) => p.href));
  const datasets = new Set<string>(KNOWN_DATASETS);
  const roles = new Set(ROLE_CATALOG.map((r) => r.role));
  m.navigation.forEach((n, i) => {
    if (!icons.has(n.icon)) issues.push({ path: `navigation.${i}.icon`, message: `unknown icon '${n.icon}'` });
    const path = n.href.split('?')[0]!;
    if (!pages.has(path.endsWith('/') ? path : `${path}/`)) issues.push({ path: `navigation.${i}.href`, message: `no page '${path}' in the web application` });
    n.roles.forEach((r, j) => {
      if (!roles.has(r)) issues.push({ path: `navigation.${i}.roles.${j}`, message: `unknown role '${r}'` });
    });
  });
  m.roles.forEach((r, i) => {
    if (!roles.has(r.role)) issues.push({ path: `roles.${i}.role`, message: `'${r.role}' is not a role of the platform` });
  });
  m.dashboards.forEach((d, i) =>
    d.widgets.forEach((w, j) => {
      if (!datasets.has(w.dataset)) issues.push({ path: `dashboards.${i}.widgets.${j}.dataset`, message: `unknown dataset '${w.dataset}'` });
    }),
  );
  m.incident_categories.forEach((c, i) => {
    if (!roles.has(c.notify_role)) issues.push({ path: `incident_categories.${i}.notify_role`, message: `unknown role '${c.notify_role}'` });
  });
  return issues;
}

export type DraftCheck = { valid: true; manifest: PackManifest; issues: [] } | { valid: false; manifest: null; issues: DraftIssue[] };

/**
 * Full check of a draft: the manifest schema, the references above, and that the version is new
 * (a released version is never changed: rule 12) and, for an existing pack, upgradeable.
 */
export function checkDraft(raw: unknown, released: (id: string) => string[]): DraftCheck {
  const parsed = PackManifest.safeParse(raw);
  if (!parsed.success) {
    return { valid: false, manifest: null, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.') || '(manifest)', message: i.message })) };
  }
  const m = parsed.data;
  const issues = referenceIssues(m);
  const versions = released(m.id);
  if (versions.includes(m.version)) issues.push({ path: 'version', message: `${m.id} ${m.version} is already released; a draft needs a new version` });
  if (versions.length && !m.lifecycle.upgrades_from.some((v) => versions.includes(v) && compareVersions(v, m.version) < 0)) {
    issues.push({ path: 'lifecycle.upgrades_from', message: `name the released version this one upgrades from (released: ${versions.join(', ')})` });
  }
  return issues.length ? { valid: false, manifest: null, issues } : { valid: true, manifest: m, issues: [] };
}
