import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PackManifest } from '@titan/contracts';
import { describe, expect, it } from 'vitest';
import { checkDraft, referenceIssues } from './pack-references.js';

const PACKS = fileURLToPath(new URL('../packs', import.meta.url));
const shipped = readdirSync(PACKS).flatMap((id) => readdirSync(path.join(PACKS, id)).map((f) => JSON.parse(readFileSync(path.join(PACKS, id, f), 'utf8'))));

const draft = (over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  id: 'water-utility',
  version: '1.0.0',
  name: 'Water utility',
  industry: 'Utilities',
  description: 'Pumping stations and reservoirs',
  navigation: [{ key: 'maintenance', label: 'Maintenance', href: '/maintenance/', icon: 'wrench', order: 300 }],
  ...over,
});

describe('pack references', () => {
  it('accepts every pack shipped with the platform', () => {
    for (const raw of shipped) expect(referenceIssues(PackManifest.parse(raw)), `${raw.id} ${raw.version}`).toEqual([]);
  });

  it('accepts a new pack that names only existing things', () => {
    expect(checkDraft(draft(), () => [])).toMatchObject({ valid: true });
  });

  it('refuses unknown icons, pages, datasets and roles', () => {
    const result = checkDraft(
      draft({
        navigation: [{ key: 'pumps', label: 'Pumps', href: '/pumps/', icon: 'rocket' }],
        roles: [{ role: 'pump_wizard', name: 'Pump wizard', description: '' }],
      }),
      () => [],
    );
    expect(result.valid).toBe(false);
    expect(result.issues.map((i) => i.path).sort()).toEqual(['navigation.0.href', 'navigation.0.icon', 'roles.0.role']);
  });

  it('never lets a draft reuse a released version, and asks for an upgrade path', () => {
    expect(checkDraft(draft(), () => ['1.0.0']).issues.map((i) => i.path)).toContain('version');
    expect(checkDraft(draft({ version: '1.1.0' }), () => ['1.0.0']).issues.map((i) => i.path)).toEqual(['lifecycle.upgrades_from']);
    expect(checkDraft(draft({ version: '1.1.0', lifecycle: { upgrades_from: ['1.0.0'] } }), () => ['1.0.0'])).toMatchObject({ valid: true });
  });

  it('reports schema errors with their path, and code-like content has nowhere to go', () => {
    const result = checkDraft(draft({ version: 'latest', navigation: [{ key: 'x', label: 'X', href: 'javascript:alert(1)', icon: 'wrench' }] }), () => []);
    expect(result.valid).toBe(false);
    expect(result.issues.map((i) => i.path)).toEqual(expect.arrayContaining(['version', 'navigation.0.href']));
  });
});
