/** Pure rules for tenant role administration (no I/O). */
import { Roles } from '@titan/contracts';

export interface RoleInfo {
  role: string;
  area: string;
  description: string;
  /** A tenant administrator may grant and remove it for people of their own organisation. */
  grantable: boolean;
}

/**
 * Every platform role, with the area it belongs to. Platform-wide roles (`platform_admin`,
 * `dr_operator`) and the machine role `service` are never grantable by a tenant administrator.
 */
export const ROLE_CATALOG: RoleInfo[] = [
  { role: Roles.Applicant, area: 'Approvals', description: 'Submits and tracks applications', grantable: true },
  { role: Roles.ValidationOfficer, area: 'Approvals', description: 'Checks applications for completeness', grantable: true },
  { role: Roles.TechnicalOfficer, area: 'Approvals', description: 'Performs the technical assessment', grantable: true },
  { role: Roles.DepartmentHead, area: 'Approvals', description: 'Endorses for the department; holds cost-centre budgets', grantable: true },
  { role: Roles.FinalApprover, area: 'Approvals', description: 'Issues the final decision', grantable: true },
  { role: Roles.DutyOfficer, area: 'Operations', description: 'Acknowledges and triages incidents', grantable: true },
  { role: Roles.IncidentCommander, area: 'Operations', description: 'Directs response and resolves incidents', grantable: true },
  { role: Roles.IotOperator, area: 'Operations', description: 'Manages devices, alert rules and telemetry', grantable: true },
  { role: Roles.SecurityOperator, area: 'Operations', description: 'Watches cameras and maintains the camera register', grantable: true },
  { role: Roles.AssetManager, area: 'Assets and maintenance', description: 'Maintains the asset register', grantable: true },
  { role: Roles.ProductionSupervisor, area: 'Assets and maintenance', description: 'Acknowledges equipment incidents and approves maintenance requests', grantable: true },
  { role: Roles.MaintenancePlanner, area: 'Assets and maintenance', description: 'Plans and assigns work orders', grantable: true },
  { role: Roles.MaintenanceTechnician, area: 'Assets and maintenance', description: 'Carries out and completes work orders', grantable: true },
  { role: Roles.FacilityManager, area: 'Assets and maintenance', description: 'Manages facilities, service requests and facility incidents', grantable: true },
  { role: Roles.ServiceRequester, area: 'Assets and maintenance', description: 'Raises service requests and follows their own', grantable: true },
  { role: Roles.ProcurementOfficer, area: 'Stores and purchasing', description: 'Maintains suppliers and items; reviews purchase requests', grantable: true },
  { role: Roles.Storekeeper, area: 'Stores and purchasing', description: 'Receives goods, issues stock, records stock counts', grantable: true },
  { role: Roles.RecordsManager, area: 'Records and oversight', description: 'Reviews and publishes controlled documents', grantable: true },
  { role: Roles.Analyst, area: 'Records and oversight', description: 'Reads analytical datasets and reports', grantable: true },
  { role: Roles.Auditor, area: 'Records and oversight', description: 'Reads audit records', grantable: true },
  { role: Roles.TenantAdmin, area: 'Records and oversight', description: 'Administers the organisation, its packs and its people', grantable: true },
  { role: Roles.DrOperator, area: 'Platform', description: 'Operates disaster-recovery controls', grantable: false },
  { role: Roles.PlatformAdmin, area: 'Platform', description: 'Administers the platform across organisations', grantable: false },
  { role: Roles.Service, area: 'Platform', description: 'Machine identity for service-to-service calls', grantable: false },
];

export const GRANTABLE_ROLES: ReadonlySet<string> = new Set(ROLE_CATALOG.filter((r) => r.grantable).map((r) => r.role));
const KNOWN_ROLES: ReadonlySet<string> = new Set(ROLE_CATALOG.map((r) => r.role));

export type RoleChange = { ok: true; add: string[]; remove: string[] } | { ok: false; reason: string };

/**
 * What to add and remove so a person holds exactly `requested` among the grantable roles.
 * Roles outside the allow-list that the person already holds (platform roles, Keycloak defaults)
 * are left alone; requesting one is refused. An administrator cannot remove their own
 * `tenant_admin` role, so an organisation cannot lock itself out by accident.
 */
export function planRoleChange(current: string[], requested: string[], isSelf: boolean): RoleChange {
  const refused = requested.filter((r) => !GRANTABLE_ROLES.has(r));
  if (refused.length) return { ok: false, reason: `not grantable by a tenant administrator: ${refused.join(', ')}` };
  const want = new Set(requested);
  if (isSelf && current.includes(Roles.TenantAdmin) && !want.has(Roles.TenantAdmin)) {
    return { ok: false, reason: 'you cannot remove your own tenant administrator role; ask another administrator' };
  }
  const held = new Set(current.filter((r) => GRANTABLE_ROLES.has(r)));
  return {
    ok: true,
    add: [...want].filter((r) => !held.has(r)).sort(),
    remove: [...held].filter((r) => !want.has(r)).sort(),
  };
}

/** Only TITAN roles are shown; Keycloak's own default roles are not part of the model. */
export function titanRoles(roles: string[]): string[] {
  return roles.filter((r) => KNOWN_ROLES.has(r)).sort();
}
