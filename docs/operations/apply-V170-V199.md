# V170~V201 적용 안내

> **현행 문서** · 확인 2027-01-03(V169→V190 리허설과 V169 판 앱의 되돌리기는 2027-01-01, V190→V199 리허설과 V190 판 앱의 되돌리기는 2027-01-02에 돌렸다, §6. V200은 같은 날, V201은 2027-01-03에 SQL로만 적용해 보았다. V180과 V193은 비어 있다. 운영 DB에 어디까지 적용됐는지는 확인한 것이 없으므로 §4의 적용 전 질의로 먼저 본다). 운영 DB에는 사람이 적용한다. 절차의 바탕은 [업그레이드 리허설](backup-restore.md) §5와 [새 판 올리기](pilot-deployment.md) §6이다. 이 문서는 V170~V201에만 해당하는 것을 더한다. 파일 이름은 걸어 둔 링크 때문에 그대로 둔다. V178은 점·구성선 서버 변경이 함께 들어간 판을 전제한다.

## 1. 무엇이 더해지나

있는 표·칸·행을 지우거나 고치는 문장은 없다. 요소 종류 검사(CHECK) 하나만 V170, V176, V178, V189에서 지우고 더 넓게 다시 건다.

| 버전 | 더해지는 것 | 잠금(있던 표) | 걸리는 시간이 늘어나는 조건 |
|---|---|---|---|
| V170 | `workflow_editor_document`에 `units`, `drawing_scale`, `layers_json`, `extra_json`. `workflow_editor_element`에 `layer_id`, `by_layer_json`, `extra_json`. 모두 NULL 허용, 기본값 없음. `element_type` 검사에 `dimension`, `polyline`, `insert`가 들어간 목록으로 다시 건다 | 두 표에 `ACCESS EXCLUSIVE`(읽기와 쓰기 모두 기다린다) | 칸 더하기는 행 수와 무관하다. **검사를 다시 걸 때 `workflow_editor_element` 전체를 읽는다** |
| V171 | `workflow_editor_document.blocks_json`(NULL 허용) | 그 표에 `ACCESS EXCLUSIVE` | 행 수와 무관 |
| V172 | 새 표 `payment_release`(기본 키, 유일 제약, 색인 1개) | `project`, `customer_payment`, `sales_invoice`, `sales_credit_note`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V173 | 새 표 `bank_depositor_memory`(기본 키, 유일 제약) | `project`에 `SHARE ROW EXCLUSIVE` | 새 표가 비어 있어 짧다 |
| V174 | 새 표 `supplier_payment_release`(기본 키, 유일 제약, 색인 1개) | `project`, `supplier_payment`, `purchase_invoice`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V175 | 새 표 `sales_credit_note_allowance`(기본 키, 유일 제약, 색인 2개) | `sales_credit_note`, `sales_invoice_line`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V176 | `element_type` 검사에 `leader`를 더해 다시 건다. 칸과 표는 더하지 않는다 | `workflow_editor_element`에 `ACCESS EXCLUSIVE` | **검사를 다시 걸 때 `workflow_editor_element` 전체를 읽는다** |
| V177 | 새 표 `bank_payee_memory`(기본 키, 유일 제약) | `project`에 `SHARE ROW EXCLUSIVE` | 새 표가 비어 있어 짧다 |
| V178 | `element_type` 검사에 `point`, `xline`, `ray`, `table`을 더해 다시 건다(`table`은 검사를 두 번 바꾸지 않으려고 함께 넣었다. 서버는 마이그레이션 없는 뒤 판부터 받는다). 칸과 표는 더하지 않는다 | `workflow_editor_element`에 `ACCESS EXCLUSIVE` | **검사를 다시 걸 때 `workflow_editor_element` 전체를 읽는다** |
| V179 | 새 표 `billing_period_close`(기본 키, 유일 제약 2개). 마감한 달의 기록이다([ADR-102](../architecture/adr/ADR-102-month-close.md)) | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V181 | 색인 3개: `sales_order`, `sales_invoice`, `purchase_invoice`에 `(project_id, created_at, id)`. 목록을 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | 세 표에 `SHARE`(읽기는 되고 쓰기가 기다린다). 한 트랜잭션이라 세 색인이 다 만들어질 때까지 놓지 않는다 | **세 표를 모두 읽는다.** 표마다 33,000행인 버리는 DB에서 32 ms, 27 ms, 29 ms였고 색인은 저마다 2.5 MB였다. 행 수에 비례해 는다 |
| V182 | 새 표 `unbilled_receipt_close`(기본 키, 유일 제약 2개, 색인 1개). 전표를 받지 않을 입고의 닫음 기록이다([ADR-106](../architecture/adr/ADR-106-unbilled-receipt-close.md)) | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V183 | `workflow_editor_document.layouts_json`(NULL 허용, 기본값 없음). 도면의 종이 배치다([ADR-042](../architecture/adr/ADR-042-drawing-layer-element-changes.md)) | 그 표에 `ACCESS EXCLUSIVE`(읽기와 쓰기 모두 기다린다) | 행 수와 무관 |
| V184 | 색인 1개: `work_order`에 `(project_id, created_at, work_order_id)`. 작업지시를 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | `work_order`에 `SHARE`(읽기는 되고 쓰기가 기다린다) | **표를 모두 읽는다.** 33,000행인 버리는 DB에서 28 ms였고 색인은 4.3 MB였다. 행 수에 비례해 는다 |
| V185 | 색인 2개: `customer_payment`, `supplier_payment`에 `(project_id, created_at, payment_id)`. 입금과 지급을 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | 두 표에 `SHARE`(읽기는 되고 쓰기가 기다린다). 한 트랜잭션이라 두 색인이 다 만들어질 때까지 놓지 않는다 | **두 표를 모두 읽는다.** 표마다 약 33,900행인 버리는 DB에서 37 ms와 31 ms였다. 행 수에 비례해 는다 |
| V186 | 색인 2개: `inventory`에 `(project_id, created_at, inventory_id)`, `lot_master`에 `(project_id, created_at, lot_id)`. 재고와 LOT를 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | 두 표에 `SHARE`(읽기는 되고 쓰기가 기다린다). **재고를 움직이는 일이 모두 기다린다.** 한 트랜잭션이라 두 색인이 다 만들어질 때까지 놓지 않는다 | **두 표를 모두 읽는다.** 표마다 33,000행인 버리는 DB에서 각각 32 ms였다. 행 수에 비례해 는다 |
| V187 | 새 표 4개: `purchase_credit_note`, `purchase_credit_note_line`, `purchase_credit_note_credit`, `supplier_refund`(제약과 색인 포함). 마이너스 매입 전표와 지급 되돌림이다([ADR-107](../architecture/adr/ADR-107-purchase-credit-notes.md)) | `project`, `purchase_invoice`, `purchase_invoice_line`, `supplier_payment`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V188 | 색인 4개: `quality_inspection`, `defect_log`, `nonconformity`, `warehouse_task`에 `(project_id, 때, id)`. 검사, 불량, 부적합, 창고 작업을 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | 네 표에 `SHARE`(읽기는 되고 쓰기가 기다린다) | 행 수에 비례한다. 표마다 30,000행에서 17~24 ms |
| V189 | `element_type` 검사에 `wipeout`, `image`를 더해 다시 건다(도면 저장 버전 7). 칸과 표는 더하지 않는다 | `workflow_editor_element`에 `ACCESS EXCLUSIVE` | **검사를 다시 걸 때 `workflow_editor_element` 전체를 읽는다** |
| V190 | 색인 2개: `production_run`에 `(workflow_id, created_at, production_run_id)`, `opportunity`에 `(project_id, created_at, opportunity_id)`. 생산 실행과 영업 기회를 쪽으로 읽는 데 쓴다([ADR-103](../architecture/adr/ADR-103-list-paging.md)). 표와 칸은 더하지 않는다 | 두 표에 `SHARE`(읽기는 되고 쓰기가 기다린다) | 두 표의 행 수에 비례한다 |
| V191 | 새 표 `drawing_image`(기본 키). 도면 밑그림이 보이는 파일의 기록이다([ADR-042](../architecture/adr/ADR-042-drawing-layer-element-changes.md)). 파일 자체는 첨부와 같은 저장소(`STORAGE_TYPE`)에 둔다 | `project`, `workflow`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V192 | 새 표 `sales_price_tier`(기본 키, 유일 제약). 고객별 수량·기간 단가다([ADR-109](../architecture/adr/ADR-109-sales-price-tiers.md)) | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V194 | 새 표 `collection_contact`(기본 키, 유일 제약, 색인 1개). 연체 독촉 기록이다([ADR-113](../architecture/adr/ADR-113-overdue-follow-up.md)). V193은 V180처럼 비어 있다 | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V195 | 새 표 `sales_order_purchase`(기본 키, 유일 제약). 수주로 만든 발주 초안의 기록이다([ADR-115](../architecture/adr/ADR-115-purchase-from-order.md)) | `project`, `sales_order`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V196 | 새 표 `purchase_cost`(기본 키, 유일 제약 2개)와 `purchase_cost_share`(기본 키, 유일 제약, 색인 1개). 매입 부대비용과 입고마다 나눈 몫이다([ADR-117](../architecture/adr/ADR-117-purchase-extra-costs.md)) | `purchase_receipt`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V197 | 새 표 `customer_item_code`(기본 키, 유일 제약, 유일 색인 1개)와 `sales_order_line`, `sales_shipment_line`, `sales_invoice_line`의 빈 칸 둘(`customer_item_code`, `customer_item_name`). 고객 품번이다([ADR-119](../architecture/adr/ADR-119-customer-item-codes.md)) | 세 줄 표에 `ACCESS EXCLUSIVE`(읽기도 기다린다), `project`에 `SHARE ROW EXCLUSIVE`(외래 키 때문) | 빈 칸은 표를 다시 쓰지 않고 새 표는 비어 있어 짧다 |
| V198 | `sales_order_line`의 빈 칸 `due_date`와 새 표 `sales_order_date_change`(기본 키, 색인 1개). 줄의 납기와 확정 뒤 바뀐 기록이다([ADR-120](../architecture/adr/ADR-120-order-line-due-dates.md)) | `sales_order_line`에 `ACCESS EXCLUSIVE`(읽기도 기다린다), `project`와 `sales_order`에 `SHARE ROW EXCLUSIVE`(외래 키 때문) | 빈 칸은 표를 다시 쓰지 않고 새 표는 비어 있어 짧다 |
| V199 | 새 표 `expense_plan`(기본 키, 색인 1개)과 `company_expense`(기본 키, 유일 제약 2개, 색인 2개). 전표 없이 나간 돈과 매달 나갈 예정이다([ADR-122](../architecture/adr/ADR-122-company-expenses.md)) | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V200 | 새 표 `project_product_move`(기본 키). ERP를 다른 서비스로 옮긴 프로젝트의 표시다([ADR-124](../architecture/adr/ADR-124-erp-moved-mark.md)). 비어 있으면 앱은 전과 같다 | `project`에 `SHARE ROW EXCLUSIVE`(읽기는 되고 쓰기가 기다린다. 외래 키 때문) | 새 표가 비어 있어 짧다 |
| V201 | `sales_invoice`에 `opening`, `opening_reference`, `purchase_invoice`에 `opening`. 옮겨 오기 전의 잔액 표시다([ADR-126](../architecture/adr/ADR-126-opening-balances.md)). `opening`은 NOT NULL에 기본값 false, `opening_reference`는 NULL 허용 | `sales_invoice`, `purchase_invoice`에 `ACCESS EXCLUSIVE`(읽기와 쓰기 모두 기다린다) | 행 수와 무관(기본값이 상수라 표를 다시 쓰지 않는다) |

