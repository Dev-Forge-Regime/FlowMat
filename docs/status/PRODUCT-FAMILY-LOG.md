# 제품 가족 작업 기록 (ADR-079)

> **현행 문서** · 시작 2026-12-05. [ADR-079](../architecture/adr/ADR-079-product-family.md)의 단계(P0, 트랙 A·B·C)마다 바뀐 것, 테스트 결과, 남은 문제, 측정값, 다음 일을 적는다. 결정은 ADR에, 진행은 여기에 쓴다. 끝난 일은 [WORKBOARD](WORKBOARD.md)에도 한 줄 적는다.

이번 승인(2026-12-05)에 들지 않는 것: ERP·MES·CRM의 물리 DB 분리, `main`에 들어간 마이그레이션 수정, 재고 원장 변경, 운영 배포, 기존 계산 엔진 삭제.

## P0. 결정과 문서 정리

**바뀐 것**

- ADR-079를 썼다. ADR-049 결정 3과 ADR-050 결정 3의 상태 줄에 "목표 상태로서 ADR-079가 대신한다"를 적었다.
- 조직 이름을 `Dev-Forge-Regime`으로 바꿨다: `modules.yml`, `AGENTS.md`, 편집기 스킬, 분리 후보, 월간 계획, 편집기 사본 테스트의 설명 문구. npm 스코프 `@dev-forge-group`은 식별자라 두었다(A2).
- `modules.yml`: `workflow`·`flowrun`의 후보 저장소(flowmat-mes)를 지웠다(FlowMat에 남는다). `partner`·`sales`·`billing`의 후보를 flowmat-crm에서 flowmat-erp로 바꿨다(ADR-050의 ERP 에디션과 같게). 저장소 역할 문구를 ADR-079에 맞췄다.
- 로드맵 §1 저장소 표, §8 "이번 달에 하지 않는 일", §12 P2의 5·6번을 고쳤다. 전사 계획과 분리 후보 문서 머리에 ADR-079를 가리키는 줄을 더했다.

**테스트**

- 로컬: `ModuleCatalogTest` 5건 통과(처음엔 YAML 값 안의 `: ` 때문에 5건 모두 실패, 고친 뒤 통과). 프런트 `flowmatEditorCopy.test.ts`·`moduleCatalog.test.ts` 통과. `git diff --check` 깨끗.
- `ModuleCatalogDataTest`는 Docker가 없어 로컬에서 못 돌렸다. `modules.yml`이 테스트 선택 키(`testImpact.key`)에 들어 있어 PR CI에서 백엔드 테스트가 모두 다시 돈다.

**남은 문제**

- D-ROUTING: `production`이 `workflow`·`flowrun`에 의존하고 외래 키 2개(`production_run → workflow_revision`, `flow_run → production_run`)가 있다. "FlowMat은 업무 제품의 상위가 아니다"와 어긋난다. 2026-12-05 추가 결정으로 방향을 정했다(ADR-079 결정 4: MES가 Routing의 원본). 표 구조와 이전은 C2에서.

**P0 둘째 판(2026-12-05, 추가 결정 반영)**

- ADR-079를 다시 썼다: 공통 엔진과 확장 규격(결정 2), 데이터 주인에 설비·작업자·Routing(결정 3), D-ROUTING(결정 4), 제품별 단독·함께·외부 모드와 원본 전환(결정 5), 도메인 팩(결정 6), 실행기 SPI와 결과 불명확·되돌릴 수 없는 결과(결정 7), 출력의 종류(결정 8), 이벤트 봉투와 공통 플랫폼의 호환(결정 9), 최적화≠AI(결정 11), 위험별 품질 기준(결정 13), 세 트랙(결정 14).
- 관련 ADR의 상태 줄에 ADR-079를 가리키는 줄을 더했다: ADR-003(9-(b)), ADR-039(결정 3), ADR-043, ADR-055, ADR-059(결정 4).
- `modules.yml`: `catalog`·`workforce`·`production`에 나눌 방향을 `extraction_notes`로 적었다.
- 검토안에서 고친 것: 이벤트의 `tenantId`는 조직·프로젝트로, 도메인 팩의 `permissions`는 요청이지 부여가 아니다, 커버리지는 Java 서버 제품에서 바닥(45%·30%)으로 유지(AGENTS.md)하고 다른 저장소는 위험별 검증을 필수로.

