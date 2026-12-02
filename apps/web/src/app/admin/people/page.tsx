'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Button, Card, Dialog, EmptyState, InlineError, PageHeader, QueryView, Ref, inputClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { titleCase } from '@/lib/format';

interface Person {
  id: string;
  username: string;
  name: string;
  email: string | null;
  enabled: boolean;
  department: string | null;
  title: string | null;
  roles: string[];
  site_codes: string[];
}

interface RoleInfo {
  role: string;
  area: string;
  description: string;
  grantable: boolean;
}

function NotConfigured() {
  return (
    <div role="alert" className="px-6 py-10 text-center">
      <p className="text-sm font-medium text-ink">Role administration is not set up on this installation</p>
      <p className="mx-auto mt-1 max-w-lg text-sm text-ink-muted">
        It needs the <Ref>svc-access</Ref> client in the identity provider. Set <Ref>SVC_ACCESS_CLIENT_SECRET</Ref> in <Ref>.env</Ref>, run <Ref>node scripts/identity-sync.mjs</Ref> and restart tenant-service.
      </p>
    </div>
  );
}

function EditPerson({ person, catalogue, onClose }: { person: Person; catalogue: RoleInfo[]; onClose: () => void }) {
  const client = useQueryClient();
  const { user } = useAuth();
  const [roles, setRoles] = useState<string[]>(person.roles);
  const [sites, setSites] = useState<string[]>(person.site_codes);
  const siteList = useQuery({ queryKey: ['tenant', 'sites'], queryFn: () => api<{ code: string; name: string; kind: string }[]>('/api/tenant/sites') });
  const areas = useMemo(() => [...new Set(catalogue.map((r) => r.area))], [catalogue]);
  const save = useMutation({
    mutationFn: async () => {
      const changedRoles = [...roles].sort().join() !== [...person.roles].sort().join();
      const changedSites = [...sites].sort().join() !== [...person.site_codes].sort().join();
      // Only the grantable roles are sent: the service keeps platform roles as they are.
      if (changedRoles) await api(`/api/tenant/access/people/${person.id}/roles`, { method: 'PUT', body: { roles: roles.filter((r) => catalogue.find((c) => c.role === r)?.grantable) } });
      if (changedSites) await api(`/api/tenant/access/people/${person.id}/sites`, { method: 'PUT', body: { site_codes: sites } });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['access'] });
      onClose();
    },
  });
  const self = person.id === user.id;
  return (
    <Dialog
      open
      onClose={onClose}
      title={person.name}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></>}
    >
      <div className="space-y-6">
        <p className="text-sm text-ink-muted"><Ref>{person.username}</Ref>{person.department ? ` · ${titleCase(person.department.toLowerCase())}` : ''}{person.email ? ` · ${person.email}` : ''}</p>
        {areas.map((area) => (
          <fieldset key={area}>
            <legend className="mb-2 text-xs text-ink-muted">{area}</legend>
            <div className="space-y-1">
              {catalogue.filter((r) => r.area === area).map((r) => {
                const lockedSelf = self && r.role === 'tenant_admin' && person.roles.includes('tenant_admin');
                return (
                  <label key={r.role} className={`flex items-start gap-3 rounded-lg px-2 py-1.5 ${r.grantable ? 'hover:bg-raised' : 'opacity-60'}`}>
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4"
                      checked={roles.includes(r.role)}
                      disabled={!r.grantable || lockedSelf}
                      onChange={(e) => setRoles(e.target.checked ? [...roles, r.role] : roles.filter((x) => x !== r.role))}
                    />
                    <span>
                      <span className="block text-sm text-ink">{titleCase(r.role)}</span>
                      <span className="block text-xs text-ink-muted">
                        {r.description}
                        {!r.grantable ? '. Managed by the platform operator' : ''}
                        {lockedSelf ? '. You cannot remove your own administrator role' : ''}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
        <fieldset>
          <legend className="mb-1 text-xs text-ink-muted">Sites</legend>
          <p className="mb-2 text-xs text-ink-muted">Recorded for planning. Records are not yet filtered by site.</p>
          <QueryView query={siteList} what="Sites" isEmpty={(d) => d.length === 0} empty={<p className="text-sm text-ink-muted">No sites recorded for your organisation.</p>}>
            {(list) => (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {list.map((s) => (
                  <label key={s.code} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
                    <input type="checkbox" className="h-4 w-4" checked={sites.includes(s.code)} onChange={(e) => setSites(e.target.checked ? [...sites, s.code] : sites.filter((x) => x !== s.code))} />
                    <span className="text-sm text-ink">{s.name} <span className="text-ink-muted"><Ref>{s.code}</Ref></span></span>
                  </label>
                ))}
              </div>
            )}
          </QueryView>
        </fieldset>
        <p className="text-xs text-ink-muted">Changes apply at the person&apos;s next sign-in, or within 15 minutes when their session renews. Every change is recorded in the audit trail.</p>
        <InlineError error={save.error} />
      </div>
    </Dialog>
  );
}

export default function PeoplePage() {
  const { hasRole } = useAuth();
  const admin = hasRole('tenant_admin');
  const people = useQuery({ queryKey: ['access', 'people'], queryFn: () => api<Person[]>('/api/tenant/access/people'), retry: false });
  const catalogue = useQuery({ queryKey: ['tenant', 'roles'], queryFn: () => api<RoleInfo[]>('/api/tenant/roles') });
  const [filter, setFilter] = useState('');
  const [role, setRole] = useState('');
  const [editing, setEditing] = useState<Person | null>(null);
  const notConfigured = people.error instanceof ApiError && people.error.code === 'not_configured';

  return (
    <>
      <PageHeader title="People and roles" description="Who can do what in your organisation. Every service checks these roles on each request; hiding a menu item is never the control." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card padded={false}>
          {notConfigured ? (
            <NotConfigured />
          ) : (
            <QueryView query={people} what="People of your organisation">
              {(rows) => {
                const q = filter.trim().toLowerCase();
                const shown = rows.filter((p) => (!q || `${p.name} ${p.username} ${p.department ?? ''}`.toLowerCase().includes(q)) && (!role || p.roles.includes(role)));
                return (
                  <>
                    <div className="flex flex-wrap gap-2 border-b border-line p-4">
                      <input aria-label="Find a person" placeholder="Find a person…" className={`${inputClass} w-64!`} value={filter} onChange={(e) => setFilter(e.target.value)} />
                      <select aria-label="Filter by role" className={`${inputClass} w-56!`} value={role} onChange={(e) => setRole(e.target.value)}>
                        <option value="">Every role</option>
                        {(catalogue.data ?? []).map((r) => <option key={r.role} value={r.role}>{titleCase(r.role)}</option>)}
                      </select>
                      <span className="ml-auto self-center text-xs tabular-nums text-ink-muted">{shown.length} of {rows.length}</span>
                    </div>
                    {shown.length === 0 ? (
                      <EmptyState title="Nobody matches" />
                    ) : (
                      <ul className="divide-y divide-line">
                        {shown.map((p) => (
                          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-ink">{p.name}{!p.enabled && <span className="text-ink-muted"> · disabled</span>}</p>
                              <p className="text-xs text-ink-muted"><Ref>{p.username}</Ref>{p.department ? ` · ${titleCase(p.department.toLowerCase())}` : ''}{p.site_codes.length ? ` · ${p.site_codes.join(', ')}` : ''}</p>
                            </div>
                            <p className="w-full text-sm text-ink-secondary sm:w-auto sm:max-w-[50%] sm:text-right">{p.roles.length ? p.roles.map(titleCase).join(', ') : 'No roles'}</p>
                            {admin && <Button variant="ghost" onClick={() => setEditing(p)} aria-label={`Edit roles of ${p.name}`}>Edit</Button>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                );
              }}
            </QueryView>
          )}
        </Card>
        <Card title="Roles" description="How many people hold each role" padded={false}>
          <QueryView query={catalogue} what="The role catalogue">
            {(rows) => (
              <ul className="divide-y divide-line">
                {rows.map((r) => {
                  const n = people.data?.filter((p) => p.roles.includes(r.role)).length;
                  return (
                    <li key={r.role} className="flex items-start justify-between gap-3 px-5 py-2.5">
                      <div>
                        <p className="text-sm text-ink">{titleCase(r.role)}</p>
                        <p className="text-xs text-ink-muted">{r.description}{r.grantable ? '' : '. Platform operator only'}</p>
                      </div>
                      <span className="pt-0.5 text-sm tabular-nums text-ink-secondary">{n ?? '—'}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </QueryView>
        </Card>
      </div>
      {editing && catalogue.data && <EditPerson person={editing} catalogue={catalogue.data} onClose={() => setEditing(null)} />}
    </>
  );
}
