// Demo story: about 90 days of SYNTHETIC activity, created through the public API in "time-lapse".
//
//   node scripts/demo/story.mjs --timeline <file>
//
// Every action is a real API call that goes through the normal roles, workflows and events; nothing
// is written to a database directly. The actions run day by day, and before and after each day the
// script records an anchor (real time -> story day) in the timeline file. scripts/demo/retime.mjs
// then moves every timestamp of the seed window onto those days, so the demo has a believable
// history. Run it only in the demo environment (scripts/demo/demo.mjs seed does both steps).
//
// All names, addresses, companies and figures are fictional.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api, ApiError, claimsOf, rawApi, tokenFor, waitFor } from '../lib/titan-client.mjs';

const args = process.argv.slice(2);
const timelineFile = args[args.indexOf('--timeline') + 1];
if (!timelineFile || args.indexOf('--timeline') < 0) {
  console.error('usage: node scripts/demo/story.mjs --timeline <file>');
  process.exit(2);
}
const REPO = fileURLToPath(new URL('../..', import.meta.url));

// --- schedule --------------------------------------------------------------------------

/** @type {{ day: number, label: string, run: () => Promise<void> }[]} */
const steps = [];
const at = (day, label, run) => steps.push({ day: Math.round(day), label, run });
const ids = new Map();
const userId = async (username) => {
  if (!ids.has(username)) ids.set(username, claimsOf(await tokenFor(username)).sub);
  return ids.get(username);
};
/** The calendar date (YYYY-MM-DD) a story day will have once the timeline is applied. */
const storyDate = (day) => new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10);

async function task(user, subjectId, stageKey, role) {
  return waitFor(async () => (await api(user, 'GET', `/api/workflow/tasks?subject_id=${subjectId}`)).find((t) => t.stage_key === stageKey && (!role || t.role === role)) ?? null, {
    timeoutMs: 45_000,
    intervalMs: 300,
    what: `a '${stageKey}' task for ${user}`,
  });
}
async function decide(user, subjectId, stageKey, decision, comment, role) {
  const t = await task(user, subjectId, stageKey, role);
  return api(user, 'POST', `/api/workflow/tasks/${t.id}/decision`, { decision, comment });
}

// --- Riverbend City Council: applications ------------------------------------------------

const APPLICANTS = ['alice.applicant', 'aaron.applicant'];
const PROJECTS = [
  ['Two-storey extension to family home', 'Nadia Rahman', '14 Jalan Kenanga, North Bank', 'residential', 64, 180000],
  ['Corner café fit-out', 'Kopi Tepi Sdn Bhd', '3 Market Lane, Market Quarter', 'commercial', 120, 95000],
  ['Warehouse mezzanine floor', 'Eastside Logistics', 'Unit 9, Eastside Industrial Park', 'industrial', 420, 310000],
  ['Rear kitchen and laundry extension', 'Daniel Lim', '27 Old Bridge Road', 'residential', 38, 72000],
  ['Clinic conversion of shop lot', 'Harmoni Medical Centre', '51 Jalan Pasar, Market Quarter', 'commercial', 210, 420000],
  ['Covered car porch and boundary wall', 'Siti Aminah', '8 Lorong Melur, North Bank', 'residential', 30, 26000],
  ['Cold store extension', 'Riverside Fresh Produce', 'Lot 4, Harbour Road', 'industrial', 650, 780000],
  ['Rooftop solar canopy on office block', 'Greenline Properties', '2 Civic Square', 'commercial', 300, 240000],
  ['New detached house', 'Arjun & Priya Nair', '19 Jalan Cempaka, Upper River', 'residential', 210, 520000],
  ['Workshop for bus depot', 'Riverbend Transit Co', 'Depot Road, Eastside', 'industrial', 800, 1150000],
  ['Childcare centre refurbishment', 'Little Steps Childcare', '6 School Lane, North Bank', 'commercial', 160, 135000],
  ['Second-floor addition', 'Wong Family', '33 Jalan Teratai', 'residential', 95, 210000],
  ['Retail unit subdivision', 'Pavilion Riverside', 'Ground floor, 1 Riverside Walk', 'commercial', 240, 88000],
  ['Flood-resilient ground floor rebuild', 'Marcus Tan', '12 Embankment Row', 'residential', 110, 160000],
  ['Food processing line extension', 'Harbour Seafood Processing', 'Lot 12, Harbour Road', 'industrial', 520, 640000],
  ['Gym fit-out in vacant unit', 'Pulse Fitness', '18 Jalan Pasar', 'commercial', 380, 210000],
  ['Garden studio', 'Elena Kovacs', '4 Hillview Close', 'residential', 24, 31000],
  ['Pharmacy shopfront renovation', 'CareWell Pharmacy', '9 Market Lane', 'commercial', 70, 48000],
];
const EVENTS = [
  ['Riverside Night Market', 'Riverside Walk promenade', 1500],
  ['Charity Fun Run 10K', 'Civic Square to Old Bridge', 900],
  ['Harvest Festival Concert', 'North Bank Park', 2500],
  ['Community Flood-Readiness Fair', 'Riverbend Community Hall', 400],
  ['School Sports Carnival', 'Eastside Stadium', 1200],
  ['Lantern Walk', 'Old Bridge and Embankment Row', 700],
];

