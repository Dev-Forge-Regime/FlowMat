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
- 저장소 정리 커밋 하나: `build.sh`는 `dist/`에 쓰고 `--check FILE`로 비교한다. 경로 바꿔 붙이기는 그대로(`/compute`, `/cargo`). `FIXTURES_SOURCE`, `scripts/sync-fixtures.sh`, CI, 작성자 표기 검사, README·AGENTS.md·CLAUDE.md, 크레이트 README의 FlowMat 문서 링크를 절대 주소로.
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

- flowmat-compute#1: CI(두 크레이트, 편집기 모듈, 작성자 표기) 모두 통과. 이력을 지키려고 squash가 아닌 병합 커밋으로 merge했다(`7da4b96`, main 커밋 19개).
- `v0.1.0` 태그는 만들지 못했다. 이 작업 환경의 git 프록시가 태그 push를 403으로 거절했다(브랜치 push는 됨). 사람이 `7da4b96`에 `v0.1.0`을 달아야 한다(`git tag -a v0.1.0 7da4b96 && git push origin v0.1.0`, 또는 GitHub 릴리스).
- FlowMat PR #243의 백엔드 CI에서 테스트 클래스 514개가 모두 돌았다(`modules.yml`이 바뀌어 건너뛴 것 0). `ModuleCatalogDataTest` 포함.

**다음**: 태그와 접근(위 "남은 문제")이 정해지면 FlowMat 쪽 2단계 PR.

- 2026-12-06: 접근 문제는 풀렸다(flowmat-compute 공개). 태그는 아직 없어 판을 커밋 SHA로 고정한다.

**2단계: FlowMat이 판을 고정해 쓰기(2026-12-06)**

- `compute/COMPUTE_VERSION`: flowmat-compute `7da4b96`(옮긴 첫 판). 태그 `v0.1.0`이 생기면 이 커밋에 단다.
- `scripts/compute/checkout.sh`: 그 판을 받고 FlowMat의 고정 입력을 그 위에 덮는다. `compute.yml`과 `scripts/perf/condition-bench.sh`가 쓴다.
- `compute.yml`: 두 크레이트를 FlowMat의 고정 입력으로 `cargo test`와 WASM 대조, 그 판으로 편집기 모듈을 빌드해 커밋된 모듈과 바이트 비교, 편집기 모듈로 조건식 고정 입력 대조. `fmt`·`clippy`는 소스가 있는 flowmat-compute의 CI가 본다.
- FlowMat에서 지운 것: `compute/Cargo.toml`·`Cargo.lock`·`.gitignore`, 두 크레이트의 소스·테스트·예제·WASM 스크립트·툴체인 파일. 남긴 것: `compute/*/fixtures`(Java가 답을 씀), `compute/sequence-optimizer`, 편집기 모듈.
- `modules.yml`: `compute`를 `independent`(원본은 flowmat-compute, 여기엔 판 고정과 고정 입력)로, flowmat-compute 저장소를 `active`로.
- README·AGENTS.md·PR 검사 스킬·문서 링크 9개·코드 주석을 새 위치로.

**테스트(로컬)**: 고정한 판을 받아 두 크레이트 `cargo test` 통과, 그 판의 편집기 모듈이 커밋된 모듈과 바이트가 같다(660,071바이트). 프런트 lint·typecheck, 커널·조건식·카탈로그 Vitest 18건 통과. 백엔드 `ModuleCatalogTest`, 조건식·커널·순서 고정 입력 테스트 통과. `FlowKernelWalkFixtureTest`는 Testcontainers가 필요해 로컬(Docker 없음)에서는 못 돌렸다. CI에서 본다.

**측정값**: 판을 받아 release WASM을 처음 빌드하는 데 약 41초(의존성 포함, 로컬).

## A2. 편집기 패키지 스코프와 소비 구조 (계획)

**사실**

