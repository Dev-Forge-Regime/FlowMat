# 에디터 현재 상태

> **현행 문서** · 최종 확인 2026-10-02(코드 `45f5df0` + 작업 트리) · 에디터 구조·저장·동기화가 바뀌면 같은 변경에서 고친다.
> 2026-08 진행 기록(완료 항목 전체 목록, 버그 수정 경위): [archive/2026-08-editor/editor-current-state-2026-08.md](../archive/2026-08-editor/editor-current-state-2026-08.md)

워크플로 화면(`pages/workspace`)의 캔버스와 도형 편집 엔진의 현재 구조다. 경계 결정은 [ADR-0001](adr-0001-flowmat-editor-core-boundary.md)이다. 에디터는 Core 정의(공정·포트·연결)를 보여 주고 고치는 계층이며, 전면 교체하지 않는다([결정 인계](../architecture/decision-handoff.md) P2).

## 1. 두 층

| 층 | 무엇을 그리나 | 코드 | 저장 |
|---|---|---|---|
| 공정 그래프 | 공정 노드, 연결 | React Flow(`@xyflow/react`): `CanvasViewport.tsx`, `CanvasNode.tsx`, `CanvasEdge.tsx` | 워크플로 API(공정·포트·연결). 정의 계층이며 발행 revision의 대상 |
| 도형 편집 | 자유 도형, 선·커넥터, 글, 기존 주석 | `WorkspaceEditorLayer.tsx`가 React Flow `ViewportPortal` 안에 SVG 층을 그린다 | 아래 두 저장 모델 |

React Flow에는 공정 노드만 등록돼 있다(`flowmatNode`). 공정 노드를 다른 엔진으로 옮기는 것은 React Flow가 실제 요구를 막는다는 근거가 생길 때만 검토한다.

## 2. 도형 편집 엔진 (`flowmat_frontend/src/lib/flowmat-editor/`)

순수 TypeScript 코어다. React, React Flow, Zustand, React Query, API, STOMP를 import하지 않는다. `core/importBoundary.test.ts`가 이를 검사한다.

| 폴더 | 내용 |
|---|---|
| `model/` | `EditorDocument`, `EditorElement`, `Camera`, 직렬화, 병합, 복제, 그룹 연산, 커넥터 재계산(`ConnectorSync`) |
| `elements/` | rectangle, ellipse, polygon(triangle), line, freehand, text, group |
| `geometry/` | `Vec2`, `Box2`, `Matrix2D`, 경계, 적중 판정, 변환, 앵커 점 |
| `selection/`, `snapping/`, `history/` | 선택, 격자 스냅, 스냅샷 기반 실행 취소 |
| `renderer/svg/`, `react/` | SVG 렌더링, `SvgEditorSurface`·`SvgEditorReadOnlyLayer` |
| `adapters/` | 기존 주석 ↔ 편집 요소, 편집 문서 ↔ 백엔드 DTO |
| `core/`, `tools/` | `Editor`·`EditorStore`, 도구 |

`/editor-demo`는 이 엔진만 따로 돌려 보는 화면이다. `?workflowId=`를 주면 백엔드 편집 문서를 읽고 쓴다.

## 3. 저장 모델 두 개

| 모델 | API | 담는 것 | 비고 |
|---|---|---|---|
| 편집 문서(새 엔진) | `GET`·`PUT /workflows/{id}/editor-document` (V12 `workflow_editor_document`·`workflow_editor_element`, V170, V171) | rectangle, ellipse, polygon/triangle, line(커넥터 바인딩 포함), freehand, text, group. dimension, polyline, insert, 단위·축척·도면층·블록도 저장한다([ADR-042](../architecture/adr/ADR-042-drawing-layer-element-changes.md) "CAD 내용", 2026-12-22). 작업 캔버스는 이것을 읽어 그리기만 한다(아래) | 문서 전체를 저장한다. `expectedVersion`이 다르면 409. 워크플로 행을 잠가 첫 저장이 겹치지 않게 한다 |
| 기존 주석(legacy) | `/workflows/{id}/annotations` `GET`·`POST`·`PATCH /{id}`·`DELETE /{id}`·`POST /batch` | `shape`(rectangle·ellipse·diamond), `freehand`, `text` | 새 도형은 여기에 저장하지 않는다. SVG 층에서 편집 문서 요소와 함께 보이고 고칠 수 있다 |