// Outcome per application: how far it gets. Earlier submissions finish; recent ones are still in review.
function applicationStory(i, kind, applicant, title, data, submitDay) {
  const ref = {};
  const formKey = kind === 'building' ? 'building-permit' : 'event-permit';
  at(submitDay, `submit ${title}`, async () => {
    const draft = await api(applicant, 'POST', '/api/case/cases', { form_key: formKey, title, data });
    await api(applicant, 'POST', `/api/case/cases/${draft.id}/submit`);
    ref.id = draft.id;
  });
  const recent = submitDay > -20;
  const rejectTechnical = kind === 'building' && i % 6 === 4;
  const stopAt = recent ? ['validation', 'technical_review', 'department_endorsement'][i % 3] : null;
  if (kind === 'building') {
    const stages = [
      ['validation', 'victor.validator', 1, 'Documents complete.'],
      ['technical_review', 'tara.technical', 3, 'Structural and drainage design checked against the flood-resilience code.'],
      ['department_endorsement', 'henry.head', 2, 'Endorsed for the Engineering department.'],
      ['final_approval', 'fiona.final', 2, 'Approved subject to the standard conditions.'],
    ];
    let d = submitDay;
    for (const [stage, reviewer, gap, comment] of stages) {
      if (stage === stopAt) break;
      d += gap + (i % 2);
      if (d > -1) break;
      if (stage === 'technical_review' && rejectTechnical) {
        at(d, `reject ${title}`, () => decide(reviewer, ref.id, stage, 'reject', 'The proposed floor level is below the 100-year flood level for this street; resubmit with a raised slab.'));
        break;
      }
      at(d, `${stage} ${title}`, () => decide(reviewer, ref.id, stage, 'approve', comment));
    }
  } else {
    let d = submitDay + 1;
    if (stopAt === 'validation' || d > -1) return;
    at(d, `validate ${title}`, () => decide('victor.validator', ref.id, 'validation', 'approve', 'Complete.'));
    d += 2;
    if (stopAt || d > -1) return;
    // A parallel stage: both roles approve, each on its own task.
    at(d, `joint review (technical) ${title}`, () => decide('tara.technical', ref.id, 'joint_review', 'approve', 'Traffic and crowd plan acceptable.', 'technical_officer'));
    at(d, `joint review (department) ${title}`, () => decide('henry.head', ref.id, 'joint_review', 'approve', 'Endorsed.', 'department_head'));
    d += 2;
    // The pack's workflow asks for a final approval only for large events (1000 people or more).
    if (d > -1 || Number(data.expected_attendance) < 1000) return;
    at(d, `final ${title}`, () => decide('fiona.final', ref.id, 'final_approval', 'approve', 'Approved. Event organiser to share the marshal plan a week before.'));
  }
}

