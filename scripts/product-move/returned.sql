-- Takes the mark away: FlowMat writes the project's records again, without a restart (docs/operations/erp-move.md, ADR-124).
-- Run it only after the return of the records has committed, never in the same transaction.
--   psql "$DB" -v project=<project id> -v product=erp -v by=<your name> -f scripts/product-move/returned.sql
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '60s';
select pg_advisory_xact_lock(hashtextextended('product-move|' || :'product' || '|' || :'project', 0));
-- No row comes back, and \gset stops with an error, when there is no mark to take away.
update project_product_move
   set returned_at = clock_timestamp(), returned_by = :'by'
 where project_id = :'project' and product = :'product' and returned_at is null
returning project_id, product, returned_at
\gset lifted_
commit;
\echo lifted: :lifted_product of :lifted_project_id is back in FlowMat since :lifted_returned_at
