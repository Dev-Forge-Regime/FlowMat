# ADR-083: 도메인 팩 형식 v1과 소프트웨어·데이터 팩 v0.1

작성일: 2026-12-07

## 상태

**Accepted (2026-12-07).** [ADR-079](ADR-079-product-family.md)의 트랙 B2 일부다. 결정 6("도메인 팩: 선언형과 코드 실행기의 혼합", "형식의 확정은 첫 팩과 함께 별도 ADR")을 첫 팩과 함께 정한다. 실행기는 [ADR-082](ADR-082-node-executor-spi.md)다.

- 마이그레이션은 V166이다. 새 표 하나(`process_pack_node`)만 더한다.
- 위험 등급은 중간이다. 제조 팩(지금의 `ResourceTypes`를 팩으로 옮기기)은 이번에 하지 않는다. 제조 흐름과 재고 원장은 바뀌지 않는다.

## 배경

- ADR-082로 서버가 노드를 돌릴 수 있게 됐다. 그러나 사람이 노드마다 포트·스키마·실행기 설정을 손으로 적어야 한다. 분야마다 자주 쓰는 노드를 선언으로 묶어 내놓는 단위가 도메인 팩이다.
- ADR-079 결정 6: 선언형은 노드 종류·포트·스키마·검증·실행 정책·템플릿, 코드는 권한·트랜잭션·외부 실행. 처음에는 우리가 만든 팩만 싣는다. Revision은 발행할 때 팩과 실행기의 판을 고정한다.

## 결정

1. **자리와 싣기.** 팩은 서버의 클래스 경로 `packs/<id>/manifest.yaml`이다(지금은 `workflow` 모듈의 자원). 서버가 뜰 때 모두 읽고 검사한다. 검사를 통과하지 못한 팩이나 같은 id의 팩이 둘이면 서버가 뜨지 않는다. 그래서 발행된 Revision이 검사되지 않은 노드 종류를 가리키는 일이 없다. 화면이나 API로 팩을 올리는 길은 없다(외부 팩은 서명·권한·샌드박스를 정한 뒤, ADR-079 결정 6).
2. **형식 v1(`formatVersion: 1`).** 모르는 칸이 있으면 거절한다.

   | 칸 | 뜻 |
   |---|---|
   | `formatVersion` | 1 |
   | `id` | 소문자 단어를 `-`로 이음(예: `software-data`) |
   | `version` | major.minor.patch |
   | `title`, `description` | 표시 |
   | `nodeTypes[]` | 1~100개 |
   | `nodeTypes[].id`, `title`, `description` | 팩 안에서 유일 |
   | `nodeTypes[].executor` | `{id, version}`. 서버가 그 판을 정확히 실어야 한다. 없으면 사람이 보고하는 노드 |
   | `nodeTypes[].config` | 실행기 설정의 견본. 그 실행기의 `validateConfig`를 지나야 한다 |
   | `nodeTypes[].ports.inputs[]`, `outputs[]` | `name`, `resourceType`, `schema`(포트 스키마의 부분집합), `validationRule`(조건식). 각 20개까지 |
   | `nodeTypes[].policy` | `timeoutSeconds`(1~604 800), `retryLimit`(0~10). ADR-004의 범위 안 |

   - **권한은 선언하지 않는다.** `permissions` 같은 칸은 형식에 없다. 권한 집행·트랜잭션·원장에 닿는 효과는 코드와 테스트에 있다(ADR-079 결정 16). 팩을 고쳐 권한이 열리는 일이 없다.
   - 형식에서 미룬 것: `templates/`(여러 노드의 묶음), `exporters/`(출력, B3), `tests/`(팩의 고정 입력과 답). ADR-079 결정 6이 제안한 디렉터리 모양 가운데 지금은 `manifest.yaml` 하나만 쓴다.
3. **팩 노드는 보통 노드다.** `POST /workflows/{id}/pack-nodes {packId, nodeTypeId, processName?, posX?, posY?}`가 한 트랜잭션에서 노드·포트·실행 정책·실행기를 기존 서비스(손으로 만들 때와 같은 권한·검사)로 만들고, 어느 팩의 어느 종류에서 왔는지를 `process_pack_node`에 적는다. 그다음은 손으로 만든 노드와 같다. 포트·설정·정책을 고칠 수 있다.
4. **판 고정.** 발행은 노드가 온 팩마다 그때 서버가 실은 판을 스냅숏의 `domainPacks`(`packId`, `version`, `nodes[]`: `processId`, `nodeTypeId`)에 적는다. 실행기의 판은 ADR-082의 `nodeExecutors`에 따로 고정된다. 실행은 스냅숏의 포트·설정·실행기 판만 쓰므로, 팩이 올라가도 과거 Revision의 뜻과 결과는 바뀌지 않는다. 서버가 더는 싣지 않는 팩의 노드가 있으면 발행이 409다.
   - 팩 판 호환 규칙: 같은 팩의 새 판은 기존 노드 종류의 id와 포트 이름을 지우거나 뜻을 바꾸지 않는다(minor·patch). 그래야 하면 major를 올린다. 지금 노드를 새 판으로 바꾸는 기능은 없다(새 판의 노드를 다시 넣는다).