PROJECTS.forEach(([title, name, address, type, area, cost], i) => {
  const submitDay = -86 + i * 4.6;
  applicationStory(i, 'building', APPLICANTS[i % 2], title, {
    applicant_name: name, site_address: address, project_type: type, floor_area_m2: area, estimated_cost: cost, start_date: storyDate(30 + i * 7), declaration: true,
  }, submitDay);
});
EVENTS.forEach(([name, venue, attendance], i) => {
  const submitDay = -70 + i * 11;
  applicationStory(i, 'event', APPLICANTS[(i + 1) % 2], name, {
    event_name: name, venue, event_date: storyDate(20 + i * 9), expected_attendance: attendance, contact_email: `events${i + 1}@organiser.example.test`,
  }, submitDay);
});

// --- Riverbend: incidents reported by staff ------------------------------------------------

const RIVERBEND_INCIDENTS = [
  [-80, 'Debris blocking the Eastside drainage channel inlet', 'warning', 'flood', 'RB-DR-07', 'Branches and household waste caught on the trash screen after the overnight storm.'],
  [-64, 'North Bank pump station: pump 2 tripped on overcurrent', 'critical', 'flood', 'RB-PS-01', 'Duty pump tripped twice within an hour during high water.'],
  [-51, 'Old Bridge flood gate slow to close during test', 'warning', 'flood', 'RB-FG-01', 'Closing took 7 minutes against a 4-minute target.'],
  [-37, 'Fallen tree across Embankment Row footpath', 'info', 'general', null, 'Reported by a resident through the hotline.'],
  [-22, 'Market Quarter pump station: intake screen damaged', 'warning', 'flood', 'RB-PS-02', 'Two bars of the coarse screen bent; debris passing into the wet well.'],
  [-9, 'Flooded underpass on Depot Road after heavy rain', 'critical', 'flood', null, 'Water 40 cm deep at the lowest point; road closed by police.'],
  [-3, 'Gauging site RB-RG-01 solar panel cover cracked', 'info', 'general', 'RB-RG-01', 'Seen during a routine visit; logger still charging.'],
];
const assetIds = new Map();
async function assetId(user, code) {
  if (!code) return null;
  if (!assetIds.has(code)) for (const a of await api(user, 'GET', '/api/asset/assets?limit=500')) assetIds.set(a.code, a.id);
  return assetIds.get(code) ?? null;
}
RIVERBEND_INCIDENTS.forEach(([day, title, severity, category, asset, description], i) => {
  const ref = {};
  at(day, `incident ${title}`, async () => {
    ref.incident = await api('derek.duty', 'POST', '/api/incident/incidents', { title, description, severity, category, asset_id: await assetId('adam.admin', asset) });
  });
  if (day + 1 <= -1) at(day + (severity === 'critical' ? 0 : 1), `acknowledge ${title}`, () => decide('derek.duty', ref.incident.id, 'acknowledge', 'approve', 'Crew dispatched.'));
  const resolveDay = day + 2 + (i % 3);
  if (resolveDay <= -2) {
    at(resolveDay, `resolve ${title}`, () => decide('irene.commander', ref.incident.id, 'resolve', 'approve', 'Cleared and checked; normal operation restored.'));
    at(resolveDay + 1, `close ${title}`, async () => {
      await waitFor(async () => (await api('irene.commander', 'GET', `/api/incident/incidents/${ref.incident.id}`)).status === 'resolved', { timeoutMs: 20_000, what: 'resolution' });
      const r = await rawApi('irene.commander', 'POST', `/api/incident/incidents/${ref.incident.id}/close`);
      if (r.status >= 400 && r.status !== 403) throw new ApiError(r.status, r.body, 'POST', 'close');
    });
  }
});

// --- Riverbend: stores --------------------------------------------------------------------