- 같은 id가 양쪽에 있으면 편집 문서 요소를 보여 준다.
- 작업 캔버스에서 고칠 수 있는 것은 rectangle, ellipse, polygon, line, freehand, text, group이다. 치수·지시선·폴리라인·블록 삽입, 숨기거나 잠근 도면층의 요소, 그런 요소가 든 묶음은 고르거나 옮기거나 지울 수 없다(숨긴 층은 그리지 않는다). 실행 취소도 이것들과 단위·축척·도면층·블록은 지금 것을 남긴다(`canvasReadOnlyIds`, `restoreCanvasSnapshot`). 캔버스에서 색이나 선 굵기를 정하면 그 요소는 그 항목을 도면층에서 따르지 않는다.
- 어댑터(`editorDocumentBackendAdapter`)는 문서 항목, 블록, 모르는 필드를 그대로 옮긴다. 전체 저장(`PUT`)은 빠진 항목을 지우기 때문이다.
- triangle, line, group은 기존 주석 API에 억지로 넣지 않는다.
- 커넥터는 편집 문서 요소끼리만 잇는다. 기존 주석 도형에는 잇지 않는다(의도된 제약).

### 저장 실패 처리 (2026-10-02)

편집 문서 저장은 보내기 전에 편집 결과를 화면 캐시에 먼저 넣는다. 그래서 드래그를 끝낸 순간 옛 위치로 튀지 않는다.

- 저장은 요소 변경이다([ADR-042](../architecture/adr/ADR-042-drawing-layer-element-changes.md), 2026-11-22). 편집이 시작된 문서에서 그 편집이 바꾼 것만 서버의 문서에 합쳐(`canvasSave.ts`, 도면 화면과 같은 `drawingMerge.ts`) 추가·바꾸기·지우기를 `PATCH …/editor-document/elements`로 보낸다. 그래서 다른 사람이 다른 요소를 바꾸거나 더한 것은 그대로 남는다. 저장은 하나씩 차례로 한다.
- 두 사람이 같은 때에 새 도형·연결선·복제를 만들어 번호(`shape-N`)가 겹치면, 늦은 쪽의 새 것을 다음 번호로 바꿔 저장한다(가리키는 연결선·묶음, 선택, 실행 취소 기록 포함). 둘 다 남는다.
- 응답 없음·429·5xx로 실패하면 편집을 화면에 남기고 "Your change is kept and will be saved with your next edit."를 알린다. 다음 저장이 차이를 다시 계산하므로 그 편집도 함께 저장된다(`keepsUnsavedEdit`).
- 같은 요소를 다른 사람이 먼저 바꿨으면 서버의 것을 남기고 "… was changed by someone else. Their version is shown."를 알린다. 같은 편집의 새 도형은 저장한다. 그 밖의 4xx는 서버 문서를 다시 받아 보여 준다.
- 캔버스의 실행 취소·다시 실행은 그 편집이 바꾼 것만 되돌린다(편집기의 `applyStep`). 그 뒤 다른 사람이 더하거나 바꾼 것은 남는다.
- 저장이 서버에 들어갔는데 응답이 끊기면, 다음 저장은 먼저 서버를 다시 읽는다. 끊긴 저장이 바꾼 것(보낼 때의 서버 문서와 다른 것)만 내 것으로 보고, 서버가 보낸 그대로 갖고 있거나 지운 대로 없으면 그 뒤의 편집을 거기서부터 센다(`withLanded`, 도면 화면도 같다). 합쳐 보낸 남의 변경은 내 것으로 보지 않는다. 그래서 이어서 옮기거나 실행 취소해도 도형이 둘이 되지 않고, 남의 변경이 되돌아가지 않으며, 끊긴 저장의 실행 취소도 저장된다.
- 한계: 남겨 둔 편집은 다음 편집 전까지 저장되지 않는다. 그 사이 문서를 다시 받으면(창 포커스·실시간 동기화) 사라진다.
- 기존 주석 경로(`PATCH …/annotations/{id}`)는 바꾸지 않았다.

### 도면 화면 (`/projects/:projectId/workflows/:workflowId/drawing`)

작업 캔버스 윗줄의 "도면"으로 들어간다. 그리는 부품은 편집기 패키지의 `DraftingEditor`이고, 같은 편집 문서를 저장한다(`pages/drawing`).

