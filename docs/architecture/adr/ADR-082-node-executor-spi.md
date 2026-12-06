# ADR-082: 노드 실행기 SPI와 첫 내장 실행기(데이터 변환)

작성일: 2026-12-06

## 상태

**Accepted (2026-12-06).** [ADR-079](ADR-079-product-family.md)의 트랙 B1이다. 결정 7(실행기 종류, 결과 불명확, 실패 정책)의 틀 위에서 [ADR-003](ADR-003-resource-port-contract.md) 결정 9-(b)가 미뤄 둔 "노드 종류별 실제 실행기"의 인터페이스와 기본값을 정하고, 첫 내장 실행기를 넣는다. 실행 정책(시간 제한·재시도·동시 실행)은 [ADR-004](ADR-004-flow-run-execution-policy.md) 그대로다.

- 마이그레이션은 V165다. 새 표 둘(`process_executor`, `flow_run_executor_call`)만 더한다.
- 위험 등급은 중간이다. 재고 원장, 생산 실행, 권한 규칙은 바뀌지 않는다. 내장 실행기는 FlowMat 밖을 바꾸지 않는다.

## 배경

- 지금 Flow Run은 노드를 스스로 실행하지 않는다. 외부 실행자(사람·스크립트·CI)가 단계마다 `start`·`complete`·`fail`을 보고한다. 비제조 흐름도 그렇게 끝까지 돌았다(`DataFlowRunIntegrationTest`).
- 예외가 하나 있다. HTTP 연동 단계(V107)는 서버가 요청을 보내고, 잡기(claim) → 트랜잭션 밖에서 보내기 → 결과 기록 → 단계 반영의 순서와 "결과 불명확"(`OUTCOME_UNKNOWN`)을 이미 갖고 있다. 이 ADR은 그 모양을 실행기 일반의 계약으로 올린다.
- 범용 흐름을 제품 화면에서 끝까지 돌리려면(ADR-079 결정 2, 트랙 B3의 끝난 기준) 사람이 결과를 손으로 적지 않아도 서버가 돌리는 노드가 있어야 한다.

## 결정

1. **실행기는 SPI다.** `workflow` 모듈의 공개 계약 `application.publicapi.executor`에 둔다.
   - `NodeExecutor`: `descriptor()`(자기 설명), `validateConfig(config)`(설정 검사), `execute(request)`(실행), `lookUp(request, jobId)`(받아 둔 일이나 결과를 모르는 호출의 조회, 다시 보내지 않는다), `cancel(request, jobId)`(받아 둔 일의 취소).
   - 실행기는 상태를 갖지 않는다. 호출 기록·재개에 필요한 것·감사 기록은 호스트(Flow Run)가 갖는다(ADR-079 결정 7).
   - 자리를 `workflow`에 둔 까닭: 발행이 설정을 검사하고 판을 고정해야 하는데, `workflow`는 `flowrun`에 기댈 수 없다(의존 방향). 포트 스키마와 조건식도 이미 `workflow`가 공개하고 `flowrun`이 쓴다(ADR-036).
