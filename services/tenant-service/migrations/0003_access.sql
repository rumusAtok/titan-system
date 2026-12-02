-- Sites a person works at, recorded by a tenant administrator. Recorded only: services do not
-- filter records by site yet (the administration screen says so).
ALTER TABLE memberships ADD COLUMN site_codes text[] NOT NULL DEFAULT '{}';
