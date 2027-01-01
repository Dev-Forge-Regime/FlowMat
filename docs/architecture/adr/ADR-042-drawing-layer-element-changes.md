# ADR-042: 그리기 층의 요소 단위 변경

작성일: 2026-11-22

## 상태

**Accepted (2026-11-22).** [월간 계획 12-21 ~ 01-15](../../status/MONTH-PLAN-2026-12-21.md) 4주차 1번이다. 세부는 2026-10-24 위임에 따라 권장안이다. 서버(결정 1~5)를 먼저 넣었고, 같은 날 편집기(결정 6)도 넣었다. 실 API 브라우저 테스트(`editor-shapes-together-real-api.spec.ts`)가 두 브라우저로 본다. 다른 도형의 이동은 둘 다 남고, 같은 도형을 옛 판에서 옮기면 늦은 쪽이 "shape-1 was changed by someone else. Their version is shown."를 본다. 이 테스트는 문서 전체 저장으로는 실패하는 것을 확인했다(두 번째 이동이 사라진다).

## 배경

- 그리기 층(편집기 문서: 도형·선·글)은 `PUT /workflows/{id}/editor-document`로 **문서 전체**를 저장한다. 요청은 `expectedVersion`(문서의 판)을 보내고, 다른 사람이 먼저 저장했으면 409를 받는다. 편집기는 그때 서버 판을 다시 보여 준다(`keepsUnsavedEdit`).
- 그래서 두 사람이 서로 다른 도형을 거의 동시에 옮기면, 늦게 저장한 쪽의 편집이 사라진다. 서버가 거절하고 편집기가 서버 판을 다시 받기 때문이다.
- 저장 방식은 이미 요소 단위다. `workflow_editor_element`가 요소마다 한 줄이고 `version`·`version_nonce`가 있다(V12). 저장이 끝나면 서버는 `EDITOR_DOCUMENT_UPDATED`를 보내고, 다른 브라우저는 문서를 다시 받는다.
- 그래프(공정·포트·연결)는 항목마다 REST로 바꾸고, 서버 검사와 발행이 그 경로에 있다. 이 ADR은 그래프를 건드리지 않는다.

## 결정

1. **요소 변경 API.** `PATCH /workflows/{workflowId}/editor-document/elements`(워크플로 쓰기 권한). 본문은 `{changes: [...], nextElementSeq?}`이고, 변경은 셋 중 하나다.
   - 추가: `{element}`(`baseVersion` 없음). 같은 id의 요소가 이미 있으면 충돌이다.
   - 바꾸기: `{element, baseVersion}`. `baseVersion`은 편집을 시작한 요소의 판이다. 지금 판과 다르거나 요소가 지워졌으면 충돌이다.
   - 지우기: `{deleteId, baseVersion}`. 지금 판과 다르면 충돌이다. 이미 없으면 그대로 둔다(같은 지우기를 다시 보내도 된다).
   - `element`의 모양과 검사는 문서 저장의 요소와 같다(`EditorElementRequest`).
