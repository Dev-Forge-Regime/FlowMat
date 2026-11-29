-- V144: A supplier is a partner with the supplier role (docs/architecture/adr/ADR-052-supplier-is-partner.md). The partner holds
-- the name, the contact details and whether it is switched on; purchasing's supplier row keeps only that partner's purchasing
-- terms (lead time, note), under the partner's id. Existing suppliers move as follows, and then the name, contact and active
-- columns leave the supplier table so the same personal data is not kept twice. Undo: restore the backup taken before.

-- Where its contact text goes on a partner: an e-mail, a phone number, a person's name, or, when longer, the note.
CREATE TEMPORARY TABLE v144_supplier_contact ON COMMIT DROP AS
SELECT s.supplier_id, c.contact,
       CASE
           WHEN c.contact IS NULL THEN NULL
           WHEN c.contact ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' AND length(c.contact) <= 100 THEN 'email'
           WHEN c.contact ~ '^[0-9+() .-]{6,30}$' AND c.contact ~ '[0-9]' THEN 'phone'
           WHEN length(c.contact) <= 50 THEN 'name'
           ELSE 'note'
       END AS kind
FROM supplier s
CROSS JOIN LATERAL (SELECT nullif(btrim(s.contact), '') AS contact) c;

DROP INDEX uq_supplier_name;

-- 1. A partner already named like a supplier (ignoring case) becomes that supplier. Its supplier role is switched on when the
--    supplier was active; the supplier's contact fills only the partner's empty fields.
CREATE TEMPORARY TABLE v144_named ON COMMIT DROP AS
SELECT s.supplier_id, p.partner_id, s.active_yn
FROM supplier s
JOIN partner p ON p.project_id = s.project_id AND lower(p.partner_name) = lower(s.supplier_name);

UPDATE partner p
SET supplier_yn = CASE WHEN n.active_yn = 'Y' THEN 'Y' ELSE p.supplier_yn END,
    email = CASE WHEN p.email IS NULL AND c.kind = 'email' THEN c.contact ELSE p.email END,
    phone = CASE WHEN p.phone IS NULL AND c.kind = 'phone' THEN c.contact ELSE p.phone END,
    contact_name = CASE WHEN p.contact_name IS NULL AND c.kind = 'name' THEN c.contact ELSE p.contact_name END,
    note = CASE WHEN p.note IS NULL AND c.kind = 'note' THEN c.contact ELSE p.note END,
    version = p.version + 1
FROM v144_named n
JOIN v144_supplier_contact c ON c.supplier_id = n.supplier_id
WHERE p.partner_id = n.partner_id;

-- 2. Its terms and the items it usually supplies move to the partner's id.
INSERT INTO supplier (supplier_id, project_id, supplier_name, contact, lead_time_days, note, active_yn, version, created_by,
                      created_at, updated_by, updated_at)
SELECT n.partner_id, s.project_id, s.supplier_name, s.contact, s.lead_time_days, s.note, s.active_yn, s.version, s.created_by,
       s.created_at, s.updated_by, s.updated_at
FROM supplier s
JOIN v144_named n ON n.supplier_id = s.supplier_id
WHERE n.partner_id <> s.supplier_id;

UPDATE supplier_item si
SET supplier_id = n.partner_id
FROM v144_named n
WHERE si.supplier_id = n.supplier_id AND n.partner_id <> n.supplier_id;

DELETE FROM supplier s
USING v144_named n
WHERE s.supplier_id = n.supplier_id AND n.partner_id <> n.supplier_id;

-- 3. Every other supplier becomes a new partner with the supplier role only, under the supplier's id, keeping its name, whether
--    it is active, and who made and last changed it.
INSERT INTO partner (partner_id, project_id, partner_name, customer_yn, supplier_yn, contact_name, phone, email, note, active_yn,
                     version, created_by, created_at, updated_by, updated_at)
SELECT s.supplier_id, s.project_id, s.supplier_name, 'N', 'Y',
       CASE WHEN c.kind = 'name' THEN c.contact END,
       CASE WHEN c.kind = 'phone' THEN c.contact END,
       CASE WHEN c.kind = 'email' THEN c.contact END,
       CASE WHEN c.kind = 'note' THEN c.contact END,
       s.active_yn, 0, s.created_by, s.created_at, s.updated_by, s.updated_at
FROM supplier s
JOIN v144_supplier_contact c ON c.supplier_id = s.supplier_id
WHERE NOT EXISTS (SELECT 1 FROM partner p WHERE p.partner_id = s.supplier_id)
  AND EXISTS (SELECT 1 FROM project pr WHERE pr.project_id = s.project_id);

-- 4. The partner is now the one place for these.
ALTER TABLE supplier DROP COLUMN supplier_name, DROP COLUMN contact, DROP COLUMN active_yn;