잠금은 목록 표가 30,000행 안팎인 PostgreSQL 16에서 하나씩 적용하며 `pg_locks`에서 읽었다. 30개 모두 표에 적은 것과 같다(V191~V200은 2027-01-02, V201은 2027-01-03, V200만 빈 DB). 같은 크기에서 걸린 시간은 V170~V190이 합쳐 1초, V191~V199가 합쳐 0.1초 안팎이다(§6).

문장이 빨라도 **앞선 긴 트랜잭션**이 그 표를 잡고 있으면 마이그레이션이 기다리고, 그 뒤의 요청도 줄을 선다. 적용 전에 §4의 마지막 질의를 본다.

V197과 V198은 읽기까지 막는 잠금이라 따로 해 보았다(2027-01-02, 긴 트랜잭션을 열어 둔 채 마이그레이션을 걸고 다른 접속에서 한 줄을 읽고 고쳤다). 긴 트랜잭션이 끝나면 모두 풀린다.

| 마이그레이션 | 열려 있던 트랜잭션 | 기다린 것 | 그대로 된 것 |
|---|---|---|---|
| V197 | 수주 줄을 읽음 | 수주 줄의 읽기·쓰기, `project`의 쓰기 | 출하 줄, 전표 줄 |
| V197 | 출하 줄을 읽음 | 수주 줄과 출하 줄의 읽기·쓰기, `project`의 쓰기 | 전표 줄 |
| V197 | 전표 줄을 읽음 | 세 줄 표의 읽기·쓰기, `project`의 쓰기 | 수주(`sales_order`) |
| V198 | 수주 줄을 읽음 | 수주 줄의 읽기·쓰기 | 출하 줄, 전표 줄 |
| V198 | 수주를 고침 | 수주 줄의 읽기·쓰기, 수주와 `project`의 쓰기 | 수주 읽기, 출하 줄, 전표 줄 |