async function purchaseFlow(start, buyer, reviewer, budgetHolder, receiver, body, receiveSplit) {
  const ref = {};
  at(start, `purchase request ${body.title}`, async () => {
    ref.pr = await api(buyer, 'POST', '/api/procurement/purchase-requests', body);
  });
  at(start + 1, `review ${body.title}`, () => decide(reviewer, ref.pr.id, 'procurement_review', 'approve', 'Supplier and prices checked.'));
  if (budgetHolder) {
    at(start + 2, `budget ${body.title}`, async () => {
      const t = await waitFor(async () => (await api(budgetHolder, 'GET', `/api/workflow/tasks?subject_id=${ref.pr.id}`)).find((x) => x.stage_key === 'budget_approval') ?? 'none', { timeoutMs: 8_000, what: 'budget task' }).catch(() => 'none');
      if (t !== 'none') await api(budgetHolder, 'POST', `/api/workflow/tasks/${t.id}/decision`, { decision: 'approve', comment: 'Within this year\'s plan.' });
    });
  }
  receiveSplit.forEach(([dayOffset, share], n) => {
    at(start + dayOffset, `receive ${body.title} (${n + 1})`, async () => {
      const pr = await waitFor(async () => {
        const r = await api(receiver, 'GET', `/api/procurement/purchase-requests/${ref.pr.id}`);
        return r.purchase_order ? r : null;
      }, { timeoutMs: 30_000, what: 'the purchase order' });
      const order = await api(receiver, 'GET', `/api/procurement/purchase-orders/${pr.purchase_order.id}`);
      const lines = order.lines
        .map((l) => ({ line_no: l.line_no, quantity: Math.min(Number(l.quantity_ordered) - Number(l.quantity_received), Math.max(1, Math.round(Number(l.quantity_ordered) * share))) }))
        .filter((l) => l.quantity > 0);
      if (lines.length) await api(receiver, 'POST', `/api/procurement/purchase-orders/${order.id}/receive`, { lines, note: n === 0 && receiveSplit.length > 1 ? 'Part delivery' : '' });
    });
  });
}
purchaseFlow(-75, 'sid.stores', 'owen.officer', 'henry.head', 'sid.stores', { title: 'Seal kits for the pump overhaul programme', supplier_code: 'SYN-PUMPS', delivery_location: 'MAIN-DEPOT', cost_centre_code: 'OPS-FLOOD', lines: [{ sku: 'PS-SEAL-KIT', quantity: 6 }], justification: 'Planned overhaul of North Bank and Market Quarter pumps.' }, [[9, 0.5], [16, 1]]);
purchaseFlow(-48, 'sid.stores', 'owen.officer', null, 'sid.stores', { title: 'Sandbags before the monsoon', supplier_code: 'SYN-PUMPS', delivery_location: 'MAIN-DEPOT', cost_centre_code: 'OPS-FLOOD', lines: [{ sku: 'SANDBAG', quantity: 400 }] }, [[5, 1]]);
purchaseFlow(-19, 'sid.stores', 'owen.officer', null, 'sid.stores', { title: 'Replacement sensor batteries', supplier_code: 'SYN-ELEC', delivery_location: 'MAIN-DEPOT', cost_centre_code: 'ENG', lines: [{ sku: 'BATT-12V', quantity: 12 }] }, [[6, 1]]);

// --- Meridian Industrial Group: equipment incidents to repaired machines -----------------------

