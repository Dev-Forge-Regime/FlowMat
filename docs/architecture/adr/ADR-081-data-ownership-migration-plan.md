# ADR-081: 데이터 소유 확정과 이전 계획 (트랙 C2)

작성일: 2026-12-06

## 상태

**Accepted (2026-12-22, 사용자 결정: "ADR-081 승인").** 2026-12-06에 제안했다. [ADR-079](ADR-079-product-family.md) 트랙 C2의 "이전 계획 ADR"이다. 이 ADR은 코드·마이그레이션을 바꾸지 않는다. 아래 단계의 코드는 단계마다 승인을 받은 뒤 따로 한다.

수용 기준(2026-12-22 모두 닫힘):

- [x] 결정 1의 `catalog`·`workforce` 나누기에 동의
- [x] 결정 2의 Routing 표 구조와 두 외래 키의 해제 방법에 동의
- [x] 결정 3의 단독 모드 최소 기준정보 범위에 동의
- [x] 결정 4의 원본 전환 정책에 동의
- [x] 결정 5의 외래 키 21개 처리 순서와 각 단계의 되돌리는 법에 동의
- [x] 결정 6의 사람 승인 지점에 동의

## 배경

- ADR-079 결정 3은 ERP·MES·CRM을 제품마다 자기 DB를 갖는 목표로 정했다. 결정 4(D-ROUTING)는 MES가 제조 Routing의 원본을 갖는다고 정했다. 표 구조, 데이터 이전, 외래 키 해제는 이 ADR로 미뤘다.
- 2026-12-06 `main`(`f215966`, V164까지)을 버리는 Postgres에 모두 적용하고, 표를 엔티티가 속한 모듈로 나눠 모듈 사이 외래 키를 셌다. `project`·`platform`을 가리키는 것을 빼면 **21개**다. `ModuleCatalogDataTest`의 상한(21)과 같다.

| # | 가리키는 표(모듈) | 칸 | 가리켜지는 표(모듈) | 제품 경계 |
|---|---|---|---|---|
| 1 | flow_run (flowrun) | production_run_id | production_run (production) | FlowMat → MES |
| 2 | flow_run (flowrun) | workflow_id | workflow (workflow) | FlowMat 안 |
| 3 | flow_run (flowrun) | workflow_revision_id | workflow_revision (workflow) | FlowMat 안 |
| 4 | flow_run_http_execution (flowrun) | profile_version_id | connector_profile_version (connector) | FlowMat 안 |
| 5 | process_execution_binding (workflow) | profile_version_id | connector_profile_version (connector) | FlowMat 안 |
| 6 | production_run (production) | workflow_revision_id | workflow_revision (workflow) | MES → FlowMat |
| 7 | production_run_correction_line (production) | equipment_id | equipment (catalog) | MES → 설비 |
| 8 | production_run_equipment_time (production) | equipment_id | equipment (catalog) | MES → 설비 |
| 9 | production_run_setup (production) | equipment_id | equipment (catalog) | MES → 설비 |
| 10 | work_order (production) | equipment_id | equipment (catalog) | MES → 설비 |
| 11 | stock_allocation (production) | item_id | item (catalog) | MES → ERP |
| 12 | stock_allocation (production) | inventory_id | inventory (inventory) | MES → ERP |
| 13 | stock_allocation (production) | lot_id | lot_master (inventory) | MES → ERP |
| 14 | work_instruction (production) | item_id | item (catalog) | MES → ERP |
| 15 | warehouse_task (inventory) | item_id | item (catalog) | ERP 안 |
| 16 | warehouse_task (inventory) | work_order_id | work_order (production) | ERP → MES |
| 17 | warehouse_task (inventory) | allocation_id | stock_allocation (production) | ERP → MES |
| 18 | inspection_standard (quality) | item_id | item (catalog) | MES → ERP |
| 19 | nonconformity (quality) | item_id | item (catalog) | MES → ERP |
| 20 | nonconformity (quality) | lot_id | lot_master (inventory) | MES → ERP |
| 21 | nonconformity (quality) | production_run_id | production_run (production) | MES 안 |
| 22 | equipment_changeover (equipment) | from_item_id, to_item_id | item (catalog) | MES → ERP |

- (2027-01-01 더함) 22번은 새로 생긴 외래 키가 아니다. 설비가 `catalog` 안에 있을 때는 모듈 안의 것이라 위의 셈에 들지 않았고, C2a에서 설비를 나누면서 드러났다.

