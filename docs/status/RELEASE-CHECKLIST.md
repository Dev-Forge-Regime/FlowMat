# 릴리스 후보 점검표

> **현행 문서** · 확인 2026-11-22(실행 조건과 의존성 감사 판정), 기록 2026-12-12(rc.2). 검사를 더하거나 빼면 같은 변경에서 고친다.

[월간 계획](MONTH-PLAN-2026-11-16.md) 3주차 3번이다. 한 커밋을 릴리스 후보로 부르려면 아래가 **그 커밋에서** 모두 통과해야 한다. 다른 커밋의 결과는 가져오지 않는다. 통과하면 4주차에 태그를 달고 [CURRENT_CAPABILITIES](CURRENT_CAPABILITIES.md)를 그 커밋 기준으로 맞춘다.

## 1. 자동 검사 (GitHub Actions)

그 커밋에서 아래 워크플로를 `workflow_dispatch`로 돌려 모두 초록이어야 한다. merge는 검사를 다시 돌리지 않고, PR은 이미 통과한 E2E 명세를 건너뛴다. 손으로 돌리면 빼는 것 없이 다 돈다([CI가 다시 돌리지 않는 것](../operations/ci-selection.md)).

| # | 검사 | 워크플로 | 통과 기준 |
|---|---|---|---|
| 1 | 백엔드 전체 테스트 | `backend.yml` | `./gradlew test` 실패 0, `jacocoTestCoverageVerification` 통과, `build -x test` 통과 |
| 2 | 프런트 정적 검사와 단위 테스트 | `frontend.yml` | `npm run lint`, `tsc`(앱·e2e), `npm test`, `npm run build`. 로그인 E2E 2개(`auth`, `session-cache-isolation`)는 3번 `mock-e2e.yml`에서 돈다 |
| 3 | 모의 API 브라우저 테스트 | `mock-e2e.yml` | 세 조각 모두 실패 0(재시도로 통과한 것은 원인을 적는다) |
| 4 | 실 API 브라우저 테스트 | `browser-e2e.yml` | 모든 단계 통과. 세 여정의 `purchase-warehouse-live`, `production-quality-live`, `melon-milk-journey-real-api`가 들어 있다. 이 워크플로는 스펙을 하나씩 적으므로, 새 실 API 스펙은 단계를 더해야 돈다. `labor-premium-cost-real-api`만 빠져 있다: 일회용 환경 전용 표시(`FLOWMAT_*_E2E_DISPOSABLE`)가 있어야 도는 스펙이다 |
| 5 | 작성자 표기 | `commit-attribution.yml` | 통과([AGENTS.md](https://github.com/Dev-Forge-Regime/.rules/blob/main/AiAgent/FlowMat/AGENTS.md)) |
| 6 | 의존성 감사 | `security.yml` | `npm audit --audit-level=moderate` 0건. OWASP 요약(List findings)에 새 높음·치명 항목 없음. 남기는 항목은 이유를 적는다. OWASP가 `Vulnerability data unavailable`로 실패하면 발견이 아니라 돌지 못한 것이다: 칸에 "미실행(NVD)"을 적고 후보 태그는 단다. 배포 결정 전에는 키(`NVD_API_KEY`, 활성화한 API 키)나 NVD를 고쳐 돌린 결과가 있어야 한다. 키가 없으면 첫 동기화가 오래 걸린다(그다음은 캐시) |

## 2. 세 여정

자동 검사 1과 4에 들어 있지만, 후보의 근거이므로 이름으로 확인한다.

| 여정 | 서버(실제 Postgres·Redis) | 화면(실 API) |
|---|---|---|
| 구매 → 입고 → 적치 → 반품 | `PurchaseWarehouseJourneyIntegrationTest` 2건 | `purchase-warehouse-live.spec.ts`: 부분 적치의 응답을 잃어도 한 번만 옮김 |
| 목표 → 계획 → 확정(ADR-043, 메론우유 1,000병) | `ProductionPlanIntegrationTest` 4건, `PlanAccessIntegrationTest` 1건, `FlowDemandTest` | `melon-milk-journey-real-api.spec.ts`: 요구·부족·만들 수 있는 양·단계 시간·병목, Plan 패널, 확정(작업지시·초안 발주 한 번만, 판 고정, 새 판이면 409), 재고 그대로 |
| BOM → 작업지시 → 할당 → 피킹 → 실행 → 검사 → 부적합 → 계보·원가 | `ProductionQualityJourneyIntegrationTest` 2건, `RunItemRequestReplayIntegrationTest` 3건 | `production-quality-live.spec.ts`: 투입 기록의 응답을 잃어도 한 번만 기록 |

구매·생산 여정은 끝에 재고 합계 = 원장 합계를 확인한다. 계획 여정은 계획 조회와 확정이 재고를 움직이지 않는 것을 확인한다.

## 3. 손으로 돌리는 검사

| # | 검사 | 방법 | 통과 기준 |
|---|---|---|---|
| 1 | 백업·복원 | 두 실 API 여정을 돌린 DB에서 `scripts/ops/restore-rehearsal.sh`([절차](../operations/backup-restore.md)) | 지문이 같음, 마이그레이션 적용 0, API로 읽은 여정 재고가 DB와 같음 |
| 2 | 업그레이드 | 올리려는 DB의 덤프로 `scripts/ops/upgrade-rehearsal.sh`([절차](../operations/backup-restore.md) §5) | 새 마이그레이션이 모두 적용되고 실패 0, 있던 표의 행이 줄지 않고 프로젝트 합계가 같음, 다시 띄우면 "up to date" |
| 3 | 운영 프로필 설정 | `prod` 프로필 기동 검사는 자동 검사 1의 `ProductionConfigValidatorTest`, `ProductionConfigurationTest`, `ProdMigrationIsolationTest`가 한다. 스테이징이 있으면 `staging-prod-migration-smoke.yml`을 돌린다 | 약한 비밀값·localhost 주소로는 기동이 멈춤. 데모 자료가 운영 DB에 들어가지 않음 |
| 4 | 적용 설정 개정 | 후보를 띄운 로그의 `Applied runtime settings revision …` 한 줄(`AppliedSettings`) | 개정 값과 설정 목록을 릴리스 기록에 적는다. 인스턴스가 여럿이면 값이 같다 |
| 5 | 성능 | `node scripts/perf/baseline.mjs`([기준선](../operations/performance-baseline.md)) | 전개·MRP 중앙값이 기록 표의 마지막 줄보다 2배 넘게 느려지지 않음. 느려졌으면 SQL 문 수를 센다 |

## 3.5 v1.0 후보로 남은 것 (2026-11-22, 2026-11-23 갱신)

`v0.9.0-rc.1` 뒤로 계획 여정(ADR-043)과 마이그레이션 V138–V140이 들어왔다. v1.0 후보로 부르기 전에 남은 것:

| 일 | 기다리는 것 |
|---|---|
| ~~자동 6(OWASP)~~ | 끝(2026-11-23): Spring Boot 4.1.3으로 올렸다(사용자 결정, [ADR-044](../architecture/adr/ADR-044-spring-boot-4.md), PR #171). merge 커밋 `18d06ed`에서 높음·치명 0(run 254). §4의 기록 줄 |
| ~~손 2(업그레이드)~~ | 끝(2026-11-22): 개발 DB 덤프로 리허설한 뒤 V132 → V140 적용(backup-restore §6). 후보 커밋에서 손 2를 다시 할 때는 이 DB(V140)가 원본이다 |
| ~~손 1·5~~ | 끝(2026-11-23, `74b8e21`), Boot 4 뒤에 `18d06ed`에서 다시 했다: §4의 기록 줄 |
| 파일럿 배포 | 배포 장소·예산(로드맵 §9). 정해지면 [로그인 보안](../operations/login-security.md) §4를 확인하고 [매일 백업](../operations/backup-restore.md) §7을 건다 |

## 4. 기록

후보마다 한 줄을 더한다. 통과하지 못한 칸에는 이유와 다음 조치를 적는다.

| 날짜 | 커밋 | 자동 1~6 | 여정 | 복원 | 업그레이드 | 설정 개정 | 성능 | 판정 |
|---|---|---|---|---|---|---|---|---|
| 2026-12-12 | `main` `07dc17d`(PR #269, V166) | 1~5 통과(같은 SHA에서 손으로 돌린 실행: backend 415, frontend 419, mock-e2e 223(세 조각, 재시도로 통과한 것 없음), browser-e2e 459(`plan`이 건너뛴 명세 0/263, 두 조각 모든 단계), compute 75, sequence-optimizer 33, 작성자 표기 push 506). 6: npm audit 0건(run 291). OWASP는 끝까지 돌았고 높음 2·보통 5로 rc.1과 같다. 높음 2는 2026-12-11에 받아들인 Swagger UI 5.36.0의 DOMPurify CVE-2026-144292(`swagger-ui-bundle.js`, `swagger-ui-es-bundle.js`) 한 항목이다. 새 높음·치명 없음 | 자동 1·4에 세 여정과 #267·#268의 `executor-flow-real-api`가 들어 있다. 손으로: 같은 커밋의 jar로 버리는 DB에서 `purchase-warehouse-live`, `production-quality-live`, `melon-milk-journey-real-api` 3건 통과 | 통과: 위 여정을 돌린 버리는 DB, 표 166개·내용 해시 15개·프로젝트 4개 지문 같음(flyway 166), 시작 때 적용 0, API 재고 = DB 재고(10, 26) | 통과: rc.1 `0e87d64`의 jar로 버리는 DB(V164)를 만들고 데모·메론우유·의자(스툴 조립) 견본을 넣은 덤프 → V166, 마이그레이션 2개(V165, V166) 실패 0, 있던 표 163개의 행과 프로젝트 3개의 재고·원장·구매 합계 유지, 새 표 3개(`flow_run_executor_call`, `process_executor`, `process_pack_node`), API 12건 200, 다시 띄우면 up to date | `a30ff06863a0`(dev 프로필, 한 인스턴스, 설정 6개, rc.1과 같음). 운영 프로필 검사는 자동 1의 `ProductionConfigValidatorTest`·`ProductionConfigurationTest`·`ProdMigrationIsolationTest`, 스테이징이 없어 `staging-prod-migration-smoke.yml`은 돌리지 않았다 | 전개 22.1 ms, MRP 29 ms, 시뮬레이션 시작 9.4 ms(중앙값, 30회, 같은 DB에서 두 번째 실행). rc.1(31.3·34.4·16.5 ms)보다 빠르다 | **v1.0.0-rc.2 후보.** 파일럿 배포 A안에 올릴 후보다. 태그 `v1.0.0-rc.2`는 사람이 GitHub에서 단다(작업 환경의 프록시가 태그 만들기를 막는다) |
| 2026-12-06 | `main` `0e87d64`(PR #246, V164) | 1~5 통과(손으로 돌린 실행: backend 397, frontend 404, mock-e2e 206, browser-e2e 434, compute 67, sequence-optimizer 25, 작성자 표기 push 473). 6: npm audit 0건(run 282). OWASP는 끝까지 돌았고 높음 2·보통 5. 높음 2는 같은 항목이다: Swagger UI 웹자르 5.36.0에 든 DOMPurify 3.4.17의 CVE-2026-144292(`swagger-ui-bundle.js`, `swagger-ui-es-bundle.js`). **남기는 이유:** 5.36.0이 나와 있는 최신이라 고친 판이 없고, `/swagger-ui`는 공개 경로가 아니어서 운영에서도 로그인 토큰 없이는 열리지 않는다(`SecurityConfig`의 `anyRequest().authenticated()`). 고친 판이 나오면 올린다. **rc.2에서 운영 노출 제거:** 운영 프로필은 Swagger UI와 `/v3/api-docs`를 내지 않는다(`springdoc.*.enabled=false`, `ProdMigrationIsolationTest`·`ProductionConfigurationTest`가 본다). 보통 5는 OpenTelemetry 1.68.0(CVE-2026-54285)과 같은 DOMPurify의 CVE-2026-140391 | 자동 1·4에 세 여정 포함. 손으로: 버리는 DB에서 `purchase-warehouse-live`, `production-quality-live` 2건 통과 | 통과: 위 여정을 돌린 버리는 DB, 지문 같음(flyway 164), 시작 때 적용 0, API 재고 = DB 재고(10, 26) | 통과: `96814e8`(이력 재작성 뒤 `0e94061`, V142)의 jar로 버리는 DB를 만들고 데모·메론우유·의자 견본을 넣은 덤프 → V164, 마이그레이션 22개 실패 0, 있던 표 130개의 행과 프로젝트 3개의 합계 유지, 새 표 33개, API 12건 200, 다시 띄우면 적용 0 | `a30ff06863a0`(dev 프로필, 한 인스턴스): `app.stock-alert.expiry-warning-days=7`, `sweep-interval=PT5M`, `workflow-collab.graph.key-ttl=PT840H`, `graph.retention=PT744H`, `presence.cleanup-interval=PT15S`, `presence.heartbeat-timeout=PT45S` | 전개 31.3 ms, MRP 34.4 ms, 시뮬레이션 시작 16.5 ms(중앙값, 30회). 지난 기록보다 빠르다 | **v1.0.0-rc.1 후보.** OWASP의 남긴 높음 1건(Swagger UI 5.36.0의 DOMPurify, 고친 판 없음)은 2026-12-11에 받아들였다: 로그인한 뒤에만 닿고, 운영 환경에서는 #251로 Swagger UI를 껐다. 태그 `v1.0.0-rc.1`은 아직 달리지 않았다. 작업 환경의 프록시가 태그 만들기를 막아 사람이 GitHub에서 단다 |
| 2026-11-24 | `main` `96814e8`(PR #183) | 1~6 통과. 손으로 띄운 실행은 다음과 같다: backend 317, frontend 314, mock-e2e 118(세 조각), browser-e2e 327(두 조각이 모든 단계를 나눠 돌았고 건너뛴 명세 없음), compute 53, security 257, 작성자 표기는 push 289. 6은 npm audit 통과이고, OWASP는 높음·치명 0, 중간 3(opentelemetry 1.62.0, CVE-2026-54285)이다. 중간은 판정 기준이 아니라서 남긴다. Kotlin은 2.4.21로 고정했다(PR #181) | 통과. browser-e2e 327에 세 여정이 다 있다. 같은 후보 jar(`c7791179dd1b`)로 버리는 DB에서도 세 여정을 돌렸고 통과했다(메론우유는 `FLOWMAT_FEATURE_E2E_DISPOSABLE=1`) | 통과. 여정을 돌린 DB의 표 130개, 내용 해시 15개, 프로젝트 6개가 같다. 적용 0. 여정 재고는 API와 DB가 10/10, 26/26으로 같다 | 통과, V140 → V142(2개 적용, 실패 0). 원본은 `18d06ed` jar로 만든 V140 DB에 데모, 메론우유, 의자 조립을 넣은 것이다. 표 129개의 행과 프로젝트 3개의 합계가 그대로다. 새 표는 `resource_capacity`, 읽기 12건이 200, 다시 띄우면 up to date | `a30ff06863a0`(설정 6개, 지난 후보와 같음) | 전개 27.6 ms, MRP 27.7 ms, 시뮬레이션 8.7 ms(지난 후보 42.2·49.7·15.5 ms) | v1.0 릴리스 준비 완료. 태그는 승인 뒤에 단다(v1.0.0인지 rc인지도 그때 정한다). 개인정보 정리 작업은 기본 꺼짐, 설명으로 시작(AI)도 기본 꺼짐 |
| 2026-11-23 | `main` `18d06ed`(PR #171, Spring Boot 4.1.3) | 1~5 통과(손으로 돌린 실행: backend 302, frontend 305, mock-e2e 109, browser-e2e 310, compute 50, sequence-optimizer 12, 작성자 표기 push 260). 6: npm audit 통과, OWASP 높음·치명 0(run 254, 브랜치의 run 253도 0). Boot 4로 Spring 6.2/6.5의 213건이 사라졌다(run 252). 남은 셋은 Swagger UI를 5.35.1로 고정하고, 출하하지 않는 devtools를 검사에서 빼서 정리했다(ADR-044 결정 6) | 통과(browser-e2e 310: 구매·창고, 생산·품질, 메론우유 계획 여정) | 통과(표 129개·내용 해시 15개·프로젝트 21개 같음, 적용 0, 여정 프로젝트 2개의 재고가 DB와 같음) | 통과 V134 → V140(6개 적용, 실패 0, 빈 표 12개만 삭제, 다시 띄우면 up to date) | `a30ff06863a0`(설정 6개, 지난 후보와 같음) | 전개 42.2 ms, MRP 49.7 ms, 시뮬레이션 15.5 ms(지난 후보 36.4·42·14.3 ms, 2배 안) | v1.0 후보 조건을 모두 채웠다. 태그는 사람이 단다. 같은 jar로 Swagger UI가 열리는 것도 봤다 |
| 2026-11-23 | `main` `42dc573`(PR #169) | 6: OWASP가 처음으로 끝까지 돌았다(run 249, 키 정상). 첫 스캔에서 높음·치명이 나온 의존성은 다음과 같다. Tomcat 10.1.55, Netty 4.1.135, PostgreSQL 42.7.11, Swagger UI의 DOMPurify, Spring Framework 6.2.19, Spring Security 6.5.11. 같은 줄의 패치판으로 올린 뒤 남은 것은 CRITICAL 103·HIGH 110·MEDIUM 79·LOW 16이다. 높음·치명은 모두 Spring Framework 6.2.19와 Spring Security 6.5.11이다(고유 CVE 15개). 두 판은 각 줄의 마지막 판이라 패치가 없다. npm audit 통과 | — | — | — | — | — | v1.0 전에 Spring 6.2/6.5의 높음·치명을 판정해야 한다. Spring Boot 4(Framework 7·Security 7)로 올리거나, 위험을 받아들이고 근거를 적는다(사람 결정) |
| 2026-11-23 | `main` `74b8e21` | 1~5 통과(손으로 돌린 실행: backend 290, frontend 298, mock-e2e 101, browser-e2e 293, compute 48, sequence-optimizer 11, 작성자 표기 push 235). 6: npm audit 통과, OWASP 미실행(NVD): NVD가 `NVD_API_KEY`를 거절했다(run 234, 활성화한 API 키가 아님) | 통과(browser-e2e 293: 구매·창고, 생산·품질, 메론우유 계획 여정) | 통과(표 129개·내용 해시 15개·프로젝트 20개 같음, 적용 0, 여정 프로젝트 2개의 재고가 DB와 같음) | 통과 V134 → V140(6개 적용, 실패 0, 빈 표 12개만 삭제, 다시 띄우면 up to date). 개발 DB는 2026-11-22에 V140으로 올렸다 | `a30ff06863a0`(설정 6개, 지난 후보와 같음) | 전개 36.4 ms, MRP 42 ms, 시뮬레이션 14.3 ms(지난 후보 37·43·15 ms) | v1.0 후보로 부르기 전에 남은 것은 OWASP 하나다(활성화한 NVD 키) |
| 2026-11-22 | `main` `4d08345` | 1~5 통과(손으로 돌린 실행: backend 267, frontend 277, mock-e2e 80, browser-e2e 260 명세 43개, compute 46, sequence-optimizer 9, 작성자 표기 push 178). 6: npm audit 0건, OWASP 미실행(NVD): NVD가 `NVD_API_KEY`를 거절했다(run 233, 활성화한 API 키가 아님) | 통과(백엔드의 두 여정 테스트, 실 API `purchase-warehouse-live`·`production-quality-live`) | 통과(지문 같음, 적용 0, 여정 재고가 DB와 같음) | 통과 V134 → V137(빈 표 12개만 삭제, 다시 띄우면 up to date) | `a30ff06863a0`(설정 6개) | 전개 37 ms, MRP 43 ms, 시뮬레이션 15 ms(기록 표 마지막 줄 43·59·17 ms) | 후보 `v0.9.0-rc.1`(태그 2026-11-22, 사용자 push). 배포 결정 전에 OWASP를 돌린다 |
