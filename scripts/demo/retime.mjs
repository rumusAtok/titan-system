// Demo environment only: moves the timestamps written by the demo story onto the story's days.
//
//   node scripts/demo/retime.mjs --timeline <file> [--utc-offset 8]
//
// The story (scripts/demo/story.mjs) runs in minutes and records anchors: real time -> story day.
// This script maps every timestamp inside that window onto the story's calendar with one
// monotonic, piecewise-linear function, so the order of everything stays exactly as it happened
// and only the spacing changes. Deadlines move with the row's creation time (an SLA stays the same
// length). It refuses to run against anything but the demo stack (see demo.mjs).
//
// Not touched: the audit trail (immutable by design; it keeps the true creation times), telemetry
// readings, and the identity provider. Dates (due dates, reply-by dates) are left as they are.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from '../lib/titan-client.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const timeline = JSON.parse(readFileSync(arg('--timeline'), 'utf8'));
const utcOffsetHours = Number(arg('--utc-offset', '8'));
const env = config.env;

if (process.env.TITAN_DEMO_CONFIRMED !== 'yes') {
  console.error('retime.mjs rewrites timestamps; it runs only from scripts/demo/demo.mjs against the demo stack.');
  process.exit(2);
}

// --- the mapping ---------------------------------------------------------------------------

const HOUR = 3_600_000;
const endLocal = new Date(timeline.end + utcOffsetHours * HOUR);
/** UTC instant of local midnight, `day` days from the story's last day. */
const midnight = (day) => Date.UTC(endLocal.getUTCFullYear(), endLocal.getUTCMonth(), endLocal.getUTCDate()) - utcOffsetHours * HOUR + day * 24 * HOUR;
const anchors = [];
for (const b of [...timeline.blocks].sort((x, y) => x.start - y.start)) {
  // Working day 08:30-17:30 local; a block's actions spread over it.
  anchors.push([b.start, midnight(b.day) + 8.5 * HOUR], [Math.max(b.end, b.start + 1), midnight(b.day) + 17.5 * HOUR]);
}
anchors.push([timeline.end + 1, timeline.end + 1]);
// A day often starts in the same millisecond the previous one ended: keep real times strictly increasing.
for (let i = 1; i < anchors.length; i++) if (anchors[i][0] <= anchors[i - 1][0]) anchors[i][0] = anchors[i - 1][0] + 1;
for (let i = 1; i < anchors.length; i++) {
  if (!(anchors[i][0] > anchors[i - 1][0] && anchors[i][1] >= anchors[i - 1][1])) throw new Error(`timeline is not monotonic at anchor ${i}`);
}
const REAL = anchors.map((a) => a[0]);
const STORY = anchors.map((a) => a[1]);
const [FIRST, LAST] = [REAL[0], REAL[REAL.length - 1]];

function retime(ms) {
  if (ms < FIRST || ms >= LAST) return ms;
  let lo = 0;
  let hi = REAL.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (REAL[mid] <= ms) lo = mid;
    else hi = mid;
  }
  return STORY[lo] + ((ms - REAL[lo]) * (STORY[lo + 1] - STORY[lo])) / (REAL[lo + 1] - REAL[lo]);
}

// The same function in SQL, for timestamp columns.
const sqlFunction = `CREATE OR REPLACE FUNCTION pg_temp.retime(t timestamptz) RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE r double precision[] := ARRAY[${REAL.join(',')}]::double precision[];
        s double precision[] := ARRAY[${STORY.join(',')}]::double precision[];
        x double precision; lo int; hi int; mid int;
BEGIN
  IF t IS NULL THEN RETURN NULL; END IF;
  x := extract(epoch FROM t) * 1000;
  IF x < r[1] OR x >= r[array_length(r, 1)] THEN RETURN t; END IF;
  lo := 1; hi := array_length(r, 1);
  WHILE hi - lo > 1 LOOP
    mid := (lo + hi) / 2;
    IF r[mid] <= x THEN lo := mid; ELSE hi := mid; END IF;
  END LOOP;
  RETURN to_timestamp((s[lo] + (x - r[lo]) * (s[lo + 1] - s[lo]) / (r[lo + 1] - r[lo])) / 1000.0);
END $f$;`;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
function walk(value) {
  if (typeof value === 'string' && ISO.test(value)) {
    const ms = Date.parse(value);
    const moved = retime(ms);
    return moved === ms ? value : new Date(moved).toISOString();
  }
  if (Array.isArray(value)) return value.map(walk);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
  return value;
}

