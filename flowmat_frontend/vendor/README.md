# vendor

npm에 아직 발행하지 않은 판의 패키지를 tgz로 둡니다. `package.json`은 `file:vendor/…tgz`로 고정하고, `package-lock.json`의
integrity가 파일 내용을 고정합니다. `src/lib/flowmatEditorPackage.test.ts`가 둘이 맞는지 봅니다.

## flowmat-editor-0.2.0-486cdd7.tgz

- 저장소: https://github.com/Dev-Forge-Regime/flowmat-editor (공개)
- 커밋: `486cdd7558783aca1ad3cbb39dcdb63f6243ba43`
- sha256: `12875fdd7209c1dd9190576cc3f739095563f9ec6cd56e0c08308468b010c36c`
- 만든 도구: Node v22.24.0, npm 10.9.9
- 만든 명령(저장소를 clone해 위 커밋을 checkout한 폴더에서). 패키지의 `npm run build`와 같고, 소스맵만 끕니다.

```bash
npm ci
rm -rf dist
npx tsc -p tsconfig.build.json --sourceMap false --declarationMap false
node scripts/add-js-extensions.mjs dist
npm pack   # dev-forge-regime-flowmat-editor-0.2.0.tgz
```

판을 바꾼 뒤(받아 온 사람도)에는 `npm ci`를 합니다. 판 번호가 같아(0.2.0) `npm install`은 설치돼 있는 옛 것을 그대로 둡니다.

**npm에 0.2.0이 나오면** `package.json`을 그 판으로 바꾸고 이 폴더를 지웁니다.
