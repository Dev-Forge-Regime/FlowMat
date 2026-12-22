# 실행 결과 JSON 출력

[ADR-079](../architecture/adr/ADR-079-product-family.md) 결정 8의 "실행 결과 출력"이고 트랙 B3의 첫 출력이다. 실행 하나의 단계별 입력·출력, 실패 원인, 재현 정보를 파일 하나로 낸다. 읽기 권한이면 되고 아무것도 바꾸지 않는다. 같은 문서를 JSON과 YAML로 낸다. 발행판의 정의도 같은 방식으로 낸다(아래 "정의 출력"). 밖을 바꾸는 웹훅은 파일 출력과 따로 [ADR-084](../architecture/adr/ADR-084-webhook-executor.md)다.

## API

- `GET /flow-runs/{flowRunId}/result` → 봉투(`ApiResponse`)의 `data`가 아래 문서다. 화면은 이것을 `flow-run-<id>.json`으로 내려받게 한다.
- `GET /flow-runs/{flowRunId}/result?format=yaml` → 같은 문서의 YAML(`application/yaml`, 봉투 없음, `attachment; filename="flow-run-<id>.yaml"`). 화면의 "결과 내려받기(YAML)".

## 형식 `flowmat.run-result` v1

| 칸 | 뜻 |
|---|---|
| `format`, `formatVersion` | `flowmat.run-result`, 1. 같은 판 안에서는 칸을 더하기만 한다 |
| `generatedAt` | 파일을 만든 시각(UTC). 같은 실행을 다시 내려받으면 이 칸만 다르다 |
| `reproduction` | `flowRunId`, `workflowId`, `workflowRevisionId`, `revisionNo`, `domainPacks[]`(`packId`, `version`), `executors[]`(`processId`, `executorId`, `executorVersion`). 발행 스냅숏에 고정된 판이다(ADR-082·083) |
| `run` | `status`, `runType`, `executionMode`, `startedAt`, `endedAt`, `input`, `output`, `loopLimitReached`(고리가 바퀴 한도에 걸렸는지), `loopLimitNodes[]`(한도 때문에 다음 바퀴를 돌지 못한 노드의 `nodeId`·`nodeName`, 없으면 빈 목록, [ADR-086](../architecture/adr/ADR-086-executor-flow-loops.md) 결정 2) |
| `steps[]` | 순번 차례. `sequenceNo`, `stepId`, `nodeId`, `nodeName`(그 Revision의 이름), `status`, 시각, `input`, `output`, `errorCode`, `errorMessage`, `attempts`(시도 수), `executorCall`(마지막 실행기 호출의 `callId`·`requestId`·실행기 판·상태, 없으면 null) |
| `failure` | 실행이 실패했으면 `run_failed`의 `errorCode`·`errorMessage`와 그 코드로 실패한 단계(`stepId`, `nodeId`, `nodeName`). 실행은 아직 돌지만 실패한 단계가 있으면(재시도 대기·건너뜀) 그 단계. 실패가 없으면 null |

- 숫자는 저장된 그대로 낸다(소수 자리를 줄이지 않는다).
- 실패 원인은 단계의 오류 코드와 사유 그대로다. 내장 실행기 `data.transform`은 `INPUT_INVALID`(어느 칸이 왜), `MAPPING_FAILED`, `CHECK_FAILED`(검사의 메시지), 포트가 거절하면 `OUTPUT_REJECTED`다.

## YAML

- 같은 문서, 같은 칸, 같은 차례다. 문자열은 늘 따옴표로 감싸(`"1"`, `"true"`, `"null"`이 문자열로 남는다) YAML 파서로 다시 읽으면 JSON의 나무와 같다. 숫자는 그대로다.
- 서버가 쓴다(`YamlText`, jackson-dataformat-yaml). 화면이 JSON을 바꿔 쓰지 않는다.
- `generatedAt`만 내려받을 때마다 다르다.

## 정의 출력 `flowmat.workflow-definition` v1

`GET /workflows/{workflowId}/revisions/{revisionId}/definition`(봉투), `?format=yaml`(파일 `workflow-revision-<번호>.yaml`). 읽기 권한이면 된다.

| 칸 | 뜻 |
|---|---|
| `format`, `formatVersion`, `generatedAt` | `flowmat.workflow-definition`, 1, 만든 시각 |
| `reproduction` | `workflowId`, `workflowRevisionId`, `revisionNo`, `schemaVersion`, `publishedAt`, `domainPacks[]`, `executors[]`(실행 결과의 것과 같은 모양) |
| `status` | 그 판의 상태(`published`, `retired`) |
| `definition` | 발행 스냅숏 그대로(노드·포트·연결·정책·실행기 설정·팩) |

## 검증

`RunResultExportIntegrationTest`: ERP·MES를 끈 프로젝트에서 `software-data` 팩으로 만든 흐름의 끝난 실행(재현 정보, 단계 이름·출력, 실행기 호출, 실패 없음)과 빈 묶음으로 실패한 실행(`CHECK_FAILED`, "The batch has no rows.", 실패한 노드 이름), 없는 실행은 404(YAML도). 끝난 실행의 YAML을 다시 읽으면 `generatedAt` 말고 JSON과 같고, 내려받기 머리말이 붙는다. 정의 출력의 JSON·YAML이 같고 재현 정보가 실행 결과의 것과 같다. 모의 E2E `flow-run-executor-result.spec.ts`가 두 파일을 내려받는다.
