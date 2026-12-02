'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutDashboard } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { ICONS } from '@/components/shell';
import { Button, Card, EmptyState, Field, InlineError, PageHeader, QueryView, Ref, inputClass } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime, titleCase } from '@/lib/format';

type Manifest = Record<string, any>;
interface Issue {
  path: string;
  message: string;
}
interface References {
  icons: string[];
  pages: { href: string; label: string }[];
  datasets: string[];
  capabilities: string[];
  roles: { role: string; area: string; description: string }[];
  packs: { id: string; name: string; versions: string[] }[];
}

const BLANK: Manifest = {
  schema_version: 1,
  id: '',
  version: '1.0.0',
  name: '',
  industry: '',
  description: '',
  requires: { capabilities: [], packs: [] },
  roles: [],
  navigation: [],
  asset_categories: [],
  incident_categories: [],
  lifecycle: { upgrades_from: [], changes: [] },
};

const bumpMinor = (v: string) => {
  const [a, b] = v.split('.').map(Number);
  return `${a}.${(b ?? 0) + 1}.0`;
};
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function Section({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-line pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-ink">{title}</h3>
          {hint && <p className="text-xs text-ink-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return <Button variant="ghost" onClick={onClick} aria-label={label}>Remove</Button>;
}

function Editor({ draft, refs, onSaved }: { draft: { id: string | null; manifest: Manifest; revision: number }; refs: References; onSaved: (id: string, revision: number) => void }) {
  const client = useQueryClient();
  const [m, setM] = useState<Manifest>(draft.manifest);
  const [json, setJson] = useState<string | null>(null);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [exported, setExported] = useState<{ file: string; manifest: Manifest } | null>(null);
  const set = (patch: Manifest) => {
    setM((x) => ({ ...x, ...patch }));
    setIssues(null);
    setExported(null);
  };
  const list = (k: string): any[] => m[k] ?? [];
  const setItem = (k: string, i: number, patch: Manifest) => set({ [k]: list(k).map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const caps: string[] = m.requires?.capabilities ?? [];
  const needs: { id: string }[] = m.requires?.packs ?? [];
  const released = refs.packs.find((p) => p.id === m.id)?.versions ?? [];

  const save = useMutation({
    mutationFn: () =>
      draft.id
        ? api<any>(`/api/tenant/pack-drafts/${draft.id}`, { method: 'PUT', body: { manifest: m, expected_revision: draft.revision } })
        : api<any>('/api/tenant/pack-drafts', { method: 'POST', body: { manifest: m } }),
    onSuccess: async (r) => {
      setIssues(r.issues);
      await client.invalidateQueries({ queryKey: ['pack-drafts'] });
      onSaved(r.id, r.revision);
    },
  });
  const check = useMutation({ mutationFn: () => api<{ valid: boolean; issues: Issue[] }>('/api/tenant/pack-drafts/check', { method: 'POST', body: { manifest: m } }), onSuccess: (r) => setIssues(r.issues) });
  const exportIt = useMutation({ mutationFn: () => api<{ file: string; manifest: Manifest }>(`/api/tenant/pack-drafts/${draft.id}/export`), onSuccess: setExported });
  const download = () => {
    if (!exported) return;
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(exported.manifest, null, 2)}\n`], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: exported.file.replace('/', '-') });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Card>
        <div className="space-y-6">
          <Section title="About the pack">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" required>{(p) => <input {...p} className={inputClass} value={m.name} onChange={(e) => set({ name: e.target.value, ...(draft.id || released.length ? {} : { id: slug(e.target.value) }) })} />}</Field>
              <Field label="Industry" required>{(p) => <input {...p} className={inputClass} value={m.industry} onChange={(e) => set({ industry: e.target.value })} />}</Field>
              <Field label="Pack id" hint="Lower case letters, digits and dashes">{(p) => <input {...p} className={`${inputClass} font-mono`} value={m.id} onChange={(e) => set({ id: e.target.value })} />}</Field>
              <Field label="Version" hint={released.length ? `Released: ${released.join(', ')}` : 'A new pack starts at 1.0.0'}>{(p) => <input {...p} className={`${inputClass} font-mono`} value={m.version} onChange={(e) => set({ version: e.target.value })} />}</Field>
            </div>
            <Field label="Description">{(p) => <textarea {...p} rows={2} maxLength={1000} className={inputClass} value={m.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
          </Section>

          <Section title="Capabilities it switches on" hint="Each one is a module the platform already has; the owning service enforces it">
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {refs.capabilities.map((c) => (
                <label key={c} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-raised">
                  <input type="checkbox" checked={caps.includes(c)} onChange={(e) => set({ requires: { ...m.requires, capabilities: e.target.checked ? [...caps, c] : caps.filter((x) => x !== c) } })} />
                  {titleCase(c)}
                </label>
              ))}
            </div>
            <p className="text-xs text-ink-muted">Packs that must be active first</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {refs.packs.filter((p) => p.id !== m.id).map((p) => (
                <label key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-raised">
                  <input type="checkbox" checked={needs.some((n) => n.id === p.id)} onChange={(e) => set({ requires: { ...m.requires, packs: e.target.checked ? [...needs, { id: p.id }] : needs.filter((n) => n.id !== p.id) } })} />
                  {p.name}
                </label>
              ))}
            </div>
          </Section>

          <Section title="Menu entries" hint="Pages and icons the web application already has" action={<Button onClick={() => set({ navigation: [...list('navigation'), { key: `item-${list('navigation').length + 1}`, label: '', href: refs.pages[0]!.href, icon: 'layout-dashboard', order: 300 }] })}>Add entry</Button>}>
            {list('navigation').length === 0 && <p className="text-sm text-ink-muted">No menu entries yet.</p>}
            {list('navigation').map((n, i) => {
              const Icon = ICONS[n.icon] ?? LayoutDashboard;
              return (
                <div key={i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_12rem_5rem_auto]">
                  <Field label="Label">{(p) => <input {...p} className={inputClass} value={n.label} onChange={(e) => setItem('navigation', i, { label: e.target.value, key: slug(e.target.value) || n.key })} />}</Field>
                  <Field label="Opens">{(p) => <select {...p} className={inputClass} value={n.href} onChange={(e) => setItem('navigation', i, { href: e.target.value })}>{refs.pages.map((pg) => <option key={pg.href} value={pg.href}>{pg.label}</option>)}</select>}</Field>
                  <Field label="Icon">
                    {(p) => (
                      <span className="flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0 text-ink-secondary" strokeWidth={1.5} aria-hidden="true" />
                        <select {...p} className={inputClass} value={n.icon} onChange={(e) => setItem('navigation', i, { icon: e.target.value })}>{refs.icons.map((ic) => <option key={ic} value={ic}>{ic}</option>)}</select>
                      </span>
                    )}
                  </Field>
                  <Field label="Order">{(p) => <input {...p} type="number" min={0} max={1000} className={inputClass} value={n.order ?? 500} onChange={(e) => setItem('navigation', i, { order: Number(e.target.value) })} />}</Field>
                  <RemoveButton label={`Remove menu entry ${i + 1}`} onClick={() => set({ navigation: list('navigation').filter((_, j) => j !== i) })} />
                </div>
              );
            })}
          </Section>

          <Section title="Roles it describes" hint="Platform roles, explained in this industry's words" action={<Button onClick={() => set({ roles: [...list('roles'), { role: refs.roles[0]!.role, name: titleCase(refs.roles[0]!.role), description: refs.roles[0]!.description, permissions: [] }] })}>Add role</Button>}>
            {list('roles').length === 0 && <p className="text-sm text-ink-muted">No roles described yet.</p>}
            {list('roles').map((r, i) => (
              <div key={i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[14rem_1fr_2fr_auto]">
                <Field label="Role">{(p) => <select {...p} className={inputClass} value={r.role} onChange={(e) => { const info = refs.roles.find((x) => x.role === e.target.value)!; setItem('roles', i, { role: info.role, name: titleCase(info.role), description: info.description }); }}>{refs.roles.map((x) => <option key={x.role} value={x.role}>{titleCase(x.role)}</option>)}</select>}</Field>
                <Field label="Called">{(p) => <input {...p} className={inputClass} value={r.name} onChange={(e) => setItem('roles', i, { name: e.target.value })} />}</Field>
                <Field label="Description">{(p) => <input {...p} className={inputClass} value={r.description} onChange={(e) => setItem('roles', i, { description: e.target.value })} />}</Field>
                <RemoveButton label={`Remove role ${i + 1}`} onClick={() => set({ roles: list('roles').filter((_, j) => j !== i) })} />
              </div>
            ))}
          </Section>

          <Section title="Asset categories" action={<Button onClick={() => set({ asset_categories: [...list('asset_categories'), { code: '', name: '', description: '' }] })}>Add category</Button>}>
            {list('asset_categories').length === 0 && <p className="text-sm text-ink-muted">None yet.</p>}
            {list('asset_categories').map((c, i) => (
              <div key={i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[10rem_1fr_2fr_auto]">
                <Field label="Code">{(p) => <input {...p} className={`${inputClass} font-mono`} value={c.code} onChange={(e) => setItem('asset_categories', i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })} />}</Field>
                <Field label="Name">{(p) => <input {...p} className={inputClass} value={c.name} onChange={(e) => setItem('asset_categories', i, { name: e.target.value })} />}</Field>
                <Field label="Description">{(p) => <input {...p} className={inputClass} value={c.description ?? ''} onChange={(e) => setItem('asset_categories', i, { description: e.target.value })} />}</Field>
                <RemoveButton label={`Remove asset category ${i + 1}`} onClick={() => set({ asset_categories: list('asset_categories').filter((_, j) => j !== i) })} />
              </div>
            ))}
          </Section>

          <Section title="Incident categories" hint="Who is told, and how fast a response is expected" action={<Button onClick={() => set({ incident_categories: [...list('incident_categories'), { key: '', name: '', description: '', notify_role: 'duty_officer', response_targets: { critical: 30, warning: 240 } }] })}>Add category</Button>}>
            {list('incident_categories').length === 0 && <p className="text-sm text-ink-muted">None yet.</p>}
            {list('incident_categories').map((c, i) => (
              <div key={i} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_12rem_7rem_7rem_auto]">
                <Field label="Name">{(p) => <input {...p} className={inputClass} value={c.name} onChange={(e) => setItem('incident_categories', i, { name: e.target.value, key: slug(e.target.value) })} />}</Field>
                <Field label="Tell">{(p) => <select {...p} className={inputClass} value={c.notify_role} onChange={(e) => setItem('incident_categories', i, { notify_role: e.target.value })}>{refs.roles.map((x) => <option key={x.role} value={x.role}>{titleCase(x.role)}</option>)}</select>}</Field>
                <Field label="Critical, min">{(p) => <input {...p} type="number" min={1} className={inputClass} value={c.response_targets?.critical ?? ''} onChange={(e) => setItem('incident_categories', i, { response_targets: { ...c.response_targets, critical: e.target.value === '' ? undefined : Number(e.target.value) } })} />}</Field>
                <Field label="Warning, min">{(p) => <input {...p} type="number" min={1} className={inputClass} value={c.response_targets?.warning ?? ''} onChange={(e) => setItem('incident_categories', i, { response_targets: { ...c.response_targets, warning: e.target.value === '' ? undefined : Number(e.target.value) } })} />}</Field>
                <RemoveButton label={`Remove incident category ${i + 1}`} onClick={() => set({ incident_categories: list('incident_categories').filter((_, j) => j !== i) })} />
              </div>
            ))}
          </Section>

          <Section title="What changed" hint={released.length ? 'Name the released version this one upgrades from' : 'Only for a new version of a released pack'}>
            {released.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {released.map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={(m.lifecycle?.upgrades_from ?? []).includes(v)} onChange={(e) => set({ lifecycle: { ...m.lifecycle, upgrades_from: e.target.checked ? [...(m.lifecycle?.upgrades_from ?? []), v] : (m.lifecycle?.upgrades_from ?? []).filter((x: string) => x !== v) } })} />
                    Upgrades from <Ref>{v}</Ref>
                  </label>
                ))}
              </div>
            )}
            <Field label="Changes, one per line">{(p) => <textarea {...p} rows={3} className={inputClass} value={(m.lifecycle?.changes ?? []).join('\n')} onChange={(e) => set({ lifecycle: { ...m.lifecycle, changes: e.target.value.split('\n').filter((l) => l.trim()).map((l) => l.slice(0, 300)) } })} />}</Field>
          </Section>

          <Section
            title="Everything else, as JSON"
            hint="Workflows, forms, sensor profiles, alert rules, request types and dashboards are edited here. Data only: there is nowhere to put code"
            action={json === null ? <Button onClick={() => setJson(JSON.stringify(m, null, 2))}>Edit JSON</Button> : undefined}
          >
            {json !== null && (
              <>
                <textarea aria-label="Manifest JSON" rows={16} spellCheck={false} className={`${inputClass} font-mono text-xs`} value={json} onChange={(e) => setJson(e.target.value)} />
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(json);
                        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
                        set(parsed);
                        setM(parsed);
                        setJson(null);
                      } catch {
                        setIssues([{ path: '(JSON)', message: 'The text is not a JSON object; nothing was applied.' }]);
                      }
                    }}
                  >
                    Apply JSON
                  </Button>
                  <Button onClick={() => setJson(null)}>Discard</Button>
                </div>
              </>
            )}
          </Section>
        </div>
      </Card>

      <div className="space-y-4 2xl:sticky 2xl:top-20 2xl:self-start">
        <Card title="Check">
          <div className="space-y-3 text-sm">
            {issues === null ? (
              <p className="text-ink-muted">Not checked since the last change.</p>
            ) : issues.length === 0 ? (
              <p className="text-ok">Valid. Every name it uses exists in the platform.</p>
            ) : (
              <ul className="space-y-2" aria-label="Problems">
                {issues.map((x, i) => (
                  <li key={i}>
                    <span className="block font-mono text-xs text-ink-muted">{x.path}</span>
                    <span className="text-ink">{x.message}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => check.mutate()} disabled={check.isPending}>Check</Button>
              <Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save draft'}</Button>
            </div>
            <InlineError error={save.error ?? check.error} />
          </div>
        </Card>
        <Card title="Export for review">
          <div className="space-y-3 text-sm">
            <p className="text-ink-secondary">A draft is never installed. Export a valid draft, have it reviewed, and add it as a new version file; the manifest contract test checks it again.</p>
            <Button onClick={() => exportIt.mutate()} disabled={!draft.id || exportIt.isPending}>Prepare export</Button>
            {!draft.id && <p className="text-xs text-ink-muted">Save the draft first.</p>}
            {exported && (
              <div className="space-y-2">
                <p className="text-xs text-ink-muted">Becomes <Ref>services/tenant-service/packs/{exported.file}</Ref></p>
                <Button variant="primary" onClick={download}>Download JSON</Button>
              </div>
            )}
            <InlineError error={exportIt.error} />
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function PackBuilderPage() {
  const refs = useQuery({ queryKey: ['pack-drafts', 'references'], queryFn: () => api<References>('/api/tenant/pack-drafts/references'), staleTime: 5 * 60_000 });
  const drafts = useQuery({ queryKey: ['pack-drafts', 'list'], queryFn: () => api<any[]>('/api/tenant/pack-drafts') });
  const [open, setOpen] = useState<{ key: string; id: string | null; manifest: Manifest; revision: number } | null>(null);
  const [from, setFrom] = useState('');

  const openDraft = async (id: string) => {
    const d = await api<any>(`/api/tenant/pack-drafts/${id}`);
    setOpen({ key: `${id}:${d.revision}`, id, manifest: d.manifest, revision: d.revision });
  };
  const startFrom = async (packId: string) => {
    const pack = refs.data!.packs.find((p) => p.id === packId)!;
    const latest = pack.versions.at(-1)!;
    const m = await api<Manifest>(`/api/tenant/packs/catalog/${packId}/${latest}`);
    setOpen({ key: `new:${packId}:${Date.now()}`, id: null, manifest: { ...m, version: bumpMinor(latest), lifecycle: { ...m.lifecycle, upgrades_from: [latest], changes: [] } }, revision: 1 });
  };

  return (
    <>
      <PageHeader
        title="Pack builder"
        description="Describe an industry with parts the platform already has: menu entries, roles, categories, workflows and dashboards. A draft is checked on every save and never installed."
        actions={<Button variant="primary" onClick={() => setOpen({ key: `new:${Date.now()}`, id: null, manifest: BLANK, revision: 1 })}>New pack</Button>}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Drafts" padded={false}>
            <QueryView query={drafts} what="Drafts" isEmpty={(d) => d.length === 0} empty={<EmptyState title="No drafts yet" />}>
              {(rows) => (
                <ul className="divide-y divide-line">
                  {rows.map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => void openDraft(d.id)} className={`w-full px-5 py-3 text-left transition-colors hover:bg-raised ${open?.id === d.id ? 'bg-raised' : ''}`}>
                        <span className="block text-sm text-ink">{d.name}</span>
                        <span className="block text-xs text-ink-muted"><Ref>{d.pack_id} {d.version}</Ref> · {d.valid ? 'valid' : `${d.issue_count} problem${d.issue_count === 1 ? '' : 's'}`}</span>
                        <span className="block text-xs text-ink-muted">{d.updated_by}, {dateTime(d.updated_at)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </QueryView>
          </Card>
          <Card title="Start from a released pack">
            <div className="space-y-2">
              <select aria-label="Released pack" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">Choose…</option>
                {(refs.data?.packs ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} {p.versions.at(-1)}</option>)}
              </select>
              <Button disabled={!from || !refs.data} onClick={() => void startFrom(from)}>Copy as next version</Button>
            </div>
          </Card>
        </div>
        <div>
          <QueryView query={refs} what="The pack references">
            {(r) =>
              open ? (
                <Editor key={open.key} draft={open} refs={r} onSaved={(id, revision) => setOpen((o) => (o ? { ...o, id, revision } : o))} />
              ) : (
                <Card><EmptyState title="Open a draft or start a new pack">Released packs are never edited: a change becomes a new version.</EmptyState></Card>
              )
            }
          </QueryView>
        </div>
      </div>
    </>
  );
}
