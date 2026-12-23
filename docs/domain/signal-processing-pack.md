# 신호 처리 팩 `signal-processing` 0.1.0 · 0.2.0

> **0.2.0(2026-12-13, [ADR-085](../architecture/adr/ADR-085-port-list-type.md)):** 팩 형식 v2로 포트가 `samples`(숫자 목록)와 넘김의 `indices`·`atSeconds`를 선언한다. 노드 종류·실행기·설정·답은 0.1.0과 같고, 실행이 단계마다 출력의 목록을 포트 스키마로 검사한다. 0.1.0은 그대로 실려 있어 그 판으로 만든 초안과 발행판이 바뀌지 않는다. 화면의 팩 칸은 최신 판(0.2.0)으로 노드를 넣는다. 아래 "찾은 것"의 목록 형 한계는 이것으로 풀렸다.

[ADR-079](../architecture/adr/ADR-079-product-family.md) 결정 6의 "다음 검증: 하드웨어 신호 처리"다. 두 번째 분야를 첫 팩(`software-data`)과 같은 엔진, 같은 팩 형식([ADR-083](../architecture/adr/ADR-083-domain-pack-format.md) v1), 같은 실행기 SPI([ADR-082](../architecture/adr/ADR-082-node-executor-spi.md))로 실어 본다. 엔진·실행·팩 형식·DB는 고치지 않았다. 더한 것은 내장 실행기 하나(`signal.transform` 1.0.0)와 매니페스트 하나다.

두 분야가 돈다고 "범용이다"를 사실로 쓰지 않는다(결정 2). 이 팩은 순수 계산이고 장치에 닿지 않는다.

## 흐름

읽기 → 고르기(이동 평균) → 솎아내기 → 문턱 넘김 찾기. 실행 입력은 `{"attrs": {"samples": [숫자...], "sampleRateHz": 숫자}}`다.

| 노드 종류 | `signal.transform` 설정 | 하는 일 |
|---|---|---|
| `read-signal` | `{operation: validate}` | 신호를 검사하고 그대로 넘긴다 |
| `smooth-signal` | `{operation: moving-average, window: 5}` | 연속한 5개의 평균. 출력은 입력보다 4개 짧다 |
| `decimate-signal` | `{operation: decimate, factor: 2}` | 0번부터 2개마다 하나를 남기고 표본율을 반으로 |
| `detect-crossings` | `{operation: threshold-crossings, threshold: 0.5, direction: rising}` | 0.5를 아래에서 위로 넘는 곳의 순번과 시각 |

## 실행기 `signal.transform` 1.0.0

- 내장, 부작용 없음(`SideEffects.NONE`), 시간 제한 10초. 같은 입력이면 같은 답이라 잃은 호출은 다시 돌려도 된다(ADR-082 결정 3).
- 입력: `attrs.samples`는 숫자 1~10 000개, `attrs.sampleRateHz`는 0보다 큰 수. 아니면 `INPUT_INVALID`와 어느 칸이 왜인지.
- 출력: `samples`, `sampleRateHz`, `count`. 문턱 넘김은 `crossings`(개수), `indices`, `atSeconds`(순번 ÷ 표본율), `count`, `sampleRateHz`.
- 계산: 10진수(64비트 10진 정밀도, `MathContext.DECIMAL64`). 0.4는 0.4로 나온다. 끝의 0을 떼고 지수 표기를 쓰지 않는다.
- 정의:
  - 이동 평균: `out[k] = (x[k] + … + x[k+w-1]) / w`, `k = 0 … n-w`. `n < w`면 `INPUT_INVALID` "The signal has n samples, fewer than the window of w."
  - 솎아내기: `x[0], x[f], x[2f], …`, 표본율 ÷ f.
  - 위로 넘김: `x[i-1] < t ≤ x[i]`. 아래로 넘김: `x[i-1] ≥ t > x[i]`. `both`는 둘 다.
- 설정 검사: `operation`은 넷 중 하나, 그 연산의 칸만(모르는 칸은 거절), `window`·`factor`는 2~1000의 정수, `threshold`는 수, `direction`은 `rising`·`falling`·`both`.

## 설정 바꾸기([ADR-096](../architecture/adr/ADR-096-executor-settings-form.md))

