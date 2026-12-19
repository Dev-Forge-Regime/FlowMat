# FlowMat

**공정도를 그리면, 필요한 재료·부족분·병목이 나온다.** 2D 편집기로 생산 공정을 그리고, 그 공정을 재고·BOM·LOT·구매 위에서 계획하고 실행하는 제조 운영 도구다.

> 이 문서는 저장소를 처음 여는 사람(채용 담당, 리드 개발자)을 위한 안내다. 화면은 이 저장소를 실제로 띄워 찍었고, 적힌 명령은 직접 돌려 본 것이고, 돌리지 못한 것은 그렇다고 적었다. 기능의 정본 목록은 [CURRENT_CAPABILITIES](docs/status/CURRENT_CAPABILITIES.md)다.

## 1. 무엇이고, 어떤 문제를 푸나

작은 제조 현장은 "공정이 어떻게 이어지는지"는 그림이나 머릿속에 있고, "재료가 모자라는지"는 엑셀과 재고 시스템에 따로 있다. 목표 수량을 정해도 **무엇이 얼마나 필요하고, 무엇이 모자라고, 어느 공정이 가장 오래 걸리는지**를 한 번에 보기 어렵다.

FlowMat은 이 둘을 한 모델로 묶는다.

- 공정을 그린다. 편집기가 그리는 동안 연결을 검사한다.
- 목표 수량을 넣으면, 발행한 판을 기준으로 필요량·재고·부족·병목·끝나는 시각을 계산한다([ADR-043](docs/architecture/adr/ADR-043-plan-backwards-from-a-target.md)).
- 계획은 작업지시·발주로 이어지고, 생산 실행은 재고 원장과 LOT 계보에 기록된다.
- 같은 흐름 엔진은 제조 밖의 흐름(소프트웨어·데이터 작업)도 도메인 팩으로 그리고 돌린다. 이때 ERP·MES는 꺼 둘 수 있다([ADR-079](docs/architecture/adr/ADR-079-product-family.md)).

한 해 계획은 [로드맵](docs/status/ROADMAP-2026-11-23.md)에 있다.

## 2. 실행 화면

모두 이 저장소를 로컬에서 띄워(아래 §5) 1440×900, 해상도 2배로 찍었다. 자료는 데모 계정과 견본 자료뿐이다. 한국어를 골라 찍었다. 번역이 덜 끝난 곳(재고 화면의 안내 문구, 생산 실행 화면의 상태·입력 이름 등)은 영어가 남아 있고, 고치지 않고 그대로 실었다. 1440px 폭에서 생산 실행 상세(5번 그림)는 오른쪽 패널이 화면 밖으로 넘친다. 이것도 그대로 실었다.

### 홈
![홈](docs/review/images/01-home.png)

로그인 뒤 홈(밝은 테마). 위쪽에 알림과 메뉴, 새 프로젝트(ERP·MES·공정도 중 쓸 것 고르기). 아래로 내리면 "견본으로 시작"(메론우유·의자 조립 견본을 한 번에 만든다)과 "내 자료로 시작하기"가 있다.

### 편집기: 메론우유 공정도
![편집기의 메론우유 공정도](docs/review/images/02-editor-melon-milk.png)

견본으로 만든 "원유 입고 → 혼합 → 충전 → 포장" 공정도. 화면 언어가 한국어이면 견본의 품목·공정 이름도 한국어로 만들어진다(영어일 때는 영어). 위에 검사·발행·계획이 있고, 왼쪽에는 노드 팔레트와 도메인 팩이 있다.

### 계획 패널: 필요량·부족·병목
![계획 패널](docs/review/images/03-plan-panel.png)

목표 1000을 넣은 계획. "지금 814만큼 만들 수 있습니다", 병목은 혼합, 원유가 34.0564 kg 부족하다고 나오고, 공정별 시간 구간과 끝나는 시각이 이어진다. 계획은 재고를 잡아 두지 않는다.

### 품목·재고
![재고](docs/review/images/04-inventory-stock.png)

견본의 재고 목록(원유 150 kg, 빈 병 2,000 개 등)과 재고 추가 폼. 품목·재고·작업·구매·실사·LOT·품질·BOM·설비·위치 탭이 있다. 탭 이름은 한국어, 안내 문구와 상태 이름 일부는 영어다.