- `catalog`는 지금 품목·단위(ERP 기준정보)와 설비·설비 달력·전환·시간당 원가(MES 운영)를 함께 갖는다. `workforce`는 근무표·출퇴근(MES 운영)과 노무 단가·할증(원가, ERP 쪽에서도 쓴다)을 함께 갖는다.

## 결정(제안)

### 1. `catalog`·`workforce` 나누기

| 지금 | 나눈 뒤 | 원본 | 표 |
|---|---|---|---|
| catalog | **item-master**(ERP) | ERP | item, item_cost_history, item_disposal_cost(_history), item_setup_attributes, unit_master |
| catalog | **equipment**(MES) | MES | equipment와 equipment_* 11개 |
| catalog | 공통 달력 | 프로젝트 | project_holiday → `project` 모듈로 |
| workforce | **workforce**(MES) | MES | worker_rota, worker_schedule(_history), worker_shift, worker_day_*, worker_attendance |
| workforce | 노무 단가 | MES가 원본, ERP는 원가 계산 때 공개 조회로 읽음 | worker_labor_rate, labor_premium_rule |

- 같은 DB, 같은 저장소에서 Gradle 모듈만 먼저 나눈다(코드 이동, 표 이름 그대로, 마이그레이션 없음). 다른 모듈은 새 모듈의 `publicapi`로만 읽는다. 이것이 C2a다.
- `item_setup_attributes`(설비 전환 규칙이 읽는 품목 속성)는 품목 쪽에 둔다. 설비 쪽은 공개 조회로 읽는다.
- **ERP만 쓰는 고객의 노무 단가.** MES가 없으면 노무 단가의 원본도 없다. 그때는 ERP가 원가 계산에 쓸 최소 노무 단가(직무·등급별 시간당 단가와 할증 규칙, 작업자 개인은 없음)를 자기 것으로 갖고 읽는다. 원가 계산은 늘 같은 공개 조회(`LaborRateQuery`)로 읽고, 그 뒤가 ERP의 표인지 MES의 공개 조회인지는 켠 제품이 정한다. 나중에 MES를 연결하면 결정 4의 원본 전환 정책을 그대로 쓴다: 직무·등급을 MES의 작업자·직무에 짝짓고, 확정하는 순간 원본이 MES가 되며, ERP의 단가는 지우지 않고 읽기 전용 기록으로 남는다. 이미 계산한 원가는 그때의 단가로 남고 다시 계산하지 않는다.

### 2. D-ROUTING의 표 구조와 두 외래 키

- MES에 **Routing**을 둔다: `routing`(품목별), `routing_revision`(판, 상태 draft·approved·retired, 유효 기간), `routing_step`(순서, 작업장·설비, 표준 시간, 작업 조건), `routing_step_material`(단계별 투입). 판 고정과 승인은 BOM(ADR-050)과 같은 모양.
- **발행**: FlowMat의 공정도에서 MES로 Routing 초안을 만드는 명령(`requestId` 멱등). 승인은 MES가 한다. 발행 기록에 `source_workflow_revision_id`를 **값으로**(외래 키 없이) 남긴다.
- **#6 `production_run.workflow_revision_id`**: 새 칸 `routing_revision_id`(외래 키, MES 안)를 더하고, 이전 기간에는 둘 다 쓴다. 기존 행은 이전 스크립트가 발행 기록으로 대응되는 Routing 판을 채우고, 대응이 없으면 그 워크플로 판을 Routing 판으로 한 번 발행해 채운다. 다 채운 뒤 `workflow_revision_id`의 외래 키만 지우고 칸은 값(기록용)으로 남긴다.
- **#1 `flow_run.production_run_id`**: 외래 키를 지우고 값으로 남긴다. 생산과 흐름 실행의 연결은 이벤트(ADR-080)로 맞춘다: MES가 `mes.production.run.finished`를 내고 FlowMat이 받아 자기 기록을 닫는다.
- 계획(ADR-043·055)의 시작점은 이전 기간 동안 "발행된 워크플로 출력 포트" 또는 "승인된 Routing" 둘 다 받는다. ADR-059 결정 4(MES는 공정도와 함께)는 Routing이 들어간 뒤 새 ADR로 바꾼다.

### 3. 단독 모드의 최소 기준정보

| 제품 | 갖는 것 | 갖지 않는 것 |
|---|---|---|
| MES | 품목 사본(코드·이름·단위·LOT 여부), 생산용 BOM 스냅숏(작업지시가 고정한 판), 설비, 작업자, Routing | 재고 수량·원장, 단가 이력, 회계 |
| CRM | 담당자·연락·기회, 최소 고객 기록(이름·사업자번호·연락처) | 수주·전표·입금 |
| ERP | 지금 있는 것 전부(ADR-050). MES가 없을 때만 직무·등급별 노무 단가(결정 1) | 설비 운영, 근무표, 작업자 개인의 단가 |

