import { z } from 'zod';
import { EventEnvelopeSchema, type EventEnvelope } from './envelope.js';
import { IncidentSourceTypeSchema, SubjectTypeSchema } from './subjects.js';

const uuid = z.uuid();
const ts = z.iso.datetime({ offset: true });
const nullableTs = ts.nullable();

export const SeveritySchema = z.enum(['info', 'warning', 'critical']);
export const QualitySchema = z.enum(['ok', 'out_of_range', 'late', 'future_timestamp']);
export const DecisionSchema = z.enum(['approve', 'reject', 'return']);

/**
 * Event catalog: event type -> payload schema.
 * Adding a field is backwards compatible; removing/renaming requires a new
 * version suffix (e.g. `.v2`) published alongside the old one.
 */
export const EventCatalog = {
  // --- tenant-service ---
  'tenant.created.v1': z.object({ tenant_id: uuid, name: z.string(), slug: z.string() }),
  'tenant.department.created.v1': z.object({ department_id: uuid, code: z.string(), name: z.string() }),
  'tenant.config.updated.v1': z.object({ tenant_id: uuid, keys: z.array(z.string()) }),
  'tenant.site.created.v1': z.object({ site_id: uuid, code: z.string(), name: z.string(), kind: z.string(), parent_id: uuid.nullable() }),
  /** A tenant administrator changed the roles of a person of their organisation (applied in the identity provider). */
  'tenant.user.roles.changed.v1': z.object({ user_id: z.string(), username: z.string(), added: z.array(z.string()), removed: z.array(z.string()), changed_by: z.string() }),
  /** The sites a person works at were recorded (not yet used to filter records). */
  'tenant.user.site_scope.changed.v1': z.object({ user_id: z.string(), username: z.string(), site_codes: z.array(z.string()), changed_by: z.string() }),
  /**
   * A pack was activated, upgraded, reconfigured or re-synchronised for a
   * tenant. `install` carries the templates each owning service installs
   * (idempotently) for that tenant; sections are validated by their owners.
   */
  'tenant.pack.activated.v1': z.object({
    tenant_id: uuid,
    pack_id: z.string(),
    version: z.string(),
    previous_version: z.string().nullable(),
    reason: z.enum(['activated', 'upgraded', 'reconfigured', 'resync']),
    install: z.object({
      workflows: z.array(z.record(z.string(), z.unknown())),
      forms: z.array(z.record(z.string(), z.unknown())),
      asset_categories: z.array(z.record(z.string(), z.unknown())),
      sensor_profiles: z.array(z.record(z.string(), z.unknown())),
      alert_rules: z.array(z.record(z.string(), z.unknown())),
      incident_categories: z.array(z.record(z.string(), z.unknown())),
      request_types: z.array(z.record(z.string(), z.unknown())),
    }),
  }),
  'tenant.pack.deactivated.v1': z.object({ tenant_id: uuid, pack_id: z.string(), version: z.string(), deactivated_by: z.string() }),
  /** Complete entitlement state of a tenant. `revision` only grows, so consumers can ignore stale deliveries. */
  'tenant.entitlements.changed.v1': z.object({
    tenant_id: uuid,
    revision: z.number().int().positive(),
    capabilities: z.array(z.string()),
    packs: z.array(z.object({ id: z.string(), version: z.string() })),
  }),

  // --- case-service ---
  'case.submitted.v1': z.object({
    case_id: uuid,
    reference_no: z.string(),
    form_key: z.string(),
    workflow_key: z.string(),
    applicant_id: z.string(),
    applicant_username: z.string(),
    applicant_email: z.string().nullable(),
    title: z.string(),
    data: z.record(z.string(), z.unknown()),
    submitted_at: ts,
  }),
  'case.resubmitted.v1': z.object({
    case_id: uuid,
    reference_no: z.string(),
    applicant_id: z.string(),
    data: z.record(z.string(), z.unknown()),
    resubmitted_at: ts,
  }),
  'case.cancelled.v1': z.object({ case_id: uuid, reference_no: z.string(), cancelled_by: z.string() }),

  // --- workflow-service ---
  /**
   * Generic process start for any registered subject type, emitted by the
   * service that owns the subject. (Cases and incidents keep their original
   * triggers, `case.submitted.v1` and `incident.created.v1`.)
   */
  'workflow.start.requested.v1': z.object({
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    workflow_key: z.string(),
    reference: z.string(),
    title: z.string(),
    /** Person the process is run for; they can never decide on it themselves. */
    requester_id: z.string().nullable(),
    context: z.record(z.string(), z.unknown()),
  }),
  'workflow.cancel.requested.v1': z.object({ subject_type: SubjectTypeSchema, subject_id: uuid, cancelled_by: z.string() }),
  'workflow.instance.started.v1': z.object({
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    definition_key: z.string(),
    definition_version: z.number().int(),
  }),
  'workflow.task.assigned.v1': z.object({
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    reference: z.string(),
    stage_key: z.string(),
    stage_name: z.string(),
    role: z.string(),
    due_at: nullableTs,
  }),
  'workflow.task.closed.v1': z.object({
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    role: z.string(),
    status: z.enum(['completed', 'cancelled', 'skipped']),
    decision: DecisionSchema.nullable(),
    decided_by: z.string().nullable(),
    assigned_at: ts,
    closed_at: ts,
  }),
  'workflow.decision.approved.v1': z.object({
    decision_id: uuid,
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    decided_by: z.string(),
    decided_by_username: z.string(),
    on_behalf_of: z.string().nullable(),
    comment: z.string().nullable(),
  }),
  'workflow.decision.rejected.v1': z.object({
    decision_id: uuid,
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    decided_by: z.string(),
    decided_by_username: z.string(),
    on_behalf_of: z.string().nullable(),
    comment: z.string().nullable(),
  }),
  'workflow.decision.returned.v1': z.object({
    decision_id: uuid,
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    decided_by: z.string(),
    decided_by_username: z.string(),
    on_behalf_of: z.string().nullable(),
    comment: z.string().nullable(),
  }),
  'workflow.stage.completed.v1': z.object({
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    stage_name: z.string(),
    completed_by: z.string(),
    completed_by_username: z.string(),
    completed_at: ts,
  }),
  'workflow.case.returned.v1': z.object({
    instance_id: uuid,
    case_id: uuid,
    stage_key: z.string(),
    returned_by: z.string(),
    comment: z.string().nullable(),
  }),
  'workflow.case.completed.v1': z.object({
    instance_id: uuid,
    case_id: uuid,
    outcome: z.enum(['approved', 'rejected', 'cancelled']),
    decided_by: z.string().nullable(),
    started_at: ts,
    completed_at: ts,
  }),
  'workflow.instance.completed.v1': z.object({
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    outcome: z.enum(['approved', 'rejected', 'cancelled']),
    started_at: ts,
    completed_at: ts,
  }),
  'workflow.task.escalated.v1': z.object({
    task_id: uuid,
    instance_id: uuid,
    subject_type: SubjectTypeSchema,
    subject_id: uuid,
    stage_key: z.string(),
    role: z.string(),
    escalate_to_role: z.string().nullable(),
    due_at: ts,
    escalated_at: ts,
  }),

  // --- asset-service ---
  'asset.created.v1': z.object({
    asset_id: uuid,
    code: z.string(),
    name: z.string(),
    category: z.string(),
    status: z.string(),
    condition: z.string(),
    parent_id: uuid.nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    next_maintenance_due: nullableTs,
  }),
  'asset.status_changed.v1': z.object({
    asset_id: uuid,
    code: z.string(),
    from: z.string(),
    to: z.string(),
    changed_by: z.string(),
  }),
  'asset.maintenance.updated.v1': z.object({
    asset_id: uuid,
    code: z.string(),
    condition: z.string(),
    last_maintained_at: nullableTs,
    next_maintenance_due: nullableTs,
  }),

  // --- device-service ---
  'device.registered.v1': z.object({
    device_id: uuid,
    serial_no: z.string(),
    name: z.string(),
    device_type: z.string(),
    asset_id: uuid.nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    expected_interval_seconds: z.number().int().positive(),
    sensors: z.array(
      z.object({
        kind: z.string(),
        unit: z.string(),
        min_valid: z.number().nullable(),
        max_valid: z.number().nullable(),
      }),
    ),
  }),
  'device.status_changed.v1': z.object({
    device_id: uuid,
    serial_no: z.string(),
    name: z.string(),
    from: z.string(),
    to: z.string(),
    last_seen_at: nullableTs,
    reason: z.string(),
  }),

  // --- telemetry-service ---
  'telemetry.device.heartbeat.v1': z.object({
    device_id: uuid,
    last_observed_at: ts,
    last_received_at: ts,
  }),
  'telemetry.measurement.accepted.v1': z.object({
    device_id: uuid,
    sensor_kind: z.string(),
    value: z.number(),
    unit: z.string(),
    quality: QualitySchema,
    message_id: z.string(),
    observed_at: ts,
    received_at: ts,
    processed_at: ts,
  }),

  // --- alert-service ---
  'alert.raised.v1': z.object({
    alert_id: uuid,
    kind: z.enum(['threshold', 'device_offline']),
    rule_id: uuid.nullable(),
    rule_name: z.string(),
    device_id: uuid,
    device_name: z.string().nullable(),
    sensor_kind: z.string().nullable(),
    severity: SeveritySchema,
    value: z.number().nullable(),
    threshold: z.number().nullable(),
    operator: z.string().nullable(),
    create_incident: z.boolean(),
    triggered_at: ts,
    /** Category of the incident to open (added in TITAN v3; absent means `general`). */
    incident_category: z.string().nullable().optional(),
    /** Asset the device is attached to, when known (added in TITAN v3). */
    asset_id: uuid.nullable().optional(),
  }),
  'alert.acknowledged.v1': z.object({ alert_id: uuid, acknowledged_by: z.string(), acknowledged_at: ts }),
  'alert.cleared.v1': z.object({ alert_id: uuid, device_id: uuid, value: z.number().nullable(), cleared_at: ts }),

  // --- incident-service ---
  'incident.created.v1': z.object({
    incident_id: uuid,
    reference_no: z.string(),
    title: z.string(),
    severity: SeveritySchema,
    source_type: IncidentSourceTypeSchema,
    source_id: z.string().nullable(),
    device_id: uuid.nullable(),
    created_at: ts,
    // Added in TITAN v3 (optional, so events written before it stay valid).
    category: z.string().optional(),
    asset_id: uuid.nullable().optional(),
    /** Response workflow configured for the category; absent means `incident-response`. */
    workflow_key: z.string().optional(),
  }),
  'incident.acknowledged.v1': z.object({
    incident_id: uuid,
    reference_no: z.string(),
    acknowledged_by: z.string(),
    acknowledged_at: ts,
    created_at: ts,
  }),
  'incident.assigned.v1': z.object({ incident_id: uuid, assignee_id: z.string(), assigned_by: z.string() }),
  'incident.resolved.v1': z.object({
    incident_id: uuid,
    reference_no: z.string(),
    resolved_by: z.string(),
    resolved_at: ts,
    created_at: ts,
  }),

  // --- maintenance-service ---
  'maintenance.request.submitted.v1': z.object({
    request_id: uuid,
    reference_no: z.string(),
    request_type: z.string(),
    /** Industry pack of the request type (added after the first release of these events, so optional). */
    pack_id: z.string().optional(),
    subject_type: z.enum(['maintenance_request', 'service_request']),
    title: z.string(),
    priority: z.string(),
    origin_type: z.string(),
    origin_id: z.string().nullable(),
    asset_id: uuid.nullable(),
    requested_by: z.string().nullable(),
    submitted_at: ts,
  }),
  'maintenance.request.decided.v1': z.object({
    request_id: uuid,
    reference_no: z.string(),
    request_type: z.string(),
    /** Industry pack of the request type (added after the first release of these events, so optional). */
    pack_id: z.string().optional(),
    outcome: z.enum(['approved', 'rejected', 'cancelled']),
    submitted_at: ts,
    decided_at: ts,
  }),
  'maintenance.work_order.created.v1': z.object({
    work_order_id: uuid,
    reference_no: z.string(),
    request_id: uuid,
    request_type: z.string(),
    /** Industry pack of the request type (added after the first release of these events, so optional). */
    pack_id: z.string().optional(),
    title: z.string(),
    priority: z.string(),
    asset_id: uuid.nullable(),
    origin_type: z.string(),
    origin_id: z.string().nullable(),
    created_at: ts,
  }),
  'maintenance.work_order.assigned.v1': z.object({
    work_order_id: uuid,
    reference_no: z.string(),
    assignee_id: z.string(),
    assignee_username: z.string(),
    assigned_by: z.string(),
  }),
  'maintenance.work_order.started.v1': z.object({
    work_order_id: uuid,
    reference_no: z.string(),
    asset_id: uuid.nullable(),
    started_by: z.string(),
    started_at: ts,
  }),
  'maintenance.work_order.completed.v1': z.object({
    work_order_id: uuid,
    reference_no: z.string(),
    request_id: uuid,
    request_type: z.string(),
    /** Industry pack of the request type (added after the first release of these events, so optional). */
    pack_id: z.string().optional(),
    asset_id: uuid.nullable(),
    origin_type: z.string(),
    origin_id: z.string().nullable(),
    /** Asset condition recorded by the technician, when the work was on an asset. */
    condition_after: z.enum(['good', 'fair', 'poor', 'critical']).nullable(),
    labor_hours: z.number().nullable(),
    summary: z.string(),
    completed_by: z.string(),
    completed_by_username: z.string(),
    created_at: ts,
    started_at: nullableTs,
    completed_at: ts,
    /** Parts used, to be booked out of stores by procurement-service (optional: added after the first release). */
    parts: z.array(z.object({ sku: z.string(), quantity: z.number().positive(), location: z.string() })).optional(),
    /** Labour cost at the tenant's rate (optional: added after the first release). */
    labor_cost: z.number().nullable().optional(),
    currency: z.string().optional(),
  }),
  /** An inspection round was completed; each failed item raised a finding request. */
  'maintenance.inspection.completed.v1': z.object({
    round_id: uuid,
    reference_no: z.string(),
    plan_id: uuid,
    plan_code: z.string(),
    asset_id: uuid.nullable(),
    findings: z.number().int().nonnegative(),
    completed_by: z.string(),
    completed_at: ts,
  }),
  'maintenance.work_order.cancelled.v1': z.object({ work_order_id: uuid, reference_no: z.string(), asset_id: uuid.nullable(), cancelled_by: z.string(), reason: z.string() }),

  // --- document-service ---
  'document.created.v1': z.object({
    document_id: uuid,
    reference_no: z.string(),
    title: z.string(),
    document_type: z.string(),
    classification: z.enum(['public', 'internal', 'restricted']),
    retention_class: z.string(),
    links: z.array(z.object({ subject_type: z.string(), subject_id: z.string() })),
    created_by: z.string(),
  }),
  'document.version.added.v1': z.object({
    document_id: uuid,
    version_id: uuid,
    version: z.number().int().positive(),
    filename: z.string(),
    content_type: z.string(),
    size_bytes: z.number().int().nonnegative(),
    sha256: z.string(),
    uploaded_by: z.string(),
  }),
  'document.version.published.v1': z.object({ document_id: uuid, version_id: uuid, version: z.number().int().positive(), approved: z.boolean() }),
  'document.legal_hold.changed.v1': z.object({ document_id: uuid, legal_hold: z.boolean(), changed_by: z.string(), reason: z.string() }),
  'document.disposed.v1': z.object({ document_id: uuid, reference_no: z.string(), retention_class: z.string(), disposed_by: z.string(), versions_removed: z.number().int().nonnegative() }),

  // --- geospatial-service ---
  'geo.zone.created.v1': z.object({ zone_id: uuid, code: z.string(), name: z.string(), zone_type: z.string(), notify_role: z.string().nullable() }),
  /** An incident located (through its asset or device) inside a zone that watches incidents. */
  'geo.incident.in_zone.v1': z.object({
    incident_id: uuid,
    reference_no: z.string(),
    zone_id: uuid,
    zone_code: z.string(),
    zone_name: z.string(),
    latitude: z.number(),
    longitude: z.number(),
  }),

  // --- procurement-service ---
  'procurement.purchase_request.submitted.v1': z.object({
    purchase_request_id: uuid,
    reference_no: z.string(),
    total_amount: z.number(),
    currency: z.string(),
    lines: z.number().int().positive(),
    requested_by: z.string(),
    origin_type: z.string(),
    origin_id: z.string().nullable(),
  }),
  'procurement.purchase_request.decided.v1': z.object({ purchase_request_id: uuid, reference_no: z.string(), outcome: z.enum(['approved', 'rejected', 'cancelled']), decided_at: ts }),
  'procurement.purchase_order.issued.v1': z.object({
    purchase_order_id: uuid,
    reference_no: z.string(),
    purchase_request_id: uuid,
    supplier_id: uuid,
    total_amount: z.number(),
    currency: z.string(),
    issued_at: ts,
  }),
  'procurement.goods.received.v1': z.object({
    purchase_order_id: uuid,
    reference_no: z.string(),
    receipt_id: uuid,
    lines: z.array(z.object({ item_id: uuid, sku: z.string(), quantity: z.number() })),
    fully_received: z.boolean(),
    received_by: z.string(),
    received_at: ts,
  }),
  'procurement.stock.issued.v1': z.object({
    item_id: uuid,
    sku: z.string(),
    quantity: z.number(),
    location: z.string(),
    reference_type: z.string().nullable(),
    reference_id: z.string().nullable(),
    issued_by: z.string(),
    /** Unit cost at the time of issue (optional: added after the first release). */
    unit_cost: z.number().optional(),
    currency: z.string().optional(),
  }),
  /** A request for quotation was awarded; the chosen quotation became a purchase request. */
  'procurement.rfq.awarded.v1': z.object({
    rfq_id: uuid,
    reference_no: z.string(),
    quotation_id: uuid,
    supplier_id: uuid,
    purchase_request_id: uuid,
    total_amount: z.number(),
    lowest: z.boolean(),
    awarded_by: z.string(),
  }),
  /** A supplier was sent a personal link to answer a request for quotation. The link itself is never in an event. */
  'procurement.rfq.invitation.issued.v1': z.object({
    rfq_id: uuid,
    reference_no: z.string(),
    invitation_id: uuid,
    supplier_id: uuid,
    expires_at: ts,
    emailed: z.boolean(),
    issued_by: z.string(),
  }),
  /** A quotation was recorded, by a buyer or by the supplier through the supplier portal. */
  'procurement.quotation.received.v1': z.object({
    rfq_id: uuid,
    reference_no: z.string(),
    quotation_id: uuid,
    supplier_id: uuid,
    total_amount: z.number(),
    currency: z.string(),
    source: z.enum(['buyer', 'supplier_portal']),
  }),
  /** Parts named on a completed work order could not be booked out (not enough stock, or unknown item). */
  'procurement.stock.issue_failed.v1': z.object({ sku: z.string(), quantity: z.number(), location: z.string(), reference_type: z.string(), reference_id: z.string(), reason: z.string() }),
  'procurement.stock.low.v1': z.object({ item_id: uuid, sku: z.string(), name: z.string(), location: z.string(), on_hand: z.number(), reorder_level: z.number() }),

  // --- report-service ---
  'report.generated.v1': z.object({
    report_run_id: uuid,
    definition_id: uuid,
    definition_name: z.string(),
    datasets: z.array(z.string()),
    rows: z.number().int().nonnegative(),
    generated_by: z.string(),
    generated_at: ts,
  }),

  // --- integration-service ---
  /** A verified inbound webhook reported an incident from an external system. incident-service creates it (source `external`). */
  'integration.incident.reported.v1': z.object({
    endpoint_id: uuid,
    endpoint_name: z.string(),
    external_id: z.string(),
    title: z.string(),
    description: z.string(),
    severity: z.enum(['info', 'warning', 'critical']),
    category: z.string().nullable(),
  }),
  'integration.delivery.failed.v1': z.object({ subscription_id: uuid, event_id: uuid, event_type: z.string(), attempts: z.number().int(), error: z.string() }),

  // --- video-service ---
  'video.camera.registered.v1': z.object({ camera_id: uuid, code: z.string(), name: z.string(), asset_id: uuid.nullable(), latitude: z.number().nullable(), longitude: z.number().nullable() }),
  'video.camera.status_changed.v1': z.object({ camera_id: uuid, code: z.string(), from: z.string(), to: z.string() }),
  /** Someone opened a camera's stream: who, which camera and why (CCTV access is audited). */
  'video.session.started.v1': z.object({ session_id: uuid, camera_id: uuid, viewer_id: z.string(), purpose: z.string(), incident_id: uuid.nullable() }),
  'video.marker.created.v1': z.object({ marker_id: uuid, camera_id: uuid, recording_id: uuid.nullable(), incident_id: uuid.nullable(), at: ts, label: z.string(), created_by: z.string() }),

  // --- notification-service ---
  'notification.requested.v1': z
    .object({
      dedupe_key: z.string().min(1),
      channel: z.enum(['in_app', 'email']),
      category: z.string(),
      /** true when the recipient is outside the organisation (e.g. an applicant). */
      external: z.boolean(),
      recipient_user_id: z.string().nullable(),
      recipient_role: z.string().nullable(),
      recipient_address: z.string().nullable(),
      subject: z.string(),
      body: z.string(),
      reference_type: z.string().nullable(),
      reference_id: z.string().nullable(),
    })
    .refine((v) => v.recipient_user_id !== null || v.recipient_role !== null, {
      message: 'a notification needs a recipient user or role',
    }),
  'notification.delivered.v1': z.object({
    notification_id: uuid,
    channel: z.string(),
    category: z.string(),
    attempts: z.number().int(),
  }),
  'notification.failed.v1': z.object({
    notification_id: uuid,
    channel: z.string(),
    category: z.string(),
    attempts: z.number().int(),
    error: z.string(),
  }),

  // --- cross-cutting ---
  'security.access_denied.v1': z.object({
    user_id: z.string(),
    username: z.string(),
    method: z.string(),
    path: z.string(),
    required_roles: z.array(z.string()),
    reason: z.string(),
  }),
} as const;

export type EventType = keyof typeof EventCatalog;
export type EventPayload<T extends EventType> = z.infer<(typeof EventCatalog)[T]>;

export function isKnownEventType(t: string): t is EventType {
  return Object.prototype.hasOwnProperty.call(EventCatalog, t);
}

export class EventValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: unknown,
  ) {
    super(message);
    this.name = 'EventValidationError';
  }
}

/** Validates the envelope and, when the type is catalogued, its payload. */
export function validateEvent(raw: unknown): EventEnvelope {
  const env = EventEnvelopeSchema.safeParse(raw);
  if (!env.success) throw new EventValidationError('invalid event envelope', env.error.issues);
  const e = env.data;
  if (isKnownEventType(e.event_type)) {
    const p = EventCatalog[e.event_type].safeParse(e.payload);
    if (!p.success) throw new EventValidationError(`invalid payload for ${e.event_type}`, p.error.issues);
  }
  return e;
}

export function validatePayload<T extends EventType>(type: T, payload: unknown): EventPayload<T> {
  const p = EventCatalog[type].safeParse(payload);
  if (!p.success) throw new EventValidationError(`invalid payload for ${type}`, p.error.issues);
  return p.data as EventPayload<T>;
}