- 저장(`model/drawingSaver.ts`): 고칠 때마다 차례로 저장한다. 요소만 바뀌면 `PATCH`, 단위·축척·도면층·블록이 바뀌면 `PUT`과 `expectedVersion`. 응답이나 409 뒤의 서버 문서에 다른 사람의 변경이 있으면 화면의 것과 합친다(`model/drawingMerge.ts`). 합친 것은 편집기의 `historyRef.merge`로 넘겨 실행 취소 기록이 남고, 실행 취소는 남의 변경을 되돌리지 않는다. 내용이 같은 요소는 화면의 객체를 그대로 쓴다. 같은 요소나 같은 문서 항목을 둘이 바꿨으면 저장을 멈추고, 내 것으로 덮어쓸지 버릴지 묻는다. 실패하면 그림은 화면에 남는다.
- 열려 있는 동안 다른 사람이 저장하면 워크플로 채널의 알림을 받아 다시 읽고 합친다(`model/useLiveDrawing.ts`). 저장하지 않은 내 변경은 남고, 같은 것을 둘이 바꿨으면 409 때처럼 고르게 한다. 끌고 있거나 손잡이를 쥐었거나 선택이 아닌 도구를 고른 동안에는 미뤘다가 끝난 뒤에 반영한다.
- 새 도면은 화면에 mm로 보이지만, 저장하거나 고르기 전의 mm는 내 변경이 아니다. 먼저 저장된 단위(예: cm)가 있으면 그것을 따르고(내가 먼저 그린 도형의 좌표는 그대로 두고 그 단위로 읽는다) 알림에 단위를 말한다. 단위를 직접 고른 뒤 남의 값과 다르면 충돌이다.
- 보기 전용은 아무것도 보내지 않는다. 내 화면에서 바꾼 것(도면층 보이기)과 남의 저장이 부딪히면 남의 것을 보인다. 볼 수 없게 됐거나(403·404) 더 새 화면에서 저장했으면 까닭을 알린다.
- 도면 화면에서 새로 만드는 요소·도면층·블록의 id는 무작위다(`nextId`, `shape-x…`). 그래서 두 사람이 함께 그려도 겹치지 않는다. 캔버스는 번호(`shape-N`)를 쓰며, 겹치면 늦은 쪽의 것을 다음 번호로 바꿔 둘 다 남긴다(`drawingMerge.ts`).
- 다른 화면으로 나갈 때 저장 중이면 끝나기를 기다리고, 저장하지 못했을 때만 묻는다. 탭을 닫을 때는 저장되지 않았으면 묻는다.
- 서버의 한도(블록 정의 2MiB, 도면층·모르는 필드 합 256KiB, 도면 전체 16MiB)를 넘는 도면은 보내지 않고 알린다. DXF를 열 때(`onImport`) 읽은 도형이 없거나 한도를 넘으면 도면을 그대로 두고, 그림이 있으면 읽지 못한 것과 근사한 것의 개수를 보이며 확인을 받는다. 연 것은 실행 취소로 되돌린다.
- DXF 내보내기는 화면의 단추다(AutoCAD 2007, UTF-8). 그대로 담기지 않은 것(숨긴 요소, 화살표 끝, 도면 축척 등)을 저장 뒤에 알린다.
- 화면 글은 편집기의 한국어 묶음(`locales/ko`)을 쓴다. 한국어가 아니면 편집기의 영어가 나온다.
- 격자 맞춤은 도면에 저장하지 않고 브라우저에 사용자별로 기억한다. 복사·붙여넣기는 편집기가 처리하고, 붙여서 서버 한도를 넘으면 저장할 때 알린다.
- 공정 상자는 `references`로 넘겨 윤곽을 보이고 스냅·치수의 대상이 된다. 도면에 저장하지 않는다.
- 지시선(편집기 75ed4f1): 화살표 끝과 다음 점을 찍고 Enter 뒤에 글을 쓴다. 지시선이 든 도면은 `schemaVersion` 3으로 저장한다. DXF의 LEADER는 지시선으로 연다.
- 점·구성선·광선·스플라인(편집기 6c9ed56): 도면 화면에서 그리고, 작업 캔버스는 보이기만 한다. 점·구성선·광선이 든 도면은 `schemaVersion` 4다. 스플라인은 `polyline`의 `geometry.spline`이다.
- 화면이 읽지 못하는 더 새 판의 도면은 "더 새 화면에서 저장했습니다. 새로 고침해 주세요."를 보이고 고치는 도구를 막는다(`NewerDrawingError`).
- 표(편집기 486cdd7): "표"로 행·열 수를 정해 놓고, 표를 골라 칸 글을 쓴다. 행·열 넣기·지우기, 칸 병합이 있고 엑셀에서 복사한 칸을 붙여 넣는다. 표가 든 도면은 `schemaVersion` 5다. 작업 캔버스는 보이기만 한다. DXF에는 선과 글자의 블록으로 나간다.
- 따라가는 치수(편집기 8352164): 치수를 잴 점을 **도형의 손잡이 자리(끝점·모서리·중점·원의 중심 등)에 스냅해서** 찍으면, 그 도형을 옮기거나 크기를 바꿀 때 치수도 함께 다시 잰다. 실행 취소 한 번에 둘 다 돌아온다. 작업 캔버스에서 도형을 옮겨도 같다.
- 붙지 않는 것: 스냅하지 않고 빈 곳을 찍은 점, 두 선이 엇갈리는 점, 공정 상자, 블록 안의 도형. 도형을 지우거나 치수만 따로 옮기면 치수는 그 자리에 남고 더 따라가지 않는다. 손잡이를 끄는 동안이 아니라 놓을 때 바뀐다.
- 두 사람이 서로 다른 도형을 옮겨 같은 치수가 함께 바뀌면, 합친 도형에서 다시 잰다. 치수의 글자·치수선 위치 같은 것을 둘이 다르게 바꾼 경우에만 충돌이다(`beyondFollowing`).
- 읽기 권한만 있으면 편집기를 `readOnly`로 연다: 보기, 확대·이동, 고르기, 재기, 도면층 보이기, 인쇄, DXF 내보내기.
- 어두운 테마에서는 `--flowmat-*` 변수를 앱 토큰에 맞춰 어두운 바탕에 밝은 선으로 그린다. 인쇄와 내보내기는 밝다.
- 도구 모음은 편집기의 탭(그리기, 주석·치수, 고치기, 블록·표, 클립보드, 보기, 검사·정리, 파일)이다(편집기 e746256). 선택·실행 취소·다시 실행·지우기는 늘 보이고, 층·블록·인쇄·찾기 창은 도면 오른쪽에 모인다. 도구 모음 안은 화살표 키로 옮긴다. 1920px에서 1024px까지 모든 탭에서 옆으로 밀거나 겹치지 않는 것을 E2E로 본다.
- 편집기 e746256이 더한 명령: 등분(DIVIDE), 길이 분할(MEASURE), 길이 조정(LENGTHEN), 경로 배열(ARRAYPATH), 찾아 바꾸기, 빠른 선택(QSELECT), 겹침 정리(OVERKILL), 미사용 정리(PURGE). 새 요소 종류는 없고 저장 형식은 그대로다.
- 편집기 cb2116d가 더한 것: 객체 스냅 설정과 추적, 치수 스타일(DIMSTYLE). 도형을 고르거나 명령을 시작해도 도면은 움직이지 않는다(고른 것의 속성은 도면 위쪽에 겹치고, 고른 도형을 가리면 아래로 간다). 스냅 설정은 화면에만 있고 저장하지 않는다.
- 치수 스타일은 문서의 `dimensionStyles`이고, 치수·지시선은 `geometry.styleId`로 가리킨다. 서버는 둘 다 모르는 필드로 보존하며 `dimensionStyles`는 도면층·모르는 필드의 256KiB 한도에 든다. 합칠 때는 도면층·블록처럼 id로 합치고, 두 사람이 같은 id로 새로 만들면 내 것에 다른 id를 준다. 같은 스타일을 다르게 고치면 충돌이다. 지운 스타일을 쓴 치수는 모양이 그대로다.
- 편집기 511ec44가 더한 것: 치수 명령에 좌표 입력, DXF의 치수 스타일, 되돌리기가 치수 스타일·배치도 되돌림. 배치(`layouts`) 모델과 화면은 편집기에 있으나  저장된 배치는 그대로 읽고 돌려 보낸다(없으면 보내지 않고, 빈 목록은 빈 목록). 합칠 때는 배치를 id로 합치고, 새 요소의 id가 배치의 요소와 겹치면 다른 id를 준다. 배치의 2MiB 한도를 넘으면 보내지 않는다. 서버의 배치 저장(V182)이 먼저 들어가야 한다.
- 배치 화면(편집기 1aeabaa): 도면 화면 아래의 "모형 / 배치" 탭에서 종이 배치를 만들고, 뷰포트를 놓고, 종이에 그리고, 표제란을 넣고, 인쇄·SVG로 낸다. DXF를 열면 종이 배치도 읽는다(배치만 든 파일도 연다). 배치가 든 도면은 `schemaVersion` 6이다. 두 사람이 같은 배치를 고쳐도 뷰포트와 종이 위의 요소는 id별로, 이름·용지 같은 값은 값마다 합친다. 같은 것을 다르게 바꿨을 때, 한쪽이 지운 배치를 다른 쪽이 고쳤을 때만 충돌로 묻는다. 작업 캔버스는 배치를 보이지 않는다.
- 편집기 e2272e9가 더한 것: 뷰포트 안에서 끌어 보기를 옮긴다("보기 옮기기"). 치수 스타일에 측정값 배율·접두어·접미어를 둔다. 셋 중 하나를 쓰는 치수가 있으면 `schemaVersion` 6이다.
- 편집기 c858570이 더한 것: 타원과 타원 호(`ELLIPSE`; 호는 폴리라인으로 저장), 고른 것의 속성 창, 블록 정의 편집(`BEDIT`). 블록을 고치는 동안의 것은 "저장하고 닫기" 전에는 도면에 없다. 그동안 화면을 떠나거나 탭을 닫으면 묻는다.
- 편집기 e983452가 더한 것: 가리기(`WIPEOUT`), 지름·좌표 치수(`DIMDIAMETER`·`DIMORDINATE`), 치수 스타일의 공차(`DIMTOL`·`DIMLIM`), 여러 갈래 지시선(선 더하기·선 빼기)과 풍선. 이런 것이 든 도면은 `schemaVersion` 7이다. 작업 캔버스는 가리기를 캔버스 바탕색으로 보이기만 하고, 도면 SVG·인쇄는 흰 종이색이다. 어두운 테마의 작업 캔버스도 도면 화면처럼 어두운 선을 밝게 그리며(`canvasDrawing.css`), PNG 내보내기는 바탕이 밝으므로 원래 색으로 그린다. 밑그림(`image`)은 읽고 보존하지만 화면에서 만들 수 없다.
- 선택하거나 패널을 열어도 그림 자리는 그대로다. 옵션·블록·도면층·인쇄 패널은 그림의 가장자리에 겹친다.
- 실 서버 브라우저 테스트 `e2e/drawing-screen-real-api.spec.ts`: 저장한 것이 그대로 돌아오는지, 실행 취소, 다시 열기, 두 사람.
- 기존 주석(legacy)은 도면 화면에 보이지 않는다.
- 나중 일: 내가 저장할 때마다 내 알림이 돌아와 도면 전체를 한 번 더 읽는다. 알림에 도면 `version`을 실으면 건너뛸 수 있다.

