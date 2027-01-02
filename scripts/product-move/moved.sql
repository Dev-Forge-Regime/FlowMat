-- Marks a project's product as moved out of FlowMat (docs/operations/erp-move.md, ADR-124). From the commit on, FlowMat refuses to
-- write its records. Waits at most a minute for writes that are still going on; meanwhile new ones are told to try again.
--   psql "$DB" -v project=<project id> -v product=erp -v by=<your name> -f scripts/product-move/moved.sql
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '60s';
select pg_advisory_xact_lock(hashtextextended('product-move|' || :'product' || '|' || :'project', 0));
-- No row comes back, and \gset stops with an error, when it is already marked: the first mark's time and name stay.
insert into project_product_move (project_id, product, moved_at, moved_by)
values (:'project', :'product', clock_timestamp(), :'by')
on conflict (project_id, product) do update
    set moved_at = excluded.moved_at, moved_by = excluded.moved_by, returned_at = null, returned_by = null
    where project_product_move.returned_at is not null
returning project_id, product, moved_at
\gset marked_
commit;
\echo marked: :marked_product of :marked_project_id moved at :marked_moved_at
