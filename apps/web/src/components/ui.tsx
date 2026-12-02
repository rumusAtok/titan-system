'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowUp, Columns3, Inbox, Lock, PlugZap, RefreshCw } from 'lucide-react';
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { titleCase } from '@/lib/format';

// --- layout primitives ---------------------------------------------------------

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] font-medium leading-9 text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, description, actions, children, className = '', padded = true }: { title?: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  const headingId = useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className={`rounded-xl border border-line bg-surface ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            {title && (
              <h2 id={headingId} className="text-sm font-medium text-ink">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-xs text-ink-muted">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info';

// Status reads as a small dot plus a word: the colour carries the meaning, the text keeps it readable.
const DOT: Record<Tone, string> = { neutral: 'bg-slate-400', ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', info: 'bg-brand-600' };

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-ink-secondary">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden="true" />
      {children}
    </span>
  );
}

/** A record reference (INC-2026-000139, PR-2026-000004 …), set like a logbook stamp. */
export function Ref({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap font-mono text-[13px] tracking-normal">{children}</span>;
}

const STATUS_TONE: Record<string, Tone> = {
  // cases / workflow
  draft: 'neutral', submitted: 'info', in_review: 'info', returned: 'warn', approved: 'ok', rejected: 'danger', cancelled: 'neutral',
  running: 'info', pending: 'warn', completed: 'ok', approve: 'ok', reject: 'danger', return: 'warn',
  // incidents / alerts
  open: 'danger', acknowledged: 'warn', resolved: 'ok', closed: 'neutral', active: 'danger', cleared: 'ok',
  critical: 'danger', warning: 'warn', info: 'info',
  // devices / assets / services
  online: 'ok', offline: 'danger', registered: 'neutral', decommissioned: 'neutral',
  planned: 'neutral', under_maintenance: 'warn', retired: 'neutral', good: 'ok', fair: 'info', poor: 'warn',
  ok: 'ok', degraded: 'warn', unavailable: 'danger', unreachable: 'danger', sent: 'ok', failed: 'danger',
  succeeded: 'ok', executed: 'ok', expired: 'neutral',
  // work orders
  assigned: 'info', in_progress: 'warn',
};

/** Status shown as text plus colour, never colour alone. */
/** `tones` overrides the shared mapping where a word means something else (an open quotation request is not an alarm). */
export function StatusBadge({ status, tones }: { status: string | null | undefined; tones?: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> }) {
  if (!status) return <Badge>—</Badge>;
  return <Badge tone={tones?.[status] ?? STATUS_TONE[status] ?? 'neutral'}>{titleCase(status)}</Badge>;
}

export function Button({ variant = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' }) {
  const styles = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 border-transparent',
    secondary: 'bg-surface text-ink hover:bg-raised border-line',
    danger: 'bg-surface text-danger hover:bg-red-50 border-line',
    ghost: 'bg-transparent text-ink-secondary hover:bg-raised hover:text-ink border-transparent',
  }[variant];
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${styles} ${className}`}
    />
  );
}

/** A stat is a number: a label, the figure, and what it compares to. A dot marks a figure that needs attention. */
export function Stat({ label, value, hint, tone = 'neutral' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <dt className="flex items-center gap-1.5 text-[13px] text-ink-secondary">
        {(tone === 'danger' || tone === 'warn') && <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} aria-hidden="true" />}
        {label}
      </dt>
      <dd className="mt-2">
        <span className="block text-[28px] font-medium leading-8 tabular-nums text-ink" data-stat-value>{value}</span>
        {hint && <span className="mt-1.5 block text-xs text-ink-muted">{hint}</span>}
      </dd>
    </div>
  );
}

/** Marks a panel whose figures come from synthetic (simulated) data. */
export function SimulatedTag() {
  return (
    <span title="Generated by the sensor simulator; not real measurements" className="text-xs text-ink-muted">
      Simulated sensors
    </span>
  );
}

