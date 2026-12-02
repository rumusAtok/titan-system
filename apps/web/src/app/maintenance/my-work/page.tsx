'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ChecklistPanel, CompleteWorkOrderForm, PLANNING_ROLES, PriorityBadge, RoundDialog } from '@/components/maintenance';
import { Button, EmptyState, InlineError, QueryView, Ref, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ago, titleCase } from '@/lib/format';

/**
 * The technician's day on a phone: what is assigned to me, the inspections my role has to do,
 * and one screen per job to start it, tick the checklist and close it with parts used.
 * Every action is checked again by maintenance-service (assignee or planner only).
 */
function MyList({ onOpen, onRound }: { onOpen: (id: string) => void; onRound: (id: string) => void }) {
  const { user } = useAuth();
  const orders = useQuery({ queryKey: ['maintenance', 'orders', 'mine'], queryFn: () => api<any[]>('/api/maintenance/work-orders?mine=true&status=active'), refetchInterval: 30_000 });
  const rounds = useQuery({ queryKey: ['planning', 'rounds', 'due'], queryFn: () => api<any[]>('/api/maintenance/planning/rounds?status=due'), refetchInterval: 60_000 });
  const myRounds = (rounds.data ?? []).filter((r) => user.roles.includes(r.assigned_role));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-8">
      <section aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="mb-3 text-sm font-medium text-ink">Work orders</h2>
        <QueryView query={orders} what="Your work orders">
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title="Nothing assigned to you">New work appears here as soon as a planner assigns it.</EmptyState>
            ) : (
              <ul className="space-y-2">
                {rows.map((w) => (
                  <li key={w.id}>
                    <button type="button" onClick={() => onOpen(w.id)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:bg-raised active:scale-[0.99]">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted"><Ref>{w.reference_no}</Ref><PriorityBadge priority={w.priority} /><StatusBadge status={w.status} /></span>
                        <span className="mt-1 block text-[15px] text-ink">{w.title}</span>
                        <span className="mt-0.5 block text-xs text-ink-muted">
                          {w.asset_code ? <><Ref>{w.asset_code}</Ref> {w.asset_name}</> : 'No asset'}
                          {w.checklist_total > 0 ? ` · checklist ${w.checklist_ticked} of ${w.checklist_total}` : ''}
                          {w.assigned_at ? ` · assigned ${ago(w.assigned_at)}` : ''}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </section>
      <section aria-labelledby="rounds-heading">
        <h2 id="rounds-heading" className="mb-3 text-sm font-medium text-ink">Inspections for your role</h2>
        <QueryView query={rounds} what="Inspection rounds">
          {() =>
            myRounds.length === 0 ? (
              <p className="text-sm text-ink-muted">No inspection rounds are waiting for your role.</p>
            ) : (
              <ul className="space-y-2">
                {myRounds.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => onRound(r.id)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:bg-raised active:scale-[0.99]">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-3 text-xs text-ink-muted"><Ref>{r.reference_no}</Ref>{r.due_on < today ? <span className="text-danger">Overdue since {r.due_on}</span> : <span>Due {r.due_on}</span>}</span>
                        <span className="mt-1 block text-[15px] text-ink">{r.plan_name}</span>
                        <span className="mt-0.5 block text-xs text-ink-muted">{r.asset_code ? <Ref>{r.asset_code}</Ref> : null}{r.location ? ` ${r.location}` : ''}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </section>
    </div>
  );
}

function Job({ id, onBack }: { id: string; onBack: () => void }) {
  const client = useQueryClient();
  const { user, hasRole } = useAuth();
  const order = useQuery({ queryKey: ['maintenance', 'order', id], queryFn: () => api<any>(`/api/maintenance/work-orders/${id}`), refetchInterval: 30_000 });
  const start = useMutation({
    mutationFn: () => api(`/api/maintenance/work-orders/${id}/start`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['maintenance'] }),
  });
  const [finished, setFinished] = useState(false);
  return (
    <div>
      <button type="button" onClick={onBack} className="-ml-1 mb-4 flex h-9 items-center gap-1 rounded-lg px-1 text-sm text-ink-secondary hover:text-ink">
        <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> All my work
      </button>
      <QueryView query={order} what="The work order">
        {(w) => {
          const canAct = w.assignee_id === user.id || hasRole(...PLANNING_ROLES);
          return (
            <div className="space-y-6">
              <div>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted"><Ref>{w.reference_no}</Ref><PriorityBadge priority={w.priority} /><StatusBadge status={w.status} /></p>
                <h1 className="mt-1 text-xl font-medium text-ink">{w.title}</h1>
                {w.asset && <p className="mt-1 text-sm text-ink-secondary"><Ref>{w.asset.code}</Ref> {w.asset.name}</p>}
                {w.description && <p className="mt-3 text-sm text-ink-secondary">{w.description}</p>}
                {w.estimated_hours !== null && <p className="mt-1 text-xs text-ink-muted">Estimated {w.estimated_hours} h</p>}
              </div>
              {w.status === 'assigned' && canAct && (
                <div>
                  <Button variant="primary" className="h-12! w-full text-[15px]!" onClick={() => start.mutate()} disabled={start.isPending}>{start.isPending ? 'Starting…' : 'Start work'}</Button>
                  <InlineError error={start.error} />
                </div>
              )}
              <ChecklistPanel w={w} canTick={canAct} large />
              {w.status === 'in_progress' && canAct && (
                <section aria-labelledby="complete-heading" className="rounded-2xl border border-line bg-surface p-4">
                  <h2 id="complete-heading" className="mb-3 text-sm font-medium text-ink">Finish the job</h2>
                  <CompleteWorkOrderForm w={w} onDone={() => setFinished(true)} />
                </section>
              )}
              {(finished || w.status === 'completed') && (
                <p role="status" className="rounded-xl bg-raised p-4 text-sm text-ink">
                  Completed{w.completed_at ? ` ${ago(w.completed_at)}` : ''}. Parts are booked out of stores and the asset record is updated in the background.
                </p>
              )}
              {!canAct && <p className="text-sm text-ink-muted">This job is assigned to {w.assignee_username ?? 'nobody yet'}; only they or a planner can work on it.</p>}
              <Link href={`/maintenance/order/?id=${w.id}`} className="inline-block text-sm text-brand-700 hover:underline">Open the full record and history</Link>
              <p className="text-xs text-ink-muted">Raised from {titleCase(w.origin_type)}{w.request ? <> · request <Ref>{w.request.reference_no}</Ref></> : null}</p>
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}

function Content() {
  const router = useRouter();
  const id = useSearchParams().get('id');
  const [round, setRound] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-xl">
      {id ? (
        <Job id={id} onBack={() => router.push('/maintenance/my-work/')} />
      ) : (
        <>
          <div className="mb-6">
            <h1 className="text-[28px] font-medium leading-9 text-ink">My work</h1>
            <p className="mt-1 text-sm text-ink-secondary">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <MyList onOpen={(w) => router.push(`/maintenance/my-work/?id=${w}`)} onRound={setRound} />
          <p className="mt-8 text-sm"><Link className="text-brand-700 hover:underline" href="/maintenance/calendar/">Maintenance calendar</Link></p>
        </>
      )}
      <RoundDialog id={round} onClose={() => setRound(null)} />
    </div>
  );
}

export default function MyWorkPage() {
  return (
    <Suspense>
      <Content />
    </Suspense>
  );
}
