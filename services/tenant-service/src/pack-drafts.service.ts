import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '@titan/authentication';
import { SWITCHABLE_CAPABILITIES } from '@titan/contracts';
import { Db, DomainError } from '@titan/platform';
import { z } from 'zod';
import { ROLE_CATALOG } from './access.rules.js';
import { checkDraft, KNOWN_DATASETS, KNOWN_ICONS, KNOWN_PAGES } from './pack-references.js';
import { PacksService } from './packs.service.js';

/** A manifest as typed so far. Size-limited; it is only ever stored and checked, never executed. */
const DraftManifest = z.record(z.string(), z.unknown()).refine((m) => JSON.stringify(m).length <= 256 * 1024, { message: 'a manifest is at most 256 KB' });

export const SaveDraft = z.object({ manifest: DraftManifest });
export const UpdateDraft = z.object({ manifest: DraftManifest, expected_revision: z.number().int().min(1) });

const text = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : fallback);

/**
 * Pack builder. A tenant or platform administrator writes a manifest with pickers that offer only
 * what exists (icons, pages, datasets, roles, capabilities); every save is checked against the
 * manifest schema and those references. A draft is never installed: the valid manifest is
 * exported as JSON for review and added to the shipped catalogue as a new version file.
 */
@Injectable()
export class PackDraftsService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(PacksService) private readonly packs: PacksService,
  ) {}

  references() {
    return {
      icons: KNOWN_ICONS,
      pages: KNOWN_PAGES,
      datasets: KNOWN_DATASETS,
      capabilities: SWITCHABLE_CAPABILITIES,
      roles: ROLE_CATALOG.map((r) => ({ role: r.role, area: r.area, description: r.description })),
      packs: this.packs.listCatalog().map((p) => ({ id: p.id, name: p.name, versions: p.versions.map((v) => v.version) })),
    };
  }

  check(manifest: unknown) {
    const result = checkDraft(manifest, (id) => this.packs.releasedVersions(id));
    return { valid: result.valid, issues: result.issues };
  }

  list(user: Principal) {
    return this.db.tx(user.tenantId, (q) =>
      q.query(
        `SELECT id, pack_id, version, name, valid, jsonb_array_length(issues) AS issue_count, revision, created_by, updated_by, updated_at
           FROM pack_drafts ORDER BY updated_at DESC LIMIT 200`,
      ),
    );
  }

  get(user: Principal, id: string) {
    return this.db.tx(user.tenantId, async (q) => {
      const row = await q.maybeOne('SELECT id, pack_id, version, name, manifest, valid, issues, revision, created_by, updated_by, created_at, updated_at FROM pack_drafts WHERE id = $1', [id]);
      if (!row) throw DomainError.notFound('draft');
      return row;
    });
  }

  create(user: Principal, input: z.infer<typeof SaveDraft>) {
    const result = this.check(input.manifest);
    return this.db.tx(user.tenantId, (q) =>
      q.one(
        `INSERT INTO pack_drafts (tenant_id, pack_id, version, name, manifest, valid, issues, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING id, pack_id, version, name, valid, issues, revision, updated_at`,
        [user.tenantId, text(input.manifest.id, 'untitled'), text(input.manifest.version, '0.0.0'), text(input.manifest.name, 'Untitled pack'), JSON.stringify(input.manifest), result.valid, JSON.stringify(result.issues), user.username],
      ),
    );
  }

  update(user: Principal, id: string, input: z.infer<typeof UpdateDraft>) {
    const result = this.check(input.manifest);
    return this.db.tx(user.tenantId, async (q) => {
      const current = await q.maybeOne<{ revision: number }>('SELECT revision FROM pack_drafts WHERE id = $1 FOR UPDATE', [id]);
      if (!current) throw DomainError.notFound('draft');
      if (current.revision !== input.expected_revision) throw DomainError.conflict('version_conflict', 'someone else saved this draft; reload it');
      return q.one(
        `UPDATE pack_drafts SET pack_id = $2, version = $3, name = $4, manifest = $5, valid = $6, issues = $7, updated_by = $8, revision = revision + 1, updated_at = now()
          WHERE id = $1 RETURNING id, pack_id, version, name, valid, issues, revision, updated_at`,
        [id, text(input.manifest.id, 'untitled'), text(input.manifest.version, '0.0.0'), text(input.manifest.name, 'Untitled pack'), JSON.stringify(input.manifest), result.valid, JSON.stringify(result.issues), user.username],
      );
    });
  }

  /** The manifest of a valid draft, for review. Checked again: the catalogue may have moved on since it was saved. */
  async exportManifest(user: Principal, id: string) {
    const draft = await this.get(user, id);
    const result = checkDraft(draft.manifest, (pack) => this.packs.releasedVersions(pack));
    if (!result.valid) throw DomainError.conflict('invalid_draft', `the draft has ${result.issues.length} problem(s); fix them before exporting`);
    return { file: `${result.manifest.id}/${result.manifest.version}.json`, manifest: result.manifest };
  }
}