2. **한 요청은 다 되거나 하나도 안 된다.** 충돌이 하나라도 있으면 아무것도 바꾸지 않고 409를 낸다. 메시지가 충돌한 요소를 이름으로 말한다(`shape-3 was changed by someone else.`). 묶기·연결선처럼 한 번에 여러 요소를 바꾸는 편집이 반만 들어가지 않게 하려는 것이다. 다른 사람이 **다른** 요소를 바꾼 것은 충돌이 아니므로, 서로 다른 요소의 편집은 둘 다 남는다. **같은** 요소는 먼저 저장한 쪽이 이기고, 늦은 쪽은 충돌로 안다.
3. **판.** 바뀐 요소마다 `version`이 1 오른다. 문서의 `version`도 요청마다 1 오른다(전체 저장과 같은 잠금 순서: 워크플로 행, 문서 행). `nextElementSeq`는 지금 값과 보낸 값 중 큰 쪽이다.
4. **알림.** 성공하면 전체 저장처럼 `EDITOR_DOCUMENT_UPDATED`를 보낸다. 다른 브라우저는 문서를 다시 받는다. 받은 문서는 끌고 있는 요소의 초안을 건드리지 않는다(초안은 편집기 쪽에 따로 있다).
5. **전체 저장은 그대로 둔다.** `PUT`은 지금처럼 `expectedVersion`으로 문서 전체를 저장한다. 편집기가 결정 6으로 옮겨 간 뒤에도, 다른 클라이언트와 되돌리기(문서 전체를 이전 판으로)는 이것을 쓴다.
6. **편집기.**
   - FlowMat의 어댑터(`editorDocumentBackendAdapter`)가 서버가 준 문서에 요소마다 판(`elementVersions`)을 붙이고, 서버가 준 문서와 화면의 초안을 구별한다(`isServerEditorDocument`). 편집기 라이브러리 사본은 고치지 않는다.
   - 저장할 때 서버가 마지막으로 준 문서와 끝난 문서를 비교해(`editorElementChanges`) 추가·바꾸기·지우기만 보낸다. 저장은 하나씩 차례로 한다. 그래서 다음 저장은 앞 저장의 답을 기준으로 삼고, 자기 편집과 충돌하지 않는다. 새 편집기 요소를 만들 때도 그 요소만 보낸다.
   - 409가 오면 서버 판을 다시 받고, 충돌한 요소의 이름을 알린다.
   - 실 API 브라우저 테스트: 두 브라우저가 다른 도형을 동시에 옮기면 둘 다 남는다. 같은 도형이면 늦은 쪽이 알림을 받는다.
7. **하지 않는 것.**
   - 필드 단위 합치기(같은 요소의 서로 다른 필드를 둘 다 남기기).
   - CRDT 라이브러리(Yjs, Automerge). 요소 판으로 서로 다른 요소의 편집이 둘 다 남고, 같은 요소는 충돌로 알린다. 그래서 지금 필요한 것은 다 된다. 필드 합치기나 오프라인 편집이 필요해지면 다시 본다.
   - 마이그레이션. 요소의 판은 V12부터 있다. (아래 CAD 내용은 V170이 칸을 더한다.)

## CAD 내용 (2026-12-22)

편집기 패키지(flowmat-editor `docs/cad-roadmap.md` "FlowMat에서 함께 해야 하는 일")의 단위, 축척, 도면층, 치수, 폴리라인을 서버가 저장한다. V170은 칸을 더하고 `element_type` CHECK에 `dimension`, `polyline`, `insert`를 더한다. 블록 정의는 V171이 더한 `blocks_json`에 둔다. 화면과 편집기 패키지 버전은 바꾸지 않았다.