- MES 단독의 투입·산출은 실적으로만 남는다. ERP가 연결되면 실적이 재고 이동 요청(이벤트)이 된다.

### 4. 원본 전환 정책

- 단독으로 쓰던 제품에 ERP를 연결하면, 연결을 확정하는 순간 품목·거래처의 원본이 ERP가 된다.
- 연결 마법사: (1) 코드가 같은 것을 짝짓고, (2) 남은 것을 사람이 짝짓거나 ERP에 새로 만들고, (3) 대응 표(`master_link`: 로컬 id ↔ ERP id, 누가·언제)를 남기고, (4) 확정한다. 로컬 데이터는 지우지 않는다.
- 확정 뒤 로컬 사본은 읽기만 한다. 고칠 곳은 ERP다. 변경은 ERP의 이벤트로 사본에 반영한다.
- 되돌리기: 확정 뒤 30일 안에는 연결을 끊으면 로컬 사본이 다시 원본이 된다(그 사이 ERP의 변경은 사본에 남는다). 그 뒤는 새 ADR이 정한다.

### 5. 외래 키 21개의 처리 순서와 되돌리기

| 단계 | 대상(# 위 표) | 방법 | 되돌리는 법 |
|---|---|---|---|
| C2a | 없음 | 결정 1의 모듈 나누기(코드만) | 커밋 되돌리기 |
| C2b | 7·8·9·10 | 설비가 MES 안으로 들어가므로 외래 키는 MES 안의 것이 된다. 바꿀 것 없음 | — |
| C2c | 6·1 | 결정 2(Routing, 두 칸, 이전 스크립트, 외래 키 해제) | 이전 스크립트는 새 칸만 채운다. 외래 키를 지우는 마이그레이션은 마지막에 따로 하고, 되돌릴 때는 외래 키를 다시 더하는 새 마이그레이션(값이 남아 있으므로 가능) |
| C2d | 11·14·18·19·22(품목) | MES의 품목 사본을 만들고 외래 키를 사본으로 옮긴다. ERP가 있으면 사본은 ERP 품목 id를 값으로 갖는다 | 사본 id = 원래 품목 id로 만들어 두면 외래 키를 원래 표로 되돌리는 새 마이그레이션 하나 |
| C2e | 12·13·16·17·20(재고·LOT·할당) | **원장 경계.** 할당·피킹은 ERP의 공개 명령(ADR-049 결정 6)으로만 쓰고 MES는 id 값만 갖는다. 외래 키는 그때 지운다 | 지우기 전 행 수·합계 대조 결과를 남기고, 되돌릴 때 외래 키를 다시 더한다 |
| C2f | 2·3·4·5·15·21 | 같은 제품 안이므로 그대로 둔다 | — |

- 순서는 위험이 낮은 것부터다. C2e는 재고 원장과 맞물려 가장 마지막이고, 그 전에 스키마·API·트랜잭션 이전 계획(AGENTS.md "원장과 DB")을 따로 쓴다.
- 각 단계의 마이그레이션은 새 번호로만 더한다. `ModuleCatalogDataTest`의 상한(22, C2a에서 드러난 22번까지)은 단계마다 줄인다.
- 물리 DB 분리(C3–C4)는 이 ADR의 범위가 아니다. 외래 키가 다 풀린 뒤 새 ADR로 한다.

### 6. 위험과 사람 승인 지점

| 지점 | 위험 | 승인 |
|---|---|---|
| 이 ADR | 방향 | 사람(수용 기준) |
| C2c의 이전 스크립트를 운영 DB에 | 생산 실행의 연결이 끊김 | 운영 DB 작업은 정확한 대상과 되돌리는 법을 확인한 뒤(AGENTS.md 치명 등급) |
| C2c·C2d·C2e의 외래 키 삭제 마이그레이션 | 고아 행 | 각 마이그레이션 PR마다 사람의 merge |
| C2e 전체 | 재고 원장 | 별도 이전 계획 ADR과 사람 승인 |
| 원본 전환 마법사의 확정 | 기준정보 원본이 바뀜 | 고객 프로젝트 소유자가 확정 |

## 결정하지 않은 것

- MES의 품목 사본을 ERP 변경에 맞추는 방법(이벤트 구독 대 주기적 대조)
- Routing 편집 화면의 모양
- C2e의 원장 이전 계획 세부
- 물리 DB 분리의 순서(C3–C4)