## 4. 실행 취소

| 대상 | 기록 |
|---|---|
| 편집 문서 요소 | 엔진의 스냅샷 기록(`HistoryManager`). 편집 중에는 Ctrl/Cmd+Z, Shift+Z, Y와 리본 Undo/Redo가 이쪽으로 간다 |
| 공정 노드·연결 | 기존 워크플로 명령 기록(`pages/workspace/model/commandHistory.ts`) |
| 기존 주석 | 실행 취소 없음. 지운 주석을 같은 id로 되살리는 API가 없다 |

## 5. 실시간 동기화

`entities/workflow/api/useWorkflowSync.ts`(STOMP)

- 그래프 변경 수신: 공정·연결·주석. 편집 문서가 바뀌면 백엔드가 `EDITOR_DOCUMENT_UPDATED`(payload 없음)를 보내고, 받은 쪽은 편집 문서를 다시 읽는다.
- 재접속 때도 편집 문서를 다시 읽는다.
- presence 메시지: `JOIN`, `LEAVE`, `HEARTBEAT`, `CURSOR_MOVED`, `NODE_EDITING`, `ANNOTATION_DRAWING`(손그림 미리보기)
- 편집 요소 단위의 동시 편집 병합은 없다. 충돌은 문서 단위 409로 처리한다. 충돌 모델(문서 단위 / 요소 patch / CRDT)은 사용자 결정 대기다([WORKBOARD](../status/WORKBOARD.md) D1, [C5 비교](../archive/2026-09-handoff/reports/C-collab-model-comparison.md)).