- **필드.** 문서: `units`(`mm`·`cm`·`m`·`in`·`ft`), `drawingScale`(0보다 큼), `layers`. 요소: `layerId`, `byLayer`. 종류: `dimension`(`kind`는 `linear`·`aligned`·`radius`·`angular`, `axis`는 `linear`만, `vertex`는 `angular`만. `kind`는 애플리케이션만 검사한다), `polyline`(점의 `bulge`). 해치는 종류가 아니라 닫힌 도형의 `style.hatch`(`pattern` `lines`·`cross`, `angle`, `spacing` 0보다 큼, `color?`)다. 선이 있는 종류의 `style`은 `lineWeight`(mm, 0 이상)를 가질 수 있고, 선 종류는 `solid`·`dashed`·`dotted`·`dashdot`(일점쇄선)이다. 치수와 폴리라인의 고유 필드는 다른 종류처럼 `geometry`와 `style`에 둔다. 틀린 값은 필드 이름을 담은 400이다. 종류별 검사는 `EditorElementRules` 한 곳에 있다.
- **블록.** 문서의 `blocks`는 `{id, name, base: {x, y}, elements}` 목록이고, `elements`는 API의 요소와 같은 모양(`geometry`, `style`)이다. 정의는 보낸 그대로 저장하므로 회전, 불투명도, 순서, 잠금, 숨김까지 있어야 한다. 요소 종류 `insert`가 블록을 놓는다: `geometry`의 `blockId`, `scale`(0보다 큼), `mirrored?`, `attributes?`(이름별 문자열, 빈 문자열 허용). 없는 블록을 가리키는 `insert`는 받는다(편집기가 자리 표시를 그린다). 자기를 품는 블록과 16단을 넘는 겹침은 400이다. 정의는 합쳐 2MiB까지다. 검사는 `EditorBlocks`에 있다.
- **판은 서버가 내용으로 정한다.** `units`, `drawingScale`, 비어 있지 않은 `layers`와 `blocks`, `layerId`, `byLayer`, `dimension`, `polyline`, `insert`, `style.hatch`, `style.lineWeight`, 선 종류 `dashdot` 중 하나라도 있으면 2, 없으면 1이다. 전체 저장과 요소 변경 모두 그렇다. `leader`가 도면이나 블록 안에 있으면 3이다. 요청의 `schemaVersion`은 1, 2, 3만 받고 저장값을 정하지 않는다.
- **따라가는 치수.** `dimension`의 `geometry.anchors`(`from?`·`to?`·`vertex?`, 각각 `elementId`와 `grip`)는 화면이 쓰는 값이고 서버는 그대로 저장한다(마이그레이션 없음, 판 2). 도형과 그 치수는 한 번의 요소 변경으로 함께 보낸다.
- **판은 서버가 내용으로 정한다.** `units`, `drawingScale`, 비어 있지 않은 `layers`와 `blocks`, `layerId`, `byLayer`, `dimension`, `polyline`, `insert`, `style.hatch`, `style.lineWeight`, 선 종류 `dashdot` 중 하나라도 있으면 2, 없으면 1이다. 전체 저장과 요소 변경 모두 그렇다. `leader`가 도면이나 블록 안에 있으면 3, `point`·`xline`·`ray`가 있으면 4, `table`이 있으면 5다. 배치가 있거나 값을 달리 적는 치수 스타일을 쓰면 6이다("배치" 절). 지름·세로좌표 치수, 공차, 여러 지시선, 가리기, 밑그림이 있으면 7이다("판 7" 절). 요청의 `schemaVersion`은 1~7만 받고 저장값을 정하지 않는다.
- **점과 구성선.** 종류 `point`·`xline`·`ray`(V178). `xline`·`ray`의 `geometry.points`는 서로 다른 점 정확히 2개(기준점과 지나는 점), `point`는 `geometry`가 비어도 된다. `style`은 선과 같다. 서버가 먼저 받고, 화면은 편집기 패키지를 올린 뒤에 쓴다. V178은 표(`table`)도 DB 검사에 넣어 두었다. 검사를 넓힐 때마다 표를 잠그고 전체를 읽으므로 한 번에 끝내기 위해서다.
- **표.** 종류 `table`(V178의 검사가 이미 받는다. 새 마이그레이션 없음): `geometry`의 `columns`(열 너비 1~100개)·`rows`(행 높이 1~500개)는 0보다 크고 행×열은 5000 이하, `cells`는 `{row, col, text, rowSpan?, colSpan?, align?}` 목록(글 2000자 이하, 표를 넘지 않고 서로 겹치지 않음). `style`은 치수와 같고 `fill?`을 더한다. 편집기 패키지의 `tableProblem`·`TABLE_LIMITS`와 같은 한도다.
- **지시선.** 종류 `leader`(V176): `geometry`의 `points`(2개 이상, 첫 점이 화살표 끝), `text?`(줄 바꿈 허용), `arrow?`(`arrow`·`none`). `style`은 치수와 같다. 도면 화면에서 그리고(편집기 75ed4f1), 작업 캔버스는 보이기만 한다.
- **크기 한도.** 셋이고 넘으면 400이다. 도면 화면은 저장 전에 같은 셈을 한다(`overSaveLimit`).
  - 블록 정의: 합쳐 2MiB.
  - 도면층과 모르는 필드: 합쳐 256KiB. 모르는 필드로 저장을 부풀리지 못하게 하려는 것이다. 아는 필드인 `layerId`와 `byLayer`는 세지 않는다.
  - 도면 전체: 16MiB. 요소마다 `geometry`, `style`, `layerId`, `byLayer`, 모르는 필드의 JSON 크기에 200바이트를 더하고, 문서의 도면층·블록·모르는 필드를 더한다. 요소 수를 따로 제한하지 않으며 이 한도가 함께 막는다(많아야 8만여 개). 지우기만 하는 요소 변경은 이 한도를 보지 않는다. 넘은 도면을 줄일 수 있어야 하기 때문이다.