V197은 앞에서 얻은 잠금을 쥔 채 다음 표를 기다린다. 전표 줄만 읽는 트랜잭션이 수주 줄까지 세운다.

## 2. 순서

**SQL 파일을 손으로 실행하지 않는다.** 새 앱이 뜰 때 Flyway가 적용하고 `flyway_schema_history`에 적는다. 손으로 먼저 만들면 다음 기동 때 "이미 있다"로 실패한다.

1. 사본 리허설(§3).
2. §4의 적용 전 질의를 돌리고 결과를 남긴다.
3. 앱을 멈추고 백업을 뜬다. 멈추지 않으면 백업 뒤에 들어온 자료는 되돌릴 때 잃는다. 파일럿 구성에서는 아래와 같다(`backup.log`의 마지막 줄이 `check=restored`여야 한다).

   ```bash
   cd /opt/flowmat/flowmat-pilot
   (cd deploy/pilot && docker compose stop app)
   sudo env SOURCE_CONTAINER=flowmat-pilot-postgres-1 ENV_FILE=deploy/pilot/.env BACKUP_DIR=/opt/flowmat/backups ATTACHMENTS_DIR=deploy/pilot/uploads scripts/ops/daily-backup.sh
   ```

4. 새 묶음을 풀고 앱을 띄운다([새 판 올리기](pilot-deployment.md) §6). 되돌릴 때 쓸 앞 묶음(`flowmat-pilot-<앞 커밋>.tar.gz`)이 남아 있는지 먼저 본다. DB가 먼저 올라가고(Flyway) 그 뒤에 앱이 요청을 받는다. 따로 DB만 먼저 올리는 단계는 없다.
   - **앱이 뜨지 않아도 DB는 이미 V201일 수 있다.** 앱은 마이그레이션 뒤에 운영 설정(`Invalid production configuration`)을 검사한다. 설정을 고쳐 다시 띄우면 이어진다. 마이그레이션을 되돌릴 필요는 없다. V169 판 뒤로 늘어난 필수 설정은 없다(V190 뒤도 같다).
5. §4의 적용 후 질의를 돌린다.

DB가 V169보다 앞이면 그 사이의 마이그레이션도 함께 적용된다. 이 문서는 그것을 다루지 않는다.

## 3. 사본 리허설

```bash
DUMP=/path/to/flowmat.dump scripts/ops/upgrade-rehearsal.sh
```

`flowmat_backend/.env`가 없는 곳에서는 `ENV_FILE=none`과 `DB`, `DB_USER`, `DB_PASSWORD`, 그리고 앱의 나머지 설정(`JWT_SECRET`, `MAIL_*`, `FRONTEND_URL`, `APP_OAUTH2_REDIRECT_URI`, `APP_CORS_ALLOWED_ORIGINS`)을 셸에서 준다. 운영과 같은 `PROFILE=prod`로 돌리려면 주소는 `https`이고 메일 사용자와 비밀번호가 비어 있지 않아야 한다. 리허설용 가짜 값이면 된다.

