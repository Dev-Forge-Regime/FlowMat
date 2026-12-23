// Korean for the drawing editor's own texts (@dev-forge-regime/flowmat-editor). The types make a text the editor gains
// without a Korean entry here a type error.
import type { ComponentProps } from 'react'
import type { DraftingEditor, DraftingLabels } from '@dev-forge-regime/flowmat-editor/react'

type Props = ComponentProps<typeof DraftingEditor>
type Step = Parameters<NonNullable<Props['prompt']>>[0]
type Complete<T> = Required<NonNullable<T>>

const labels: DraftingLabels = {
  select: '선택', measure: '거리 재기', line: '선', polyline: '폴리라인', arc: '호', circle: '원', polygon: '다각형',
  rectangle: '사각형', text: '문자', move: '이동', copy: '복사', rotate: '회전', scale: '축척', mirror: '대칭',
  offset: '간격 띄우기', trim: '자르기', extend: '늘이기', fillet: '모깎기', chamfer: '모따기', stretch: '신축',
  insert: '블록 삽입', break: '끊기', 'array-polar': '원형 배열', 'dimension-linear': '선형 치수',
  'dimension-aligned': '정렬 치수', 'dimension-radius': '반지름', 'dimension-angle': '각도', erase: '지우기',
  undo: '실행 취소', redo: '다시 실행', ortho: '직교', distance: '거리', radius: '반지름 값', input: '점 또는 거리',
  sides: '변의 수', 'text-size': '문자 크기', 'arc-segment': '호 구간', close: '닫기', finish: '끝내기',
  'zoom-in': '확대', 'zoom-out': '축소', 'zoom-extents': '전체 보기', layers: '도면층', 'to-front': '맨 앞으로',
  'to-back': '맨 뒤로', length: '길이', area: '넓이', join: '결합', array: '배열', rows: '행', columns: '열',
  'row-spacing': '행 간격', 'column-spacing': '열 간격', count: '개수', 'make-array': '배열 만들기',
  'group-select': '선택', 'group-draw': '그리기', 'group-modify': '고치기', 'group-dimension': '치수',
  'group-view': '보기', 'group-file': '파일', 'open-dxf': 'DXF 열기', print: '인쇄', paper: '용지',
  landscape: '가로', 'paper-scale': '축척 1:', 'sheet-title': '제목', 'print-now': '인쇄 또는 PDF 저장',
  'save-svg': 'SVG 저장', 'scale-field': '축척', 'units-field': '단위', 'date-field': '날짜',
  'cut-off': '이 축척으로는 도면이 용지에 다 들어가지 않습니다.', 'not-read': '읽지 못한 항목',
  'open-failed': '파일을 열지 못했습니다', 'line-type': '선 종류', 'line-width': '선 굵기 (mm)', solid: '실선',
  dashed: '파선', dotted: '점선', dashdot: '일점쇄선', 'default-width': '기본',
  approximated: '근사해서 읽은 항목',
  matchprop: '속성 복사', align: '맞추기', 'align-scale-yes': '크기 맞춤', 'align-scale-no': '크기 유지',
  'dimension-continue': '이어 치수', 'dimension-baseline': '기준 치수',
  'no-base-dimension': '먼저 선형, 정렬, 각도 치수를 만들거나 고르세요',
  'grip-vertex': '점', 'grip-edge': '변의 가운데', 'grip-corner': '모서리', 'grip-side': '변', 'grip-quadrant': '사분점',
  'grip-offset': '치수선', 'grip-move': '이동', 'remove-vertex': '점 지우기', 'add-vertex': '점 더하기',
  'to-arc': '호로 바꾸기', 'to-straight': '직선으로 바꾸기', 'too-many-grips': '손잡이가 너무 많습니다. 확대하거나 적게 고르세요',
  'input-placeholder': 'x,y  @dx,dy  @길이<각도', 'unknown-command': '알 수 없는 명령: {command}',
  'select-first': '대상을 고른 뒤 Enter', 'dimension-text': '치수 문자 크기', 'dimension-paper-text': '종이 위 치수 문자 (mm)',
  hatch: '해치', 'hatch-pattern': '무늬', 'hatch-lines': '선', 'hatch-cross': '격자', 'hatch-angle': '각도',
  'hatch-spacing': '간격', 'hatch-color': '해치 색', 'hatch-own-color': '선 색', 'apply-hatch': '해치 넣기',
  'remove-hatch': '해치 빼기', 'hatch-area': '영역 해치', 'boundary-open': '그 점을 둘러 닫힌 곳이 없습니다. 가까운 열린 끝을 표시했습니다',
  'boundary-none': '그 점을 둘러 닫힌 곳이 없습니다', 'boundary-islands': '윤곽 안에 있는 것 위에도 해치를 넣었습니다',
  'dxf-file-too-large': '파일이 너무 큽니다.',
  'dxf-too-large': 'DXF 파일이 너무 큽니다. {limit}자를 넘습니다.',
  'dxf-too-many-entities': 'DXF 도면의 도형이 {limit}개를 넘습니다.',
  'dxf-binary': '이진 DXF는 읽지 못합니다. ASCII DXF로 저장해 주세요.',
  'dxf-not-dxf': 'DXF 파일이 아니거나 깨졌습니다. {line}번째 줄을 확인하세요.',
  'dxf-cut-short': 'DXF 파일이 중간에 끊겼습니다.',
  'dxf-no-sections': 'DXF 파일에 구역(SECTION)이 없습니다.',
  'dxf-unnamed-section': 'DXF 구역에 이름이 없습니다.',
  'dxf-bad-number': 'DXF 파일에 숫자로 읽을 수 없는 값이 있습니다: {value}',
  'dxf-broken-hatch': 'DXF 해치 경계가 깨졌습니다.',
}