- **옛 문서의 답은 같다.** 새 항목이 없으면 응답과 발행 스냅숏에 그 키가 없다. `layerId: null`은 층 없음이고 답에서 빠진다.
- **모르는 필드는 남긴다.** 문서와 요소의 모르는 필드를 저장했다가 같은 자리에 돌려준다. 응답이 더한 `version`·`versionNonce`와 편집기의 `selectedIds`는 남기지 않는다. 크기 한도는 아래에 있다.
- **전체 저장은 바꿔 쓴다.** `PUT`에 없는 문서 항목은 지워진다. 요소 변경은 문서 항목(`units`, `drawingScale`, `layers`, `blocks`)을 건드리지 않고, 바꾸는 요소는 보낸 그대로가 된다.
- **도면층은 권한이 아니다.** 잠긴 층의 요소도 저장한다.
- **복원.** 서버에 복원 API는 없다. 발행 판의 `editorDocument`를 `PUT`으로 다시 보내면 같은 내용이 된다(`EditorCadContentIntegrationTest`가 발행, 비교, 다시 넣기를 본다).

## 배치 (2026-12-25)

flowmat-editor `docs/cad-roadmap.md`의 배치(`layouts`)를 서버가 저장한다. 화면은 아직 만들지 않는다. V183은 `layouts_json` 칸을 더하기만 한다.

- **모양.** `{id, name, paper, landscape, viewports, elements}`의 목록. `paper`는 `A4`~`A0` 또는 `{width, height}`(mm, 0보다 큼). 뷰포트는 `{id, x, y, width, height, center: {x, y}, scale, hiddenLayerIds?, locked?}`이고 크기와 `scale`은 0보다 크다. `elements`는 블록의 요소와 같은 모양으로 같은 검사를 받으며 좌표는 종이 mm다. 배치의 id와 이름은 도면 안에서, 뷰포트의 id는 배치 안에서 하나다. 요소의 id는 모형과 모든 배치를 통틀어 하나다(`nextElementSeq`에서 받는다). 배치와 뷰포트는 32개까지다. 모르는 필드는 보존한다.
- **겹치는 id.** 한 저장 안에서 겹치면 400이다. 저장된 배치의 id를 모형에 새로 쓰면(요소 변경의 더하기, `layouts` 없는 전체 저장) 409다.
- **전체 저장.** `layouts`가 **없으면**(또는 `null`) 저장된 배치를 그대로 두고, **빈 목록**이면 모두 지우고 빈 목록으로 남긴다(응답에도 `[]`). 없는 것과 빈 목록은 다르다. 다른 문서 항목과 다르다. 배치를 모르는 화면이 저장해도 배치가 남게 하려는 것이다. 요소 변경(`PATCH`)은 배치를 건드리지 않는다.
- **판.** 배치가 하나라도 있으면 6이다(빈 목록은 올리지 않는다). `factor`·`prefix`·`suffix`가 있는 치수 스타일을 쓰는 치수·지시선이 있어도 6이다. 치수(`dimension`, 블록 안 포함)의 `style`에 셋 중 하나가 있어도 6이다. 편집기는 치수에도 적고 스타일을 지워도 남긴다. 옛 화면은 6인 도면을 열지 않는다. 치수 스타일(`dimensionStyles`, 서버가 모르는 필드로 보존)만 있고 그 밖에 판을 올릴 것이 없으면 2다.
- **한도.** 배치는 합쳐 2MiB까지이고 도면 전체 16MiB에 든다. 모르는 필드의 256KiB에는 들지 않는다.
- 게시한 revision의 도면에 배치가 함께 들어간다. 저장하면 다른 변경과 같이 `EDITOR_DOCUMENT_UPDATED`가 나간다. 1차에서 화면은 배치를 문서 항목 하나로 다루므로, 두 사람이 같은 배치를 고치면 충돌이다.

## 판 7 (2026-12-26)

