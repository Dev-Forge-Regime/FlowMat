# ADR-085: 포트 스키마의 목록 형과 도메인 팩 형식 v2

작성일: 2026-12-13

## 상태

**Accepted (2026-12-13).** [ADR-083](ADR-083-domain-pack-format.md)의 끝("두 번째 팩으로 본 형식")에 적은 한계를 푼다. 로드맵 §8 다음 일 4번이다.

- 위험 등급: 중간. 마이그레이션 없음. 재고 원장과 제조 쓰기 경로, 흐름 엔진의 DAG 규칙은 바뀌지 않는다.
- 포트 스키마는 Java(`PortSchema`), 흐름 커널(Rust·WASM, `Dev-Forge-Regime/flowmat-compute`), 편집기의 같은 검사가 같은 답을 내야 한다(ADR-040). 셋을 한 변경에서 함께 고쳤다.

## 배경

- 신호 처리 팩 `signal-processing` 0.1.0은 표본 목록 `samples`를 포트에 적지 못했다. 포트 스키마의 부분집합이 `string`·`number`·`boolean` 칸만 알기 때문이다. 그래서 목록은 포트 검사 없이 흐르고 실행기만 검사했다.
- 팩 레지스트리는 한 팩의 판을 하나만 실었다. 판을 올리면 옛 판으로 만든 초안이 발행되지 못한다(409).

## 결정

1. **목록 형.** 포트 스키마의 칸은 스칼라이거나 스칼라 하나의 목록이다: `{"type":"array","items":{"type":"number"}}`. 안에서는 `number[]`로 적는다. 목록의 목록, 객체의 목록, `items`가 없는 목록은 거절한다(`schemaJson.properties.<이름>.items.type must be string, number, or boolean.`). 스칼라도 목록도 아니면 `….type must be string, number, boolean, or array.`
2. **검사.** 연결의 호환은 전과 같다: 입력이 요구하는 칸이 출력에 같은 종류(`number[]` = `number[]`)로 있어야 한다(`Target port needs samples (string[]).`). 실행 중 출력 검사는 목록이고 모든 원소가 그 형이어야 한다(`… must be number[].`). 빈 목록은 맞다. 길이 제한은 형식이 아니라 실행기가 정한다.
3. **조건식은 스칼라만.** 목록 칸은 조건식의 속성이 아니다. `attrs.samples > 0`은 "선언되지 않았다"로 거절한다. 조건식은 스칼라를 비교하고, 실행 중에도 목록 값은 조건식에 들어가지 않는다(전과 같음).
4. **팩 형식 v2(`formatVersion: 2`).** v1과 칸이 같고, 포트 스키마에 목록 형을 쓸 수 있다. v1 매니페스트에 목록 형이 있으면 거절한다("formatVersion 1 has no list type; use formatVersion 2"). v1 팩은 그대로 읽힌다.
5. **한 팩의 여러 판.** 매니페스트는 `packs/<id>/manifest.yaml` 또는 `packs/<id>/<판>/manifest.yaml`이다. 같은 id와 판이 둘이면 서버가 뜨지 않는다.
   - `GET /domain-packs`는 팩마다 최신 판의 노드 종류와 `versions`(실은 판 전부, 옛것부터), `formatVersion`을 낸다.
   - `POST /workflows/{id}/pack-nodes`의 `packVersion`으로 판을 고른다. 없으면 그 팩의 첫 판이다. 판을 모르는 호출의 결과가 바뀌지 않게 하기 위해서다. 화면은 보여 주는 최신 판을 적어 보낸다.
   - 발행은 노드가 만들어진 판(`process_pack_node.pack_version`)을 `domainPacks`에 고정한다. 그 판을 서버가 더 싣지 않으면 409다. 지금까지는 판이 하나뿐이라 결과가 같다.
6. **`signal-processing` 0.2.0.** 0.1.0과 노드 종류·실행기(`signal.transform` 1.0.0)·설정이 같고, 포트가 `samples`(number[])와 넘김의 `indices`·`atSeconds`(number[])를 선언한다. 같은 입력에 같은 답이다. 0.1.0은 그대로 남는다.

## 하지 않는 것

- 흐름 엔진의 DAG 규칙, 펌웨어 상태 기계(순환). [신호 처리 팩](../../domain/signal-processing-pack.md)의 열린 문제 그대로다.
- 이미 만든 노드를 새 판으로 바꾸는 기능(ADR-083 결정 4 그대로).
- 객체의 목록, 중첩 목록, 길이·범위 제약.

## 결과

- 좋은 점: 신호처럼 목록이 흐르는 분야에서 포트가 실제 모양을 말하고, 실행이 단계마다 그 모양을 검사한다. 팩 판을 올려도 옛 판의 초안과 발행판이 그대로다.
- 비용: 스키마 검사 세 곳(Java·Rust·편집기)과 고정 입력, 편집기 WASM 모듈을 함께 올려야 한다.

## 검증

- Java: `PortSchemaTest`(목록 읽기, 원소 검사, 호환, 거절, 조건식 이름), `DomainPackRegistryTest`(v2 읽기, v1의 목록 거절, 잘못된 목록, 판 비교).
- `SignalPackListIntegrationTest`: 0.2.0 팩 노드 넷의 포트에 목록 스키마, 검증 오류 0, 발행 `domainPacks` 0.2.0, 0.1.0과 같은 답(솎아낸 신호 6개, 넘김 순번 1·5와 0.02초·0.1초). 0.1.0은 판을 적든 안 적든 그대로 만들어지고, 없는 판은 400, 목록의 목록 스키마는 400.
- 회귀(그대로 통과): `SignalPackIntegrationTest`, `DomainPackIntegrationTest`, `NodeExecutorIntegrationTest`, 흐름 커널 고정 입력(`FlowKernel*FixtureTest`), `OpenApiContractTest`.
- 흐름 커널: 손으로 고른 그래프 `schema-list`(목록 연결이 맞고, 실행 중 숫자 목록은 지나가고 원소가 글자이거나 목록 자리에 숫자면 거절), `schema-list-wrong`(목록 형 불일치, 원소 형 없음, 조건식이 목록을 씀). Java가 답을 쓰고 Rust가 같은 답을 낸다(`compute.yml`). 편집기 `portPolicy.test.ts`, `conditionLanguage.test.ts`.
