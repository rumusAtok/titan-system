import { describe, expect, it } from 'vitest';
import { GRANTABLE_ROLES, planRoleChange, titanRoles } from './access.rules.js';

describe('role administration', () => {
  it('never lets a tenant administrator grant platform or machine roles', () => {
    for (const r of ['platform_admin', 'dr_operator', 'service']) {
      expect(GRANTABLE_ROLES.has(r)).toBe(false);
      expect(planRoleChange([], [r], false)).toMatchObject({ ok: false });
    }
    expect(planRoleChange([], ['made_up_role'], false)).toMatchObject({ ok: false });
  });

  it('computes the difference among grantable roles only', () => {
    expect(planRoleChange(['analyst', 'auditor'], ['auditor', 'storekeeper'], false)).toEqual({ ok: true, add: ['storekeeper'], remove: ['analyst'] });
    expect(planRoleChange(['analyst'], ['analyst'], false)).toEqual({ ok: true, add: [], remove: [] });
  });

  it('leaves platform roles and Keycloak defaults the person already holds untouched', () => {
    const plan = planRoleChange(['dr_operator', 'default-roles-titan', 'tenant_admin'], [], false);
    expect(plan).toEqual({ ok: true, add: [], remove: ['tenant_admin'] });
  });

  it('stops an administrator removing their own administrator role', () => {
    expect(planRoleChange(['tenant_admin'], ['analyst'], true)).toMatchObject({ ok: false });
    expect(planRoleChange(['tenant_admin'], ['tenant_admin', 'analyst'], true)).toEqual({ ok: true, add: ['analyst'], remove: [] });
    // Someone else's administrator role may be removed.
    expect(planRoleChange(['tenant_admin'], [], false)).toEqual({ ok: true, add: [], remove: ['tenant_admin'] });
  });

  it('shows only TITAN roles', () => {
    expect(titanRoles(['offline_access', 'uma_authorization', 'default-roles-titan', 'storekeeper', 'analyst'])).toEqual(['analyst', 'storekeeper']);
  });
});