기대하는 결과: 적용한 마이그레이션 30개(V180과 V193은 비어 있다), 실패한 마이그레이션 0, 사본 버전 201, 새 색인 14개(V181~V190), 새 표 22개(`payment_release`, `bank_depositor_memory`, `supplier_payment_release`, `sales_credit_note_allowance`, `bank_payee_memory`, `billing_period_close`, `unbilled_receipt_close`, `purchase_credit_note`, `purchase_credit_note_line`, `purchase_credit_note_credit`, `supplier_refund`, `drawing_image`, `sales_price_tier`, `collection_contact`, `sales_order_purchase`, `purchase_cost`, `purchase_cost_share`, `customer_item_code`, `sales_order_date_change`, `expense_plan`, `company_expense`, `project_product_move`), 사라진 표 없음(`ALLOW_DROPPED` 불필요), 다시 띄우면 적용 0. 사본이 이미 V190이면 9개와 새 표 11개(`drawing_image`부터)다.

## 4. 적용 전후 확인(읽기 전용)

각 묶음은 `BEGIN READ ONLY; … COMMIT;` 안에서 돌릴 수 있다.

적용 전:

```sql
-- success = t 여야 한다. 여기 나온 버전 다음부터가 이번에 적용된다(169 이상이어야 이 문서가 다룬다)
SELECT version, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1;
-- 적용 뒤와 견줄 값
SELECT element_type, count(*) FROM workflow_editor_element GROUP BY 1 ORDER BY 1;
-- V170, V176, V178, V189의 검사가 다시 읽는 행 수
SELECT count(*) FROM workflow_editor_element;
-- V181이 색인을 만들며 읽는 행 수. 만드는 동안 이 표들의 쓰기가 기다린다
SELECT (SELECT count(*) FROM sales_order), (SELECT count(*) FROM sales_invoice), (SELECT count(*) FROM purchase_invoice);
-- V184~V186과 V188, V190도 같다
SELECT (SELECT count(*) FROM work_order), (SELECT count(*) FROM customer_payment), (SELECT count(*) FROM supplier_payment),
       (SELECT count(*) FROM inventory), (SELECT count(*) FROM lot_master), (SELECT count(*) FROM quality_inspection),
       (SELECT count(*) FROM defect_log), (SELECT count(*) FROM nonconformity), (SELECT count(*) FROM warehouse_task),
       (SELECT count(*) FROM production_run), (SELECT count(*) FROM opportunity);
-- 열려 있는 트랜잭션. 오래된 것이 있으면 끝난 뒤에 올린다(방금 시작한 줄은 자동 정리(autovacuum)일 수 있다)
SELECT pid, state, now() - xact_start AS xact_age
  FROM pg_stat_activity
 WHERE datname = current_database() AND xact_start IS NOT NULL AND pid <> pg_backend_pid()
 ORDER BY xact_start;
```

적용 후:

```sql
-- 200, t
SELECT version, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1;
-- 16줄, 모두 is_nullable = YES
SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
 WHERE table_schema = 'public' AND (
   (table_name = 'workflow_editor_document' AND column_name IN ('units','drawing_scale','layers_json','extra_json','blocks_json','layouts_json')) OR
   (table_name = 'workflow_editor_element' AND column_name IN ('layer_id','by_layer_json','extra_json')) OR
   (table_name IN ('sales_order_line','sales_shipment_line','sales_invoice_line') AND column_name IN ('customer_item_code','customer_item_name')) OR
   (table_name = 'sales_order_line' AND column_name = 'due_date'))
 ORDER BY 1, 2;
-- 열네 색인 이름이 모두 나온다(NULL이 아니다)
SELECT to_regclass('idx_sales_order_page'), to_regclass('idx_sales_invoice_page'), to_regclass('idx_purchase_invoice_page'), to_regclass('idx_work_order_page'),
       to_regclass('idx_customer_payment_page'), to_regclass('idx_supplier_payment_page'),
       to_regclass('idx_inventory_page'), to_regclass('idx_lot_master_page'), to_regclass('idx_quality_inspection_page'),
       to_regclass('idx_defect_log_page'), to_regclass('idx_nonconformity_page'), to_regclass('idx_warehouse_task_page'),
       to_regclass('idx_production_run_page'), to_regclass('idx_opportunity_page');
-- 스물두 표 이름이 모두 나온다(NULL이 아니다)
SELECT to_regclass('payment_release'), to_regclass('bank_depositor_memory'), to_regclass('supplier_payment_release'),
       to_regclass('sales_credit_note_allowance'), to_regclass('bank_payee_memory'), to_regclass('billing_period_close'), to_regclass('unbilled_receipt_close'),
       to_regclass('purchase_credit_note'), to_regclass('purchase_credit_note_line'), to_regclass('purchase_credit_note_credit'),
       to_regclass('supplier_refund'), to_regclass('drawing_image'), to_regclass('sales_price_tier'), to_regclass('collection_contact'),
       to_regclass('sales_order_purchase'), to_regclass('purchase_cost'), to_regclass('purchase_cost_share'), to_regclass('customer_item_code'),
       to_regclass('sales_order_date_change'), to_regclass('expense_plan'), to_regclass('company_expense'),
       to_regclass('project_product_move');
-- 목록 끝에 dimension, polyline, insert, leader, point, xline, ray, table, wipeout, image가 있고 convalidated = t
SELECT pg_get_constraintdef(oid), convalidated FROM pg_constraint
 WHERE conname = 'workflow_editor_element_element_type_check';
-- 적용 전과 같다(그 사이 사용자가 그리지 않았다면)
SELECT element_type, count(*) FROM workflow_editor_element GROUP BY 1 ORDER BY 1;
```

## 5. 앱만 앞 판으로 되돌리기