flowmat-editor `docs/cad-roadmap.md` "저장 모양 7"을 서버가 받는다. 화면은 아직 만들지 않는다. V189는 `element_type` 검사에 `wipeout`, `image`를 더한다.

- **요소.** `wipeout`은 `geometry.points`(3개 이상)와 `frame?`. `image`는 `geometry.source {id, name, page?}`(`id`는 비지 않은 열쇠, `page`는 1부터의 정수)와 `pixels {width, height}`(0보다 큼). 파일은 도면에 담지 않는다. 치수 `kind`에 `diameter`, `ordinate`(`axis`와 기준점 `vertex` 필수). 치수 `style.tolerance {upper, lower, limits?, precision?}`(0 이상). 지시선 `geometry.branches`(선마다 점 1개 이상)와 `frame: "circle"`.
- **판.** 위 가운데 하나가 도면, 블록, 배치의 어디에든 있으면 7이다. 공차가 있는 치수 스타일을 치수가 가리켜도 7이다.
- 편집기 14b33ef7의 고정 입력(받는 예 8, 거절하는 예 20)을 통합 시험이 그대로 쓴다.

## 밑그림 파일 (2027-01-01)

밑그림(`image`) 요소는 파일을 담지 않고 열쇠(`geometry.source.id`)만 가진다. 파일은 서버가 따로 받는다(V191 `drawing_image`, API 2.25.0).

- **경로.** `PUT /workflows/{workflowId}/drawing-images/{imageId}`(multipart `file`)와 `GET` 같은 경로. `imageId`는 화면이 만드는 UUID다. 같은 사람이 같은 파일을 같은 열쇠로 다시 올리면 먼저 것을 답한다. 다른 내용이면 409다.
- **받는 것.** PNG와 JPEG만. 선언한 형식, 확장자, 앞머리 바이트가 모두 맞아야 한다. SVG는 스크립트를 담을 수 있어 받지 않고, PDF는 화면이 쪽을 그림으로 바꿀 수 있게 된 뒤에 받는다. 크기 한도는 첨부와 같다(`app.storage.max-file-size-bytes`, 기본 10MiB).
- **권한.** 파일은 **프로젝트의 것**이다. 올리기는 그 워크플로를 고칠 수 있는 사람, 읽기는 볼 수 있는 사람이다. 같은 프로젝트의 다른 도면에 붙여넣은 밑그림도 보인다. 다른 프로젝트의 열쇠는 404다.
- **남김.** 도면에서 밑그림을 지워도, 워크플로를 지워도 파일은 지우지 않는다. 실행 취소, 다른 도면, 게시한 revision이 가리킬 수 있기 때문이다. 지우는 API는 없다. 쓰이지 않는 파일의 정리는 따로 할 운영 일이다.
- **내려 주기.** 첨부처럼 `attachment`, `nosniff`, `private, no-store`로 답하고, 저장된 내용의 크기와 SHA-256이 다르면 500이다. 화면은 인증과 함께 받아 `blob:` 주소로 보인다.
- 다른 프로젝트로 도면을 옮겨 쓰면 파일은 따라가지 않는다. 테두리와 파일 이름만 보인다.

## 결과

- 좋은 점: 서로 다른 요소의 동시 편집이 사라지지 않는다. 테이블과 문서 모양은 그대로다.
- 비용: API 하나, 편집기의 비교 함수 하나가 는다. 같은 요소의 동시 편집은 여전히 한쪽이 이긴다(알림이 간다).

## 검증

- `EditorElementChangesIntegrationTest`:
  - 두 사용자가 다른 요소를 바꾸면 둘 다 남는다.
  - 같은 요소를 옛 판으로 바꾸면 409이고, 아무것도 바뀌지 않는다(같은 요청의 다른 변경도).
  - 이미 있는 id로 추가하면 409다.
  - 옛 판으로 지우면 409다. 없는 요소를 지우면 그대로 성공한다.
  - 요소와 문서의 판이 오르고, `nextElementSeq`는 큰 쪽이 된다.
  - 쓰기 권한이 없으면 403이다.
- 기존 문서 저장 테스트가 그대로 통과한다.
