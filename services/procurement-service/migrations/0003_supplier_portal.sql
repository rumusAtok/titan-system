-- Supplier portal: a supplier answers a request for quotation through a personal link.
--
-- Only a SHA-256 hash of the link token is stored. The token is shown to the buyer once and
-- e-mailed to the supplier (local mail catcher only); it is never written to an event.

CREATE TABLE rfq_invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL,
  rfq_id        uuid        NOT NULL REFERENCES rfqs (id),
  supplier_id   uuid        NOT NULL REFERENCES suppliers (id),
  token_hash    text        NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  email         text,
  -- Buyer organisation name as shown to the supplier (the portal has no tenant context of its own).
  organisation  text        NOT NULL DEFAULT '',
  expires_at    timestamptz NOT NULL,
  issued_by     text        NOT NULL,
  issued_at     timestamptz NOT NULL DEFAULT now(),
  opened_at     timestamptz,
  submitted_at  timestamptz,
  revoked_at    timestamptz,
  -- One current link per supplier and request; issuing again replaces the token.
  UNIQUE (rfq_id, supplier_id)
);

ALTER TABLE rfq_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfq_invitations_isolation ON rfq_invitations USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

-- Who recorded a quotation: a buyer, or the supplier through the portal.
ALTER TABLE quotations ADD COLUMN source text NOT NULL DEFAULT 'buyer' CHECK (source IN ('buyer', 'supplier_portal'));

-- The portal has no user token. This narrowly scoped lookup turns a token hash into the
-- invitation and its tenant (ids only); everything else then runs in that tenant's transaction.
CREATE FUNCTION rfq_invitation_by_token(p_token_hash text)
  RETURNS TABLE (invitation_id uuid, tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT i.id, i.tenant_id FROM rfq_invitations i WHERE i.token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION rfq_invitation_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rfq_invitation_by_token(text) TO {{APP_ROLE}};