정해진 되돌리기는 **3번의 백업을 복원하고 앞 묶음을 다시 푸는 것**이다([새 판 올리기](pilot-deployment.md) §6). 그 사이에 들어온 자료는 잃는다. 올린 DB는 지우지 않고, 같은 컨테이너에 새 DB를 만들어 복원한 뒤 연결을 바꾼다. 파일럿 구성에서는 아래와 같다. 이름 `flowmat`은 `.env`의 `POSTGRES_USER`다.

```bash
cd /opt/flowmat/flowmat-pilot/deploy/pilot && docker compose stop app
(cd /opt/flowmat/backups && sha256sum -c flowmat-<시각>.dump.sha256)
docker exec flowmat-pilot-postgres-1 createdb -U flowmat flowmat_before
docker exec -i flowmat-pilot-postgres-1 pg_restore --exit-on-error --no-owner --role=flowmat -U flowmat -d flowmat_before < /opt/flowmat/backups/flowmat-<시각>.dump
# 아무것도 나오지 않으면 백업 때와 같다
docker exec -i flowmat-pilot-postgres-1 psql -q -U flowmat -d flowmat_before -f - < ../../scripts/ops/restore-fingerprint.sql | diff - /opt/flowmat/backups/flowmat-<시각>.fingerprint
```

그다음 `.env`의 `POSTGRES_DB`를 `flowmat_before`로 바꾸고, 앞 묶음을 풀어 앱을 띄운다. 매일 백업도 같은 `.env`를 읽으므로 새 DB를 뜬다.

DB를 지금 판에 두고 앱만 되돌리는 것은 아래와 같다. **V169 판 앱(`main` 259c32f)은 V190 DB에서(2027-01-01), V190 판 앱(`dev` 3754e7c4)은 V199 DB에서(2027-01-02) 띄워 확인했다**(§6). V169 판 앱을 V199 DB에 띄우지는 않았다. 그 뒤의 판에 대한 말은 그때그때 확인한 것이다. 지시선 항목은 `dev`(d27d20a2, V175까지) 백엔드를 V176에 띄워 보았고, "코드로 본 것"이라고 적은 것은 띄워 보지 않았다.

- **V190 판 앱에서 되는 것:** 로그인, 목록, 발주부터 지급까지와 수주 확정·출하·전표·입금의 새 쓰기. 새 판이 만든 수주의 출하·전표·입금, 견적 고치기와 확정, 발주를 만든 수주의 취소, 부대비용이 붙은 입고의 반품도 된다. 쓴 뒤에도 재고는 기록마다 원장의 합과 같다.
- **V190 판 앱에 없는 것:** 자금 예정표, 오늘 할 일, 거래 현황, 연체 거래처와 독촉 기록, 수량·기간 단가, 고객 품번, 회사 경비와 지출 예정, 현금 출납, 매입 부대비용의 주소가 404(단가 구간 읽기는 405)다. 수주 답에 줄의 납기, 고객 품번, 납기 변경 기록이 없다.
- **V169 판 앱에서 되는 것:** 로그인, 주요 목록, 발주부터 지급까지와 수주부터 입금까지의 쓰기, 저장 버전 1인 도면의 저장과 발행. 재고의 합은 쓴 뒤에도 원장의 합과 같다.
- **V169 판 앱과 새 판에서 저장한 도면:** 아래의 도면 항목은 V170 뒤의 앞 판 이야기다. V169 판 앱은 이렇다.
  - 읽기와 발행은 된다. 도면층, 블록, 배치는 답에 없지만 DB에는 남는다.
  - 저장 버전이 2 이상이면 문서 전체 저장은 400(`Unsupported editor document schemaVersion.`)이다.
  - 다른 요소의 변경은 된다(500이 아니다). V169 판은 바뀐 요소만 검사한다.
  - 저장 버전을 1로 적어 보내면 아는 종류만 있는 도면은 저장되고 저장 버전이 1로 내려간다. 도면층, 블록, 배치는 그대로 남고, 새 판에서 다시 저장하면 버전이 돌아온다.
  - 화면이 이런 도면을 어떻게 보이는지는 확인하지 않았다.
