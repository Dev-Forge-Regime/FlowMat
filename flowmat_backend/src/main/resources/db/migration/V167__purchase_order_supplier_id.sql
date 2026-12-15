-- V167: A purchase order points at its supplier by the partner's id (ERP-1, docs/domain/purchasing.md PO20a), so a supplier
-- renamed later still finds its earlier orders' receipts and credits. The order keeps the name it was placed with for every
-- sheet, receipt, return and invoice. Like every partner id kept outside the partner module, there is no foreign key
-- (ADR-049 decision 1, ADR-051).
ALTER TABLE purchase_order ADD COLUMN supplier_id varchar(50);

-- Existing orders: filled only where exactly one partner of the same project has the order's name, ignoring case and the
-- spaces around it. Two or more such partners, or none, leave it empty, and the order goes on by its name as before.
UPDATE purchase_order po
SET supplier_id = m.partner_id
FROM (
    SELECT po2.purchase_order_id, min(p.partner_id) AS partner_id
    FROM purchase_order po2
    JOIN partner p ON p.project_id = po2.project_id
        AND lower(btrim(p.partner_name)) = lower(btrim(po2.supplier_name))
    GROUP BY po2.purchase_order_id
    HAVING count(*) = 1
) m
WHERE m.purchase_order_id = po.purchase_order_id;

CREATE INDEX ix_purchase_order_supplier ON purchase_order(project_id, supplier_id) WHERE supplier_id IS NOT NULL;
