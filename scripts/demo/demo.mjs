// Demo environment: a second copy of the stack (compose project `titan-demo`) with its own data
// volumes, network and Keycloak database, filled with a 90-day synthetic story. The development
// stack (project `titan`) and its data are never touched; the two use the same ports, so one runs
// at a time.
//
//   node scripts/demo/demo.mjs start    stop the development stack (data kept), start the demo stack
//   node scripts/demo/demo.mjs seed     fill an empty demo stack with the story (about 10 minutes)
//   node scripts/demo/demo.mjs dev      stop the demo stack (data kept), start the development stack
//   node scripts/demo/demo.mjs stop     stop the demo stack (data kept)
//   node scripts/demo/demo.mjs status   which stack is running
//   node scripts/demo/demo.mjs reset --yes   delete the demo stack's data volumes (demo only)
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api, rawApi } from '../lib/titan-client.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const PROFILES = ['core', 'iot', 'analytics', 'ai'];
const ALL_PROFILES = [...PROFILES, 'observability', 'dr-lab'];
const DEMO = ['-p', 'titan-demo', '--env-file', '.env', '--env-file', 'infrastructure/demo/demo.env'];
const DEV = ['-p', 'titan'];
const TIMELINE = 'infrastructure/demo/timeline.json';
const profileArgs = (list) => list.flatMap((p) => ['--profile', p]);

function run(cmd, args, { env = {}, quiet = false } = {}) {
  const r = spawnSync(cmd, args, { cwd: REPO, stdio: quiet ? 'pipe' : 'inherit', env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.status !== 0 && !quiet) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`);
  return r;
}
const compose = (project, args, opts) => run('docker', ['compose', ...project, ...args], opts);

function running(project) {
  const r = run('docker', ['ps', '--filter', `label=com.docker.compose.project=${project}`, '--format', '{{.Names}}'], { quiet: true });
  return r.stdout.trim().split('\n').filter(Boolean);
}

async function waitHealthy(project, timeoutSeconds = 600) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    const rows = compose(project, [...profileArgs(PROFILES), 'ps', '--format', '{{.Service}}|{{.Health}}|{{.State}}'], { quiet: true }).stdout.trim().split('\n').filter(Boolean);
    const waiting = rows.filter((r) => !r.includes('|healthy|') && !r.endsWith('||running') && !r.endsWith('|exited'));
    if (rows.length && !waiting.length) return;
    process.stdout.write(`  waiting for ${waiting.length} service(s): ${waiting.map((w) => w.split('|')[0]).slice(0, 6).join(', ')}      \r`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('the stack did not become healthy in time');
}

async function start(project, label, env = {}) {
  const other = project === DEMO ? 'titan' : 'titan-demo';
  if (running(other).length) {
    console.log(`Stopping the ${other === 'titan' ? 'development' : 'demo'} stack (its data is kept)...`);
    compose(other === 'titan' ? DEV : DEMO, [...profileArgs(ALL_PROFILES), 'stop']);
  }
  console.log(`Starting the ${label} stack...`);
  compose(project, [...profileArgs(PROFILES), 'up', '-d'], { env });
  await waitHealthy(project);
  console.log(`\nThe ${label} stack is running: http://localhost:3000`);
}

async function seed() {
  if (!running('titan-demo').some((n) => n.includes('postgres'))) throw new Error('start the demo stack first: node scripts/demo/demo.mjs start');
  if (running('titan').length) throw new Error('the development stack is running; refusing to seed (run: node scripts/demo/demo.mjs start)');
  const existing = await rawApi('adam.admin', 'GET', '/api/case/cases?scope=all&limit=5');
  if (existing.status === 200 && existing.body.length > 0 && !process.argv.includes('--force')) {
    throw new Error('the demo stack already has data. To start over: node scripts/demo/demo.mjs reset --yes, then start and seed again');
  }
  console.log('Pausing analytics runs while the story is written...');
  compose(DEMO, [...profileArgs(PROFILES), 'up', '-d', '--no-deps', 'data-pipeline-service'], { env: { PIPELINE_INTERVAL_SECONDS: '0' } });
  run(process.execPath, ['scripts/demo/story.mjs', '--timeline', TIMELINE]);
  console.log('Moving the story onto its 90 days...');
  run(process.execPath, ['scripts/demo/retime.mjs', '--timeline', TIMELINE], { env: { TITAN_DEMO_CONFIRMED: 'yes' } });
  console.log('Resuming analytics: the pipeline now reads the whole story...');
  compose(DEMO, [...profileArgs(PROFILES), 'up', '-d', '--no-deps', 'data-pipeline-service'], { env: { PIPELINE_INTERVAL_SECONDS: '30' } });
  await waitHealthy(DEMO, 180);
  // Kick a run now instead of waiting for the schedule (gold is otherwise rebuilt within a minute).
  await api('adam.admin', 'POST', '/api/pipeline/runs', {}).catch(() => undefined);
  console.log("Adding today's activity (real time)...");
  run(process.execPath, ['scripts/demo/story.mjs', '--timeline', TIMELINE, '--live']);
  console.log('\nDemo story loaded. Sign in at http://localhost:3000 with the demo users (see docs/runbooks/demo-environment.md).');
}

const command = process.argv[2];
try {
  switch (command) {
    case 'start':
      await start(DEMO, 'demo');
      if (!existsSync(`${REPO}/${TIMELINE}`)) console.log('No story loaded yet: node scripts/demo/demo.mjs seed');
      break;
    case 'seed':
      await seed();
      break;
    case 'dev':
      await start(DEV, 'development');
      break;
    case 'stop':
      compose(DEMO, [...profileArgs(ALL_PROFILES), 'stop']);
      break;
    case 'status': {
      const demo = running('titan-demo').length;
      const dev = running('titan').length;
      console.log(demo ? `Demo stack running (${demo} containers).` : dev ? `Development stack running (${dev} containers).` : 'Neither stack is running.');
      break;
    }
    case 'reset':
      if (!process.argv.includes('--yes')) throw new Error('this deletes the demo stack\'s data volumes (never the development data); repeat with --yes');
      compose(DEMO, [...profileArgs(ALL_PROFILES), 'down', '-v']);
      run('node', ['-e', `require('fs').rmSync(${JSON.stringify(`${REPO}/${TIMELINE}`)}, { force: true })`]);
      console.log('Demo data deleted. Start again with: node scripts/demo/demo.mjs start && node scripts/demo/demo.mjs seed');
      break;
    default:
      console.log('usage: node scripts/demo/demo.mjs start | seed | dev | stop | status | reset --yes');
      process.exitCode = 2;
  }
} catch (err) {
  console.error(`\n${err.message}`);
  process.exitCode = 1;
}