// --- states ---------------------------------------------------------------------

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 p-4 text-sm text-ink-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-ink-muted" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-12 text-center">
      <Inbox className="h-5 w-5 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <div className="max-w-md text-sm text-ink-muted">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, what = 'This information' }: { error: unknown; onRetry?: () => void; what?: string }) {
  const e = error instanceof ApiError ? error : null;
  if (e?.isForbidden) {
    return (
      <div role="alert" data-state="unauthorized" className="flex flex-col items-center gap-1 px-4 py-10 text-center">
        <Lock className="h-5 w-5 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
        <p className="text-sm font-medium text-ink">Not authorised</p>
        <p className="max-w-md text-sm text-ink-muted">Your role does not include access to this. Ask a tenant administrator if you need it.</p>
      </div>
    );
  }
  if (e?.isUnavailable) {
    return (
      <div role="alert" data-state="degraded" className="flex flex-col items-center gap-2 px-4 py-10 text-center">
        <PlugZap className="h-5 w-5 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
        <p className="text-sm font-medium text-ink">Not reachable right now</p>
        <p className="max-w-md text-sm text-ink-muted">{what} comes from a service that is not answering. Everything else keeps working.</p>
        {onRetry && (
          <Button onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Retry
          </Button>
        )}
      </div>
    );
  }
  return (
    <div role="alert" data-state="error" className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <AlertTriangle className="h-5 w-5 text-danger" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-sm font-medium text-ink">Something went wrong</p>
      <p className="max-w-md text-sm text-ink-muted">{error instanceof Error ? error.message : 'Unexpected error'}</p>
      {e?.correlationId && <p className="font-mono text-xs text-ink-muted">Reference: {e.correlationId}</p>}
      {onRetry && (
        <Button onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Retry
        </Button>
      )}
    </div>
  );
}

/** Renders loading / error / unauthorised / degraded states for a query, otherwise its data. */
export function QueryView<T>({ query, children, what, isEmpty, empty }: { query: UseQueryResult<T>; children: (data: T) => ReactNode; what?: string; isEmpty?: (data: T) => boolean; empty?: ReactNode }) {
  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} what={what} />;
  if (isEmpty?.(query.data)) return <>{empty ?? <EmptyState title="Nothing to show yet" />}</>;
  return <>{children(query.data)}</>;
}

