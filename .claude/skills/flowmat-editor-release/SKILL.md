---
name: flowmat-editor-release
description: FlowMat이 쓰는 편집기(flowmat-editor)를 바꿀 때. 정본은 Dev-Forge-Regime/flowmat-editor이고 FlowMat은 npm 패키지 판 하나를 고정해 쓴다.
---

# 편집기 바꾸기

1. 정본은 `Dev-Forge-Regime/flowmat-editor`다. FlowMat은 npmjs.com의 공개 패키지 `@dev-forge-regime/flowmat-editor`를 `flowmat_frontend/package.json`에 정확한 판으로 고정해 쓴다. `flowmat_frontend/src/lib/flowmatEditorPackage.test.ts`가 고정한 판, 사본이 없음, 두 진입점(`.`, `./react`)으로만 쓰는지를 본다.
2. 순서:
   1. 편집기 저장소에서 고치고 그 저장소의 테스트를 통과시킨다.
   2. `package.json`의 판을 올려 merge하고, 편집기 저장소의 Publish 워크플로를 main에서 돌린다(npm 발행·provenance·`vX.Y.Z` 태그). 발행은 사람이 승인한다. npm은 72시간이 지나면 판을 지울 수 없다.
   3. FlowMat에서 `npm install --save-exact @dev-forge-regime/flowmat-editor@X.Y.Z`로 판을 올리고, `flowmatEditorPackage.test.ts`의 `PINNED`를 같은 변경에서 고친다.
   4. FlowMat에서 `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`와 편집기 관련 모의 E2E(`e2e/canvas-*.spec.ts` 등)를 돌린다.
3. FlowMat 안에 편집기 코드를 다시 복사하거나 `node_modules`를 고쳐 문제를 풀지 않는다. 급하면 편집기 저장소에 고친 것을 먼저 넣고 같은 날 릴리스한다.
4. 편집기 밖(`flowmat_frontend/src/pages`, `src/features`)에서 편집기를 감싸는 코드는 FlowMat에서 바로 고친다.
