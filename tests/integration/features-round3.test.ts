// Supplier portal, maintenance calendar and checklist, role administration and the pack builder,
// end to end on the real stack (tenant Meridian; Riverbend as the other tenant).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { api, claimsOf, closeConnections, config, rawApi, tokenFor, unique, userId, waitFor, waitForAccess } from '../helpers/stack.ts';

const ADMIN = 'maya.admin';
const OTHER_ADMIN = 'adam.admin';
const BUYER = 'priya.procurement';
const PLANNER = 'paula.planner';
const TECH = 'tim.technician';
const OTHER_TECH = 'tess.technician';
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const MAILPIT = `http://127.0.0.1:${process.env.MAILPIT_HOST_PORT ?? 8025}`;

/** The supplier portal as a supplier calls it: no TITAN token, only the link token. */
async function portal(method: 'GET' | 'POST', path: string, token: string | null, body?: unknown) {
  const res = await fetch(`${config.gatewayUrl}/portal${path}`, {
    method,
    headers: { ...(token ? { 'x-titan-invitation': token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const tokenOf = (link: string) => link.split('#')[1]!;

before(async () => {
  await waitForAccess(ADMIN, '/api/procurement/rfqs', 200, 'the procurement capability to be active for Meridian');
  await waitForAccess(ADMIN, '/api/maintenance/planning/pm-plans', 200, 'the maintenance capability to be active for Meridian');
});
after(closeConnections);

describe('Supplier portal', () => {
  let rfq: any;
  let bear: any;
  let belt: any;

  before(async () => {
    rfq = await api(BUYER, 'POST', '/api/procurement/rfqs', {
      title: `Portal test ${unique()}`, delivery_location: 'MAIN-STORE', respond_by: day(7),
      lines: [{ sku: 'BRG-6205', quantity: 4 }, { sku: 'BELT-CONV-18', quantity: 1 }], supplier_codes: ['SYN-BEAR', 'SYN-BELT'],
    });
  });

  it('only buyers of the organisation can send links; other tenants see nothing', async () => {
    assert.equal((await rawApi(TECH, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BEAR' })).status, 403);
    assert.equal((await rawApi(OTHER_ADMIN, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BEAR' })).status, 404);
    assert.equal((await rawApi(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-HVAC' })).status, 400, 'not invited to this request');
  });

  it('e-mails the link to the local mail catcher when the supplier has an address, and returns it once', async () => {
    bear = await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BEAR' });
    belt = await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BELT' });
    assert.equal(bear.emailed, true);
    assert.equal(belt.emailed, false, 'no e-mail address on file');
    assert.match(bear.link, /\/supplier\/#[A-Za-z0-9_-]{43}$/);
    const inbox = await waitFor(async () => {
      const list = await (await fetch(`${MAILPIT}/api/v1/messages?limit=100`)).json();
      return list.messages.find((m: any) => m.Subject.includes(rfq.reference_no)) ?? null;
    }, { what: 'the invitation in Mailpit' });
    assert.equal(inbox.To[0].Address, 'sales@bearings.example.test');
    const message = await (await fetch(`${MAILPIT}/api/v1/message/${inbox.ID}`)).json();
    assert.ok(message.Text.includes(bear.link), 'the e-mail carries the personal link');
    const detail = await api(BUYER, 'GET', `/api/procurement/rfqs/${rfq.id}`);
    assert.deepEqual(detail.invitations.map((i: any) => i.supplier_code), ['SYN-BEAR', 'SYN-BELT']);
    assert.ok(!JSON.stringify(detail.invitations).includes(tokenOf(bear.link)), 'the token is not stored or shown again');
  });

  it('shows the supplier the items and quantities, never internal prices', async () => {
    const view = await portal('GET', '/invitation', tokenOf(bear.link));
    assert.equal(view.status, 200);
    assert.equal(view.body.reference_no, rfq.reference_no);
    assert.equal(view.body.supplier.code, 'SYN-BEAR');
    assert.equal(view.body.state, 'active');
    assert.equal(view.body.organisation, 'Meridian Industrial Group');
    assert.deepEqual(view.body.lines.map((l: any) => l.sku), ['BRG-6205', 'BELT-CONV-18']);
    assert.ok(view.body.lines.every((l: any) => !('unit_cost' in l)), 'no catalogue prices');
    const opened = await api(BUYER, 'GET', `/api/procurement/rfqs/${rfq.id}`);
    assert.ok(opened.invitations.find((i: any) => i.supplier_code === 'SYN-BEAR').opened_at);
  });

  it('refuses missing, malformed and unknown tokens with the same answer', async () => {
    assert.equal((await portal('GET', '/invitation', null)).status, 404);
    assert.equal((await portal('GET', '/invitation', 'not-a-token')).status, 404);
    assert.equal((await portal('GET', '/invitation', 'A'.repeat(43))).status, 404);
    assert.equal((await portal('POST', '/quotation', 'A'.repeat(43), { lines: [{ line_no: 1, unit_cost: 1 }, { line_no: 2, unit_cost: 1 }] })).status, 404);
    // A staff token is not a credential for the portal, and the portal is not a way into the API.
    const res = await fetch(`${config.gatewayUrl}/portal/invitation`, { headers: { authorization: `Bearer ${await tokenFor(BUYER)}` } });
    assert.equal(res.status, 404);
    // Path traversal through the relay is covered by the gateway unit test: fetch normalises '..' before sending.
  });

  it('records the quotation as the supplier, tells the buyer, and lets the supplier change it', async () => {
    assert.equal((await portal('POST', '/quotation', tokenOf(bear.link), { lines: [{ line_no: 1, unit_cost: 30 }] })).status, 400, 'every line must be priced');
    const sent = await portal('POST', '/quotation', tokenOf(bear.link), { lines: [{ line_no: 1, unit_cost: 30 }, { line_no: 2, unit_cost: 150 }], lead_time_days: 9, note: 'Ex works' });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.total_amount, 270);
    const again = await portal('POST', '/quotation', tokenOf(bear.link), { lines: [{ line_no: 1, unit_cost: 29 }, { line_no: 2, unit_cost: 150 }], lead_time_days: 9 });
    assert.equal(again.body.total_amount, 266);
    const detail = await api(BUYER, 'GET', `/api/procurement/rfqs/${rfq.id}`);
    const q = detail.quotations.find((x: any) => x.supplier_code === 'SYN-BEAR');
    assert.equal(q.source, 'supplier_portal');
    assert.equal(Number(q.total_amount), 266);
    assert.ok(detail.invitations.find((i: any) => i.supplier_code === 'SYN-BEAR').submitted_at);
    await waitFor(async () => (await api(BUYER, 'GET', '/api/notification/notifications?limit=50')).find((n: any) => n.subject === `Quotation received for ${rfq.reference_no}`), {
      what: 'the buyer to be notified',
    });
  });

  it('a withdrawn or replaced link stops working at once', async () => {
    await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations/SYN-BELT/revoke`);
    assert.equal((await portal('GET', '/invitation', tokenOf(belt.link))).status, 404);
    const fresh = await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BELT' });
    assert.equal((await portal('GET', '/invitation', tokenOf(fresh.link))).status, 200);
    const replaced = await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/invitations`, { supplier_code: 'SYN-BELT' });
    assert.equal((await portal('GET', '/invitation', tokenOf(fresh.link))).status, 404, 'sending a new link replaces the old one');
    belt = replaced;
  });

  it('closes when the request is awarded', async () => {
    const detail = await api(BUYER, 'GET', `/api/procurement/rfqs/${rfq.id}`);
    await api(BUYER, 'POST', `/api/procurement/rfqs/${rfq.id}/award`, { quotation_id: detail.quotations[0].id });
    const view = await portal('GET', '/invitation', tokenOf(belt.link));
    assert.equal(view.body.state, 'closed');
    assert.equal((await portal('POST', '/quotation', tokenOf(belt.link), { lines: [{ line_no: 1, unit_cost: 1 }, { line_no: 2, unit_cost: 1 }] })).status, 410);
  });

  it('cannot invite for a reply date that has passed', async () => {
    const late = await api(BUYER, 'POST', '/api/procurement/rfqs', {
      title: `Late ${unique()}`, delivery_location: 'MAIN-STORE', respond_by: day(-1), lines: [{ sku: 'BRG-6205', quantity: 1 }], supplier_codes: ['SYN-BEAR'],
    });
    assert.equal((await rawApi(BUYER, 'POST', `/api/procurement/rfqs/${late.id}/invitations`, { supplier_code: 'SYN-BEAR' })).status, 409);
  });
});

describe('Maintenance calendar and checklist', () => {
  let order: any;

  before(async () => {
    const assets = Object.fromEntries((await api(ADMIN, 'GET', '/api/asset/assets?limit=500')).map((a: any) => [a.code, a]));
    const plan = await api(PLANNER, 'POST', '/api/maintenance/planning/pm-plans', {
      code: `CAL-${unique()}`.slice(0, 30), name: 'Calendar test', asset_id: assets['MER-CNC-01'].id, request_type: 'equipment-repair',
      interval_days: 7, lead_days: 0, next_due_on: day(3), checklist: ['Isolate power', 'Inspect guard', 'Test e-stop'],
    });
    const generated = await api(PLANNER, 'POST', `/api/maintenance/planning/pm-plans/${plan.id}/generate`);
    const orders = await api(PLANNER, 'GET', `/api/maintenance/work-orders?asset_id=${assets['MER-CNC-01'].id}&limit=200`);
    order = { ...orders.find((w: any) => w.reference_no === generated.work_order), plan };
  });

  it('shows opened work with its real status and the dates plans will fall due', async () => {
    const cal = await api(PLANNER, 'GET', `/api/maintenance/planning/calendar?from=${day(0)}&to=${day(30)}`);
    const mine = cal.entries.filter((e: any) => e.plan_id === order.plan.id);
    assert.deepEqual(mine[0], { ...mine[0], date: day(3), status: 'open', work_order_id: order.id });
    assert.deepEqual(mine.slice(1).map((e: any) => [e.date, e.status]), [[day(10), 'planned'], [day(17), 'planned'], [day(24), 'planned']]);
    assert.equal((await rawApi(PLANNER, 'GET', `/api/maintenance/planning/calendar?from=${day(0)}&to=${day(90)}`)).status, 400, 'at most 62 days');
    assert.equal((await rawApi(OTHER_ADMIN, 'GET', `/api/maintenance/planning/calendar?from=${day(0)}&to=${day(30)}`)).body.entries?.some((e: any) => e.plan_id === order.plan.id) ?? false, false);
  });

  it('only the assignee ticks the checklist, only while the work is in progress, and every tick is kept', async () => {
    await api(PLANNER, 'POST', `/api/maintenance/work-orders/${order.id}/assign`, { assignee_id: await userId(TECH), assignee_username: TECH });
    let w = await api(TECH, 'GET', `/api/maintenance/work-orders/${order.id}`);
    assert.equal((await rawApi(TECH, 'PUT', `/api/maintenance/work-orders/${order.id}/checklist`, { done: [0], expected_version: w.version })).status, 409, 'not started');
    await api(TECH, 'POST', `/api/maintenance/work-orders/${order.id}/start`);
    w = await api(TECH, 'GET', `/api/maintenance/work-orders/${order.id}`);
    assert.equal((await rawApi(OTHER_TECH, 'PUT', `/api/maintenance/work-orders/${order.id}/checklist`, { done: [0], expected_version: w.version })).status, 403);
    assert.equal((await rawApi(TECH, 'PUT', `/api/maintenance/work-orders/${order.id}/checklist`, { done: [3], expected_version: w.version })).status, 400);
    const saved = await api(TECH, 'PUT', `/api/maintenance/work-orders/${order.id}/checklist`, { done: [2, 0], expected_version: w.version });
    assert.deepEqual(saved.checklist_done, [0, 2]);
    assert.equal((await rawApi(TECH, 'PUT', `/api/maintenance/work-orders/${order.id}/checklist`, { done: [0], expected_version: w.version })).status, 409, 'stale version');
    const list = await api(TECH, 'GET', '/api/maintenance/work-orders?mine=true&status=active');
    assert.deepEqual([list.find((x: any) => x.id === order.id).checklist_ticked, list.find((x: any) => x.id === order.id).checklist_total], [2, 3]);
    await api(TECH, 'POST', `/api/maintenance/work-orders/${order.id}/complete`, { summary: 'Guard inspected, e-stop tested' });
    w = await api(TECH, 'GET', `/api/maintenance/work-orders/${order.id}`);
    assert.ok(w.events.some((e: any) => e.entry_type === 'checklist' && e.message === 'Checklist: 2 of 3 items ticked'));
  });
});

describe('Role administration', () => {
  let tim: any;

  it('lists the people of the caller\'s organisation only, to administrators and auditors', async () => {
    const people = await api(ADMIN, 'GET', '/api/tenant/access/people');
    assert.ok(people.length > 5);
    assert.ok(people.every((p: any) => !['adam.admin', 'alice.applicant', 'pat.platform'].includes(p.username)), 'no one from another tenant or the platform');
    tim = people.find((p: any) => p.username === TECH);
    assert.ok(tim.roles.includes('maintenance_technician'));
    assert.equal((await rawApi(TECH, 'GET', '/api/tenant/access/people')).status, 403);
  });

  it('grants and removes allow-listed roles, and the next sign-in carries them', async () => {
    const granted = await api(ADMIN, 'PUT', `/api/tenant/access/people/${tim.id}/roles`, { roles: [...tim.roles, 'analyst'] });
    assert.deepEqual(granted.added, ['analyst']);
    const res = await fetch(`${config.keycloakUrl}/realms/titan/protocol/openid-connect/token`, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'password', client_id: 'titan-cli', username: TECH, password: config.demoPassword }),
    });
    assert.ok(claimsOf((await res.json()).access_token).realm_access.roles.includes('analyst'));
    const removed = await api(ADMIN, 'PUT', `/api/tenant/access/people/${tim.id}/roles`, { roles: tim.roles });
    assert.deepEqual(removed.removed, ['analyst']);
    await waitFor(async () => (await api(ADMIN, 'GET', `/api/audit/audit?event_type=tenant.user.roles.changed.v1&aggregate_id=${tim.id}&limit=20`)).items.length >= 2, {
      what: 'both role changes in the audit trail',
    });
  });

  it('never grants platform roles, never reaches another tenant, never lets an administrator lock themselves out', async () => {
    assert.equal((await rawApi(ADMIN, 'PUT', `/api/tenant/access/people/${tim.id}/roles`, { roles: ['platform_admin'] })).status, 400);
    const adamId = await userId(OTHER_ADMIN);
    assert.equal((await rawApi(ADMIN, 'PUT', `/api/tenant/access/people/${adamId}/roles`, { roles: ['analyst'] })).status, 404);
    assert.equal((await rawApi(ADMIN, 'PUT', `/api/tenant/access/people/${await userId(ADMIN)}/roles`, { roles: ['analyst'] })).status, 400);
    assert.equal((await rawApi(TECH, 'PUT', `/api/tenant/access/people/${tim.id}/roles`, { roles: ['tenant_admin'] })).status, 403);
  });

  it('records sites from the organisation\'s own structure only', async () => {
    assert.equal((await rawApi(ADMIN, 'PUT', `/api/tenant/access/people/${tim.id}/sites`, { site_codes: ['HBL-TOWER'] })).status, 400, 'a site of another tenant is unknown');
    await api(ADMIN, 'PUT', `/api/tenant/access/people/${tim.id}/sites`, { site_codes: ['MER-PLANT-1'] });
    assert.deepEqual((await api(ADMIN, 'GET', '/api/tenant/access/people')).find((p: any) => p.id === tim.id).site_codes, ['MER-PLANT-1']);
  });
});

describe('Pack builder', () => {
  const manifest = (over: Record<string, unknown> = {}) => ({
    schema_version: 1, id: `test-${unique().toLowerCase()}`.slice(0, 30), version: '1.0.0', name: 'Test water utility', industry: 'Utilities', description: 'Pumping stations',
    requires: { capabilities: ['maintenance'], packs: [] },
    navigation: [{ key: 'pumps', label: 'Pumps', href: '/maintenance/', icon: 'rocket', order: 300 }],
    ...over,
  });
  let draft: any;
  let body: any;

  it('saves a draft with its problems, and will not export it', async () => {
    body = manifest();
    draft = await api(ADMIN, 'POST', '/api/tenant/pack-drafts', { manifest: body });
    assert.equal(draft.valid, false);
    assert.deepEqual(draft.issues.map((i: any) => i.path), ['navigation.0.icon']);
    assert.equal((await rawApi(ADMIN, 'GET', `/api/tenant/pack-drafts/${draft.id}/export`)).status, 409);
  });

  it('exports a fixed draft as the next file for review, with optimistic concurrency', async () => {
    body = { ...body, navigation: [{ ...body.navigation[0], icon: 'wrench' }] };
    const saved = await api(ADMIN, 'PUT', `/api/tenant/pack-drafts/${draft.id}`, { manifest: body, expected_revision: draft.revision });
    assert.equal(saved.valid, true);
    assert.equal((await rawApi(ADMIN, 'PUT', `/api/tenant/pack-drafts/${draft.id}`, { manifest: body, expected_revision: draft.revision })).status, 409);
    const out = await api(ADMIN, 'GET', `/api/tenant/pack-drafts/${draft.id}/export`);
    assert.equal(out.file, `${body.id}/1.0.0.json`);
    assert.equal(out.manifest.navigation[0].icon, 'wrench');
  });

  it('never accepts a released version, and asks a new version for its upgrade path', async () => {
    const reuse = await api(ADMIN, 'POST', '/api/tenant/pack-drafts/check', { manifest: manifest({ id: 'facilities', version: '1.0.0', navigation: [] }) });
    assert.ok(reuse.issues.some((i: any) => i.path === 'version'));
    const next = await api(ADMIN, 'POST', '/api/tenant/pack-drafts/check', { manifest: manifest({ id: 'facilities', version: '1.1.0', navigation: [] }) });
    assert.deepEqual(next.issues.map((i: any) => i.path), ['lifecycle.upgrades_from']);
  });

  it('keeps drafts inside the organisation and away from non-administrators', async () => {
    assert.equal((await rawApi(OTHER_ADMIN, 'GET', `/api/tenant/pack-drafts/${draft.id}`)).status, 404);
    assert.equal((await rawApi(TECH, 'GET', '/api/tenant/pack-drafts')).status, 403);
    // A draft is never installed: the catalogue does not know it.
    assert.equal((await rawApi(ADMIN, 'GET', `/api/tenant/packs/catalog/${body.id}/1.0.0`)).status, 404);
  });
});