export function InlineError({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const details = Array.isArray(e?.details) ? (e!.details as Array<{ field?: string; path?: string; message: string }>) : [];
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50/60 px-3 py-2.5 text-sm text-danger">
      <p className="font-medium">{error instanceof Error ? error.message : 'Request failed'}</p>
      {details.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {details.map((d, i) => (
            <li key={i}>
              {(d.field ?? d.path) && <span className="font-medium">{titleCase(d.field ?? d.path)}: </span>}
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- forms ----------------------------------------------------------------------

const INPUT = 'block h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 hover:border-slate-300 disabled:bg-raised [&:is(textarea)]:h-auto [&:is(textarea)]:py-2';

export function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: (props: { id: string; 'aria-describedby'?: string; required?: boolean }) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
        {required && (
          <span className="text-red-700" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </label>
      {children({ id, 'aria-describedby': hint ? hintId : undefined, required })}
      {hint && (
        <p id={hintId} className="mt-1.5 text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export const inputClass = INPUT;

// --- dialog ---------------------------------------------------------------------

/** Modal built on the native <dialog> element (focus trapping and Escape handling come with it). */
export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onCancel={onClose} className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl border border-line p-0 shadow-[0_8px_24px_rgba(0,0,0,0.08)] backdrop:bg-slate-900/30">
      <div className="border-b border-line px-6 py-4">
        <h2 id={titleId} className="text-base font-medium text-ink">
          {title}
        </h2>
      </div>
      <div className="px-6 py-5">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t border-line bg-raised px-6 py-3">{footer}</div>}
    </dialog>
  );
}

// --- data table -----------------------------------------------------------------

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Value used for sorting and for the text filter. Omit to make the column unsortable. */
  value?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right';
  /** Hidden until the user enables it in the column chooser. */
  defaultHidden?: boolean;
}

/**
 * Table with a text filter, sortable columns and a column chooser.
 * Rows are plain <tr>; when `onRowOpen` is given the first cell holds a real
 * button, so the row is reachable and operable from the keyboard.
 */
export function DataTable<T>({ caption, columns, rows, rowKey, onRowOpen, filterPlaceholder = 'Filter…', toolbar, emptyTitle = 'No matching records', pageSize = 25 }: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowOpen?: (row: T) => void;
  filterPlaceholder?: string;
  toolbar?: ReactNode;
  emptyTitle?: string;
  pageSize?: number;
}) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.key)));
  const [page, setPage] = useState(0);
  const filterId = useId();

  const visible = columns.filter((c) => !hidden.has(c.key));
  const processed = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    let out = needle ? rows.filter((r) => columns.some((c) => c.value && String(c.value(r) ?? '').toLowerCase().includes(needle))) : rows;
    const column = sort && columns.find((c) => c.key === sort.key);
    if (sort && column?.value) {
      out = [...out].sort((a, b) => {
        const x = column.value!(a) ?? '';
        const y = column.value!(b) ?? '';
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
      });
    }
    return out;
  }, [rows, columns, filter, sort]);

  const pages = Math.max(1, Math.ceil(processed.length / pageSize));
  const current = Math.min(page, pages - 1);
  const shown = processed.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <label htmlFor={filterId} className="sr-only">
          Filter {caption}
        </label>
        <input id={filterId} type="search" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} placeholder={filterPlaceholder} className={`${INPUT} max-w-xs`} />
        {toolbar}
        <details className="relative ml-auto">
          <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-ink-secondary transition-colors hover:bg-raised">
            <Columns3 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Columns
          </summary>
          <fieldset className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-line bg-surface p-2 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <legend className="sr-only">Visible columns</legend>
            {columns.map((c) => (
              <label key={c.key} className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm hover:bg-raised">
                <input
                  type="checkbox"
                  checked={!hidden.has(c.key)}
                  disabled={!hidden.has(c.key) && visible.length === 1}
                  onChange={() => setHidden((prev) => { const next = new Set(prev); if (next.has(c.key)) next.delete(c.key); else next.add(c.key); return next; })}
                />
                {c.header}
              </label>
            ))}
          </fieldset>
        </details>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable table">
        <table className="min-w-full divide-y divide-line text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {visible.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined} className={`whitespace-nowrap px-5 py-2.5 text-xs font-medium text-ink-muted ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                    {c.value ? (
                      <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setSort(active ? (sort!.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>
                        {c.header}
                        {active && (sort!.dir === 1 ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((row) => (
              <tr key={rowKey(row)} className="transition-colors duration-150 hover:bg-raised">
                {visible.map((c, i) => (
                  <td key={c.key} className={`h-11 px-5 py-2.5 align-middle ${c.align === 'right' ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>
                    {i === 0 && onRowOpen ? (
                      <button type="button" onClick={() => onRowOpen(row)} className="text-left font-medium text-ink underline-offset-4 hover:text-brand-700 hover:underline">
                        {c.cell(row)}
                      </button>
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {processed.length === 0 && <EmptyState title={rows.length === 0 ? emptyTitle : 'No records match the filter'} />}
      <div className="flex items-center justify-between border-t border-line px-5 py-2.5 text-xs text-ink-muted">
        <span aria-live="polite">
          {processed.length} of {rows.length} record{rows.length === 1 ? '' : 's'}
        </span>
        {pages > 1 && (
          <span className="flex items-center gap-2">
            <Button variant="ghost" disabled={current === 0} onClick={() => setPage(current - 1)}>
              Previous
            </Button>
            Page {current + 1} of {pages}
            <Button variant="ghost" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
              Next
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}

export function KeyValue({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-ink-muted">{k}</dt>
          <dd className="mt-1 break-words text-sm text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