## A1. compute 라이브러리 추출

**설계**

- 옮기는 것: `compute/Cargo.toml`·`Cargo.lock`(워크스페이스), `compute/condition-expression`, `compute/flow-kernel`. Git 이력과 함께(`git subtree split`, 경로만 바꾸고 커밋 내용은 그대로).
- 남기는 것:
  - 고정 입력(`*/fixtures`)의 원본. Java 테스트가 쓰는 계약이고(`ConditionExpressionFixtureTest`, `FlowKernel*FixtureTest`), 프런트 테스트도 읽는다. 경로를 바꾸지 않아 Java·프런트 테스트를 고치지 않는다.
  - `compute/sequence-optimizer`(Python·OR-Tools). 최적화라 옮긴다면 flowmat-compute다(ADR-079 결정 11). 시점은 ADR-039 3단계를 정할 때.
  - 편집기가 싣는 `flowmat_frontend/src/shared/wasm/flowmat_flow_kernel.wasm`.
- flowmat-compute 쪽: 고정 입력의 사본을 FlowMat 커밋과 함께 적어 두고 자기 CI에서 `cargo test`·WASM 대조를 돌린다. 판은 태그(`v0.1.0` …)로 낸다.
- FlowMat 쪽: 쓰는 compute 판을 한 파일에 고정한다. `compute.yml`은 그 판을 받아 FlowMat의 고정 입력을 덮어 돌리고, 커밋된 WASM이 그 판의 재현 빌드와 바이트가 같은지 본다. Java가 고정 입력을 바꾸면 이 검사가 실패하므로 지금과 같은 보장이 남는다.
- 알고리즘은 바꾸지 않는다. 옮기는 PR에는 소스 변경이 없다.

**진행**: 아래 "A1 진행"에 단계마다 적는다.

### A1 진행