- **기동:** Flyway는 기본값으로 자기보다 새 버전이 적용돼 있는 것을 넘긴다(이 저장소는 그 설정을 바꾸지 않는다). 로그에 `has a version (…) that is newer than the latest available migration` 경고가 한 줄 나온다(V190 판 앱은 `(199) … (190)`). Hibernate는 `ddl-auto: none`이라 모르는 표와 칸을 검사하지 않는다.
- **지시선(V176):** 지시선이 든 도면은 읽기와 발행은 된다. 문서 전체 저장은 400(`Unsupported editor element type.`), **다른 요소의 변경도 500**이다(앞 판은 저장할 때 모든 요소의 종류를 알아야 한다). 화면은 `schemaVersion` 3을 모른다. 도면 화면은 "Unsupported EditorDocument schemaVersion: 3" 오류만 보이고, 작업 캔버스는 그리기 층이 비어 보인다(그 위의 저장은 판이 맞지 않아 409). 지시선은 도면 화면에서 만든다.
- **점·구성선·광선(V178):** 지시선과 같은 길이다. 이 요소가 든 도면은 읽기와 발행은 되고, 문서 전체 저장은 400, **다른 요소의 변경은 500**이다(코드로 본 것). 화면은 `schemaVersion` 4를 모르므로 지시선 때처럼 보인다. 도면 화면에서 그린다.
- **표(V178 뒤, 마이그레이션 없음):** 표가 든 도면을 `table`을 모르는 V178 판 앱으로 되돌리면 읽기와 그 표 지우기는 되고, 다른 요소의 변경은 400(`does not know: table`), 문서 전체 저장은 400이다. V177 이하의 앱은 위의 점·구성선과 같다. 화면은 `schemaVersion` 5를 모르면 읽지 못한다.
- **월 마감(V179):** 앞 판은 마감 기록을 읽지 않는다. **마감한 달에도 전표·입금·지급을 새로 적고 취소할 수 있게 된다.** 기록은 표에 남아 있고, 새 판으로 다시 올리면 다시 막는다. 그 사이에 닫힌 달에 적거나 취소한 것은 그대로 남으므로 되돌린 동안의 변경을 확인한다.
- **목록 색인(V181):** 앞 판은 이 색인을 쓰지 않을 뿐이고 지장이 없다. 되돌릴 때 지우지 않는다.
- **닫은 입고(V182):** 앞 판은 읽지 않는다. 닫은 입고가 전표 없는 입고에 다시 보인다. 되돌린 동안 닫은 입고를 전표에 올려도 다시 연 줄이 적히지 않으므로, 새 판으로 올린 뒤 그 전표를 취소하면 닫힌 채로 돌아온다. 기록은 표에 남는다.
- **배치(V183):** 앞 판은 그 칸을 모르므로 저장해도 지우지 않지만 내려 주지도 않는다. 앞 판에서 저장한 도면은 판(`schema_version`)이 배치를 뺀 값으로 다시 정해지고, 새 판으로 올린 뒤 저장하면 6으로 돌아온다. 배치는 도면 화면의 "모형 / 배치" 탭에서 만든다.
- **작업지시 색인(V184):** 앞 판은 이 색인을 쓰지 않을 뿐이고 지장이 없다. 되돌릴 때 지우지 않는다.
- **입금·지급 색인(V185):** V184와 같다.
- **재고·LOT 색인(V186):** V184와 같다.
- **검사·불량·부적합·창고 작업 색인(V188):** V184와 같다.
- **가리기·밑그림(V189):** 지시선(V176)과 같은 길이다. `wipeout`, `image`가 든 도면은 읽기와 발행은 되고, 문서 전체 저장은 400, 다른 요소의 변경은 500일 수 있다(코드로 본 것). 판 7의 다른 것(지름·좌표 치수, 공차, 지시선의 더한 선과 풍선)은 앞 판이 그 요소를 저장할 때 일부만 검사한다. 가리기와 이런 것은 도면 화면에서 만든다. 밑그림(`image`)을 넣는 화면은 아직 없다. `main` 93ff7a47의 화면은 `schemaVersion` 6까지 알아서, 판 7의 도면은 더 새 화면이 저장한 것이라고 알리고 열지 않는다(코드로 본 것).
- **생산 실행·영업 기회 색인(V190):** V184와 같다.
- **밑그림 파일(V191):** 앞 판은 읽지 않는다. 올린 파일과 기록은 남고, 앞 판 화면에는 밑그림이 보이지 않는다.
- **수량·기간 단가(V192):** 앞 판은 읽지 않고 있던 고객별 단가만 쓴다. 적은 구간은 표에 남는다.
- **연체 독촉 기록(V194):** 앞 판은 읽지 않는다. 적은 기록은 표에 남는다.
- **수주로 산 것(V195):** 앞 판은 읽지 않는다. 만든 발주는 보통 발주로 보이고, 수주와 이은 기록은 표에 남는다.
- **매입 부대비용(V196):** 앞 판은 읽지 않는다. 앞 판의 손익에는 부대비용이 빠지고, 적은 비용은 표에 남는다.
- **고객 품번(V197):** 앞 판은 읽지 않는다. 앞 판이 쓴 문서의 줄에는 고객 품번이 비고, 적은 품번은 표에 남는다. **새 판에서 품번이 적힌 수주를 앞 판에서 출하하고 전표를 내면 출하 줄과 전표 줄에는 품번이 없다.** 앞 판에서 견적을 고치면 그 견적 줄에 있던 품번이 지워진다.
- **줄의 납기(V198):** 앞 판은 읽지 않고 수주의 납기만 본다. 확정한 수주의 줄 납기는 표에 남지만 앞 판에는 보이지 않는다. **앞 판에서 견적을 고치면 줄을 다시 적으므로 줄 납기가 지워진다.** 되돌리기 전에 아래의 질의로 줄 납기나 품번이 있는 견적을 세고, 있으면 앞 판에서 고치지 않는다.

  ```sql
  SELECT o.order_number FROM sales_order o JOIN sales_order_line l USING (sales_order_id)
   WHERE o.status = 'quote' AND (l.due_date IS NOT NULL OR l.customer_item_code IS NOT NULL) GROUP BY 1 ORDER BY 1;
  ```
- **회사 경비(V199):** 앞 판은 읽지 않는다. 적은 것은 표에 남는다. V190 판에는 자금 예정표와 현금 출납이 없다.
- **옮긴 프로젝트의 표시(V200):** 앞 판은 읽지 않는다. 표시가 없으면 달라지는 것이 없다. **표시된 프로젝트가 있으면 앞 판으로 되돌리지 않는다.** 앞 판은 그 프로젝트에도 ERP 기록을 쓰게 해, 옮긴 곳과 기록이 갈라진다([ERP 옮기기](erp-move.md)). 되돌리기 전에 아래가 0인지 본다.

  ```sql
  SELECT count(*) FROM project_product_move WHERE returned_at IS NULL;
  ```
