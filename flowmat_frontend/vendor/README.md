# vendor

npm에 아직 발행하지 않은 판의 패키지를 tgz로 둡니다. `package.json`은 `file:vendor/…tgz`로 고정하고, `package-lock.json`의
integrity가 파일 내용을 고정합니다. `src/lib/flowmatEditorPackage.test.ts`가 둘이 맞는지 봅니다.

## flowmat-editor-0.2.0-8352164.tgz

- 저장소: https://github.com/Dev-Forge-Regime/flowmat-editor (공개)
- 커밋: `8352164009d1b020180f16d12a1df3f7f7063860`
- sha256: `ad55ab3d2ae96d0e0142e809a0e2d0c288e2efe01d312467de5b88eca5ea554b`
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