const MACHINE_FAULTS = [
  [-83, 'MER-CNC-01', 'Spindle vibration above limit on CNC 1', 'warning', 'Vibration 8.4 mm/s on the spindle housing; bearing noise audible.', 'Replaced spindle bearing set; vibration back to 2.1 mm/s on the test cut.', [['BRG-6205', 2]], 3.5, 'tim.technician'],
  [-67, 'MER-CONV-01', 'Outfeed conveyor belt slipping', 'warning', 'Belt slips under load; parts piling at the transfer.', 'Re-tensioned the belt and replaced one worn section.', [['BELT-CONV-18', 1]], 2, 'tess.technician'],
  [-54, 'MER-CNC-02', 'Coolant pump failure on CNC 2', 'critical', 'No coolant flow; machine stopped mid-batch.', 'Replaced the coolant pump impeller and flushed the system.', [['COOLANT-20L', 1]], 4.25, 'tim.technician'],
  [-33, 'MER-CNC-01', 'Axis drive fault alarm on CNC 1', 'warning', 'Intermittent Z-axis drive alarm during rapid moves.', 'Cleaned and reseated the drive connectors; updated drive parameters.', [], 1.75, 'tess.technician'],
  [-16, 'MER-CONV-01', 'Conveyor motor overheating', 'warning', 'Motor housing at 92 °C after two hours of running.', 'Cleaned the cooling fins and replaced the fan cover; 61 °C after a full shift.', [], 1.5, 'tim.technician'],
  [-5, 'MER-CNC-02', 'Tool changer misses pockets on CNC 2', 'warning', 'Tool changer drops tools on pocket 14 roughly once an hour.', null, [], null, 'tess.technician'],
];
MACHINE_FAULTS.forEach(([day, asset, title, severity, description, summary, parts, hours, tech]) => {
  const ref = {};
  at(day, `equipment incident ${title}`, async () => {
    ref.incident = await api('sam.supervisor', 'POST', '/api/incident/incidents', { title, description, severity, category: 'equipment', asset_id: await assetId('maya.admin', asset) });
    ref.request = await waitFor(async () => (await api('paula.planner', 'GET', `/api/maintenance/requests?asset_id=${await assetId('maya.admin', asset)}&limit=100`)).find((r) => r.origin_id === ref.incident.id) ?? null, {
      timeoutMs: 30_000,
      what: 'the automatic repair request',
    });
  });
  at(day, `acknowledge ${title}`, () => decide('sam.supervisor', ref.incident.id, 'acknowledge', 'approve', 'Machine stopped; repair requested.'));
  at(day, `approve repair ${title}`, () => decide('sam.supervisor', ref.request.id, 'supervisor_approval', 'approve', 'Approved: production impact.'));
  at(day, `planning review ${title}`, async () => {
    await decide('paula.planner', ref.request.id, 'planning_review', 'approve', 'Scheduled for the next shift.');
    ref.order = await waitFor(async () => (await api('paula.planner', 'GET', `/api/maintenance/requests/${ref.request.id}`)).work_order ?? null, { timeoutMs: 30_000, what: 'the work order' });
    await api('paula.planner', 'POST', `/api/maintenance/work-orders/${ref.order.id}/assign`, { assignee_id: await userId(tech), assignee_username: tech });
  });
  at(day + 1, `start ${title}`, () => api(tech, 'POST', `/api/maintenance/work-orders/${ref.order.id}/start`));
  if (!summary) return; // still being worked on
  at(day + 1, `complete ${title}`, () =>
    api(tech, 'POST', `/api/maintenance/work-orders/${ref.order.id}/complete`, { summary, labor_hours: hours, condition_after: 'good', parts: parts.map(([sku, quantity]) => ({ sku, quantity })) }),
  );
  at(day + 2, `resolve ${title}`, () => decide('paula.planner', ref.incident.id, 'resolve', 'approve', 'Repair verified on a production run.'));
  at(day + 2, `close ${title}`, async () => {
    await waitFor(async () => (await api('sam.supervisor', 'GET', `/api/incident/incidents/${ref.incident.id}`)).status === 'resolved', { timeoutMs: 20_000, what: 'resolution' });
    await api('sam.supervisor', 'POST', `/api/incident/incidents/${ref.incident.id}/close`);
  });
});

// --- Meridian: facility service requests ---------------------------------------------------

