import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '@titan/authentication';
import { Capabilities } from '@titan/contracts';
import { Db, DomainError, Entitlements, localMailer, Outbox, type Q } from '@titan/platform';
import { z } from 'zod';
import { invitationExpiry, invitationState, PORTAL_TOKEN, quotationTotal } from './rules.js';

const PORTAL_URL = (process.env.SUPPLIER_PORTAL_URL ?? 'http://localhost:3000/supplier/').replace(/\/?$/, '/');
const TENANT_URL = (process.env.TENANT_URL ?? 'http://tenant-service:3000').replace(/\/+$/, '');

export const IssueInvitation = z.object({ supplier_code: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/) });

export const PortalQuotation = z.object({
  lines: z.array(z.object({ line_no: z.number().int().positive(), unit_cost: z.number().min(0).max(10_000_000) })).min(1).max(50),
  currency: z.string().regex(/^[A-Z]{3}$/).default('USD'),
  lead_time_days: z.number().int().min(0).max(3650).nullable().default(null),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  note: z.string().max(1000).default(''),
});

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

interface InvitationRow {
  id: string;
  tenant_id: string;
  rfq_id: string;
  supplier_id: string;
  organisation: string;
  expires_at: Date;
  revoked_at: Date | null;
  submitted_at: Date | null;
  reference_no: string;
  title: string;
  delivery_location: string;
  respond_by: string;
  rfq_status: string;
  created_by_id: string;
  supplier_name: string;
  supplier_code: string;
}

/**
 * Supplier portal. A buyer sends an invited supplier a personal link; the supplier opens it
 * without an account and prices the request. The link token is 32 random bytes; only its SHA-256
 * hash is stored, it expires at the end of the reply day and the buyer can revoke it. The token
 * decides the tenant (through a SECURITY DEFINER lookup that returns ids only); nothing in the
 * request does. Suppliers never see internal prices, other suppliers or other requests.
 */
