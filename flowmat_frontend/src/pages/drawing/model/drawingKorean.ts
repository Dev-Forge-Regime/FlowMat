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
}

const layerLabels: Complete<Props['layerLabels']> = {
  layers: '도면층', 'add-layer': '도면층 추가', 'no-layer': '도면층 없음', current: '현재', name: '이름', color: '색',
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