- 패키지는 `@dev-forge-group/flowmat-editor@0.1.0`, GitHub Packages(npm)에 있다. 편집기 저장소의 `package.json`은 아직 옛 조직 URL을 적고 있다.
- GitHub Packages의 npm 패키지는 스코프가 소유 계정 이름과 같아야 한다. 조직 이름이 바뀌었으므로 다음 릴리스는 `@dev-forge-regime/flowmat-editor`로 낸다.
- GitHub Packages의 npm 레지스트리는 공개 패키지도 인증해야 받을 수 있다. FlowMat은 공개 저장소라, 패키지로 바꾸면 토큰 없는 사람은 `npm ci`를 못 한다. 2026-11부터 막혀 있던 `read:packages` 토큰 문제가 이것이다.

**선택지**

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| A. GitHub Packages, 새 스코프 | `@dev-forge-regime/flowmat-editor@0.1.1`(내용 그대로)을 낸다. FlowMat CI에 `packages: read`, 패키지 설정에서 FlowMat 저장소에 읽기 허용 | 지금 발행 흐름 그대로 | 개발자마다 토큰. 외부 기여자는 설치 불가 |
| B. npmjs.com 공개 | 편집기 저장소는 공개라 npmjs에 `@dev-forge-regime/flowmat-editor`로 공개 발행 | 토큰 없이 설치, CI 단순 | 공개 발행(외부에 내는 일)이라 사람 승인. npm 조직 이름 확보 |
| C. 저장소 태그를 Git 의존으로 | `github:Dev-Forge-Regime/flowmat-editor#v0.1.1` | 레지스트리 없음 | 설치 때 빌드가 필요하고 재현성이 약함 |

**권장: B.** 편집기는 이미 공개 소스이고, 공개 FlowMat이 토큰 없이 빌드되어야 한다. B가 승인되지 않으면 A로 하고 개발자 토큰 안내를 `docs/local-development.md`에 쓴다.

**순서(어느 안이든)**

1. 편집기 저장소: `package.json`의 `name`·`repository`를 새 조직으로, 소스는 그대로 0.1.1 발행. 이 단계에 기능 변경을 섞지 않는다.
2. FlowMat: `.npmrc`(A만), `package.json` 의존 추가, `src/lib/flowmat-editor`를 지우고 import를 패키지로. `flowmatEditorCopy.test.ts`는 사본이 없어지므로 "설치된 판이 고정한 판과 같은지" 보는 테스트로 바꾼다.
3. 프런트 검사 전부, 모의 E2E, 편집기가 지나는 실 API 여정.
4. 옛 스코프 0.1.0은 지우지 않는다(이전 커밋의 재현 빌드를 위해). 더 받을 수 없게 되면 이 문서에 적는다.

**필요한 사람 결정**: 안 A·B 중 무엇, B면 npm 조직 이름과 발행 토큰.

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

## B1. 노드 실행기 SPI와 첫 내장 실행기

결정은 [ADR-082](../architecture/adr/ADR-082-node-executor-spi.md)다.

- **표.** V165: `process_executor`(초안 노드의 실행기와 설정), `flow_run_executor_call`(시도 하나에 호출 하나, `(step_id, request_id)` 유일, 끝나지 않은 호출은 단계마다 하나).
- **SPI.** `workflow`의 `application.publicapi.executor`: `NodeExecutor`(자기 설명·설정 검사·실행·조회·취소), `ExecutorDescriptor`, `ExecutorRequest`, `ExecutorOutcome`(성공·실패·받아 둠·결과 불명확), `NodeExecutors`. 발행이 판을 스냅숏 `nodeExecutors`에 고정한다.
- **호스트.** `FlowRunExecutorService`: 잡아서 커밋 → 트랜잭션 없이 실행(시간 제한) → 기록 → 단계 반영. HTTP 연동 실행과 같은 순서다. 같은 `requestId`는 기록을 돌려주거나 조회만 한다.
- **첫 실행기.** `data.transform` 1.0.0: 입력 스키마, 매핑, 검사. 분기는 그래프의 게이트웨이가 출력을 보고 한다.
- **확인.** `NodeExecutorIntegrationTest`(실제 Postgres) 2건. 제조 표에 행이 생기지 않음을 함께 본다.
- **남은 것.** 화면(실행기 설정, 실행 버튼, 결과·실패), 실행 결과 JSON 출력(B3), 도메인 팩과 판 호환 규칙(B2), HTTP 연동 실행을 SPI로 옮기기.