2. **자기 설명(`ExecutorDescriptor`).** `id`(점으로 이은 소문자, 예: `data.transform`), `version`(major.minor.patch), `kind`(`BUILTIN`·`MANUAL`·`HTTP`·`DEVICE`, ADR-079 결정 7의 네 종류), `sideEffects`(`NONE`·`EXTERNAL`), `timeoutSeconds`(호출 하나의 상한, 1초~7일), `title`. 서버가 싣는 실행기 목록은 `GET /node-executors`다. 같은 id가 둘이면 서버가 뜨지 않는다.
3. **호출과 결과.** 단계 하나의 시도 하나에 호출 하나(`flow_run_executor_call`)다.
   - `POST /flow-runs/{runId}/steps/{stepId}/executor-calls {requestId}`. 계획된 단계면 시작하고, 호출을 `PENDING`으로 적어 커밋한 뒤, 트랜잭션 없이 실행기를 부르고, 결과를 기록한 다음 단계에 반영한다. HTTP 실행과 같은 순서다.
   - 결과는 넷이다(`ExecutorOutcome`). `Succeeded(output)` → 단계 완료. `Failed(code, message, retryable)` → 단계 실패, 오류 코드와 사유가 단계·시도·이벤트에 남는다. `Accepted(jobId)` → 오래 걸리는 일, 단계는 `running`으로 남는다. `Unknown(reason)` → 보냈지만 결과를 모른다(`OUTCOME_UNKNOWN`).
   - **재전송.** 같은 단계에 같은 `requestId`면 새로 부르지 않는다. 끝난 호출은 그 기록을 돌려주고, `ACCEPTED`·`OUTCOME_UNKNOWN`이면 `lookUp`으로 묻는다. 결과를 모르는 호출이나 받아 둔 일이 있는 동안 다른 `requestId`는 409다(부분 유일 색인). 결과 불명확에서 무조건 다시 보내지 않는다(ADR-079 결정 7).
   - **수동 보고 막기.** 실제(`actual`) 그래프 실행에서 실행기가 붙은 노드의 단계는 `complete`·`fail`을 손으로 보고할 수 없다(409). 결과의 근거가 호출 기록에 남게 한다. 시험(`test`) 실행은 손으로 보고할 수 있다. HTTP 연동 단계와 같은 규칙이다.
   - **출력 계약.** 실행기의 출력도 게시된 포트의 스키마·검증 규칙을 지난다. 포트가 거절하면 호출은 `SUCCEEDED`로 남고 단계는 `OUTPUT_REJECTED`(포트의 거절 사유)로 실패한다.
   - **취소.** `POST …/executor-calls/{callId}/cancel`은 `ACCEPTED`·`OUTCOME_UNKNOWN`인 호출만 받는다. 실행기가 취소를 확인하면 호출은 `CANCELLED`, 단계는 `CANCELLED`로 재시도 없이 실패한다. 실행기가 취소하지 못하면 409이고 호출은 그대로다. 이미 끝났다고 하면 조회한 결과를 적는다.
4. **설정과 판 고정.** 노드의 실행기와 설정은 초안에 있다(`process_executor`, `PUT /processes/{id}/executor {executorId, config, expectedVersion}`). 저장할 때 실행기가 설정을 검사한다. 게이트웨이 노드와 HTTP 연동이 붙은 노드에는 붙일 수 없다(노드 하나에 실행 방식 하나).
   - 발행은 실행기가 설정을 다시 받아들이는지 보고, 그때 서버가 실은 판을 스냅숏의 `nodeExecutors`(`processId`, `executorId`, `executorVersion`, `config`)에 고정한다. 판 비교에도 나온다.
   - 실행은 고정된 판과 정확히 같은 실행기만 쓴다. 서버의 판이 바뀌었으면 그 Revision의 실행기 단계는 409("새 Revision을 발행하라")다. 팩이 올라가도 과거 판의 의미가 바뀌지 않는다(ADR-079 결정 6). 판의 호환 규칙(같은 major면 이어 쓰기 등)은 도메인 팩 형식 ADR(B2)에서 정한다.
   - 스냅숏 `schemaVersion`은 올리지 않는다. `nodeExecutors`는 없으면 빠지는 칸이고, 읽는 쪽은 칸이 있을 때만 본다.
5. **첫 내장 실행기 `data.transform` 1.0.0.** 부수 효과 없음, 시간 제한 10초.
   - 설정: `inputSchema`(입력 `attrs`의 스키마, 포트 스키마와 같은 부분집합), `output`(연동 모듈의 경계 있는 JSON 매핑 `from`·`literal`·`object`, 결과는 객체이고 출력의 `attrs`가 된다), `checks`(최대 20개의 `{rule, message}`, 규칙은 조건식, 출력에 대해 본다).
   - 실패: `INPUT_INVALID`(어느 칸이 왜), `MAPPING_FAILED`(필수 원천이 없거나 결과가 너무 큼), `CHECK_FAILED`(그 검사의 `message`). 모두 같은 입력이면 같은 실패라 `retryable=false`다.
   - **조건 분기는 그래프가 한다.** 실행기는 출력을 만들고, 어디로 갈지는 그 출력을 본 배타 게이트웨이와 연결 조건(ADR-006)이 정한다. 같은 조건식 언어다. 실행기가 분기를 알면 엔진을 고치지 않고 실행기를 더할 수 없다.