5. **첫 팩: 소프트웨어·데이터 v0.1.0.** 묶음(배치) 하나를 읽고 → 검사하고 → 저장하거나 사람이 보는 흐름이다. 제조 개념(품목·재고·BOM)이 없다.

   | 노드 종류 | 실행기 | 하는 일 |
   |---|---|---|
   | `read-batch` | `data.transform` 1.0.0 | 실행 입력의 `attrs.rows`·`attrs.source`를 받아 넘긴다 |
   | `check-batch` | `data.transform` 1.0.0 | 행이 0이면 "The batch has no rows."로 실패, 아니면 `valid: true` |
   | `store-dataset` | `data.transform` 1.0.0 | 저장한 행 수 `stored` |
   | `review` | 없음(사람) | 사람이 보고 결과를 적는다 |

   - 분기는 그래프의 배타 게이트웨이가 출력을 보고 한다(ADR-082 결정 5). 팩이 게이트웨이를 따로 갖지 않는다.

## 하지 않는 것(이번 범위 밖)

- 제조 팩: `ResourceTypes`(ADR-003)를 팩으로 옮기기. 제조 흐름에 영향이 없게 다음 단계에서 따로 한다.
- 노드 종류의 견본 갱신(이미 만든 노드를 새 판에 맞추기), 팩 노드 묶음(templates), 팩의 고정 입력 테스트.
- 화면의 팩 팔레트. 4주차의 화면 작업과 함께 한다.

## 결정하지 않은 것

- 외부 팩의 서명·권한 제한·샌드박스(ADR-079 결정 6)
- 팩마다 다른 저장소에서 판을 내는 방식(지금은 서버와 함께 나간다)
- 출력 연결(`exporters/`)의 선언: B3

## 결과

- 좋은 점: 비제조 흐름을 노드 몇 번 넣어 만든다. 판이 스냅숏에 남아 같은 Revision은 언제나 같은 뜻이다. 권한은 형식에 없어 팩이 권한을 열지 못한다.
- 비용: 표 하나, 엔드포인트 둘, 서버 시작 때의 팩 검사.

## 검증

- `DomainPackIntegrationTest`: 팩 목록, ERP·MES를 끈 프로젝트(흐름만)에서 팩 노드 셋으로 흐름을 만들고(포트·정책·실행기가 함께 생김), 없는 노드 종류는 400이며 아무것도 남지 않음, 발행 스냅숏의 `domainPacks`·`nodeExecutors`, 실행기로 실행 끝까지, 제조 표에 행 없음.
- `DomainPackRegistryTest`: 매니페스트를 읽음 / 서버가 싣지 않는 실행기 판과 모르는 칸(`permissions`)은 팩을 멈춤.
- 회귀: `NodeExecutorIntegrationTest`, 발행·판 비교, 모듈 경계·카탈로그, `OpenApiContractTest`.

## 두 번째 팩으로 본 형식(2026-12-12)

신호 처리 팩 `signal-processing` 0.1.0([설명](../../domain/signal-processing-pack.md))을 형식 v1 그대로 실었다. 더한 것은 내장 실행기 `signal.transform` 1.0.0(ADR-082 SPI)과 매니페스트 하나이고, 엔진·형식·DB는 고치지 않았다(`formatVersion` 1 그대로). 찾은 한계: 포트 스키마에 목록 형이 없어 표본 목록(`samples`)을 포트에 적지 못하고 실행기가 검사한다. 목록 형은 Java·흐름 커널·편집기의 포트 검사를 함께 바꿀 때 형식 판을 올려 더한다. 확인은 `SignalPackIntegrationTest`.

**목록 형(2026-12-13).** 위의 한계를 [ADR-085](ADR-085-port-list-type.md)로 풀었다. 포트 스키마에 스칼라 하나의 목록을 더하고(Java·흐름 커널·편집기), 그것을 쓰는 팩은 `formatVersion: 2`다. 한 팩의 여러 판을 함께 싣고 발행은 노드가 만들어진 판을 고정한다. `signal-processing` 0.2.0이 표본을 목록으로 선언하고, 0.1.0과 이 형식 v1은 그대로다.