## 6. 화면 구성

- **리본**(`widgets/canvas-toolbar`, 탭 정의 `config/ribbonConfig.ts`)
  - Home: 도구(Pointer, Add Node), Undo/Redo, 자동 배치(TB·LR), 내보내기(JSON·PNG)
  - Annotate: 그리기 도구, 편집 문서 Save·Reload, 정렬·분배, Group·Ungroup, Duplicate·Delete·Front·Back, 격자
  - View: Fit View, Select All
  - Collaborate: presence
- 기존 상단 바 `workspace-topbar`는 아직 [`WorkflowCanvasPage.tsx`](../../flowmat_frontend/src/pages/workspace/ui/WorkflowCanvasPage.tsx)에 남아 있다. 리본 마이그레이션 Step 6에서 버튼 영역을 지운다([리본 계획](toolbar_ribbon_migration_plan.md) §7).
- 오른쪽 검사 패널: 공정(`NodeInspector`, 포트 편집 포함), 연결(`ConnectionInspector`), 편집 요소(채우기·선·두께·투명도·글·글자 크기, 복제·삭제·그룹·순서)
  - 포트 편집의 Item은 선택이다(2026-10-03, V42). 첫 선택지 "No item (data, file, API…)"를 고르면 생성 때 `itemId`를 보내지 않고, 수정 때 `clearItem`으로 연결을 지운다. 품목이 없는 프로젝트에서도 포트 폼이 보인다. 검증: `entities/workflow/model/portPolicy.test.ts`, `e2e/data-ports.spec.ts`(실 API)
