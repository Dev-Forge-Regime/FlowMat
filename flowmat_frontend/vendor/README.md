# vendor

npm에 아직 발행하지 않은 판의 패키지를 tgz로 둡니다. `package.json`은 `file:vendor/…tgz`로 고정하고, `package-lock.json`의
integrity가 파일 내용을 고정합니다. `src/lib/flowmatEditorPackage.test.ts`가 둘이 맞는지 봅니다.

## flowmat-editor-0.2.0-7868e81.tgz

- 저장소: https://github.com/Dev-Forge-Regime/flowmat-editor (공개)
- 커밋: `7868e8195aab743f4c218d3273794b9797577aa4`
- sha256: `8f750bea827983eb47bcbf8c9fe1b4644995381b59e3feca7fef7eec5314abaa`
- 만든 도구: Node v22.24.0, npm 10.9.9
- 만든 명령(저장소를 clone해 위 커밋을 checkout한 폴더에서). 패키지의 `npm run build`와 같고, 소스맵만 끕니다.

```bash
npm ci
rm -rf dist
npx tsc -p tsconfig.build.json --sourceMap false --declarationMap false
node scripts/add-js-extensions.mjs dist
npm pack   # dev-forge-regime-flowmat-editor-0.2.0.tgz
```

**npm에 0.2.0이 나오면** `package.json`을 그 판으로 바꾸고 이 폴더를 지웁니다.
