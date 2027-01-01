# FlowMat 분리 후보와 초기화 전 프로젝트

> 2026-12-05: 제품 경계와 목표 상태, 순서는 [ADR-079](adr/ADR-079-product-family.md)가 정한다. 아래 표의 ERP·MES·CRM 행은 그 이전의 기록이다. 영업 단위(partner·sales·billing)의 후보는 flowmat-erp로, 흐름 엔진(workflow·flowrun)은 FlowMat에 남는 것으로 바뀌었다(`modules.yml`).

기준일: 2026-11-10 KST. 현재 개발 우선순위는 FlowMat이다. 저장소마다 맡을 역할과 시작 조건은 [1년 개발 계획](../status/ROADMAP-2026-11-23.md) §1에 있다. 이 목록은 Git 저장소가 있는 폴더뿐 아니라 실제 소스가 있는 하위 프로젝트와 아직 추출하지 않은 후보도 추적한다. 후보 이름은 현재 원격 저장소의 존재나 구현 완료를 뜻하지 않는다.

현재 정본은 `flowmat_frontend`와 `flowmat_backend`다. 백엔드의 15개 Gradle 모듈은 이미 같은 제품 안에서 빌드되며, 각 폴더에 `.git`이 없는 것이 초기화 누락은 아니다. 루트의 과거 Gradle skeleton과 `legacy`도 새 활성 프로젝트로 취급하지 않는다. 경계는 [도메인 지도](domain-map.md)의 공개 API·의존 순서와 기존 경계 테스트를 따른다.

| 후보 | 현재 기능·소스 소유 경로 | 다음 작업과 별도 초기화 조건 |
| --- | --- | --- |
| ERP | backend `catalog`, `bom`, `inventory`, `purchasing` 모듈과 대응 frontend entities/pages | **우선:** 승인→부분 입고→putaway→LOT·원장·반품 대사를 기존 API로 연결하고 실패 복구를 검증한다. 별도 저장소는 독립 변경·릴리스 수요와 소비 계약을 확인한 뒤 판단한다. |
| MES | backend `production`, `quality`, `workforce`, `workflow`, `flowrun` 및 기존 재고 공개 계약 | 구매·창고 여정 다음에 생산·품질·LOT까지 한 여정을 확장한다. ERP/MES 양쪽에 품목·재고·BOM 쓰기 책임을 복사하지 않는다. |
| flowmat-editor | 정본은 [Dev-Forge-Regime/flowmat-editor](https://github.com/Dev-Forge-Regime/flowmat-editor)이고 npmjs.com의 공개 패키지 `@dev-forge-regime/flowmat-editor`로 낸다(0.1.1, 2026-12-06, provenance). 제품의 저장·권한 adapter는 FlowMat에 있다 | **끝(2026-12-06, ADR-079 A2):** FlowMat은 그 패키지의 판 하나를 고정해 쓰고 사본은 지웠다. 편집기는 그 저장소에서 고치고 판을 올린다. |
| flowmat-compute | `compute/condition-expression`·`compute/flow-kernel`(Rust, WASM). 고정 입력의 원본은 Java 테스트가 쓰는 FlowMat 쪽 | **2026-12-05 ADR-079 A1:** 서비스가 아니라 라이브러리로 옮긴다. 이력·고정 입력·WASM 재현 빌드를 지키고, FlowMat은 판 하나를 고정해 쓴다. 따로 도는 계산 서비스는 측정한 병목이 생길 때다. 서버의 정본은 Java다. |
| flowmat-ai | 이 checkout에서 독립 FlowMat AI 프로젝트는 확인되지 않음 | 실제 의사결정 한 가지와 평가 사례·데이터 audience·비용·fallback·운영 owner를 먼저 정한다. UniPlace AI 사본을 FlowMat 정본으로 복제하지 않는다. |
| flowmat-crm | (2027-01-01부터 `crm`의 원본은 flowmat-crm이다. 전환 전까지 사용자는 여기의 사본을 쓴다.) 이 저장소의 영업 단위(partner·sales·billing·crm, ADR-049 결정 3)가 후보다. `crm` 모듈(ADR-060)은 담당자·연락 기록·영업 기회만 갖고, 공급처·구매는 purchasing 책임 | 떼는 신호(ADR-049)가 오면 영업 단위를 함께 뗀다. 기존 공급처 기능을 이름만 바꿔 별도 제품으로 만들지 않는다. |
| devforge-deploy | 현 `.github/workflows`, backend `compose.yaml`과 제품별 배포 정의 | 기존 릴리스의 source·artifact·DB·설정 호환과 격리 환경 적용·복구를 먼저 연결한다. 여러 저장소 산출물을 조합해야 할 때 활성 원본과 불변 버전 관리 책임을 확정한다. |

후보별 모듈 묶음은 테스트가 코드·DB와 대조하는 [`modules.yml`](../../modules.yml)의 `candidate_repository`에도 적혀 있다. ERP와 MES 묶음은 DB에서 서로 묶여 있다. inventory와 production이 서로 외래키로 가리키고, quality가 catalog·inventory를 가리킨다([도메인 지도](domain-map.md) §6). 두 묶음을 다른 저장소나 DB로 나누려면 이 외래키부터 없애야 한다.

새 폴더나 다른 작업 공간이 추가되면 `.git`뿐 아니라 manifest·실제 소스·생성물·submodule·외부 template 여부를 함께 확인한다. 기존 원격/다른 대화의 정본, local-only 변경, 현재 소비자와 소유 경로를 대조한 뒤 초기화·이동한다. Git 초기화, npm 패키지 추출, 독립 프로세스, DB 분리, 배포 조합은 각각 별도로 결정한다. 설정 YAML은 구현된 선택지를 연결하며 새 업무 로직·권한·트랜잭션을 대신하지 않는다.

이를 현재 구현·벤치마크·이식 완료로 기록하지 않는다. 다른 작업 공간의 `DevForge-migration` 결과도 이 checkout에 반영됐다고 가정하지 않으며, 필요할 때 정확한 정본과 계약을 비교한다.

언제 무엇을 떼는지, 새 영역(영업·거래처·CRM)을 어떻게 뗄 수 있게 만드는지는 [ADR-049](adr/ADR-049-enterprise-suite-split-ready.md)와 [전사 개발 계획](../status/ENTERPRISE-PLAN-2026-11-29.md)을 따른다(2026-11-29).

우선 기존 구매·창고 업무 하나를 완주하고, 후속 생산·품질 및 복원 검증으로 이어간다. 여러 후보의 저장소·언어·DB를 동시에 새로 만드는 일정으로 해석하지 않는다.
