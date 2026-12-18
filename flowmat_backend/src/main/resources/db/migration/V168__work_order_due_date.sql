-- V168: The date a work order is promised for (docs/status/ROADMAP-2026-11-23.md MES-1), apart from its planned end, and a
-- version that goes one up with every change of the order, so an edit made on an older copy is refused with 409.
ALTER TABLE work_order ADD COLUMN due_date date;
ALTER TABLE work_order ADD COLUMN version bigint NOT NULL DEFAULT 0;

-- Existing work orders get a due date only where one is known: an order made for a sales order line (V147) takes that
-- line's order's due date, when the line, its order in the same project and the order's due date are all there. Every
-- other work order, and one whose order has no due date, keeps null. No planned end is copied in as a promise.
UPDATE work_order wo
SET due_date = so.due_date
FROM sales_order_line sol
JOIN sales_order so ON so.sales_order_id = sol.sales_order_id
WHERE wo.demand_type = 'sales_order_line'
  AND wo.demand_id = sol.line_id
  AND so.project_id = wo.project_id
  AND so.due_date IS NOT NULL;