### 생산 실행
![생산 실행](docs/review/images/05-production-run.png)

발행한 판(v1, 시작할 때 고정)으로 시작한 생산 실행. 머리 칸·공정 단계·품목 기록·실행 끝내기·자재 원가가 한국어로 나온다. 상태(`running`), 종류(`actual`), 입력·출력 선택, 재고 반영 칸은 아직 영어다. 아래로 내리면 준비 작업·설비 시간·인력·품질 기록이 이어진다.

### 도메인 팩으로 그린 흐름 (ERP·MES 끔)
![도메인 팩 흐름 편집기](docs/review/images/06-pack-flow-editor.png)

ERP·MES를 끈 프로젝트에서, 소프트웨어·데이터 팩의 노드 셋(묶음 읽기 → 묶음 검사 → 데이터셋 저장)을 이은 흐름. 검사 결과는 오류 0개, 경고 0개.

### 실행 결과
![흐름 실행 완료](docs/review/images/07-pack-flow-finished.png)

그 흐름의 실행이 끝난 화면(`finished`). 아래 "결과 내려받기(JSON)"로 재현 정보가 든 파일을 받는다([형식](docs/domain/run-result-export.md)).

### 실패 이유
![흐름 실행 실패](docs/review/images/08-pack-flow-failed.png)

행이 0인 입력으로 돌리면 검사 노드에서 멈추고, 화면이 "Check batch · CHECK_FAILED / 묶음에 행이 없습니다."로 이유를 보인다. 같은 이유가 내려받는 JSON의 `failure`에도 들어간다.

### 첫 실행 안내: 내 자료 가져오기
![내 자료 가져오기 안내](docs/review/images/09-first-run.png)

홈의 "내 자료로 시작하기"로 새 프로젝트를 만들면 열리는 안내. 품목 → BOM → 재고를 CSV로 가져오는 세 단계를 차례로 보이고, 각 단계는 기존 가져오기 화면으로 이어진다. 끝난 단계는 이미 있는 조회(품목, 승인한 BOM, 재고 원장)로 판단하고, 갓 만든 프로젝트라 "3단계 중 0단계 끝남"이다. 서식은 아직 단출하다.

## 3. 주요 기능

[CURRENT_CAPABILITIES](docs/status/CURRENT_CAPABILITIES.md)에 IMPLEMENTED 또는 PARTIAL로 적힌 것만 옮긴다. 상태 표기와 근거 코드는 그 문서를 본다.

| 영역 | 구현된 것 |
|---|---|
| 공정도 편집·계획 | 그래픽 편집 문서와 협업, 워크플로 revision 발행·폐기, 목표에서 거꾸로 계획(필요량·부족·병목, 일부), 설명으로 시작(제품 설명 → 공정 초안, 일부) |
| 재고·창고 | 재고 명령·멱등성·역분개, LOT 상태·격리·계보·유효기한·리콜, 위치 간 이동, 창고 작업(Putaway·Pick), 재고 실사, 재고 경보, 일괄 입고(CSV) |
| BOM·원가 | 승인·revision·실행 시 고정, 다단계 BOM, 부산물·폐기물 줄, 역전개, 재료비, 간이 MRP |
| 생산(MES) | 생산 실행(일부), 작업지시 준비 점검·재고 할당, 작업지시 납기(약속일)와 판 번호, 설비 달력·전환 시간·부하표, 작업 지침과 체크리스트, 실행 보정 전표 |
| 품질 | 검사 기준, 검사·불량 기록, 부적합(NCR)·시정 조치(CAPA) |
| 구매·영업·회계(ERP) | 구매 발주(일부), 거래처, 견적·수주·출하(일부), 영업 기회의 품목 줄·확률·예측 합계(일부), 매출 전표·입금·채권, 여신 한도, 매입·채무, 회계 분개 내보내기(일부), 한눈에 보기의 기간·거래처 거르기(일부) |
| 흐름 실행 | 범용 Flow Run·Step·Attempt·Event(일부), 재시도·시간 제한, 실행 결과 JSON 내려받기, 외부 HTTP 연동(일부) |
| 운영 | 프로젝트별 에디션(ERP·MES·공정도 켜고 끔), 조직·권한, 운영 지표·상태 탐침 |
| 첫 실행·화면 | 견본을 화면 언어(한국어·영어)로 만들기, 품목 → BOM → 재고 가져오기 안내, 비밀번호 바꾸기 화면, 밝은·어두운 테마를 따르는 홈, 번역 표로 옮긴 화면 문구 |

