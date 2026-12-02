-- Pack builder drafts. A draft is a manifest being written; it is never installed. Publishing a
-- pack stays a reviewed change: the exported JSON is added to services/tenant-service/packs/.
CREATE TABLE pack_drafts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL,
  -- Copied from the manifest for listing; free text because a draft may not be valid yet.
  pack_id     text        NOT NULL,
  version     text        NOT NULL,
  name        text        NOT NULL,
  manifest    jsonb       NOT NULL CHECK (jsonb_typeof(manifest) = 'object'),
  valid       boolean     NOT NULL,
  issues      jsonb       NOT NULL DEFAULT '[]',
  revision    integer     NOT NULL DEFAULT 1,
  created_by  text        NOT NULL,
  updated_by  text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pack_drafts_tenant_idx ON pack_drafts (tenant_id, updated_at DESC);

ALTER TABLE pack_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY pack_drafts_isolation ON pack_drafts USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