const SERVICE_REQUESTS = [
  [-78, 'rita.requester', 'Air conditioning not cooling in the finance office', 'Finance office, level 3', 'hvac', null, 'Cleaned the condenser coil and topped up refrigerant.', 1.5],
  [-62, 'ravi.requester', 'Leaking tap in level 2 pantry', 'Level 2 pantry', 'plumbing', null, 'Replaced the cartridge and washer.', 0.5],
  [-45, 'rita.requester', 'Flickering lights in meeting room 4', 'Meeting room 4', 'electrical', null, 'Replaced two failed LED drivers.', 1],
  [-29, 'ravi.requester', 'Replace worn carpet tiles at reception', 'Reception', 'other', 6800, 'Replaced 24 carpet tiles.', 6],
  [-11, 'rita.requester', 'Emergency light not lit on stair B', 'Stair B, level 1', 'safety', null, 'Replaced the battery pack; 3-hour test passed.', 0.75],
  [-2, 'ravi.requester', 'Rooftop HVAC unit making a rattling noise', 'Roof, HVAC plant', 'hvac', null, null, null],
];
SERVICE_REQUESTS.forEach(([day, who, title, location, category, cost, summary, hours]) => {
  const ref = {};
  at(day, `service request ${title}`, async () => {
    ref.request = await api(who, 'POST', '/api/maintenance/requests', { request_type: 'facility-service-request', title, details: { location, service_category: category, ...(cost ? { estimated_cost: cost } : {}) } });
  });
  at(day, `facility review ${title}`, () => decide('fred.facilities', ref.request.id, 'facility_review', 'approve', 'Approved.'));
  if (cost) at(day + 2, `budget ${title}`, () => decide('maya.admin', ref.request.id, 'budget_approval', 'approve', 'Approved from the facilities budget.'));
  const d = day + (cost ? 3 : 1);
  if (d > -1) return;
  at(d, `assign ${title}`, async () => {
    ref.order = await waitFor(async () => (await api('fred.facilities', 'GET', `/api/maintenance/requests/${ref.request.id}`)).work_order ?? null, { timeoutMs: 30_000, what: 'the work order' });
    await api('fred.facilities', 'POST', `/api/maintenance/work-orders/${ref.order.id}/assign`, { assignee_id: await userId('tess.technician'), assignee_username: 'tess.technician' });
    await api('tess.technician', 'POST', `/api/maintenance/work-orders/${ref.order.id}/start`);
  });
  if (summary) at(d, `complete ${title}`, () => api('tess.technician', 'POST', `/api/maintenance/work-orders/${ref.order.id}/complete`, { summary, labor_hours: hours }));
});

// --- Meridian: purchasing, sourcing and the supplier portal ----------------------------------

purchaseFlow(-58, 'stan.stores', 'priya.procurement', 'dina.director', 'stan.stores', { title: 'Coolant concentrate for Q3', supplier_code: 'SYN-BEAR', delivery_location: 'MAIN-STORE', cost_centre_code: 'PROD', lines: [{ sku: 'COOLANT-20L', quantity: 6 }] }, [[7, 1]]);
purchaseFlow(-27, 'stan.stores', 'priya.procurement', 'dina.director', 'stan.stores', { title: 'HVAC filters for the head office', supplier_code: 'SYN-HVAC', delivery_location: 'HQ-STORE', cost_centre_code: 'FAC', lines: [{ sku: 'FLT-HVAC-24', quantity: 24 }] }, [[4, 1]]);

{
  const ref = {};
  at(-6, 'open RFQ for conveyor belt sections', async () => {
    ref.rfq = await api('priya.procurement', 'POST', '/api/procurement/rfqs', {
      title: 'Conveyor belt sections for the Line A rebuild', delivery_location: 'MAIN-STORE', cost_centre_code: 'MAINT', respond_by: storyDate(8),
      lines: [{ sku: 'BELT-CONV-18', quantity: 18 }, { sku: 'BRG-6205', quantity: 12 }], supplier_codes: ['SYN-BEAR', 'SYN-BELT'],
    });
  });
  at(-5, 'send supplier portal links', async () => {
    ref.bear = await api('priya.procurement', 'POST', `/api/procurement/rfqs/${ref.rfq.id}/invitations`, { supplier_code: 'SYN-BEAR' });
    ref.belt = await api('priya.procurement', 'POST', `/api/procurement/rfqs/${ref.rfq.id}/invitations`, { supplier_code: 'SYN-BELT' });
  });
  at(-3, 'supplier answers through the portal', async () => {
    const token = ref.bear.link.split('#')[1];
    const gateway = process.env.TITAN_GATEWAY_URL ?? 'http://localhost:8080';
    const res = await fetch(`${gateway}/portal/quotation`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-titan-invitation': token },
      body: JSON.stringify({ lines: [{ line_no: 1, unit_cost: 296 }, { line_no: 2, unit_cost: 37.5 }], lead_time_days: 12, valid_until: storyDate(40), note: 'Price includes delivery to Plant 1. Synthetic quotation.' }),
    });
    if (!res.ok) throw new Error(`portal quotation: ${res.status} ${await res.text()}`);
  });
}

