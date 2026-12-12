# 실행 결과 JSON 출력

[ADR-079](../architecture/adr/ADR-079-product-family.md) 결정 8의 "실행 결과 출력"이고 트랙 B3의 첫 출력이다. 실행 하나의 단계별 입력·출력, 실패 원인, 재현 정보를 파일 하나로 낸다. 읽기 권한이면 되고 아무것도 바꾸지 않는다. YAML·웹훅 같은 다른 출력은 다음이다(결정 8의 차례).

## API

`GET /flow-runs/{flowRunId}/result` → 봉투(`ApiResponse`)의 `data`가 아래 문서다. 화면은 이것을 `flow-run-<id>.json`으로 내려받게 한다.

## 형식 `flowmat.run-result` v1

| 칸 | 뜻 |
|---|---|
| `format`, `formatVersion` | `flowmat.run-result`, 1. 같은 판 안에서는 칸을 더하기만 한다 |
| `generatedAt` | 파일을 만든 시각(UTC). 같은 실행을 다시 내려받으면 이 칸만 다르다 |
| `reproduction` | `flowRunId`, `workflowId`, `workflowRevisionId`, `revisionNo`, `domainPacks[]`(`packId`, `version`), `executors[]`(`processId`, `executorId`, `executorVersion`). 발행 스냅숏에 고정된 판이다(ADR-082·083) |
| `run` | `status`, `runType`, `executionMode`, `startedAt`, `endedAt`, `input`, `output` |
| `steps[]` | 순번 차례. `sequenceNo`, `stepId`, `nodeId`, `nodeName`(그 Revision의 이름), `status`, 시각, `input`, `output`, `errorCode`, `errorMessage`, `attempts`(시도 수), `executorCall`(마지막 실행기 호출의 `callId`·`requestId`·실행기 판·상태, 없으면 null) |
| `failure` | 실행이 실패했으면 `run_failed`의 `errorCode`·`errorMessage`와 그 코드로 실패한 단계(`stepId`, `nodeId`, `nodeName`). 실행은 아직 돌지만 실패한 단계가 있으면(재시도 대기·건너뜀) 그 단계. 실패가 없으면 null |

- 숫자는 저장된 그대로 낸다(소수 자리를 줄이지 않는다).
- 실패 원인은 단계의 오류 코드와 사유 그대로다. 내장 실행기 `data.transform`은 `INPUT_INVALID`(어느 칸이 왜), `MAPPING_FAILED`, `CHECK_FAILED`(검사의 메시지), 포트가 거절하면 `OUTPUT_REJECTED`다.

## 검증

`RunResultExportIntegrationTest`: ERP·MES를 끈 프로젝트에서 `software-data` 팩으로 만든 흐름의 끝난 실행(재현 정보, 단계 이름·출력, 실행기 호출, 실패 없음)과 빈 묶음으로 실패한 실행(`CHECK_FAILED`, "The batch has no rows.", 실패한 노드 이름), 없는 실행은 404.