6. **기본값.**

   | 항목 | 부수 효과 없음(`NONE`) | 외부 부수 효과(`EXTERNAL`) |
   |---|---|---|
   | 호출 시간 제한 | 실행기의 `timeoutSeconds`(`data.transform`은 10초). 넘으면 `TIMEOUT` 실패, `retryable=true` | 같은 상한. 넘으면 결과 불명확 |
   | 실행기가 던진 예외 | `EXECUTOR_ERROR` 실패, `retryable=true`(메시지에 입력값을 싣지 않는다) | 결과 불명확 |
   | 재시도 | `retryable=true`인 실패만 연결의 `failure_policy=retry`와 노드의 재시도 정책(ADR-004)을 따른다. 다음 시도는 다음 호출이 연다(서버가 대신 시작하지 않는다, ADR-004 결정 3) | 결과 불명확은 재시도하지 않는다. 같은 `requestId`로 조회하거나 취소한다 |
   | 서버가 기록 전에 멈춤 | 기한이 지난 `PENDING`은 다음 호출 때 `INTERRUPTED` 실패(`retryable=true`)로 닫는다. 다시 돌려도 안전하다 | 기한이 지난 `PENDING`은 `OUTCOME_UNKNOWN`으로 닫는다 |
   | 취소 | 즉시 끝나므로 받지 않는다 | `ACCEPTED`·`OUTCOME_UNKNOWN`만, 실행기가 확인할 때 |

   - 노드의 시도 시간 제한(ADR-004 `timeoutSeconds`)은 따로 그대로 돈다. 시도가 시간 제한으로 실패한 뒤 늦게 온 결과는 호출에만 적히고 단계를 바꾸지 않는다.
7. **실행기를 더하는 법.** `NodeExecutor`를 구현한 빈을 더한다. 엔진(Flow Run의 상태 전이·경로·포트 계약)은 고치지 않는다. 처음에는 우리가 만든 실행기만 싣는다(ADR-079 결정 6의 신뢰). 사용자 코드 실행, 외부 플러그인은 열지 않는다.

## 하지 않는 것(이번 범위 밖)

- 기존 HTTP 연동 실행을 이 SPI로 옮기기. 모양은 같지만 표와 화면이 따로 있고 잘 돈다. 옮길 때 별도 PR로 한다.
- 실행 전체를 서버가 자동으로 끝까지 돌리기(단계마다 호출이 필요하다). 화면의 "실행" 버튼이 차례로 부른다(B3·4주).
- 실행을 취소할 때 받아 둔 일(`ACCEPTED`)을 함께 취소하기, 받아 둔 일의 주기적 조회.
- 장비 실행기(ADR-079 결정 7의 게이트웨이), 수동 승인 실행기.

## 결정하지 않은 것

- 실행기 판의 호환 규칙과 도메인 팩 안의 실행기 선언: B2의 도메인 팩 형식 ADR
- 실행 결과 출력의 모양과 재현 정보: B3
- 외부 실행기의 자격 증명과 허용 목록(연동 프로필의 방식을 따를지)

## 결과

- 좋은 점: 서버가 비제조 노드를 직접 돌린다. 결과와 실패 사유가 호출·단계·이벤트에 남고, 같은 요청을 다시 보내도 두 번 돌지 않는다. 결과 불명확의 규칙이 HTTP 밖으로 넓어졌다.
- 비용: 표 둘, 공개 계약 다섯 형식, 엔드포인트 다섯. 단계 보고 경로에 "실행기 단계인가"의 검사가 하나 는다.

## 검증

- `NodeExecutorIntegrationTest`: 새 프로젝트에서 `data.transform` 노드 저장(게이트웨이 거절, 잘못된 설정 400), 발행 스냅숏의 판 고정, 실제 실행의 수동 보고 거절, 실행 → 출력 → 게이트웨이 분기(3행은 Store, 1행은 기본 경로 Review), 같은 `requestId`의 재전송은 같은 호출, 검사 실패(`CHECK_FAILED`, 사유 그대로)는 연결이 `retry`여도 재시도하지 않고 실행 실패, 입력 스키마 실패(`INPUT_INVALID`, 칸 이름), 제조 표에 행 없음. 시험용 외부 실행기로 결과 불명확 → 다른 `requestId` 409 → 같은 `requestId`로 조회해 완료(실행기는 한 번만 불림), 받아 둔 일 → 취소 → 단계 `CANCELLED`.
- 회귀: `DataFlowRunIntegrationTest`, `FlowRun*`, HTTP 연동 실행, 게이트웨이, 실행 정책, 모듈 경계·카탈로그, `OpenApiContractTest`.