// --- Meridian: planned maintenance and inspections ---------------------------------------------

at(-4, 'open preventive work and inspections that are due', async () => {
  for (const plan of (await api('paula.planner', 'GET', '/api/maintenance/planning/pm-plans')).slice(0, 2)) {
    const r = await rawApi('paula.planner', 'POST', `/api/maintenance/planning/pm-plans/${plan.id}/generate`);
    if (r.status >= 400 && r.status !== 409) throw new ApiError(r.status, r.body, 'POST', 'generate');
  }
  for (const plan of await api('paula.planner', 'GET', '/api/maintenance/planning/inspection-plans')) {
    const r = await rawApi('paula.planner', 'POST', `/api/maintenance/planning/inspection-plans/${plan.id}/generate`);
    if (r.status >= 400 && r.status !== 409) throw new ApiError(r.status, r.body, 'POST', 'generate round');
  }
});
at(-2, 'assign preventive work to technicians; one starts and ticks the checklist', async () => {
  const open = (await api('paula.planner', 'GET', '/api/maintenance/work-orders?status=open&limit=100')).filter((w) => w.origin_type === 'schedule');
  for (const [n, w] of open.entries()) {
    const tech = n % 2 ? 'tess.technician' : 'tim.technician';
    await api('paula.planner', 'POST', `/api/maintenance/work-orders/${w.id}/assign`, { assignee_id: await userId(tech), assignee_username: tech });
    if (n === 0) {
      await api(tech, 'POST', `/api/maintenance/work-orders/${w.id}/start`);
      const detail = await api(tech, 'GET', `/api/maintenance/work-orders/${w.id}`);
      if (detail.checklist.length > 1) await api(tech, 'PUT', `/api/maintenance/work-orders/${w.id}/checklist`, { done: [0], expected_version: detail.version });
    }
  }
});
at(-1, 'fire-safety round done, one finding', async () => {
  const round = (await api('fred.facilities', 'GET', '/api/maintenance/planning/rounds?status=due'))[0];
  if (!round) return;
  const detail = await api('fred.facilities', 'GET', `/api/maintenance/planning/rounds/${round.id}`);
  const results = Object.fromEntries(detail.checklist.map((item, n) => [item.key, item.kind === 'number' ? (item.min ?? 0) : n !== 1]));
  await api('fred.facilities', 'POST', `/api/maintenance/planning/rounds/${round.id}/complete`, { results, notes: 'Exit B2 partly blocked by delivery boxes; moved on the spot, finding raised for a permanent fix.' });
});

// --- Meridian: a pack being written -----------------------------------------------------------

at(-6, 'pack builder draft', async () => {
  await api('maya.admin', 'POST', '/api/tenant/pack-drafts', {
    manifest: {
      schema_version: 1, id: 'water-utility', version: '1.0.0', name: 'Water utility', industry: 'Utilities',
      description: 'Pumping stations, reservoirs and treatment works: incidents, maintenance and stores in the words of a water company.',
      requires: { capabilities: ['maintenance', 'procurement', 'iot'], packs: [] },
      roles: [{ role: 'maintenance_technician', name: 'Network technician', description: 'Repairs pumps, valves and telemetry outstations', permissions: [] }],
      navigation: [
        { key: 'network-maintenance', label: 'Network maintenance', href: '/maintenance/', icon: 'wrench', order: 300 },
        { key: 'my-jobs', label: 'My jobs', href: '/maintenance/my-work/', icon: 'clipboard-check', order: 310 },
      ],
      asset_categories: [{ code: 'PUMP_STATION', name: 'Pumping station', description: 'Wet well, pumps and controls' }],
      incident_categories: [{ key: 'supply-interruption', name: 'Supply interruption', description: 'Customers without water', notify_role: 'duty_officer', response_targets: { critical: 30, warning: 240 } }],
      lifecycle: { upgrades_from: [], changes: ['First draft for review'] },
    },
  });
});

