# ADR-096: 실행기 설정을 화면에서 고치기

작성일: 2026-12-23

## 상태

**Accepted (2026-12-23).** [ADR-082](ADR-082-node-executor-spi.md)의 실행기 SPI에 "설정의 칸 설명"을 더한다. DB 변경은 없다. 위험 등급은 낮음이다(설정 저장 경로와 검사, 권한 규칙은 그대로).

## 배경

도메인 팩([ADR-083](ADR-083-domain-pack-format.md))으로 넣은 노드의 설정은 견본 값이다. 이동 평균의 창 5를 3으로 바꾸려면 API를 직접 불러야 했다. 화면이 있는 실행기는 `webhook.post`([ADR-084](ADR-084-webhook-executor.md))뿐이다.

## 결정

1. **실행기가 설정의 칸을 설명한다.** `NodeExecutor.settings()`가 `ExecutorSetting` 목록을 낸다: 이름(config의 키), 영어 라벨, 형(`CHOICE`·`INTEGER`·`NUMBER`·`JSON`), 필수 여부, 정수의 범위, 고를 값, 다른 칸의 값에 따라 쓰는 조건(`dependsOn`, `dependsOnValues`). `GET /node-executors`의 `settings`로 나간다. 기본은 빈 목록이다.
2. **화면은 설명으로 양식을 그린다.** 실행기마다 화면을 따로 짜지 않는다. 설명이 없는 실행기에는 이 칸이 나오지 않는다. 웹훅은 HTTP 프로필을 고르는 화면이 따로 있어 설명을 두지 않는다.
3. **최종 검사는 `validateConfig`다.** 화면의 범위 검사는 미리 알려 주는 것일 뿐이다. 설명과 검사가 어긋나지 않는지는 `ExecutorSettingsTest`가 본다(범위의 끝과 바로 밖, 고를 값, 필수, 다른 연산의 칸).
4. **팩 견본 값.** `GET /processes/{id}/executor`의 `packDefault`(팩 id·판·노드 종류·설정)는 그 노드를 팩에서 만들었고 같은 실행기를 쓰는 동안에만 있다. 화면의 "팩 견본 값으로 되돌리기"는 양식에 채우기만 한다. 저장해야 바뀐다.
5. **발행판과 실행은 바뀌지 않는다.** 저장은 초안(`process_executor`)만 바꾼다. 발행판의 `nodeExecutors`는 발행 때의 설정을 갖고, 실행은 그것을 쓴다(ADR-082 결정 4). `domainPacks`는 노드의 출처(팩 판, 노드 종류)만 고정하므로, 설정을 고친 노드도 출처는 그대로다. 값이 견본과 다른지는 `nodeExecutors`의 설정이 말한다.
6. **판 충돌.** 저장은 `expectedVersion`을 보낸다. 409면 적던 값을 두고 지금 저장된 값을 보여 준다. 사람이 "상대의 변경을 덮어 저장"을 누르거나 버리고 저장된 값을 쓴다.
7. **권한.** owner·editor만 고친다. 나머지는 값만 본다. 서버의 쓰기 권한 검사는 그대로다.

## 하지 않는 것

- 실행기를 고르거나 떼는 화면(팩 노드는 실행기가 정해져 있다).
- JSON 칸(`data.transform`의 입력 스키마·출력 대응·검사)을 칸별 편집기로 만들기. 지금은 JSON 글로 고친다.
- 15자리를 넘는 수의 정확한 편집. 브라우저의 수 정밀도를 따른다. 그런 값은 API로 넣는다.

## 검증

`ExecutorSettingsTest`(설명과 검사), `SignalPackIntegrationTest`(창 5→3이면 다음 판의 표본 수가 12→14, 앞 판은 12), 모의 E2E `executor-settings.spec.ts`(검사·충돌·서버 거절·되돌리기·보기 전용), 실 API `executor-settings-real-api.spec.ts`.
