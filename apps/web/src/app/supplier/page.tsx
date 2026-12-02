'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button, Field, inputClass, Ref } from '@/components/ui';
import { getConfig } from '@/lib/config';
import { dateTime } from '@/lib/format';

/** A portal answer that is not a success: the message is safe to show to a supplier. */
class PortalError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Calls the gateway's supplier-portal relay. No TITAN token exists here: the personal link token
 * is the only credential and travels in a header, never in a URL the server sees.
 */
async function portal<T>(path: string, token: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${getConfig().gatewayUrl}/portal${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-titan-invitation': token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new PortalError(0, 'The portal cannot be reached right now. Please try again in a few minutes.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new PortalError(res.status, data?.error?.message ?? `Request failed (${res.status})`);
  return data as T;
}

interface Invitation {
  reference_no: string;
  title: string;
  organisation: string;
  supplier: { code: string; name: string };
  delivery_location: string;
  respond_by: string;
  expires_at: string;
  state: 'active' | 'expired' | 'closed';
  lines: { line_no: number; sku: string; name: string; unit: string; quantity: number }[];
  quotation: { lines: { line_no: number; unit_cost: number }[]; total_amount: number; currency: string; lead_time_days: number | null; valid_until: string | null; note: string; recorded_at: string } | null;
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'MYR', 'SGD', 'AUD'];
const amount = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4 sm:px-6">
          <span className="text-[17px] font-medium text-ink">TITAN</span>
          <span className="text-sm text-ink-muted">Supplier portal</span>
        </div>
      </header>
      <main id="main" className="enter mx-auto max-w-3xl px-4 py-10 sm:px-6">{children}</main>
    </div>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-8">
      <h1 className="text-xl font-medium text-ink">{title}</h1>
      <p className="mt-2 text-sm text-ink-secondary">{children}</p>
    </div>
  );
}