"제조 생산 실행", "구매 발주", "견적·수주", "에디션" 등 **PARTIAL**이 붙은 행은 일부 흐름만 구현됐다. AI 기능(FM-AI)은 대부분 미착수다.

**근거의 정도.** 한눈에 보기 거르기는 CURRENT_CAPABILITIES의 PARTIAL 행에 적혀 있다. 영업 기회의 품목 줄(CRM-1)과 작업지시 납기(MES-1)는 [로드맵](docs/status/ROADMAP-2026-11-23.md) §8에 "끝남"으로 적혀 있고 통합 테스트·모의 E2E가 있지만, CURRENT_CAPABILITIES의 해당 행에는 아직 반영되지 않았다(CRM 행은 "품목 줄·확률은 하지 않았다"로 남아 있다). 첫 실행·화면 행(견본의 언어, 가져오기 안내, 비밀번호 바꾸기, 테마, 번역)은 로드맵의 해당 일과 모의 E2E(`sample-start`, `first-run-guide`, `import-guide`, `password-change`)로 확인했고 이 표에는 아직 올라 있지 않다.

**검증과 운영.** 기능이 아니라 파일럿 준비다: 모든 쓰기 API를 외부인·viewer로 부르는 격리 훑기, 첨부 파일이 저장 폴더 밖으로 새지 않는지 보는 테스트, 백업이 실패하거나 오래되면 알리는 스크립트(`scripts/ops`), 파일럿 배포 준비 점검표([pilot-readiness](docs/operations/pilot-readiness.md)). 로그인 이상 징후 알림은 아직 이 브랜치의 main에 없다.

## 4. 구조

```mermaid
flowchart LR
  subgraph Browser["브라우저"]
    FE["flowmat_frontend<br/>React 19 · Vite · TypeScript"]
    ED["@dev-forge-regime/flowmat-editor<br/>(npm 패키지 0.1.1)"]
    WASM["flowmat-compute<br/>Rust → WASM"]
    FE --> ED
    ED --> WASM
  end
  subgraph Server["서버 (Spring Boot, Gradle 모듈)"]
    API["flowmat_backend<br/>modules/*"]
  end
  FE -- "REST / WebSocket" --> API
  API --> PG[("PostgreSQL 16<br/>Flyway 마이그레이션")]
  API --> RD[("Redis 7.4")]
```

| 구분 | 기술·판 | 어디서 확인했나 |
|---|---|---|
| 백엔드 | Java 21, Spring Boot 4.2.0, Gradle | `flowmat_backend/build.gradle` |
| 프런트엔드 | React 19, Vite 8, TypeScript 6, Vitest 5, Playwright 1.63 | `flowmat_frontend/package.json` |
| 편집기 | `@dev-forge-regime/flowmat-editor` 0.1.1 | `package.json` |
| DB·캐시 | PostgreSQL 16, Redis 7.4 | `flowmat_backend/compose.yaml` |

**모듈.** `flowmat_backend/modules/<context>`는 한 제품 안의 Gradle 모듈이다: billing, bom, catalog, connector, crm, flowrun, integration, inventory, notification, partner, payment, platform, production, project, purchasing, quality, rule, sales, workflow, workforce. 모듈 경계는 [`modules.yml`](modules.yml), [domain-map](docs/architecture/domain-map.md), [ADR-035](docs/architecture/adr/ADR-035-gradle-modules.md)와 ArchUnit 테스트(`ModuleBoundaryTest`)가 지킨다. 재고 원장의 쓰기는 inventory의 공개 명령 하나로만 한다.

