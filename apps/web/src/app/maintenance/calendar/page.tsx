'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { RoundDialog } from '@/components/maintenance';
import { Button, Card, PageHeader, QueryView, Ref } from '@/components/ui';
import { api } from '@/lib/api';
import { titleCase } from '@/lib/format';

interface Entry {
  date: string;
  kind: 'preventive' | 'inspection';
  status: string;
  plan_id: string;
  code: string;
  title: string;
  asset_code: string | null;
  reference_no: string | null;
  work_order_id: string | null;
  round_id: string | null;
  assignee: string | null;
}

const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Monday-first weeks covering the month (UTC dates, as the service stores them). */
function monthGrid(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month, 1));
  const start = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * DAY_MS);
  const last = new Date(Date.UTC(year, month + 1, 0));
  const end = new Date(last.getTime() + (6 - ((last.getUTCDay() + 6) % 7)) * DAY_MS);
  const days: string[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) days.push(iso(new Date(t)));
  return days;
}

/** Marker colour: done is quiet, overdue or open work stands out, planned dates are outlined. */
function marker(e: Entry, today: string): string {
  if (e.status === 'completed') return 'bg-ok';
  if (e.status === 'cancelled' || e.status === 'skipped') return 'bg-slate-300';
  if (e.status === 'planned') return 'border border-slate-400 bg-surface';
  if (e.date < today) return 'bg-danger';
  return 'bg-brand-600';
}

function statusText(e: Entry, today: string): string {
  if (e.status === 'planned') return 'Planned';
  if (e.status === 'due' && e.date < today) return 'Overdue';
  if (['open', 'assigned', 'in_progress'].includes(e.status) && e.date < today) return `${titleCase(e.status)}, overdue`;
  return titleCase(e.status);
}

function EntryLine({ e, today, onRound, compact }: { e: Entry; today: string; onRound: (id: string) => void; compact: boolean }) {
  const body = (
    <>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${marker(e, today)}`} aria-hidden="true" />
      <span className="min-w-0">
        <span className={`block text-ink ${compact ? 'truncate text-xs' : 'text-sm'}`}>{e.title}</span>
        {!compact && (
          <span className="block text-xs text-ink-muted">
            {e.kind === 'preventive' ? 'Preventive' : 'Inspection'} · {statusText(e, today)}
            {e.asset_code ? <> · <Ref>{e.asset_code}</Ref></> : null}
            {e.assignee ? ` · ${e.assignee}` : ''}
          </span>
        )}
      </span>
    </>
  );
  const cls = 'flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-raised';
  const label = `${e.title}, ${e.kind}, ${statusText(e, today)}, ${e.date}`;
  if (e.work_order_id) return <Link href={`/maintenance/order/?id=${e.work_order_id}`} className={cls} aria-label={label} title={compact ? label : undefined}>{body}</Link>;
  if (e.round_id) return <button type="button" onClick={() => onRound(e.round_id!)} className={cls} aria-label={label} title={compact ? label : undefined}>{body}</button>;
  return <div className={`${cls} hover:bg-transparent`} title={compact ? label : undefined}>{body}</div>;
}

export default function MaintenanceCalendarPage() {
  const now = new Date();
  const today = iso(now);
  const [cursor, setCursor] = useState({ year: now.getUTCFullYear(), month: now.getUTCMonth() });
  const [round, setRound] = useState<string | null>(null);
  const days = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const from = days[0]!;
  const to = days[days.length - 1]!;
  const calendar = useQuery({ queryKey: ['maintenance', 'calendar', from, to], queryFn: () => api<{ entries: Entry[] }>(`/api/maintenance/planning/calendar?from=${from}&to=${to}`) });
  const monthName = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const move = (delta: number) => setCursor(({ year, month }) => ({ year: year + Math.floor((month + delta) / 12), month: (((month + delta) % 12) + 12) % 12 }));
  const inMonth = (d: string) => Number(d.slice(5, 7)) - 1 === cursor.month;

  return (
    <>
      <PageHeader
        title="Maintenance calendar"
        description="Preventive work and inspections by the day they fall due. Planned dates show what the plans will open next; nothing exists for them yet."
        actions={<span className="flex gap-2"><Link className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-raised" href="/maintenance/my-work/">My work</Link><Link className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-raised" href="/maintenance/planning/">Plans</Link></span>}
      />
      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="text-base font-medium text-ink" aria-live="polite">{monthName}</h2>
          <div className="flex items-center gap-1">
            <Button variant="ghost" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></Button>
            <Button onClick={() => setCursor({ year: now.getUTCFullYear(), month: now.getUTCMonth() })}>Today</Button>
            <Button variant="ghost" onClick={() => move(1)} aria-label="Next month"><ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></Button>
          </div>
        </div>
        <QueryView query={calendar} what="The maintenance calendar">
          {(data) => {
            const byDay = new Map<string, Entry[]>();
            for (const e of data.entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
            const agenda = days.filter((d) => inMonth(d) && byDay.has(d));
            return (
              <>
                {/* Month grid from medium screens up */}
                <div className="hidden md:block">
                  <div className="grid grid-cols-7 border-b border-line">
                    {WEEKDAYS.map((w) => <div key={w} className="px-3 py-2 text-xs text-ink-muted">{w}</div>)}
                  </div>
                  <div className="grid grid-cols-7">
                    {days.map((d, i) => {
                      const list = byDay.get(d) ?? [];
                      return (
                        <div key={d} className={`min-h-28 border-line p-1.5 ${i % 7 !== 6 ? 'border-r' : ''} ${i < days.length - 7 ? 'border-b' : ''} ${inMonth(d) ? '' : 'bg-canvas'}`}>
                          <div className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs tabular-nums ${d === today ? 'bg-ink text-white' : inMonth(d) ? 'text-ink-secondary' : 'text-ink-muted'}`}>{Number(d.slice(8))}</div>
                          {list.slice(0, 3).map((e) => <EntryLine key={`${e.kind}-${e.plan_id}-${e.date}`} e={e} today={today} onRound={setRound} compact />)}
                          {list.length > 3 && <p className="px-1.5 text-xs text-ink-muted">{list.length - 3} more</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
                {/* Agenda on phones */}
                <div className="md:hidden">
                  {agenda.length === 0 && <p className="px-5 py-8 text-sm text-ink-muted">Nothing falls due this month.</p>}
                  <ol className="divide-y divide-line">
                    {agenda.map((d) => (
                      <li key={d} className="px-4 py-3">
                        <p className={`mb-1 text-xs ${d === today ? 'font-medium text-ink' : 'text-ink-muted'}`}>
                          {new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{d === today ? ' · today' : ''}
                        </p>
                        {byDay.get(d)!.map((e) => <EntryLine key={`${e.kind}-${e.plan_id}-${e.date}`} e={e} today={today} onRound={setRound} compact={false} />)}
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-5 py-3 text-xs text-ink-muted">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-600" aria-hidden="true" />Open or due</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />Overdue</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />Done</span>
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border border-slate-400" aria-hidden="true" />Planned</span>
                </div>
              </>
            );
          }}
        </QueryView>
      </Card>
      <RoundDialog id={round} onClose={() => setRound(null)} />
    </>
  );
}
