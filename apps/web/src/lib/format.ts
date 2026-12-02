export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  // Short and 24-hour so it fits a table cell on one line: "1 Dec 2026, 08:38".
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export function timeOnly(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** "3 min ago", "2 h ago" … */
export function ago(value: string | null | undefined): string {
  if (!value) return '—';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 0) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86_400)} d ago`;
}

/** Human duration from hours: "42 s", "5 min", "3.2 h", "2.1 d". */
export function duration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return '—';
  const seconds = hours * 3600;
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} d`;
}

// Words that keep their capitals in sentence case ("iot_operator" -> "IoT operator").
const ACRONYMS: Record<string, string> = { iot: 'IoT', ai: 'AI', gis: 'GIS', dr: 'DR', kpi: 'KPI', sla: 'SLA', id: 'ID', hvac: 'HVAC', cnc: 'CNC', pdf: 'PDF', csv: 'CSV', rfq: 'RFQ', mfa: 'MFA' };

export function titleCase(value: string | null | undefined): string {
  if (!value) return '—';
  const text = value.replace(/[_-]+/g, ' ').replace(/\b[a-z]+\b/gi, (w) => ACRONYMS[w.toLowerCase()] ?? w);
  return text.replace(/^\w/, (c) => c.toUpperCase());
}

export function number(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