// --- today: runs after the re-timing, so these keep today's real time ---------------------------

const live = [];
live.push(['new application', async () => {
  const draft = await api('alice.applicant', 'POST', '/api/case/cases', {
    form_key: 'building-permit', title: 'Shophouse façade restoration',
    data: { applicant_name: 'Heritage Row Trustees', site_address: '22 Jalan Pasar, Market Quarter', project_type: 'commercial', floor_area_m2: 90, estimated_cost: 140000, start_date: storyDate(45), declaration: true },
  });
  await api('alice.applicant', 'POST', `/api/case/cases/${draft.id}/submit`);
}]);
live.push(['new application, validated', async () => {
  const draft = await api('aaron.applicant', 'POST', '/api/case/cases', {
    form_key: 'building-permit', title: 'Raised ground floor for flood resilience',
    data: { applicant_name: 'Farah Ismail', site_address: '5 Embankment Row', project_type: 'residential', floor_area_m2: 80, estimated_cost: 98000, start_date: storyDate(60), declaration: true },
  });
  await api('aaron.applicant', 'POST', `/api/case/cases/${draft.id}/submit`);
  await decide('victor.validator', draft.id, 'validation', 'approve', 'Documents complete.');
}]);
live.push(['new event application', async () => {
  const draft = await api('aaron.applicant', 'POST', '/api/case/cases', {
    form_key: 'event-permit', title: 'New Year Riverside Countdown',
    data: { event_name: 'New Year Riverside Countdown', venue: 'Riverside Walk promenade', event_date: storyDate(30), expected_attendance: 4000, contact_email: 'countdown@organiser.example.test' },
  });
  await api('aaron.applicant', 'POST', `/api/case/cases/${draft.id}/submit`);
}]);
live.push(['service request this morning', () =>
  api('rita.requester', 'POST', '/api/maintenance/requests', { request_type: 'facility-service-request', title: 'Meeting room 2 projector not powering on', details: { location: 'Meeting room 2', service_category: 'electrical' } }),
]);

if (args.includes('--live')) {
  for (const [label, run] of live) {
    try {
      await run();
      console.log(`  + today: ${label}`);
    } catch (err) {
      console.warn(`  ! today: ${label}: ${err.message}`);
      process.exitCode = 1;
    }
  }
  process.exit();
}

// --- run -------------------------------------------------------------------------------------

/** One block per story day: anchors recorded before and after its actions. */
const timeline = { created_at: new Date().toISOString(), blocks: [], end: null };

async function runBaseSeed() {
  const r = spawnSync(process.execPath, ['scripts/seed.mjs'], { cwd: REPO, stdio: 'inherit', env: process.env });
  if (r.status !== 0) throw new Error('the base seed failed');
}

const days = [...new Set(steps.map((s) => s.day))].sort((a, b) => a - b);
let failures = 0;
console.log(`Demo story: ${steps.length} actions over ${days.length} days`);

{
  const start = Date.now();
  await runBaseSeed();
  timeline.blocks.push({ day: -90, start, end: Date.now() });
}
for (const day of days) {
  const start = Date.now();
  for (const step of steps.filter((s) => s.day === day)) {
    try {
      await step.run();
    } catch (err) {
      failures += 1;
      console.warn(`  ! day ${day}: ${step.label}: ${err.message}`);
    }
  }
  timeline.blocks.push({ day, start, end: Date.now() });
  process.stdout.write(`  day ${day} done\r`);
}
timeline.end = Date.now();
writeFileSync(timelineFile, JSON.stringify(timeline, null, 2));
console.log(`\nDemo story complete: ${steps.length - failures} of ${steps.length} actions; timeline written to ${timelineFile}`);
if (failures) process.exitCode = 1;
