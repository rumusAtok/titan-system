-- Checklist progress on a work order: positions (0-based) of the ticked checklist items, saved as
-- the technician works so a phone that loses signal or is swapped does not lose the ticks.
ALTER TABLE work_orders ADD COLUMN checklist_done integer[] NOT NULL DEFAULT '{}';