**분리 후보 저장소.** 저장소가 있다고 구현이 옮겨진 것은 아니다. 지금 무엇이 어디서 도는지는 [분리 후보](docs/architecture/extraction-candidates.md)와 [CURRENT_CAPABILITIES](docs/status/CURRENT_CAPABILITIES.md)로 확인한다.

- [flowmat-editor](https://github.com/Dev-Forge-Regime/flowmat-editor): 편집기의 정본. FlowMat은 npm 판 하나를 고정해 쓰고 사본을 두지 않는다.
- [flowmat-compute](https://github.com/Dev-Forge-Regime/flowmat-compute): 조건식·흐름 커널의 Rust 구현(WASM). 같은 입력에서 Java와 같은 답을 내는지 `compute.yml`이 비교한다. 서버는 아직 Java를 쓴다.
- flowmat-erp, flowmat-mes, flowmat-crm, flowmat-ai: 분리 후보 이름이다. 구현은 아직 이 저장소의 모듈에 있다.

## 5. 로컬 실행

### 필요한 것

| 도구 | 판 | 비고 |
|---|---|---|
| JDK | 21 | `build.gradle`의 toolchain이 21 |
| Node.js | 22 | v22.23.5로 확인 |
| Docker + Compose | 최근 판 | Engine 29.9.3로 확인. 테스트(Testcontainers)와 DB·Redis에 쓴다 |

Gradle은 저장소의 `gradlew`를 쓴다. 따로 설치하지 않는다.

### 환경 변수

이름만 적는다. 값은 `flowmat_backend/.env.example`를 보고 로컬 값으로 정한다. 비밀값을 커밋하지 않는다.

- Compose(DB·Redis): `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- 백엔드: `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `REDIS_HOST`, `REDIS_PORT`, `JWT_SECRET`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `FRONTEND_URL`, `APP_CORS_ALLOWED_ORIGINS`
- 이 저장소의 `application.yml`은 `APP_OAUTH2_REDIRECT_URI`도 읽는다. 운영 필수 변수는 [엔지니어링 메모](docs/reference/engineering-notes.md)에 있다.
- 프런트 개발 서버가 부르는 백엔드: `FLOWMAT_API_TARGET`(기본값은 로컬 8080)

`POSTGRES_PASSWORD`와 `DB_PASSWORD`는 같은 값으로 맞추고, `JWT_SECRET`은 32자 이상으로 한다.

### 띄우는 순서

개발 DB(5434)나 운영 DB에는 붙이지 않는다. 앱을 띄우면 Flyway가 바로 마이그레이션하므로, 아래처럼 **버리는 DB**를 새로 띄운다.

```bash
# 1) DB·Redis (버리는 컨테이너. 호스트 포트를 기본값과 다르게 둔 예)
cd flowmat_backend
export COMPOSE_PROJECT_NAME=flowmat-review POSTGRES_DB=flowmat POSTGRES_USER=flowmat_dev \
       POSTGRES_PASSWORD=<로컬 비밀번호> POSTGRES_HOST_PORT=5440 REDIS_HOST_PORT=6390
docker compose up -d postgres redis

# 2) 백엔드 (프로필 dev를 빼지 않는다: 데모 계정과 dev 기본값이 여기서 켜진다)
export DB_URL=jdbc:postgresql://localhost:5440/flowmat DB_USERNAME=flowmat_dev DB_PASSWORD=<위와 같은 값>
export REDIS_HOST=localhost REDIS_PORT=6390 JWT_SECRET=<32자 이상>
export FRONTEND_URL=http://localhost:5173 APP_OAUTH2_REDIRECT_URI=http://localhost:5173/oauth2/callback
export APP_CORS_ALLOWED_ORIGINS=http://localhost:5173
export MAIL_HOST=localhost MAIL_PORT=1025 MAIL_USERNAME=local MAIL_PASSWORD=local
./gradlew bootRun --args='--spring.profiles.active=dev'

# 3) 프런트엔드 (다른 터미널)
cd flowmat_frontend
npm ci
FLOWMAT_API_TARGET=http://127.0.0.1:8080 npm run dev
```

이 순서로 띄워 화면을 찍었다. 준비 상태는 `http://localhost:8080/api/actuator/health/readiness`가 `{"status":"UP"}`이면 된다.

- **접속 주소:** 화면 `http://localhost:5173`, API `http://localhost:8080/api`
- **데모 계정:** `demo-owner` / `demo1234` (dev 프로필의 새 DB에서만 생긴다. `prod`에서는 지워진다)
- **데모 자료:** 로그인 뒤 홈의 "견본으로 시작"에서 "메론우유 견본 만들기"(또는 "의자 조립 견본 만들기")를 누르면 품목·재고·설비·공정도가 채워진 프로젝트가 열린다. 계획 패널에 목표를 넣으면 부족분이 바로 보인다.
- **ERP·MES 없이 도메인 팩 흐름 보기:** 새 프로젝트를 만들고 설정의 에디션에서 ERP·MES를 끈 뒤, 편집기 왼쪽 "도메인 팩"의 노드를 이어 발행하고 "생산"의 흐름 실행에서 돌린다. 같은 길을 [`executor-flow-real-api.spec.ts`](flowmat_frontend/e2e/executor-flow-real-api.spec.ts)가 자동으로 밟는다.

메일은 가입·비밀번호 재설정 코드에만 쓴다. 위 설정은 메일 서버가 없어도 앱이 뜨고 데모 계정으로 들어가는 데는 영향이 없다. 새 계정 가입을 시험하려면 메일 받기 도구를 붙이는 방법을 [파일럿 리허설](docs/operations/pilot-rehearsal-2026-12-12.md) §4에서 본다(이 README 작성 중에는 돌려 보지 않았다).

한 번에 묶어 서버에 올리는 방법(`deploy/pilot`의 Compose 묶음)은 [파일럿 배포](docs/operations/pilot-deployment.md)에 있다. 이 문서를 쓰는 중에는 돌리지 않았다.

### 테스트

저장소 지침([AGENTS.md](AGENTS.md))의 검증 명령이다.

```bash
cd flowmat_frontend && npm ci && npm run lint && npm run typecheck && npx tsc --noEmit -p tsconfig.e2e.json && npm test && npm run build
cd flowmat_backend && ./gradlew test jacocoTestCoverageVerification && ./gradlew build -x test
```

이 README를 쓰며(2026-12-19, `main` f1ae8e8 기준) 돌려 본 것. 위 §5의 DB·Redis·백엔드·프런트 기동 순서도 그대로 따라 readiness UP과 데모 계정 로그인까지 확인했다:

| 명령 | 결과 |
|---|---|
| `npm ci`, `npm run lint`, `npm run typecheck`, `npx tsc --noEmit -p tsconfig.e2e.json`, `npm run build` | 통과 |
| `npm test` (Vitest) | 189개 파일 1,194건 통과 |
| `./gradlew test --tests '*ModuleBoundaryTest'` (모듈 경계 ArchUnit) | 통과 |
| `REAL_API_E2E=1 npx playwright test e2e/executor-flow-real-api.spec.ts` 길 | 위 방식으로 띄운 서버에 대고 통과(화면을 찍으려고 사본으로 돌렸다) |
| `./gradlew test jacocoTestCoverageVerification`, `./gradlew build -x test` 전체 | **돌리지 않았다.** 통합 테스트가 Testcontainers로 DB를 띄우는 긴 작업이다. CI(`backend.yml`)가 판정한다 |
| 모의 E2E(`npm run test:e2e`), 나머지 실 API E2E | **돌리지 않았다** |

실 API 브라우저 테스트는 백엔드와 Vite를 띄운 뒤 `REAL_API_E2E=1 BASE_URL=http://localhost:5173 npx playwright test`로 한다. 로그인 제한(429) 등 자세한 주의는 [local-development](docs/local-development.md)에 있다.

### 자주 막히는 곳

| 증상 | 확인할 것 |
|---|---|
| Docker Hub가 429로 이미지를 못 받는다 | `docker pull mirror.gcr.io/library/postgres:16`, `.../redis:7.4`를 받고 `docker tag`로 `postgres:16`, `redis:7.4`로 바꾼다 |
| Compose가 `POSTGRES_*`를 요구한다 | 위처럼 셸에 내보내거나 `flowmat_backend/.env`를 `.env.example`에서 만든다 |
| 5432·6379 포트가 이미 쓰인다 | `POSTGRES_HOST_PORT`·`REDIS_HOST_PORT`와 `DB_URL`·`REDIS_PORT`를 같이 바꾼다. 사본을 둘 띄우면 [local-development](docs/local-development.md)의 "사본 두 개" 표를 따른다 |
| 프로필 없이 띄우면 데모 계정이 없다 | `--spring.profiles.active=dev`를 붙인다. 기본 프로필은 일부러 두지 않았다 |
| 로그인이 `Too many requests`(429) | 로그인 제한(계정당 10분 8회)에 걸린 것이다. 화면을 여러 번 찍거나 E2E를 돌릴 때 난다. 백엔드를 `AUTH_LOGIN_ACCOUNT_LIMIT`·`AUTH_LOGIN_IP_LIMIT`를 크게 준 환경 변수로 다시 띄운다(이 문서의 스크린샷을 찍을 때 그렇게 했다). 제한 카운터는 Redis에 있다 |
| 첫 로그인이 401 | 데모 초기화가 끝나기 전일 수 있다. readiness가 UP인지 보고 다시 시도한다 |
| `Migration checksum mismatch` | 이미 쓰던 개발 DB에서 난다. `repair`나 마이그레이션 수정을 하지 않고 [local-development](docs/local-development.md)를 따른다. 새 버리는 DB에서는 나지 않는다 |
| Windows(PowerShell) | `.env`를 환경 변수로 자동으로 내보내지 않는다. [local-development](docs/local-development.md)의 PowerShell 예를 쓴다. 이 README의 명령은 Linux 셸에서 확인했다 |

## 6. 저장소 구조와 더 읽을 문서

```text
flowmat_frontend/   프런트엔드 정본 (React, Vite, Vitest, Playwright e2e)
flowmat_backend/    백엔드 정본 (Spring Boot, modules/<context>, Flyway 마이그레이션, compose.yaml)
compute/            Rust 계산 결과와 비교하는 Java 고정 입력(fixtures)
deploy/pilot/       서버 한 대에 올리는 Compose 묶음
docs/               상태·결정(ADR)·도메인·운영 문서
scripts/            운영·검증 스크립트
modules.yml         모듈 경계와 분리 후보의 목록
legacy/, 루트 Gradle 파일   과거 골격. 새 애플리케이션이 아니다
```

| 읽을 것 | 문서 |
|---|---|
| 문서 전체 길잡이 | [docs/README.md](docs/README.md) |
| 지금 되는 것 | [CURRENT_CAPABILITIES](docs/status/CURRENT_CAPABILITIES.md) |
| 한 해 계획 | [로드맵](docs/status/ROADMAP-2026-11-23.md) |
| 작업 현황 | [WORKBOARD](docs/status/WORKBOARD.md) |
| 릴리스 점검표 | [RELEASE-CHECKLIST](docs/status/RELEASE-CHECKLIST.md) |
| 아키텍처 결정 | [ADR 목록](docs/architecture/adr/README.md), [domain-map](docs/architecture/domain-map.md), [실행 모델](docs/architecture/execution-model.md) |
| 제품 경계와 분리 | [ADR-079](docs/architecture/adr/ADR-079-product-family.md), [분리 후보](docs/architecture/extraction-candidates.md) |
| 도메인 팩·실행기 | [ADR-082](docs/architecture/adr/ADR-082-node-executor-spi.md), [ADR-083](docs/architecture/adr/ADR-083-domain-pack-format.md) |
| 운영 | [백업·복원](docs/operations/backup-restore.md), [CI 선택 규칙](docs/operations/ci-selection.md), [파일럿 배포](docs/operations/pilot-deployment.md), [성능 기준선](docs/operations/performance-baseline.md) |
| 인증 보안 | [로그인 보안](docs/operations/login-security.md) |
| 이전 README 내용 | [엔지니어링 메모](docs/reference/engineering-notes.md) |

## 라이선스

아직 정하지 않았다. 모든 권리는 소유자에게 있다. 읽을 수는 있지만 복사·수정·재배포에는 소유자의 허락이 필요하다. 서드파티 구성요소는 각자의 라이선스를 따른다([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