function QuoteForm({ token, inv, onSent }: { token: string; inv: Invitation; onSent: () => void }) {
  const previous = inv.quotation;
  const [prices, setPrices] = useState<Record<number, string>>(() =>
    Object.fromEntries((previous?.lines ?? []).map((l) => [l.line_no, String(l.unit_cost)])),
  );
  const [currency, setCurrency] = useState(previous?.currency ?? 'USD');
  const [lead, setLead] = useState(previous?.lead_time_days?.toString() ?? '');
  const [validUntil, setValidUntil] = useState(previous?.valid_until ?? '');
  const [note, setNote] = useState(previous?.note ?? '');
  const total = useMemo(() => inv.lines.reduce((sum, l) => sum + Math.round(Number(l.quantity) * Number(prices[l.line_no] || 0) * 100), 0) / 100, [inv.lines, prices]);
  const complete = inv.lines.every((l) => prices[l.line_no] !== undefined && prices[l.line_no] !== '' && Number(prices[l.line_no]) >= 0);
  const send = useMutation({
    mutationFn: () =>
      portal('/quotation', token, {
        currency,
        lead_time_days: lead === '' ? null : Number(lead),
        valid_until: validUntil || null,
        note,
        lines: inv.lines.map((l) => ({ line_no: l.line_no, unit_cost: Number(prices[l.line_no]) })),
      }),
    onSuccess: onSent,
  });

  return (
    <form className="space-y-6" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}>
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[34rem] text-sm">
          <caption className="sr-only">Items to price</caption>
          <thead className="border-b border-line">
            <tr className="text-left text-xs text-ink-muted">
              <th className="h-10 px-4 font-medium">Item</th>
              <th className="h-10 px-4 text-right font-medium">Quantity</th>
              <th className="h-10 w-40 px-4 text-right font-medium">Unit price</th>
              <th className="h-10 px-4 text-right font-medium">Line total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {inv.lines.map((l) => (
              <tr key={l.line_no}>
                <td className="px-4 py-3">
                  <span className="text-ink">{l.name}</span>
                  <span className="block text-xs text-ink-muted"><Ref>{l.sku}</Ref></span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{Number(l.quantity)} {l.unit}</td>
                <td className="px-4 py-3">
                  <input
                    aria-label={`Unit price for ${l.name}`}
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    required
                    className={`${inputClass} text-right tabular-nums`}
                    value={prices[l.line_no] ?? ''}
                    onChange={(e) => setPrices({ ...prices, [l.line_no]: e.target.value })}
                  />
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-ink-secondary">{prices[l.line_no] ? amount(Number(l.quantity) * Number(prices[l.line_no])) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line">
            <tr>
              <td colSpan={3} className="px-4 py-3 font-medium">Total</td>
              <td className="px-4 py-3 text-right font-medium tabular-nums" aria-live="polite">{amount(total)} {currency}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Currency">{(p) => <select {...p} className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>}</Field>
        <Field label="Delivery time in days">{(p) => <input {...p} type="number" min="0" max="3650" inputMode="numeric" className={inputClass} value={lead} onChange={(e) => setLead(e.target.value)} />}</Field>
        <Field label="Prices valid until">{(p) => <input {...p} type="date" className={inputClass} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />}</Field>
      </div>
      <Field label="Note to the buyer" hint="Optional: conditions, alternatives, minimum order">{(p) => <textarea {...p} rows={3} maxLength={1000} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>

      {send.error && <p role="alert" className="text-sm text-danger">{(send.error as Error).message}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="primary" type="submit" disabled={!complete || send.isPending}>{send.isPending ? 'Sending…' : previous ? 'Send updated quotation' : 'Send quotation'}</Button>
        <p className="text-xs text-ink-muted">You can change your quotation until {inv.respond_by}.</p>
      </div>
    </form>
  );
}

export default function SupplierPortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // The token is in the fragment (#...), which browsers never send to a server.
  useEffect(() => setToken(window.location.hash.replace(/^#/, '')), []);
  useEffect(() => {
    document.title = 'Supplier portal · TITAN';
  }, []);
  const inv = useQuery({ queryKey: ['portal', token], queryFn: () => portal<Invitation>('/invitation', token!), enabled: !!token, retry: false });

  if (token === null || (token && inv.isPending)) return <Frame><p className="text-sm text-ink-muted">Loading…</p></Frame>;
  if (!token) return <Frame><Message title="Open the link from your invitation">This page needs the personal link the buyer sent you.</Message></Frame>;
  if (inv.error) {
    const e = inv.error as PortalError;
    return (
      <Frame>
        {e.status === 404 ? (
          <Message title="This link does not work">It may have been withdrawn, or replaced by a newer link. Please ask the buyer for a new one.</Message>
        ) : (
          <Message title="Something went wrong">{e.message}</Message>
        )}
      </Frame>
    );
  }
  const i = inv.data!;
  return (
    <Frame>
      <p className="text-sm text-ink-muted">{i.organisation || 'Request for quotation'} · <Ref>{i.reference_no}</Ref></p>
      <h1 className="mt-1 text-2xl font-medium text-ink">{i.title}</h1>
      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-ink-muted">For</dt><dd className="text-ink">{i.supplier.name}</dd></div>
        <div><dt className="text-xs text-ink-muted">Reply by</dt><dd className="text-ink">{i.respond_by}</dd></div>
        <div><dt className="text-xs text-ink-muted">Deliver to</dt><dd className="text-ink"><Ref>{i.delivery_location}</Ref></dd></div>
      </dl>
      <div className="mt-8">
        {sent && (
          <p role="status" className="mb-6 rounded-xl bg-raised p-4 text-sm text-ink">
            Thank you. Your quotation has reached the buyer{i.quotation ? ` (received ${dateTime(i.quotation.recorded_at)})` : ''}.
          </p>
        )}
        {i.state === 'active' ? (
          <QuoteForm token={token} inv={i} onSent={() => { setSent(true); void inv.refetch(); }} />
        ) : (
          <Message title={i.state === 'expired' ? 'The reply date has passed' : 'This request is closed'}>
            {i.quotation ? `Your quotation of ${amount(Number(i.quotation.total_amount))} ${i.quotation.currency} was received.` : 'No quotation was received through this link.'}
          </Message>
        )}
      </div>
      <p className="mt-12 text-xs text-ink-muted">Development release: this portal and its records are synthetic and run on a local machine.</p>
    </Frame>
  );
}