- 워크플로 검증 결과 패널: 오류·경고 목록. 오류가 있으면 발행이 막힌다([워크플로 발행 revision](../domain/workflow-revision.md))
- PNG 내보내기는 `.react-flow__viewport`를 찍으므로 편집 요소도 함께 들어간다.
- 단축키: V(포인터), R/O/L/T(사각형·타원·선·글), Esc, Ctrl/Cmd+A·D·G·Shift+G·[·], Alt(스냅 끄기)

## 7. 테스트

- 엔진 단위 테스트 12개 파일(`lib/flowmat-editor/**/*.test.ts`), import 경계 검사 포함
- `pages/workspace/ui/CanvasViewport.retention.test.ts`: 공정 노드·연결이 계속 React Flow로 그려지는지, 편집 층이 덮어쓰지 않는지
- `pages/workspace/model/workspaceEditorDocument.test.ts`: 저장 실패 시 편집 유지 판단, 끌기(이동·크기)·복제·연결선·앞뒤 순서·주석 z-index·실행 취소 이력. 그리기 층(`WorkspaceEditorLayer`)은 상태를 들고 그리기만 하고, 문서 계산은 `model/workspaceEditorDocument.ts`가 한다
- 렌더러 성능 확인: `SvgRenderer.performance.test.ts`
- 브라우저 E2E는 워크플로 검증(`e2e/workflow-validation.spec.ts`)만 있다. 도형 편집 자체의 E2E는 없다.

## 8. 남은 일

| 일 | 상태 |
|---|---|
| 리본 마이그레이션 Step 3(Group/Ungroup 통합) 리뷰 | 2026-08-18부터 대기 |
| 리본 마이그레이션 Step 6(`workspace-topbar` 버튼 영역 제거) | Step 3 리뷰 뒤 |
| 다중 세션 실시간 동기화 실사용 확인(커넥터 바인딩 포함) | 코드 경로만 확인됨 |
| 저장 실패로 남겨 둔 편집의 재시도·보존 | 위 §3 한계 |
| 기존 주석을 편집 문서로 옮기기 | 정하지 않음. 지금은 두 모델이 함께 있다 |
| 편집 충돌 모델 결정(D1) | 사용자 결정 대기 |
| 엔진 지시서의 남은 계획(명령 스택·모델링 서비스·규칙/도구 레지스트리) | [CURRENT_CAPABILITIES](../status/CURRENT_CAPABILITIES.md) "원래 백로그 대비 현황" 끝 문단 |

## 근거 문서

- 엔진 구현 지시서(2026-08, 동결): [reference/editor/](../reference/editor/FlowMat_Editor_Engine_Implementation_Directive.md)
- 2026-08 계획·교대 기록·진행 기록(레거시): [archive/2026-08-editor/](../archive/README.md)
- 캔버스 라이브러리 조사(2026-07, 레거시): [archive/2026-07-editor-research/](../archive/README.md)