- **처음 잔액(V201):** 앞 판은 표시를 모르고 보통 전표로 본다. 잔액, 연령, 배분은 맞지만 **월 매출·매입 합계와 세금계산서 정보 CSV, 회계 분개에 더해진다.** 새 전표 번호도 처음 잔액의 수만큼 건너뛰고, 그 뒤 새 판으로 다시 올리면 새 판이 세는 번호가 이미 있는 번호와 겹쳐 전표를 내지 못할 수 있다(코드로 본 것). 그래서 되돌리기 전에 아래가 0인지 본다. 0이 아니면 앱만 되돌리지 않는다.

  ```sql
  SELECT (SELECT count(*) FROM sales_invoice WHERE opening) + (SELECT count(*) FROM purchase_invoice WHERE opening);
  ```
- **마이너스 매입 전표·지급 되돌림(V187):** 앞 판은 읽지 않는다. **마이너스 전표로 뺀 금액을 다시 갚을 돈으로 보고**, 되돌려 받은 돈을 선급으로 본다(되돌림이 있는 지급도 취소할 수 있다). 마이너스 전표가 쓴 반품 크레딧을 상계가 다시 쓸 수 있다. 입고를 풀어 준 전표는 원 전표와 새 전표가 둘 다 갚을 돈이 된다. 되돌리기 전에 마이너스 전표와 되돌림을 취소한다.
- **새 칸의 값:** 앞 판은 그 칸을 모르므로 도면을 저장해도 덮어쓰지 않는다.
- **도면:** 새 판에서 블록을 놓았거나(`insert`, V170까지의 앱이 모른다) 일점쇄선(`dashdot`)을 쓴 도면은 앞 판이 그 요소를 저장할 때 거절한다. 화면이 도면을 어떻게 보이는지는 확인하지 않았다.
- **입금:** 새 판에서 푼 배분(V172)은 앞 판에서도 맞게 읽힌다. 앞 판은 `released_at`이 빈 줄만 더하고, 푼 뒤 남는 양은 새 줄로 적혀 있다. `payment_release`의 기록은 앞 판 화면에 보이지 않는다.
- **입금자 기억(V173):** 앞 판은 읽지 않는다. 표의 내용은 남는다.
- **받는 분 기억(V177):** 앞 판은 읽지 않는다. 표의 내용은 남는다.
- **지급:** 새 판에서 푼 배분(V174)도 입금과 같은 꼴로 적혀 있어 앞 판에서 맞게 읽힌다. `supplier_payment_release`의 기록은 앞 판 화면에 보이지 않는다.
- **할인 마이너스 전표(V175):** 앞 판은 줄 없는 마이너스 전표로 읽는다. 잔액·미수·분개는 맞는다. 세금계산서 CSV의 품목 칸은 비고 메모는 `(returned goods)`로 나오므로, 되돌린 동안에는 그 CSV의 수정 줄을 확인한다. 앞 판의 수주 손익은 할인을 빼지 않는다. 앞 판에서는 할인한 줄의 반품을 전표 단가로 공제할 수 있어 청구액을 넘길 수 있다(남은 받을 돈까지인 제한은 그대로다).

되돌리기 전에 아래의 앞 세 질의가 0이면 위의 도면 항목은 해당하지 않는다. 배치(V183)는 셋째 질의, 저장 버전은 마지막 질의로 본다.

```sql
SELECT count(*) FROM workflow_editor_element
 WHERE deleted_yn = 'N' AND (element_type IN ('insert', 'leader', 'point', 'xline', 'ray', 'table', 'wipeout', 'image') OR style_json ->> 'strokeStyle' = 'dashdot');
-- 블록 안의 지시선, 점, 구성선, 표, 가리기, 밑그림
SELECT count(*) FROM workflow_editor_document
 WHERE jsonb_path_exists(blocks_json, '$[*].elements[*] ? (@.type == "leader" || @.type == "point" || @.type == "xline" || @.type == "ray" || @.type == "table" || @.type == "wipeout" || @.type == "image")');
-- 배치가 있는 도면(배치 안의 요소도 여기에 든다)
SELECT count(*) FROM workflow_editor_document WHERE jsonb_path_exists(layouts_json, '$[*] ? (exists (@.id))');
-- 저장 버전마다의 도면 수. 앞 화면이 아는 버전보다 큰 도면은 그 화면에서 열리지 않는다
SELECT schema_version, count(*) FROM workflow_editor_document GROUP BY 1 ORDER BY 1;
```

V170보다 앞선 앱으로 되돌리면 `dimension`, `polyline` 요소가 있는 도면도 같은 식으로 저장이 거절된다.

## 6. 리허설

### V169 → V190 (2027-01-01)

버리는 PostgreSQL 16에 V169 판 앱(`main` 259c32f)으로 빈 DB를 만들고 가짜 자료를 넣었다. 발주, 입고, 매입 전표, 지급, 수주, 출하, 매출 전표, 입금, 작업지시, 생산 실행, 영업 기회, 검사, 불량, 부적합, 창고 작업을 앱의 API로 한 벌 적은 뒤 30,000벌로 늘렸다. 재고 90,008건, 원장 약 210,000줄, 도면 요소 60,006개, 덤프 26 MB다. 실제 고객 자료는 쓰지 않았다.

| 한 일 | 결과 |
|---|---|
| `upgrade-rehearsal.sh`(`dev`와 `prod`, 한 번씩) | 통과. 20개 적용, 실패 0, 새 표 11개, 사라진 표 없음, 다시 띄우면 적용 0. 한 번에 약 80초 |
| §4의 질의 | 적힌 그대로 돌고, 결과가 적힌 기대와 같다. 색인 14개의 크기는 모두 57 MB |
| 적용 앞뒤의 합계 | 같다: 프로젝트마다 재고 합계와 원장 합계(재고 기록마다도 같음), 매출·매입 전표의 공급가·세액·합계, 입금·지급과 그 배분, 미수금 |
| `daily-backup.sh` | 30초, `check=restored` |
| 백업을 새 DB에 복원하고 V169 판 앱을 띄움(§5) | 복원 21초, 지문이 같다. 로그인, 목록, 쓰기가 된다 |
| V190 DB에 V169 판 앱을 띄움(§5) | 뜬다. 로그인, 목록 21개, 구매와 판매의 쓰기가 된다. 쓴 뒤에도 재고 합계와 원장 합계가 같다 |
| 새 판의 기록을 V169 판 앱으로 봄(§5) | 월 마감, 닫은 입고, 푼 배분, 할인 마이너스 전표, 마이너스 매입 전표, 지급 되돌림은 §5에 적힌 대로다. 도면은 위의 V169 항목과 같다 |