@Injectable()
export class PortalService {
  private readonly mailer = localMailer();

  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Entitlements) private readonly entitlements: Entitlements,
  ) {}

  /** The caller's organisation name, read from tenant-service with the caller's own token. */
  private async organisation(user: Principal): Promise<string> {
    try {
      const r = await fetch(`${TENANT_URL}/tenants/current`, { headers: { authorization: `Bearer ${user.token}` }, signal: AbortSignal.timeout(3_000) });
      if (r.ok) return String(((await r.json()) as { name?: string }).name ?? '');
    } catch {
      // Shown to the supplier only; the request reference is enough without it.
    }
    return '';
  }

  // --- buyer side ------------------------------------------------------------------

  async issue(user: Principal, rfqId: string, input: z.infer<typeof IssueInvitation>) {
    const organisation = await this.organisation(user);
    return this.db.tx(user.tenantId, async (q) => {
      const rfq = await q.maybeOne<{ id: string; reference_no: string; title: string; respond_by: string; status: string }>(
        'SELECT id, reference_no, title, respond_by::text AS respond_by, status FROM rfqs WHERE id = $1 FOR UPDATE',
        [rfqId],
      );
      if (!rfq) throw DomainError.notFound('request for quotation');
      if (rfq.status !== 'open') throw DomainError.conflict('invalid_state', `the request for quotation is ${rfq.status}`);
      const expires = invitationExpiry(rfq.respond_by);
      if (expires.getTime() <= Date.now()) throw DomainError.conflict('expired', 'the reply date has passed; change it before inviting suppliers');
      const supplier = await q.maybeOne<{ id: string; name: string; contact_email: string | null }>(
        'SELECT s.id, s.name, s.contact_email FROM suppliers s JOIN rfq_suppliers r ON r.supplier_id = s.id AND r.rfq_id = $2 WHERE s.code = $1',
        [input.supplier_code, rfqId],
      );
      if (!supplier) throw DomainError.invalid(`supplier '${input.supplier_code}' was not invited to this request for quotation`);

      const token = randomBytes(32).toString('base64url');
      const link = `${PORTAL_URL}#${token}`;
      const invitation = await q.one<{ id: string }>(
        `INSERT INTO rfq_invitations (tenant_id, rfq_id, supplier_id, token_hash, email, organisation, expires_at, issued_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (rfq_id, supplier_id) DO UPDATE
           SET token_hash = EXCLUDED.token_hash, email = EXCLUDED.email, organisation = EXCLUDED.organisation, expires_at = EXCLUDED.expires_at,
               issued_by = EXCLUDED.issued_by, issued_at = now(), opened_at = NULL, revoked_at = NULL
         RETURNING id`,
        [user.tenantId, rfqId, supplier.id, hashToken(token), supplier.contact_email, organisation, expires, user.username],
      );

      // Local mail catcher only (rule 15). Sent before commit so `emailed` is true only if it was.
      let emailed = false;
      if (this.mailer && supplier.contact_email) {
        await this.mailer.send({
          to: supplier.contact_email,
          subject: `Request for quotation ${rfq.reference_no}: ${rfq.title}`,
          body: [
            `Hello ${supplier.name},`,
            '',
            `${organisation || 'A TITAN customer'} asks you to quote for ${rfq.reference_no}, "${rfq.title}".`,
            `Please reply by ${rfq.respond_by}. Open your personal link to see the items and enter your prices:`,
            '',
            link,
            '',
            'The link is personal to your company and stops working after the reply date or if the buyer withdraws it.',
          ].join('\n'),
        });
        emailed = true;
      }

      await this.outbox.emit(q, {
        type: 'procurement.rfq.invitation.issued.v1',
        aggregateType: 'rfq',
        aggregateId: rfqId,
        tenantId: user.tenantId,
        payload: { rfq_id: rfqId, reference_no: rfq.reference_no, invitation_id: invitation.id, supplier_id: supplier.id, expires_at: expires.toISOString(), emailed, issued_by: user.userId },
      });
      // The link is returned once, so a buyer can pass it on when no e-mail was sent.
      return { invitation_id: invitation.id, supplier_code: input.supplier_code, email: supplier.contact_email, emailed, expires_at: expires.toISOString(), link };
    });
  }

  revoke(user: Principal, rfqId: string, supplierCode: string) {
    return this.db.tx(user.tenantId, async (q) => {
      const row = await q.maybeOne<{ id: string }>(
        `UPDATE rfq_invitations i SET revoked_at = now() FROM suppliers s
          WHERE i.rfq_id = $1 AND s.id = i.supplier_id AND s.code = $2 AND i.revoked_at IS NULL RETURNING i.id`,
        [rfqId, supplierCode],
      );
      if (!row) throw DomainError.notFound('active invitation');
      return { invitation_id: row.id, revoked: true };
    });
  }

  listFor(q: Q, rfqId: string) {
    return q.query(
      `SELECT s.code AS supplier_code, s.name AS supplier_name, i.email, i.expires_at, i.issued_by, i.issued_at, i.opened_at, i.submitted_at, i.revoked_at
         FROM rfq_invitations i JOIN suppliers s ON s.id = i.supplier_id WHERE i.rfq_id = $1 ORDER BY s.code`,
      [rfqId],
    );
  }

  // --- supplier side (no user token) ------------------------------------------------

  /** Token -> invitation. Anything unknown, malformed, revoked or of a tenant without procurement is "not found". */
  private async resolve(token: string | undefined): Promise<{ invitationId: string; tenantId: string }> {
    if (!token || !PORTAL_TOKEN.test(token)) throw DomainError.notFound('invitation');
    const row = await this.db.tx(null, (q) =>
      q.maybeOne<{ invitation_id: string; tenant_id: string }>('SELECT invitation_id, tenant_id FROM rfq_invitation_by_token($1)', [hashToken(token)]),
    );
    if (!row) throw DomainError.notFound('invitation');
    if (!(await this.entitlements.has(row.tenant_id, Capabilities.Procurement))) throw DomainError.notFound('invitation');
    return { invitationId: row.invitation_id, tenantId: row.tenant_id };
  }

  private async load(q: Q, invitationId: string, lock: boolean): Promise<InvitationRow> {
    const row = await q.maybeOne<InvitationRow>(
      `SELECT i.id, i.tenant_id, i.rfq_id, i.supplier_id, i.organisation, i.expires_at, i.revoked_at, i.submitted_at,
              r.reference_no, r.title, r.delivery_location, r.respond_by::text AS respond_by, r.status AS rfq_status, r.created_by_id,
              s.name AS supplier_name, s.code AS supplier_code
         FROM rfq_invitations i JOIN rfqs r ON r.id = i.rfq_id JOIN suppliers s ON s.id = i.supplier_id
        WHERE i.id = $1 ${lock ? 'FOR UPDATE OF i, r' : ''}`,
      [invitationId],
    );
    if (!row || row.revoked_at) throw DomainError.notFound('invitation');
    return row;
  }

  async view(token: string | undefined) {
    const { invitationId, tenantId } = await this.resolve(token);
    return this.db.tx(tenantId, async (q) => {
      const inv = await this.load(q, invitationId, false);
      await q.exec('UPDATE rfq_invitations SET opened_at = now() WHERE id = $1 AND opened_at IS NULL', [invitationId]);
      // Quantities and descriptions only: never the buyer's own unit costs.
      const lines = await q.query(
        `SELECT l.line_no, i.sku, i.name, i.unit, l.quantity FROM rfq_lines l JOIN items i ON i.id = l.item_id WHERE l.rfq_id = $1 ORDER BY l.line_no`,
        [inv.rfq_id],
      );
      const quotation = await q.maybeOne(
        `SELECT lines, total_amount, currency, lead_time_days, valid_until::text AS valid_until, note, recorded_at
           FROM quotations WHERE rfq_id = $1 AND supplier_id = $2`,
        [inv.rfq_id, inv.supplier_id],
      );
      return {
        reference_no: inv.reference_no,
        title: inv.title,
        organisation: inv.organisation,
        supplier: { code: inv.supplier_code, name: inv.supplier_name },
        delivery_location: inv.delivery_location,
        respond_by: inv.respond_by,
        expires_at: inv.expires_at,
        state: invitationState(inv, inv.rfq_status),
        lines,
        quotation,
      };
    });
  }

  async submit(token: string | undefined, input: z.infer<typeof PortalQuotation>) {
    const { invitationId, tenantId } = await this.resolve(token);
    return this.db.tx(tenantId, async (q) => {
      const inv = await this.load(q, invitationId, true);
      const state = invitationState(inv, inv.rfq_status);
      if (state !== 'active') throw new DomainError(410, 'gone', state === 'expired' ? 'the reply date has passed' : 'this request for quotation is closed');
      const rfqLines = await q.query<{ line_no: number; quantity: number }>('SELECT line_no, quantity FROM rfq_lines WHERE rfq_id = $1', [inv.rfq_id]);
      const total = quotationTotal(rfqLines.map((l) => ({ line_no: l.line_no, quantity: Number(l.quantity) })), input.lines);
      if (!total.ok) throw DomainError.invalid(total.reason);
      const quotation = await q.one<{ id: string; total_amount: number; currency: string; recorded_at: Date }>(
        `INSERT INTO quotations (tenant_id, rfq_id, supplier_id, lines, total_amount, currency, lead_time_days, valid_until, note, recorded_by, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'supplier_portal')
         ON CONFLICT (rfq_id, supplier_id) DO UPDATE SET lines = EXCLUDED.lines, total_amount = EXCLUDED.total_amount, currency = EXCLUDED.currency,
             lead_time_days = EXCLUDED.lead_time_days, valid_until = EXCLUDED.valid_until, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by,
             recorded_at = now(), source = EXCLUDED.source
         RETURNING id, total_amount, currency, recorded_at`,
        [tenantId, inv.rfq_id, inv.supplier_id, JSON.stringify(input.lines), total.total, input.currency, input.lead_time_days, input.valid_until, input.note, `${inv.supplier_name} (supplier portal)`],
      );
      await q.exec('UPDATE rfq_invitations SET submitted_at = now() WHERE id = $1', [invitationId]);
      await this.outbox.emit(q, {
        type: 'procurement.quotation.received.v1',
        aggregateType: 'rfq',
        aggregateId: inv.rfq_id,
        tenantId,
        payload: { rfq_id: inv.rfq_id, reference_no: inv.reference_no, quotation_id: quotation.id, supplier_id: inv.supplier_id, total_amount: Number(quotation.total_amount), currency: quotation.currency, source: 'supplier_portal' },
      });
      await this.outbox.emit(q, {
        type: 'notification.requested.v1',
        aggregateType: 'rfq',
        aggregateId: inv.rfq_id,
        tenantId,
        payload: {
          // A resubmission is a new notification: the buyer should see that prices changed.
          dedupe_key: `quotation-received:${quotation.id}:${new Date(quotation.recorded_at).getTime()}`,
          channel: 'in_app',
          category: 'procurement.quotation',
          external: false,
          recipient_user_id: inv.created_by_id,
          recipient_role: null,
          recipient_address: null,
          subject: `Quotation received for ${inv.reference_no}`,
          body: `${inv.supplier_name} quoted ${Number(quotation.total_amount).toFixed(2)} ${quotation.currency} through the supplier portal.`,
          reference_type: 'rfq',
          reference_id: inv.rfq_id,
        },
      });
      return { quotation_id: quotation.id, total_amount: Number(quotation.total_amount), currency: quotation.currency, recorded_at: quotation.recorded_at };
    });
  }
}
