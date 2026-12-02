# TITAN progress log

Single source of truth for what exists, what was verified, and what is still open.
"Verified" means the command was actually run in this repository and passed; the evidence is in
`docs/testing/verification-report.md`.

_Last updated: 2026-12-02 (third round on branch `feature/v3-industry-packs`)_

**Status: locally verified development release. Not production-ready, not deployed to any
cluster, not highly available, all data synthetic.**

## Third round (2026-11-30 to 12-02): redesign, four features, demo environment

Same branch, **not committed**. Evidence: `docs/testing/verification-report.md` (third-round
section). Design: ADR-0017 (portal, roles, pack drafts), ADR-0018 (redesign), ADR-0019 (demo).

| Feature | State |
| --- | --- |
| Redesign "operations desk, light" on the unslop tokens (graphite ramp, one accent, weights 400/500, dot-and-word status, IBM Plex), every page | Done; reviewed page by page in screenshots at desktop and phone width |
| Supplier portal: a personal link per invited supplier (only the token's SHA-256 is stored), e-mailed to Mailpit only, public `/portal` relay (two routes, rate and size limits), quotation goes straight onto the request, buyer notified, link can be withdrawn | Done, integration- and browser-tested |
| Maintenance calendar (month grid; agenda on a phone) and "My work" for technicians on a phone; checklist ticks saved on the work order | Done, tested |
| People and roles: a tenant admin grants and withdraws roles through Keycloak's admin API with an audited service identity (`svc-access`); platform roles cannot be granted; site scope recorded | Roles done and tested. **Site scope is recorded, not enforced** |
| Pack builder: drafts checked against what exists (icons, pages, datasets), saved with optimistic concurrency, exported as a manifest | Done, tested. **A draft cannot be installed**; releasing stays a reviewed manifest file (rule 12) |
| Demo environment: compose project `titan-demo`, its own volumes, a 90-day story written through the API and moved onto its days (`npm run demo:start`, `demo:seed`, `demo:dev`) | Done; seeded from empty volumes and reviewed |
| Gateway: a caller who leaves mid-request no longer counts against the service's circuit breaker | Fixed and tested (found while reviewing the demo, below) |
| Test guard: the stack tests refuse to run against the demo environment | Done; checked against both stacks |

| Results (development stack unless stated) | |
| --- | --- |
| Unit | 218 passed (23 files) |
| Pack manifest contract | 67 passed |
| Integration + security + contract (full) | 364 tests, 363 passed; the 1 failure was test data used up by earlier runs, fixed in the test and its file re-run 9/9 twice |
| Round-3 features | 18 passed |
| Browser | 39 passed (full suite) |
| OpenAPI | re-exported, 14 new operations; API contract test passes |

Still open from this round:
- Site scope is not enforced by any service; it is shown as "recorded" on the page.
- `svc-access` holds Keycloak's realm-wide `manage-users` (a `shortcut:`). The service checks the
  `tenant_id` attribute before every change, but Keycloak itself would let that client change
  users of other tenants. A per-tenant realm or fine-grained admin permissions would close it.
- A supplier link is a bearer credential: whoever has the link can quote until it expires or is
  withdrawn.
- The demo's audit trail keeps the real times of the seed (it is immutable by design).

## Second round (2026-11-18): the remaining buildable features

Same branch, **not committed**. Details and evidence: `docs/testing/verification-report.md`
(second-round section), ADR-0016.

| Feature | State |
| --- | --- |
| Maintenance: preventive plans, inspection plans and rounds (findings raise requests), parts used, labour cost, settings | Done, verified |
| Procurement: requests for quotation, quotations and award, cost centres and budgets (over-budget approval stage, pack 1.1.0), parts booked out for work orders | Done, verified |
| E-mail over SMTP to a local catcher (Mailpit, http://localhost:8025) | Done, verified (Test A) |
| Reports as PDF and Excel | Done, verified |
| Live camera view: HLS player plus a local synthetic test stream (video-lab) | Done; the playlist fetch is verified, frame decoding is not (see the report) |
| Digital twin page (platform-core 1.2.0) | Done, browser-tested |
| Geospatial backfill; zones on the GIS map | Done, verified |
| Document full-text search; optional ClamAV scanning (profile `scan`, fails closed) | Search verified; ClamAV unit-tested against a fake daemon only |
| Alertmanager routing (to the local receiver) | Done, verified with a synthetic alert |
| Point-in-time recovery drill | Passed |
| Stepped load test | Run (lab numbers only) |
| Platform guard: one durable consumer per name | Done (found a real event-loss defect) |

| Results | |
| --- | --- |
| Unit | 197 passed (21 files); Python pipeline 18 passed |
| Integration (full) | 343 / 346; the 3 failures were fixed and their files re-run, passing |
| Browser | 33 / 33 |
| PITR drill | passed: 6.1 GB base backup in 56 s, recovered to the target in 7.2 s |
| Helm | lint 0 failures, 115 resources valid |

Still not done, with reasons: see "Not done in this round" in the verification report.

## Six further modules (2026-11-17 / 18)

document, geospatial, procurement, report, integration and video services, as minimum slices
(ADR-0015). Same branch, **not committed**.

| Milestone | State |
| --- | --- |
| Contracts: capabilities `procurement`, `reporting`, `integrations`, `video`; roles records_manager, procurement_officer, storekeeper, security_operator; subject type `document`; 19 events | Done |
| document-service: versions, upload check (signatures, EICAR), review workflow, classification, retention, legal hold, disposal, links | Done, verified |
| geospatial-service: zones, point / radius queries, layers, incidents located in watched zones | Done, verified |
| procurement-service: suppliers, items, stock, purchase requests with approval, orders, receipts, issues, counts, replenishment | Done, verified |
| report-service: definitions over datasets, generation with the caller's token, CSV / HTML, reminders | Done, verified |
| integration-service: signed inbound webhooks to incidents; signed outbound deliveries to allow-listed hosts; local `webhook-sink` | Done, verified |
| video-service: cameras, purpose-logged viewing, recording references, markers on incidents | Done, verified |
| incident-service consumes external reports, zone locations and video markers | Done, verified |
| Gateway: routes, public `/hooks/<id>` relay (rate and size limited), download headers, 8 MB body limit | Done, unit-tested |
| Packs: platform-core 1.1.0 (documents, zones, document-review), procurement-inventory, operational-reporting, integration-hub, video-monitoring | Done, contract-tested |
| Web: Documents, Zones and map, Procurement and stores, Reports, Integrations, Cameras | Done, browser-tested |
| Seed: synthetic suppliers, items, stock, documents, zones, reports, endpoints, subscriptions, cameras (Riverbend, Meridian); 9 demo users | Done; idempotent (second run created 0 records) |
| Compose, DB provisioning, Helm, DR key tables, audit subjects, OpenAPI (20 services) | Done |

### Results of this stage (2026-11-18)

| What | Result |
| --- | --- |
| `npm run build` | pass |
| Node unit tests (container) | 179 passed (19 files) |
| New integration tests (procurement 12, documents and zones 11, integrations / reports / video 16) | 39 passed, run individually against the stack |
| Database isolation of the six new databases (`tests/security/modules-isolation.test.ts`) | 15 passed |
| Full `npm run test:integration` | 322 tests: 300 passed, 7 failed, 15 cancelled. One failure was a test of mine (fixed, re-run 16/16). **All other failures come from the Meridian tenant's packs having been changed outside the seed** on 2026-11-17 08:54 (manufacturing deactivated, public-services activated, by `maya.admin`); the manufacturing and AI-industry tests need the manufacturing pack. Not re-run after that change is resolved |
| Browser tests | 31: 28 passed, 3 failed (2 = Meridian state; 1 = navigation expectation, fixed and re-run); new `modules.spec.ts` 5 of 5 |
| Helm lint / kubeconform | 0 failures / 115 resources valid |
| Restore drill (21 databases) | passed: 335 MB in 152 s, restored and verified in 172 s (report backup-restore-20261118T022015Z) |

### Open items of this stage

1. Decide about Meridian's packs (restore manufacturing and remove public-services, or keep the
   change and adapt the tests), then re-run the full integration and browser suites.
2. Failover and failback drills not re-run; Python unit tests not re-run (Python code unchanged);
   CI not run.
3. Limits by design: ADR-0015, risks S15 to S18, P13, P14.

## TITAN v3: multi-industry evolution (2026-11-16 / 17)

Branch `feature/v3-industry-packs`, from `main` at `c78f461` (v2, committed and pushed by the
user). **Not committed yet.** Design: `docs/architecture/industry-packs.md`, ADR-0011 to 0014.

| Milestone | State |
| --- | --- |
| Baseline before changes | build pass; v2 suite 122 passed, 1 skipped (analytics trend check: stack too young), 0 failed |
| Contracts: capabilities, subject registry, field specs, pack manifest schema, new events | Done, unit-tested |
| Pack registry in tenant-service: catalogue, activation, dependencies, upgrade paths, configuration, deactivation without deletion, history, export/import, workspace, dashboard layouts, sites | Done, verified |
| Entitlements: projection in every Node service, `@RequireCapability`, Python `EntitlementsClient` | Done, verified |
| Workflow subject registry and generic start/cancel events | Done, verified |
| Incident categories, typed origins, asset/site references | Done, verified |
| Asset attribute schemas (versioned), sensor profiles, arbitrary metrics | Done, verified |
| maintenance-service (minimum slice) | Done, verified |
| Packs: platform-core, public-services, disaster-infrastructure, manufacturing 1.0.0 / 1.1.0, facilities | Done, contract-tested |
| Pipeline, analytics dataset registry (11 datasets), AI industry tools | Done, verified |
| Web: workspace navigation and selector, dashboards from packs, work inbox, assets, incidents, maintenance, manufacturing, facilities, pack administration | Done; browser-tested (see results) |
| DR: new database and pack configuration in backup verification | Done; drill result below |
| Helm chart: maintenance-service, new URLs, map tiles as a value | Lint and strict schema validation pass (85 resources); not deployed |
| Docs, CLAUDE.md, README, OpenAPI (14 services, 145 operations) | Done |

### v3 verified results (2026-11-17)

| What | Result |
| --- | --- |
| `npm run build` | pass |
| Node unit tests (container) | 128 passed (13 files) |
| Python unit tests | pipeline 18, analytics 8, AI gateway 70 passed |
| Pack manifest contract test | 32 passed |
| Integration + security + contract (`npm run test:integration`) | 243 passed, 0 failed, 0 skipped (204 s) |
| Browser tests | 26 passed (Chromium; incl. accessibility scan and phone layout of the new pages) |
| Restore drill incl. industry configuration | passed: 15 databases (236 MB) backed up in 102 s, restored and verified in 85.8 s; industry configuration and a maintenance request with its work order present (report backup-restore-20261117T074538Z) |
| Helm lint / kubeconform | 0 failures / 85 resources valid |

### Defects and wrong assumptions found during v3 (all fixed)

1. `pack_id` was added to four existing maintenance event payloads as a required field; events
   already in the stream failed the event contract test. Made optional (backward-compatible),
   and the rule is now in CLAUDE.md (rule 14).
2. Service identities hold no capability, so the case API now refuses them (403) where it
   returned an empty list; the analytics test was updated to the new, stricter behaviour.
3. The web menu is now loaded asynchronously; two browser tests read it without waiting.
4. A pipeline-unit-test and two AI routing tests encoded the old tool list or the wrong fallback.
5. Several tests written in this stage contained assertions that could never fail; they were
   found on review and replaced before being relied on (recorded in the verification report).

### v3 open items (next steps, in order)

1. Review and commit the branch; run the CI workflow (it now also runs the analytics unit tests
   and the manifest contract test).
2. Run the failover and failback drills with maintenance-service in the stack (not re-run in v3).
3. Event-fed entitlements for the Python services (risk S13); per-service installation status.
4. Role provisioning from packs and site-scoped permissions (risk P11).
5. ~~Remaining services~~: done as minimum slices (2026-11-18, above); inspection planning remains.

## Environment

| Item | Found |
| --- | --- |
| OS | Windows 11 Pro 10.0.26200, PowerShell 5.1, ~32 GB RAM, 20 logical CPUs |
| Node.js / npm | 26.13.1 / 11.20.0 |
| Docker | Desktop 29.9.2 (Linux containers, 16 GB assigned), Compose v5.6.1 |
| Kubernetes | `kubectl` client only; no cluster. Helm, kubeconform and OpenTofu were run from containers |
| Host restriction | Windows Application Control blocks unsigned native Node add-ons: vitest, `next dev` and Tailwind run in containers (ADR-0006) |

## Stage status

| Stage | Status | Notes |
| --- | --- | --- |
| 1 Foundation | Done, verified | Monorepo, shared packages, Compose profiles, PostgreSQL (database per service), Keycloak realm, NATS JetStream, gateway |
| 2 Core microservices | Done, verified | tenant, case, workflow, notification, audit |
| 3 Infrastructure operations | Done, verified | asset, device, telemetry, alert, incident; Mosquitto; sensor simulator |
| 4 Integrated business flows | Done, verified | Tests A and B |
| 5 Data and intelligence | Done, verified | data-pipeline (bronze/silver/gold), analytics, ai-gateway (deterministic and local-model modes) |
| 6 Resilience | Done, verified | Outbox/inbox, retries, dead-letter queue, breaker, bulkhead, rate limit; Tests D and G |
| 7 Disaster recovery | Done in the single-host lab | Backup, restore drill, failover drill, failback: all executed with reports. Not regional |
| 8 Kubernetes readiness | Artifacts written and schema-validated | Helm chart, CNPG, NATS, Keycloak, Argo CD, Velero, OpenTofu. **Never deployed** |
| 9 Verification | Done | Results below |
| 10 Finalization | Done | 24 documentation deliverables, README, CI workflow (**never executed**) |

## Services

Implemented (20): tenant, case, workflow, notification, audit, asset, device, telemetry, alert,
incident, maintenance, document, geospatial, procurement, report, integration, video (NestJS);
data-pipeline, analytics, ai-gateway (FastAPI). Plus `apps/gateway`, `apps/web` and the local
`webhook-sink` test receiver. maintenance and the six services added after v3 are minimum
slices (`docs/architecture/service-map.md`, ADR-0014, ADR-0015).

## Verified results (final pass, 2026-11-13, from empty volumes)

| What | Command | Result |
| --- | --- | --- |
| Build of 4 packages, 10 services, gateway | `npm run build` | pass |
| Node unit tests | `npm run test:unit:docker` | 101 passed (10 files) |
| Python unit tests | image `--target unit-test` | pipeline 13 passed; ai-gateway 59 passed |
| Integration + security + contract | `npm run test:integration` | 123 passed, 0 failed, 0 skipped |
| Test E with a real local model | `npm run test:e` with `llama3.2:1b` | 22 passed |
| Browser tests | `npm run test:e2e` | 21 passed, including an automated WCAG A/AA scan of 9 pages |
| Restore drill | `npm run dr:restore-drill` | passed: 14 databases restored and verified in 13.8 s |
| Failover drill | `npm run dr:failover-drill -- --confirm-failover` | passed: RTO 47.8 s, RPO 0 s, 0 of 12 acknowledged writes lost |
| Failback | `npm run dr:failback -- --confirm-failback` | passed: planned outage 57.6 s, no data loss |
| Performance smoke | `node tests/performance/smoke.mjs` | reads p95 ≤ 16 ms; reading → incident p95 380 ms; 0 unexpected errors |
| Dependency audit | `npm audit --omit=dev` | 0 known vulnerabilities (root and web) |
| Kubernetes artifacts | helm lint, kubeconform -strict, tofu validate | valid (80 + 12 resources); not deployed |
| Observability | Prometheus / Grafana / Loki queried | 16 targets up, 7 alert rules, dashboard, logs of 18 services |

The integration suite needed three full runs to reach a clean result; each failure was a
test-timing or test-data assumption, recorded in the verification report.

## Defects found and fixed

Listed in `docs/testing/verification-report.md` ("Defects found by verification and fixed"),
12 entries. The most instructive:

1. Service `/metrics` and `/health` were reachable through the gateway by any signed-in user.
2. DNS lookup starvation in the gateway when a service is stopped (`UV_THREADPOOL_SIZE=32`).
3. The AI workspace page crashed in the browser (an effect returned a promise).
4. The web start script truncated the map tile address; the base map never loaded. The address
   is now the `MAP_TILE_URL` setting (`none` disables external tile requests).
5. Tests asserting immediately on state that follows an event: use the waiting helpers.

## Current local state (for whoever continues)

- Containers running: `core`, `iot`, `analytics`, `ai`, `observability`, `dr-lab`
  (`postgres` is primary, `postgres-dr` is a streaming standby). Ollama is stopped; its models
  (`llama3.2:1b`, `nomic-embed-text`) are kept in the `titan_ollama-data` volume.
- `.env` equals `.env.example` (AI in deterministic mode: `OLLAMA_BASE_URL` points at a host
  Ollama that is not installed).
- Git: repository initialised on `main`, **nothing committed**.
- `infrastructure/disaster-recovery/backups/` (git-ignored) and `reports/` contain artefacts of
  two drill passes: `*T0711*`–`*T0714*` from the first pass, `*T0736*`–`*T0738*` from the final
  pass that the documents cite. The first-pass files can be deleted.
- An empty file `ote` in the repository root existed before this work and was left untouched.

## Open items

Not done, in priority order (details in `docs/risk-register.md` and `docs/roadmap.md`):

1. Commit to version control; run the CI workflow for the first time.
2. Deploy the Helm chart and platform manifests to a staging cluster; fix what that finds.
3. Secrets per role, TLS, production realm without the password-grant client, MFA enforcement,
   NATS authentication, per-device MQTT credentials.
4. Physical backups with WAL to object storage; point-in-time recovery drill; two-cluster
   failover rehearsal with real fencing.
5. OTLP span export; Alertmanager; PostgreSQL and NATS exporters.
6. Automated test for the SLA escalation sweep.
7. Make the map tile address a Helm value (it is fixed in the chart's ConfigMap template).
8. The seven remaining services, starting with document-service.