마이그레이션마다 걸린 시간(`flyway_schema_history.execution_time`, 두 번 가운데 긴 것):

| 버전 | 시간 | 버전 | 시간 |
|---|---|---|---|
| V170 | 26 ms | V181 | 159 ms |
| V171 | 6 ms | V182 | 7 ms |
| V172 | 8 ms | V183 | 3 ms |
| V173 | 6 ms | V184 | 36 ms |
| V174 | 8 ms | V185 | 71 ms |
| V175 | 10 ms | V186 | 143 ms |
| V176 | 16 ms | V187 | 90 ms |
| V177 | 5 ms | V188 | 274 ms |
| V178 | 14 ms | V189 | 16 ms |
| V179 | 13 ms | V190 | 84 ms |

돌리지 않은 것: 파일럿 묶음과 `docker compose`로 올리기(같은 jar를 스크립트로 띄웠다), 사용자가 쓰는 동안의 적용, V170~V187 사이의 판으로 되돌리기, 앞 판의 화면. 운영 DB의 크기는 모르므로 시간은 그 덤프의 리허설(§3)에서 다시 본다.

### V190 → V199 (2027-01-02)

같은 방법이다. 버리는 PostgreSQL 16에 V190 판 앱(`dev` 3754e7c4, V191이 들어가기 바로 앞)으로 위의 한 벌을 API로 적고 SQL로 30,000벌을 늘렸다. 목록 표마다 약 30,000행, 재고 60,002건, 원장 150,005줄, 도면 요소 60,002개, 덤프 9 MB다. 위보다 프로젝트와 덤프가 작다.

| 한 일 | 결과 |
|---|---|
| `upgrade-rehearsal.sh`(`dev`와 `prod`, 한 번씩, 새 판은 `dev` 62838ecc) | 통과. 8개 적용, 실패 0, 표 178개의 행과 프로젝트 합계가 그대로, 새 표 10개, 다시 띄우면 적용 0 |
| 적용 앞뒤의 합계 | 같다: 재고와 원장(재고 기록마다도), 매출·매입 전표의 공급가·세액·합계, 입금·지급과 그 배분, 미수금 |
| V190 판 앱을 V199 DB에 띄움(§5) | 뜬다. 결과는 §5에 적은 대로다 |

마이그레이션마다 걸린 시간(두 번 가운데 긴 것):

| 버전 | 시간 | 버전 | 시간 |
|---|---|---|---|
| V191 | 12 ms | V196 | 8 ms |
| V192 | 7 ms | V197 | 8 ms |
| V194 | 9 ms | V198 | 7 ms |
| V195 | 4 ms | V199 | 14 ms |

돌리지 않은 것: 파일럿 묶음과 `docker compose`, 앱을 쓰는 동안의 적용(잠금은 §1처럼 SQL로 보았다), 백업 복원과 `daily-backup.sh`, V191~V198 사이의 판으로 되돌리기, V169 판 앱을 V199 DB에 띄우기, 앞 판의 화면(API로만 보았다).

### V200 (2027-01-02)

새 표 하나뿐이라 따로 좁게 보았다. 버리는 PostgreSQL 16의 빈 DB에 V1~V199를 SQL로 차례로 적용하고 V200을 더했다.

| 한 일 | 결과 |
|---|---|
| 적용(세 번) | 됐다. 접속까지 합쳐 0.05초 안 |
| 잠금(`pg_locks`) | 있던 표는 `project`뿐이다: `SHARE ROW EXCLUSIVE` |
| `project`에 쓰는 트랜잭션을 6초 열어 둔 채 적용 | 그 트랜잭션이 끝날 때까지 기다렸다. 그동안 `project`의 읽기는 됐고 쓰기는 함께 기다렸다 |

돌리지 않은 것: `upgrade-rehearsal.sh`로 V199에서 올리기, 자료가 있는 DB, V199 판 앱을 V200 DB에 띄우기. 운영 DB의 덤프로 하는 리허설(§3)에서 함께 본다.

### V201 (2027-01-03)

버리는 PostgreSQL 16에 V1~V200을 SQL로 차례로 적용하고, 매출 전표와 매입 전표를 30,000행씩 넣은 뒤 V201을 더했다.

| 한 일 | 결과 |
|---|---|
| 적용 | 됐다. 문장 셋이 저마다 1 ms 안팎 |
| 잠금(`pg_locks`) | `sales_invoice`, `purchase_invoice`에 `ACCESS EXCLUSIVE`. 다른 표는 없다 |
| 표를 다시 쓰는지 | 쓰지 않는다(`pg_relation_filenode`가 그대로) |
| 행 수와 합계 | 그대로. `opening`은 모두 false |
| 새 칸을 모르는 INSERT | 된다. `opening`은 false |

돌리지 않은 것: `upgrade-rehearsal.sh`로 V200에서 올리기, V200 판 앱을 V201 DB에 띄우기, 쓰는 동안의 적용. 운영 DB의 덤프로 하는 리허설(§3)에서 함께 본다.