팩 노드의 설정은 견본 값에서 시작하고, 노드 검사기의 "실행기 설정" 칸에서 고친다(예: 창 5 → 3). 고친 값은 초안에만 있고, 새로 발행한 판의 `nodeExecutors`에 고정된다. 판의 `domainPacks`는 노드가 어느 팩 판의 어느 노드 종류에서 왔는지만 말하며 설정 값을 담지 않는다. "팩 견본 값으로 되돌리기"는 그 판의 견본을 양식에 채우고, 저장해야 바뀐다.

## ADR-083 형식 v1로 실어 보며 찾은 것

형식은 고치지 않았다(`formatVersion`은 1 그대로).

- **포트 스키마에 목록 형이 없다.** 포트 스키마는 `string`·`number`·`boolean` 칸만 적는다(`PortSchema`, 흐름 커널과 같은 부분집합). 그래서 `samples`를 포트에 적지 못하고 `count`·`sampleRateHz`만 적었다. 포트 검사는 적힌 칸만 보므로 `samples`는 그대로 흐르고, 실행기가 검사한다. 목록 형을 더하려면 Java `PortSchema`, 흐름 커널(Rust·WASM)과 편집기의 같은 검사, 고정 입력을 함께 바꿔야 한다. 그때 형식 판을 올린다. 지금은 실행기 검사로 충분하다.
- **팩 목록의 차례.** 서버는 팩을 id 차례로 낸다. `signal-processing`이 `software-data`보다 앞이라, 첫 팩을 목록의 0번으로 찾던 `DomainPackIntegrationTest`를 id로 찾게 고쳤다(단정은 그대로).
- 나머지(노드 종류·포트·설정 견본·정책·판 고정)는 형식 v1 그대로 맞았다.

## 펌웨어 상태 기계(2026-12-22에 정함)

펌웨어 상태 기계는 상태 사이를 사건에 따라 돌아다닌다. 지금 엔진은 방향 그래프에 정해진 횟수까지 도는 닫힌 고리([ADR-045](../architecture/adr/ADR-045-closed-loops.md), 고리마다 통과 상한)만 있고, 사건을 기다렸다가 같은 상태로 몇 번이든 돌아오는 실행은 없다. 상태 기계를 이 엔진의 노드·연결로 그릴지, 노드 하나 안의 실행기로 둘지, 다른 실행 모델이 필요한지가 열린 문제였다.

**정한 것(2026-12-22, [ADR-086](../architecture/adr/ADR-086-executor-flow-loops.md) 결정 6, Accepted).** 사건을 기다리며 몇 번이든 오가는 상태 기계는 그래프 고리가 아니라 노드 하나다. 그 노드의 실행기가 장비·하네스에 일을 맡기고(`Accepted`) 결과를 조회한다(`lookUp`). 상한이 있는 "다시 하기"는 그래프 고리로 그린다. 상태 기계 팩은 파일럿·시험의 요구가 생길 때 이 결정 위에서 실행기 하나로 시작한다.

## 검증

- `SignalPackIntegrationTest`: ERP·MES를 끈 프로젝트에서 팩 노드 넷을 잇고 발행(스냅숏 `domainPacks`에 `signal-processing` 0.1.0), 16개 표본의 사각파를 100 Hz로 넣어 손으로 계산한 답과 비교한다: 고른 신호 12개(0.4, 0.6, 0.8, 1, 0.8, 0.6, 0.4, 0.2, 0.2, 0.4, 0.6, 0.8), 솎아낸 신호 6개(0.4, 0.8, 0.8, 0.4, 0.2, 0.6)와 50 Hz, 넘김 2개(순번 1·5, 0.02초·0.1초). 거절: 표본 3개는 창 5를 못 채워 그 단계가 `INPUT_INVALID`로 실패하고 실행이 실패한다. 제조 표에 행이 없다.
- 회귀: `DomainPackIntegrationTest`, `NodeExecutorIntegrationTest`, `DomainPackRegistryTest`, `RunResultExportIntegrationTest`.
- 0.2.0: `SignalPackListIntegrationTest`(같은 답, 발행 판 0.2.0, 0.1.0이 남음, 잘못된 목록 스키마 거절).