// --- databases -------------------------------------------------------------------------------

const SKIP_DATABASES = new Set(['titan_audit', 'titan_telemetry']);
/** Extra row filters: telemetry measurements keep their real time (the live charts use them). */
const ROW_FILTER = { bronze_events: "event_type NOT LIKE 'telemetry.%'" };
const DEADLINE = /(^|_)(due_at|deadline|due)$|sla_due|response_due/;
const quote = (name) => `"${name.replace(/"/g, '""')}"`;

async function connect(database) {
  const client = new pg.Client({ host: '127.0.0.1', port: Number(env.POSTGRES_HOST_PORT ?? 5432), user: env.POSTGRES_SUPERUSER, password: env.POSTGRES_SUPERUSER_PASSWORD, database });
  await client.connect();
  return client;
}

const admin = await connect('postgres');
const databases = (await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'titan\\_%' ORDER BY 1")).rows.map((r) => r.datname).filter((d) => !SKIP_DATABASES.has(d));
await admin.end();

let rows = 0;
let documents = 0;
for (const database of databases) {
  const db = await connect(database);
  try {
    // Superuser maintenance session: triggers and foreign-key checks are not replayed for this rewrite.
    await db.query("SET session_replication_role = 'replica'");
    await db.query(sqlFunction);
    const cols = (
      await db.query(`SELECT c.relname AS table, a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type
                        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
                       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.attnum > 0 AND NOT a.attisdropped
                         AND format_type(a.atttypid, a.atttypmod) IN ('timestamp with time zone', 'jsonb')
                         AND c.relname NOT LIKE '%migration%'
                       ORDER BY 1, 2`)
    ).rows;
    const tables = [...new Set(cols.map((c) => c.table))];
    for (const table of tables) {
      const own = cols.filter((c) => c.table === table);
      const stamps = own.filter((c) => c.type === 'timestamp with time zone').map((c) => c.column);
      const hasCreated = stamps.includes('created_at');
      const where = ROW_FILTER[table] ? `WHERE ${ROW_FILTER[table]}` : '';
      if (stamps.length) {
        const sets = stamps.map((c) =>
          hasCreated && c !== 'created_at' && DEADLINE.test(c)
            ? `${quote(c)} = CASE WHEN created_at IS NULL OR ${quote(c)} IS NULL THEN pg_temp.retime(${quote(c)}) ELSE pg_temp.retime(created_at) + (${quote(c)} - created_at) END`
            : `${quote(c)} = pg_temp.retime(${quote(c)})`,
        );
        // Only rows with a timestamp inside the seed window are rewritten.
        const inWindow = stamps.map((c) => `(${quote(c)} >= to_timestamp(${FIRST / 1000}) AND ${quote(c)} < to_timestamp(${LAST / 1000}))`).join(' OR ');
        const r = await db.query(`UPDATE ${quote(table)} SET ${sets.join(', ')} ${where ? `${where} AND` : 'WHERE'} (${inWindow})`);
        rows += r.rowCount ?? 0;
      }
      for (const { column } of own.filter((c) => c.type === 'jsonb')) {
        const filter = `${where ? `${where} AND` : 'WHERE'} ${quote(column)}::text ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}T'`;
        const found = await db.query(`SELECT ctid::text AS id, ${quote(column)} AS v FROM ${quote(table)} ${filter}`);
        for (const row of found.rows) {
          const moved = walk(row.v);
          if (JSON.stringify(moved) === JSON.stringify(row.v)) continue;
          await db.query(`UPDATE ${quote(table)} SET ${quote(column)} = $1 WHERE ctid = $2::tid`, [JSON.stringify(moved), row.id]);
          documents += 1;
        }
      }
    }
    console.log(`  ${database}: ${tables.length} tables`);
  } finally {
    await db.end();
  }
}
const fmt = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
console.log(`Retimed ${rows} rows and ${documents} JSON documents; seed window now runs from ${fmt(STORY[0])} to ${fmt(STORY[STORY.length - 2])} UTC.`);
