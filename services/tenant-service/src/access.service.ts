import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '@titan/authentication';
import { Db, DomainError, Outbox } from '@titan/platform';
import { z } from 'zod';
import { planRoleChange, titanRoles } from './access.rules.js';

export const SetRoles = z.object({ roles: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,62}$/)).max(30) });
export const SetSiteScope = z.object({ site_codes: z.array(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/)).max(50) });

interface KcUser {
  id: string;
  username: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  enabled: boolean;
  attributes?: Record<string, string[]>;
}

/**
 * Keycloak admin API client for one realm, signed in with the `svc-access` service account.
 *
 * That account holds Keycloak's `view-users`, `query-users`, `manage-users` and `view-realm`.
 * shortcut: manage-users is realm-wide, so the tenant boundary is enforced here (own tenant only,
 * allow-listed roles, never credentials); upgrade to Keycloak fine-grained admin permissions per
 * tenant group before more than one party administers this realm. See ADR-0017.
 */
class KeycloakAdmin {
  private cached?: { token: string; expires: number };

  constructor(
    private readonly base: string,
    private readonly realm: string,
    private readonly clientId: string,
    private readonly secret: string,
  ) {}

  private async token(): Promise<string> {
    if (this.cached && this.cached.expires > Date.now() + 10_000) return this.cached.token;
    const res = await fetch(`${this.base}/realms/${this.realm}/protocol/openid-connect/token`, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.clientId, client_secret: this.secret }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new DomainError(503, 'identity_unavailable', 'the identity provider refused the role-administration service account');
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.cached = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  async req<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/admin/realms/${this.realm}${path}`, {
        method,
        headers: { authorization: `Bearer ${await this.token()}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(8_000),
      });
    } catch (err) {
      if (err instanceof DomainError) throw err;
      throw new DomainError(503, 'identity_unavailable', 'the identity provider is not reachable');
    }
    // A cached token Keycloak no longer accepts (keys rotated, client changed): fetch a new one once.
    if (res.status === 401 && !retried) {
      this.cached = undefined;
      return this.req<T>(method, path, body, true);
    }
    if (res.status === 404) throw DomainError.notFound('person');
    if (!res.ok) throw new DomainError(502, 'identity_error', `the identity provider answered ${res.status}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }
}

/**
 * People and roles of the caller's own organisation. Authorisation: tenant administrators only
 * (controller), and every person is checked to belong to the caller's tenant before anything is
 * read or changed; anyone else answers 404 (rule 7).
 */
@Injectable()
export class AccessService {
  private readonly kc: KeycloakAdmin | null;

  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Outbox) private readonly outbox: Outbox,
  ) {
    const secret = process.env.ACCESS_ADMIN_CLIENT_SECRET;
    this.kc = secret
      ? new KeycloakAdmin((process.env.KEYCLOAK_INTERNAL_URL ?? 'http://keycloak:8080').replace(/\/+$/, ''), process.env.KEYCLOAK_REALM ?? 'titan', process.env.ACCESS_ADMIN_CLIENT_ID ?? 'svc-access', secret)
      : null;
  }

  private admin(): KeycloakAdmin {
    if (!this.kc) throw new DomainError(503, 'not_configured', 'role administration is not configured on this installation (ACCESS_ADMIN_CLIENT_SECRET)');
    return this.kc;
  }

  /** A person of the caller's tenant, or 404. */
  private async member(user: Principal, id: string): Promise<KcUser> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw DomainError.notFound('person');
    const person = await this.admin().req<KcUser>('GET', `/users/${id}`);
    if (person.attributes?.tenant_id?.[0] !== user.tenantId) throw DomainError.notFound('person');
    return person;
  }

  private async rolesOf(id: string): Promise<string[]> {
    return (await this.admin().req<{ name: string }[]>('GET', `/users/${id}/role-mappings/realm`)).map((r) => r.name);
  }

  async listPeople(user: Principal) {
    const kc = this.admin();
    const people = await kc.req<KcUser[]>('GET', `/users?q=${encodeURIComponent(`tenant_id:${user.tenantId}`)}&max=500&briefRepresentation=false`);
    // Keycloak's attribute search is a filter, not a guarantee: check the tenant again.
    const own = people.filter((p) => p.attributes?.tenant_id?.[0] === user.tenantId && !p.username.startsWith('service-account-'));
    const scopes = await this.db.tx(user.tenantId, (q) => q.query<{ user_id: string; site_codes: string[]; title: string | null }>('SELECT user_id, site_codes, title FROM memberships'));
    const byId = new Map(scopes.map((s) => [s.user_id, s]));
    const out = [];
    for (const p of own) {
      out.push({
        id: p.id,
        username: p.username,
        name: [p.firstName, p.lastName].filter(Boolean).join(' ') || p.username,
        email: p.email ?? null,
        enabled: p.enabled,
        department: p.attributes?.department?.[0] ?? null,
        title: byId.get(p.id)?.title ?? null,
        roles: titanRoles(await this.rolesOf(p.id)),
        site_codes: byId.get(p.id)?.site_codes ?? [],
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async setRoles(user: Principal, id: string, input: z.infer<typeof SetRoles>) {
    const kc = this.admin();
    const person = await this.member(user, id);
    const current = await this.rolesOf(id);
    const plan = planRoleChange(current, input.roles, id === user.userId);
    if (!plan.ok) throw DomainError.invalid(plan.reason);
    if (!plan.add.length && !plan.remove.length) return { id, roles: titanRoles(current), added: [], removed: [] };
    const reps = async (names: string[]) => Promise.all(names.map((n) => kc.req<{ id: string; name: string }>('GET', `/roles/${encodeURIComponent(n)}`)));
    // The event is written in the same transaction; if Keycloak refuses, nothing is recorded.
    return this.db.tx(user.tenantId, async (q) => {
      if (plan.add.length) await kc.req('POST', `/users/${id}/role-mappings/realm`, await reps(plan.add));
      if (plan.remove.length) await kc.req('DELETE', `/users/${id}/role-mappings/realm`, await reps(plan.remove));
      await this.outbox.emit(q, {
        type: 'tenant.user.roles.changed.v1',
        aggregateType: 'user',
        aggregateId: id,
        tenantId: user.tenantId,
        payload: { user_id: id, username: person.username, added: plan.add, removed: plan.remove, changed_by: user.userId },
      });
      return { id, roles: titanRoles(await this.rolesOf(id)), added: plan.add, removed: plan.remove };
    });
  }

  /**
   * Records which sites a person works at. Recorded only: services do not filter records by
   * site yet, and the screen says so.
   */
  async setSiteScope(user: Principal, id: string, input: z.infer<typeof SetSiteScope>) {
    const person = await this.member(user, id);
    const codes = [...new Set(input.site_codes)].sort();
    return this.db.tx(user.tenantId, async (q) => {
      const known = await q.query<{ code: string }>('SELECT code FROM sites WHERE code = ANY($1)', [codes]);
      const unknown = codes.filter((c) => !known.some((k) => k.code === c));
      if (unknown.length) throw DomainError.invalid(`unknown site(s): ${unknown.join(', ')}`);
      await q.exec(
        `INSERT INTO memberships (tenant_id, user_id, username, site_codes) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET site_codes = EXCLUDED.site_codes, username = EXCLUDED.username, updated_at = now()`,
        [user.tenantId, id, person.username, codes],
      );
      await this.outbox.emit(q, {
        type: 'tenant.user.site_scope.changed.v1',
        aggregateType: 'user',
        aggregateId: id,
        tenantId: user.tenantId,
        payload: { user_id: id, username: person.username, site_codes: codes, changed_by: user.userId },
      });
      return { id, site_codes: codes };
    });
  }
}