const prompts: Record<Step, string> = {
  'next-point': '다음 점 (a: 호, c: 닫기, Enter: 끝)', 'arc-end': '호의 끝점 (l: 선, c: 닫기, Enter: 끝)',
  through: '호가 지나는 점', end: '끝점', center: '중심', radius: '반지름: 누르거나 입력',
  'opposite-corner': '반대쪽 구석', 'text-position': '문자를 시작할 곳', text: '문자를 입력하고 Enter',
  select: '대상을 누르세요', 'window-first': '옮길 점을 감싸는 상자의 첫 구석', 'window-opposite': '반대쪽 구석',
  'break-second': '두 번째 끊기 점 (@: 첫 점에서)', 'array-center': '배열의 중심', 'insert-at': '블록을 놓을 곳',
  'base-point': '기준점', destination: '옮길 곳', angle: '각도: 누르거나 도 단위로 입력', 'reference-point': '참조점',
  factor: '새 길이: 누르거나 배율 입력', 'mirror-first': '대칭선의 첫 점', 'mirror-second': '대칭선의 둘째 점',
  object: '대상을 누르세요', side: '어느 쪽인지 누르세요', 'second-object': '두 번째 선을 누르세요',
  'first-point': '첫 점', 'second-point': '둘째 점', position: '치수를 놓을 곳', circle: '원이나 호를 누르세요',
  'first-line': '첫 선', 'second-line': '둘째 선', start: '시작점', next: '다음 점 (Esc: 끝)',
  'source-object': '속성을 가져올 대상을 누르세요', 'match-object': '속성을 받을 대상을 누르세요 (Enter: 끝)',
  'source-point': '고른 것의 첫 점', 'target-point': '옮길 곳', 'second-source': '고른 것의 둘째 점 (Enter: 이동만)',
  'second-target': '둘째 점이 갈 곳', 'align-scale': '크기를 맞출까요? [y/N]',
  'pick-inside': '해치할 영역 안을 누르세요 (Enter: 끝)', 'next-measure': '다음에 잴 점 (Enter: 끝)',
  grip: '끌거나 눌러서 놓거나 점을 입력하세요 (Esc: 그대로 둠)',
}

const layerLabels: Complete<Props['layerLabels']> = {
  layers: '도면층', 'add-layer': '도면층 추가', 'new-layer': '도면층 {number}', 'no-layer': '도면층 없음', current: '현재', name: '이름', color: '색',
  'line-type': '선 종류', 'line-weight': '선 굵기 (mm)', visible: '보이기', locked: '잠금', remove: '삭제',
  solid: '실선', dashed: '파선', dotted: '점선', dashdot: '일점쇄선', 'default-weight': '기본',
}

const blockLabels: Complete<Props['blockLabels']> = {
  blocks: '블록', place: '놓을 블록', scale: '배율', rotation: '회전', 'block-name': '블록 이름',
  'make-block': '블록 만들기', explode: '분해', attribute: '속성', value: '값', 'add-attribute': '속성 추가',
  remove: '삭제',
}

const symbolNames: Complete<Props['symbolNames']> = {
  tank: '탱크', pump: '펌프', valve: '밸브', motor: '모터', conveyor: '컨베이어', workbench: '작업대', rack: '선반',
  column: '기둥', door: '문',
}

export const drawingKorean = {
  labels,
  layerLabels,
  blockLabels,
  symbolNames,
  prompt: (step: Step) => prompts[step],
}