**1단계: flowmat-compute로 옮기기(2026-12-05, [flowmat-compute#1](https://github.com/Dev-Forge-Regime/flowmat-compute/pull/1))**

- `git filter-repo`로 `compute/Cargo.toml`·`Cargo.lock`·`condition-expression/`·`flow-kernel/`만 남기고 경로를 저장소 루트로 바꿨다. 원래 커밋 15개(2026-11-20 ~ 11-24)의 작성자·날짜·내용이 그대로다. AI 도구의 작성자·공동 작성자 표기는 없다.
- 옮긴 트리는 FlowMat `94f73cb`의 같은 경로와 파일이 모두 같다(`diff -r`).
- 저장소 정리 커밋 하나: `build.sh`는 `dist/`에 쓰고 `--check FILE`로 비교한다. 경로 바꿔 붙이기는 그대로(`/compute`, `/cargo`). `FIXTURES_SOURCE`, `scripts/sync-fixtures.sh`, CI, 작성자 표기 검사, README·AGENTS.md, 크레이트 README의 FlowMat 문서 링크를 절대 주소로.
- 저장소의 첫 커밋(README)과는 병합 커밋으로 이었다. force push는 하지 않았다.

**테스트(로컬, Rust 1.97.0)**

- 두 크레이트: `cargo fmt --check`, `cargo clippy -D warnings`(네이티브·wasm32), `cargo test` 통과.
- WASM으로 고정 입력: 조건식(생성분 1,500건 포함), flow-kernel `walk.json` 98·`time.json` 67 그래프 통과. 편집기 모듈로 조건식 고정 입력 통과.

**측정값**

| 항목 | 값 |
|---|---|
| 편집기 모듈 `flowmat_flow_kernel.wasm` | 660,071바이트, gzip 193,916바이트 |
| sha256 | `d334e666b9edee05f067f51e6e468110765ca5108db3aef9f8695fa8adc45fc6` |
| FlowMat에 커밋된 모듈과 | 바이트가 같다(새 위치에서 재현 빌드) |
| 조건식 단독 모듈 | 204,701바이트 |
| 깨끗한 release 빌드(flow-kernel, wasm32) | 약 4–7초 |

**남은 문제**

- FlowMat CI가 flowmat-compute를 받으려면 접근이 필요하다. flowmat-compute는 비공개, FlowMat은 공개 저장소다. Actions의 `GITHUB_TOKEN`은 다른 저장소를 읽지 못한다. 선택: (1) flowmat-compute를 공개로 바꾼다(코드는 이미 FlowMat에 공개돼 있다), (2) 읽기 전용 배포 키나 토큰을 FlowMat의 비밀값으로 둔다. 사람이 정한다.
- 2단계(FlowMat이 판을 고정해 쓰고 원래 소스를 지우기)는 위 접근이 정해진 뒤에 한다. 그때까지 FlowMat의 `compute/`가 살아 있는 사본이고, flowmat-compute는 같은 내용을 `extracting` 상태로 둔다(고치지 않는다).

**결과(2026-12-05)**

- flowmat-compute#1: CI(두 크레이트, 편집기 모듈, 작성자 표기) 모두 통과. 이력을 지키려고 squash가 아닌 병합 커밋으로 merge했다(`b33d8d5`, main 커밋 19개).
- `v0.1.0` 태그는 만들지 못했다. 이 작업 환경의 git 프록시가 태그 push를 403으로 거절했다(브랜치 push는 됨). 사람이 `b33d8d5`에 `v0.1.0`을 달아야 한다(`git tag -a v0.1.0 b33d8d5 && git push origin v0.1.0`, 또는 GitHub 릴리스).
- FlowMat PR #243의 백엔드 CI에서 테스트 클래스 514개가 모두 돌았다(`modules.yml`이 바뀌어 건너뛴 것 0). `ModuleCatalogDataTest` 포함.

**다음**: 태그와 접근(위 "남은 문제")이 정해지면 FlowMat 쪽 2단계 PR.

- 2026-12-06: 접근 문제는 풀렸다(flowmat-compute 공개). 태그는 아직 없어 판을 커밋 SHA로 고정한다.

**2단계: FlowMat이 판을 고정해 쓰기(2026-12-06)**

- `compute/COMPUTE_VERSION`: flowmat-compute `b33d8d5`(옮긴 첫 판). 태그 `v0.1.0`이 생기면 이 커밋에 단다.
- `scripts/compute/checkout.sh`: 그 판을 받고 FlowMat의 고정 입력을 그 위에 덮는다. `compute.yml`과 `scripts/perf/condition-bench.sh`가 쓴다.
- `compute.yml`: 두 크레이트를 FlowMat의 고정 입력으로 `cargo test`와 WASM 대조, 그 판으로 편집기 모듈을 빌드해 커밋된 모듈과 바이트 비교, 편집기 모듈로 조건식 고정 입력 대조. `fmt`·`clippy`는 소스가 있는 flowmat-compute의 CI가 본다.
- FlowMat에서 지운 것: `compute/Cargo.toml`·`Cargo.lock`·`.gitignore`, 두 크레이트의 소스·테스트·예제·WASM 스크립트·툴체인 파일. 남긴 것: `compute/*/fixtures`(Java가 답을 씀), `compute/sequence-optimizer`, 편집기 모듈.
- `modules.yml`: `compute`를 `independent`(원본은 flowmat-compute, 여기엔 판 고정과 고정 입력)로, flowmat-compute 저장소를 `active`로.
- README·AGENTS.md·PR 검사 스킬·문서 링크 9개·코드 주석을 새 위치로.

**테스트(로컬)**: 고정한 판을 받아 두 크레이트 `cargo test` 통과, 그 판의 편집기 모듈이 커밋된 모듈과 바이트가 같다(660,071바이트). 프런트 lint·typecheck, 커널·조건식·카탈로그 Vitest 18건 통과. 백엔드 `ModuleCatalogTest`, 조건식·커널·순서 고정 입력 테스트 통과. `FlowKernelWalkFixtureTest`는 Testcontainers가 필요해 로컬(Docker 없음)에서는 못 돌렸다. CI에서 본다.

**측정값**: 판을 받아 release WASM을 처음 빌드하는 데 약 41초(의존성 포함, 로컬).

**결과(2026-12-06)**: FlowMat #244 squash merge `10bb303`. 검사 15개 모두 통과. 백엔드 3/3 조각은 처음에 Spring Boot 4.2.0 Gradle 플러그인을 내려받지 못해 테스트 전에 멈췄고(빌드 9초), 다시 돌려 통과했다. 테스트가 아니라 CI의 플러그인 저장소 접근이 불안정했던 것으로 기록한다. flowmat-compute#2(`c76185e`)로 `FIXTURES_SOURCE`를 이력 재작성 뒤 SHA(`3e59ac4`)로 고쳤다.

## A2. 편집기 패키지 스코프와 소비 구조

**결정(2026-12-06)**: npmjs.com 공개, 이름 `@dev-forge-regime/flowmat-editor`.

**바뀐 것**

- flowmat-editor#5(`d804bf6`): 이름·저장소 주소·`publishConfig`(npmjs, public, provenance), 판 0.1.1, Publish 워크플로를 npmjs로(`NPM_TOKEN`, `id-token: write`), README의 설치 안내. 소스는 0.1.0(`f8d06f4`)과 같다.
- 발행: Publish 워크플로(main, run 47626218413). 첫 두 시도는 거절됐다. 토큰에 2FA 우회가 없었고(403), 그다음은 npm 조직이 아직 없었다(404 Scope not found). 조직을 만들고 토큰을 바꾼 뒤 세 번째에 발행됐고, 워크플로가 `v0.1.1` 태그를 달았다.
- FlowMat: `flowmat_frontend/package.json`에 `"@dev-forge-regime/flowmat-editor": "0.1.1"`(정확한 판). import 20곳을 패키지 진입점(`.`, `./react`)으로 바꾸고 `src/lib/flowmat-editor` 사본(45파일)과 `flowmatEditorCopy.test.ts`를 지웠다. `flowmatEditorPackage.test.ts`가 고정한 판, 설치된 판, 사본 없음, 진입점 두 개로만 쓰는지를 본다. `modules.yml`의 `editor`는 `independent`.

**확인**

- npm의 0.1.1 tarball(`sha512-+VFU+yKfq6wB…`, provenance 증명 있음)의 `dist`가 태그 소스로 빌드한 `dist`와 같다. 그 소스의 테스트가 아닌 파일은 지운 사본과 모두 같다. 그래서 FlowMat의 편집기 동작은 바뀌지 않는다.
- 프런트: lint, typecheck, e2e 타입 검사, Vitest 184파일 1,174건, build.

**남은 것**

- 0.1.0까지는 GitHub Packages의 옛 이름(`@dev-forge-group/flowmat-editor`)에 남는다. 지우지 않는다(이전 커밋의 재현 빌드).
- 되돌리기: 이 PR을 되돌리면 사본과 사본 테스트가 돌아온다. 패키지 판은 npm에 남는다.

## C1. 아웃박스와 이벤트 계약

결정은 [ADR-080](../architecture/adr/ADR-080-outbox-events.md)이다.

- **표.** V164: `outbox_event`(봉투와 상태·시도·다음 시도·마지막 오류), `outbox_delivery`(이벤트 × 받는 쪽).
- **쓰기.** `platform`의 `OutboxWriter.append`는 부르는 쪽 트랜잭션 안에서만 쓴다. 상관 id는 요청 id다.
- **전달.** `OutboxDispatcher`가 5초마다(`app.outbox.dispatch-interval`) 대기 이벤트를 `FOR NO KEY UPDATE SKIP LOCKED`로 잡아 받는 쪽마다 따로 트랜잭션에서 넘긴다. 처리와 전달 기록이 한 트랜잭션이라 다시 전달해도 결과는 한 번이다.
  - 처음에는 `FOR UPDATE`로 잡았는데, 전달 기록의 외래 키가 같은 이벤트 행에 key-share 잠금을 걸어 바깥 트랜잭션과 서로 기다렸다. key-share와 겹치지 않는 `FOR NO KEY UPDATE`로 바꿨다.
- **순서와 실패.** 같은 집합체의 앞 이벤트가 끝나지 않았으면 기다린다. 실패는 30초부터 두 배씩(최대 1시간) 늦추고, 다섯 번이면 `failed`로 둔다. `retry(eventId)`가 다시 돌린다.
- **첫 이벤트와 받는 쪽.** 수주 확정이 `erp.sales.order.confirmed` v1을 같은 트랜잭션에 적는다. 계획 제안(`OrderConfirmedPlanNotice`)이 받아, 더 계획할 줄이 있으면 확정한 사람에게 알림을 한 번 보낸다. MES를 끈 프로젝트에는 보내지 않는다.
- **확인.** `OutboxIntegrationTest`(실제 Postgres) 3건: 확정 → 이벤트 → 알림 한 번(다시 전달해도 하나), 거절된 확정은 이벤트 없음, MES 꺼짐은 알림 없음 / 실패 다섯 번 → `failed` → 재처리 / 같은 집합체 순서. 모듈 경계·카탈로그 테스트 통과.
- **남은 것.** 브로커 선택과 프로세스 밖 전달, 오래된 기록 정리, 실패 이벤트 화면, 정합성 대조(ADR-080 "결정하지 않은 것").
- **끝(2026-12-06).** PR #245, `main` `f215966`. 모든 CI 통과.

## C2. 데이터 소유 확정 (계획)

- 이전 계획은 [ADR-081](../architecture/adr/ADR-081-data-ownership-migration-plan.md)이다. 2026-12-22에 승인됐다(Accepted). 코드는 C2a(모듈 나누기, 마이그레이션 없음)부터 단계마다 따로 한다.
- 2026-12-06 `main`(V164)을 버리는 Postgres에 적용해 모듈 사이 외래 키를 셌다: 21개(`project`·`platform` 제외). ADR-081 배경의 표가 그 목록이다.
- C2a 첫째(2027-01-01): 프로젝트 휴일(`/holidays`, `project_holiday`, `ProjectHolidayQuery`)을 `catalog`에서 `project`로 옮겼다. 코드만 옮겼고 API·표·동작은 그대로다. `workforce`가 `catalog`를 쓰던 곳은 휴일뿐이라 그 모듈 의존도 없어졌다.
- C2a 둘째(2027-01-01): 설비 조회를 `CatalogQuery`에서 `EquipmentQuery`로 나눴다. 설비 쪽은 품목을 `catalog`의 공개 계약으로만 읽고, `workflow`는 설비를 자기 인터페이스 `ProjectEquipmentCheck`로 묻는다(구현은 `production`).
- C2a 셋째(2027-01-01): 설비 코드를 새 모듈 `equipment`로 옮겼다. 표·API·동작은 그대로다. 엄격한 JSON 입력 검사 `SetupInput`은 품목과 설비가 함께 쓰므로 `platform`으로 옮겼다. 나누고 보니 `equipment_changeover → item` 외래 키가 모듈 사이의 것이 되어 상한이 21에서 22가 됐다(DB의 외래 키는 그대로, ADR-081 22번).
- 제안한 순서: C2a 모듈 나누기(코드만) → C2b 설비(바꿀 것 없음) → C2c Routing과 두 외래 키 → C2d 품목 사본 → C2e 재고·LOT(원장, 별도 계획 ADR) → C2f 같은 제품 안은 그대로.


## B1. 노드 실행기 SPI와 첫 내장 실행기

결정은 [ADR-082](../architecture/adr/ADR-082-node-executor-spi.md)다.

- **표.** V165: `process_executor`(초안 노드의 실행기와 설정), `flow_run_executor_call`(시도 하나에 호출 하나, `(step_id, request_id)` 유일, 끝나지 않은 호출은 단계마다 하나).
- **SPI.** `workflow`의 `application.publicapi.executor`: `NodeExecutor`(자기 설명·설정 검사·실행·조회·취소), `ExecutorDescriptor`, `ExecutorRequest`, `ExecutorOutcome`(성공·실패·받아 둠·결과 불명확), `NodeExecutors`. 발행이 판을 스냅숏 `nodeExecutors`에 고정한다.
- **호스트.** `FlowRunExecutorService`: 잡아서 커밋 → 트랜잭션 없이 실행(시간 제한) → 기록 → 단계 반영. HTTP 연동 실행과 같은 순서다. 같은 `requestId`는 기록을 돌려주거나 조회만 한다.
- **첫 실행기.** `data.transform` 1.0.0: 입력 스키마, 매핑, 검사. 분기는 그래프의 게이트웨이가 출력을 보고 한다.
- **확인.** `NodeExecutorIntegrationTest`(실제 Postgres) 2건. 제조 표에 행이 생기지 않음을 함께 본다.
- **남은 것.** 화면(실행기 설정, 실행 버튼, 결과·실패), 실행 결과 JSON 출력(B3), 도메인 팩과 판 호환 규칙(B2), HTTP 연동 실행을 SPI로 옮기기.

## B2. 도메인 팩 형식과 소프트웨어·데이터 팩(일부)

결정은 [ADR-083](../architecture/adr/ADR-083-domain-pack-format.md)이다.

- **형식.** `packs/<id>/manifest.yaml`(형식 v1): 노드 종류마다 포트·스키마·검증식, 실행기 `{id, version}`, 설정 견본, 정책. 서버 시작 때 검사하고, 모르는 칸이나 싣지 않은 실행기 판이면 서버가 뜨지 않는다. 권한 칸은 없다.
- **표.** V166: `process_pack_node`(노드가 어느 팩의 어느 종류에서 왔는지).
- **팩 노드.** `POST /workflows/{id}/pack-nodes`가 기존 서비스로 노드·포트·정책·실행기를 한 트랜잭션에 만든다. 발행이 팩 판을 스냅숏 `domainPacks`에 고정한다.
- **첫 팩.** `software-data` 0.1.0: `read-batch`·`check-batch`·`store-dataset`(모두 `data.transform` 1.0.0)과 사람이 보는 `review`.
- **확인.** `DomainPackIntegrationTest`(ERP·MES를 끈 프로젝트에서 만들기 → 발행 → 실행 끝까지, 제조 표 행 없음), `DomainPackRegistryTest`.
- **남은 것.** 제조 팩(`ResourceTypes` 옮기기), 팩 팔레트 화면, 팩의 고정 입력 테스트와 견본 갱신.

## B3. 실행 결과 JSON 출력(일부)

- **출력.** `GET /flow-runs/{id}/result`가 `flowmat.run-result` v1을 낸다([형식](../domain/run-result-export.md)): 재현 정보(Revision, 팩·실행기 판, 실행 id, 만든 시각), 단계별 입력·출력·시도 수·실행기 호출, 실패 원인(`run_failed`의 코드·사유와 그 단계). 읽기만 하고 마이그레이션은 없다.
- **확인.** `RunResultExportIntegrationTest`(끝난 실행과 빈 묶음으로 실패한 실행, 없는 실행 404).
- **남은 것.** 내려받기·실패 표시 화면(4주차), YAML·웹훅 출력(ADR-079 결정 8의 다음 차례).

## B 4주차. 화면과 실 API 브라우저 E2E

- **화면.** 작업 화면 왼쪽의 "도메인 팩"(팩 노드 넣기). 실행 화면: 실행기가 붙은 단계의 "N번 단계 실행"(요청 id를 탭에 두어 답을 잃어도 같은 id로 다시 묻는다), 마지막 호출의 상태·사유, "실행이 실패한 이유", "결과 내려받기(JSON)". 실제 실행에서는 그 단계의 손 보고 칸이 없다. 새 문구와 서버 사유는 한국어 표(`ko.ts`, `serverMessages.ko.json`)에 넣었다.
- **E2E.** 실 API `executor-flow-real-api.spec.ts`(`browser-e2e.yml` 1조각), 모의 `flow-run-executor-result.spec.ts`.
- **증명의 범위.** 소프트웨어·데이터 한 분야의 한 흐름이다. ADR-079 결정 2대로 이것만으로 "범용이다"를 사실로 쓰지 않는다. 다음 검증은 하드웨어 신호 처리나 펌웨어 상태 기계(결정 6의 차례).
- **다음**(2026-12-12): 두 번째 분야 팩 `signal-processing` 0.1.0(12-14 ~ 12-18), YAML 출력과 웹훅 ADR(12-21 ~ 12-25), 웹훅 실행기(12-28 ~ 01-08). 계획은 [로드맵 §8](ROADMAP-2026-11-23.md)의 "남은 주".

## B 두 번째 분야. 신호 처리 팩

- **팩.** `signal-processing` 0.1.0: `read-signal`·`smooth-signal`(이동 평균 5)·`decimate-signal`(2개마다 하나)·`detect-crossings`(0.5를 위로 넘김). 모두 내장 `signal.transform` 1.0.0([설명](../domain/signal-processing-pack.md)).
- **바뀌지 않은 것.** 흐름 엔진, 실행(`flowrun`), 팩 형식(`formatVersion` 1), DB(마이그레이션 없음), 제조 쓰기 경로.
- **확인.** `SignalPackIntegrationTest`(사각파 16개 → 고른 신호 12개·솎아낸 신호 6개·넘김 2개가 손계산과 같음, 표본 3개는 창 5를 못 채워 `INPUT_INVALID`, 제조 표 행 없음). 회귀 `DomainPackIntegrationTest`(첫 팩을 목록 0번 대신 id로 찾게 고침)·`NodeExecutorIntegrationTest`·`DomainPackRegistryTest`·`RunResultExportIntegrationTest`.
- **남은 문제.** 포트 스키마에 목록 형이 없다(실행기가 검사). 펌웨어 상태 기계는 사건을 기다리며 도는 실행이 필요해 지금 엔진(정해진 횟수의 닫힌 고리)에 맞는지 정하지 않았다.
- **다음.** YAML 출력과 웹훅 ADR(12-21 ~ 12-25).

## B 출력. YAML과 웹훅 ADR

- **YAML.** `GET /flow-runs/{id}/result?format=yaml`이 JSON과 같은 문서를 YAML 파일로 낸다(문자열은 늘 따옴표, 다시 읽으면 JSON의 나무와 같음). 발행판 정의 `GET /workflows/{id}/revisions/{rid}/definition`(JSON, `?format=yaml`)은 `flowmat.workflow-definition` v1: 재현 정보와 발행 스냅숏. [형식](../domain/run-result-export.md). 화면에 "결과 내려받기(YAML)".
- **웹훅 ADR.** [ADR-084](../architecture/adr/ADR-084-webhook-executor.md). 새 HTTP 길을 만들지 않고 외부 HTTP 연동(`connector`)의 게이트웨이로 보낸다. 노드 설정은 URL이 아니라 프로젝트 HTTP 프로필의 작업이다.
- **바뀌지 않은 것.** DB(마이그레이션 없음), 제조 쓰기 경로, 기존 JSON 출력.
- **확인.** `RunResultExportIntegrationTest`(YAML·정의, 없는 실행의 YAML 404), `OpenApiContractTest`(계약 갱신), `ProjectIsolationSweepIntegrationTest`, 모듈 경계 테스트, 모의 E2E `flow-run-executor-result.spec.ts`.
- **다음.** 웹훅 실행기 구현(12-28 ~ 01-08).

## B 출력. 웹훅 실행기

- **실행기.** `webhook.post` 1.0.0(HTTP, 외부 부작용). 설정 `{profileVersionId, operationId, idempotent}`, URL은 받지 않는다. 보내는 길은 `connector`의 게이트웨이 하나(배포 허용 출처, 사설·루프백·메타데이터 차단, DNS 고정, 재지정 안 따름, 128 KiB, 전체 15초). 게이트웨이에 `Idempotency-Key` 머리말 길과 켜짐 조회를 더했다([ADR-084](../architecture/adr/ADR-084-webhook-executor.md)).
- **결과 분류.** 성공 → 출력 `{status, response}`. 꺼짐·정책·자격 증명 → 재시도 없는 실패. 4xx·3xx → 실패. 5xx·408·429 → 멱등이면 재시도 가능 실패, 아니면 결과 불명확. 보냈는지 모름 → 결과 불명확, 다시 물으면 멱등일 때만 같은 키로 다시 보낸다.
- **바뀌지 않은 것.** DB(마이그레이션 없음), 기존 HTTP 실행 바인딩, 제조 쓰기 경로, 화면.
- **확인.** `WebhookExecutorIntegrationTest`, connector·`FlowRunHttp*` 테스트 전부, `NodeExecutorIntegrationTest`, 팩 테스트 둘, `OpenApiContractTest`, `ModuleBoundaryTest`.
- **남은 문제.** 본문 서명(HMAC)과 비밀값 회전, 같은 출처의 동시 실행 한도, 실행기 설정 화면(ADR-084 "결정하지 않은 것").
- **다음.** 1개월 계획(01-08까지)의 개발 일이 모두 들어갔다. 01-08까지는 사람 검증을 돕는다: 파일럿 묶음 리허설과 비전문가 시험 예행, 웹훅을 화면에서(로드맵 §8 "다음 일").

## 2026-12-06 외부 검토: B 트랙 착수와 다음 1개월

받아들인 것: B 트랙을 지금 시작하고, 비제조 흐름 하나를 제품 화면에서 끝까지 돌려 증명하며, 그동안 제조 쪽(재고 원장, 제조 쓰기 경로, 기존 마이그레이션)은 바꾸지 않는다. rc는 HEAD에 바로 달지 않고 점검표가 통과한 SHA에 달며, B 때문에 rc를 미루지 않고, 사람 검증(비전문가 시험, 파일럿)을 나란히 한다. 고친 것: B의 단계 번호는 검토안의 번호 대신 ADR-079 트랙 표의 B1–B3에 맞췄다. 점검표는 2026-11-24 `96814e8`에서 이미 통과했으나 그 뒤 ERP E1–E12·에디션·아웃박스가 들어왔으므로 다시 돌린다. 외부 ERP 어댑터(D4)와 회계 공통 규격은 따로 설계하지 않고 B3의 출력 연결과 파일럿의 요구에서 시작한다. 가격은 정가를 보류하고 파일럿 조건만 정한다. 계획은 [로드맵 §8](ROADMAP-2026-11-23.md)에 있다.

## C. 저장소 나누기 시작 (2027-01-01)

- **결정.** CRM·MES·ERP를 먼저 하고 저장소를 나눈다([로드맵](ROADMAP-2026-11-23.md)의 "지금 먼저 하는 일"). ADR-079의 2027-01-01 추가 결정에 범위를 적었다.
- **차례와 까닭.** CRM은 밖으로 거는 외래 키가 `project` 하나뿐이고 12-05의 리허설이 있다. MES는 Routing이 새 자료라 사본이 둘이 되지 않는다. ERP는 재고·LOT 외래 키(ADR-081의 #12·13·16·17·20)와 원장이 얽혀 있어 마지막이다.
- **남긴 것.** 외래 키·표를 지우는 마이그레이션, 재고 원장의 이전, 실제 전환은 사람이 따로 정한다. 전환 전까지 사용자가 쓰는 것은 FlowMat의 지금 화면이다.
- 이 뒤의 진행은 각 저장소의 문서와 이 기록에 적는다.
