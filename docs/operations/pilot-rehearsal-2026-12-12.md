# 파일럿 묶음 리허설과 비전문가 시험 예행 (2026-12-12)

> **기록** · 로드맵 §8 "다음 일" 1번. 사용자가 12월 중 첫 비전문가 시험을 서버 없이 `deploy/pilot` 묶음으로 할 수 있는지 미리 본다. 개인정보는 없다. 계정·메일 주소는 리허설용으로 지어낸 것이고, 비밀값은 버리는 임시 값이며 남기지 않았다.

## 1. 한 것

| 단계 | 문서 | 결과 |
|---|---|---|
| 묶음 만들기 | [배포 절차](pilot-deployment.md) §2 | `main`의 `89d2807` 깨끗한 작업 사본에서 `package.sh` → `flowmat-pilot-cb0b408464bb.tar.gz`(132 MB), sha256 확인 |
| 풀기·설정 | §3의 7·8 | 풀고, `env.example`을 복사해 600으로, `uploads`를 1000:1000으로. `FLOWMAT_DOMAIN=localhost`, 비밀번호·`JWT_SECRET`은 임의 값 |
| 처음 띄우기 | §4 | `docker compose up -d`에서 `app` healthy까지 32초. 마이그레이션 166개, 앱 기동 13초 |
| 첫 계정 가입 | §4 마지막 줄 | 화면에서 가입: 이메일 코드 받기 → 확인 → 계정 만들기 → 자동 로그인 |
| 시험 과제 | [진행표](novice-trial.md) §2 | 가입한 계정으로 새 프로젝트부터 화면(한국어)만으로 끝까지. **정답(원유 178.5715 kg 필요, 28.5715 kg 부족)에 닿음** |
| 매일 백업 | §5 | 복원 확인 통과(`migrations=166\|166`), 첨부 묶음 |

이 컨테이너에서 한 것과 실제와 다른 점:

- **설정 파일 이름:** 이 환경의 도구가 `.env`라는 이름의 파일을 막아, 같은 내용을 `rehearsal.env`로 두고 `docker compose --env-file rehearsal.env -f compose.yaml -f rehearsal.override.yaml`로 띄웠다. 덮어쓰기 파일은 `app`의 `env_file`만 그 이름으로 바꾼다. 실제 배포는 문서대로 `.env`다.
- **메일:** 실제 발송 서비스 대신 메일 받기 도구(Mailpit)를 같은 Compose 망에 띄웠다. 운영 설정은 STARTTLS를 요구하므로 Mailpit에 자체 서명 인증서를 주고, 리허설 설정에서만 그 호스트를 믿게 했다(`SPRING_MAIL_PROPERTIES_MAIL_SMTP_SSL_TRUST=mail`). 아래 §4는 이 방식을 사용자 PC 시험에 쓰는 법이다.
- **과제는 사람이 아니라 브라우저 자동화가 했다.** `e2e/novice-task-real-api.spec.ts`를 띄운 묶음에 대고(`BASE_URL=https://localhost`, 가입한 계정) 돌렸다. 기계로 9초다. 사람의 시간이 아니라, 묶음에서도 화면이 막히지 않고 답이 맞는다는 확인이다. 사람의 시간과 막힘은 실제 시험이 잰다.

## 2. §4 확인

| 확인 | 결과 |
|---|---|
| `https://localhost/` | 200, 로그인 화면, 콘솔 오류 0 |
| `http://localhost/` | 308 → `https://localhost/` |
| 데모 계정 로그인 | 401 "User ID/email or password is incorrect." |
| `users` 행 수(가입 전) | 0 |
| `/api/actuator/health` | 404 |
| `/api/projects`(로그인 없이) | 401 |
| 보안 머리말 | HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, 화면은 `no-cache` |
| 협업 웹소켓 | 101 |
| postgres·redis 호스트 포트 | 없음 |

## 3. 찾은 것

| # | 무엇 | 영향 | 처리 |
|---|---|---|---|
| 1 | 메일의 보내는 주소가 `MAIL_USERNAME`이다. 발송 서비스의 로그인 이름이 주소가 아니면(예: `apikey`, 접근 키 id) 메일 서버가 553으로 거절한다 | **시험을 막는다.** 가입 코드가 한 통도 가지 않는다 | **고침.** `APP_MAIL_FROM`(선택)을 더했다. 비어 있으면 전처럼 `MAIL_USERNAME`. `env.example`에 설명. 리허설에서 `MAIL_USERNAME=apikey` + `APP_MAIL_FROM`으로 코드가 오는 것을 확인. `MailSenderAddressTest` |
| 2 | 메일 보내기가 실패해도 가입 화면은 "이메일 인증 코드를 전송했습니다."라고 한다(보내기가 비동기). 운영자는 앱 로그의 WARN으로만 안다 | 설정이 틀리면 참가자가 오지 않는 코드를 기다린다 | **운영자 쪽을 고침(2026-12-13).** 화면의 응답은 그대로다(계정 열거 방지). 앱이 뜰 때 SMTP 접속·로그인을 해 보고 `Mail check: … OK` 또는 `Mail check FAILED: …(실패 종류)` 한 줄을 남긴다(설정 값 없음). 관리자는 `POST /api/admin/mail/test`로 자기 주소에 시험 메일을 보내 결과(`SENT`·`FAILED`·`NOT_CONFIGURED`)를 바로 본다. [배포 절차](pilot-deployment.md) §4. `MailStartupCheckTest`, `AdminMailIntegrationTest` |
| 3 | 로그인·가입 화면(Login, Sign Up, User ID or email, Send Code, Create account …)과 홈 머리(Dormant, Organizations, Logout, Notifications, Nothing new for you.)가 한국어를 골라도 영어다. 번역 표를 거치지 않는 고정 문구다 | 시험은 로그인한 상태에서 시작하므로(진행표 §1) 과제 길에는 홈 머리만 걸린다 | **고침(2026-12-12).** 번역 표(`ko.ts`)를 거친다. 한국어에서 로그인 탭은 `로그인`, 제출 단추는 `로그인하기`다. `Log in`을 누르던 E2E는 두 언어의 이름으로 찾는다 |
| 4 | 홈 머리 오른쪽의 계정 원(이름 첫 글자)이 1440 px 폭에서 테마·언어 고르기와 겹친다 | 보기에 거슬림 | **고침(2026-12-12).** 고르기가 위에 떠 있는 901 px 이상에서 홈의 위 여백을 늘렸다. 모의 E2E가 1440 px에서 겹치지 않는지 본다 |
| 5 | 품목 화면의 단위 이름(Kilogram, Gram, Litre …)과 품목 종류(material, labor …), CSV 안내가 영어다 | 참가자가 품목 단위를 고를 때 만난다 | **고침(2026-12-12).** 처음 들어 있는 단위 이름과 분류·상태·종류 제안을 한국어 이름으로 보인다. 저장하는 값은 그대로 코드다 |
| 6 | 편집기 아래 보기 막대(ROUTE, MAP, LENS …)가 영어 | 이미 진행표 §6에 있음 | **고침(2026-12-12).** 경로·지도·렌즈 등 |

## 4. 서버 없이 사용자 PC에서 첫 시험을 하려면

된다. 조건과 순서:

1. **PC:** Docker Desktop(또는 Docker Engine과 Compose), 메모리 4 GB 여유, 80·443 포트가 비어 있어야 한다.
2. **묶음:** 클라우드 세션에서 `package.sh`로 만든 묶음을 받아 sha256을 맞춘다(§2).
3. **설정:** `FLOWMAT_DOMAIN=localhost`. 브라우저가 Caddy의 자체 인증서를 처음 한 번 경고하므로 관찰자가 미리 받아들여 둔다(참가자가 보지 않게).
4. **메일:** 실제 발송 서비스가 있으면 그것을 쓴다(로그인 이름이 주소가 아니면 `APP_MAIL_FROM`). 없으면 이 리허설처럼 메일 받기 도구를 덮어쓰기 파일로 함께 띄운다. 덮어쓰기 파일은 묶음에 넣지 않는다(운영에서 잘못 쓰이지 않게). 내용:

   ```yaml
   services:
     app:
       depends_on:
         mail:
           condition: service_started
     mail:
       image: axllent/mailpit:latest
       environment:
         MP_SMTP_AUTH_ACCEPT_ANY: '1'
         MP_SMTP_AUTH_ALLOW_INSECURE: '1'
         MP_SMTP_TLS_CERT: 'sans:mail'
         MP_SMTP_TLS_KEY: 'sans:mail'
       ports:
         - '127.0.0.1:8025:8025'
   ```

   설정 파일에는 `MAIL_HOST=mail`, `MAIL_PORT=1025`, 아무 `MAIL_USERNAME`·`MAIL_PASSWORD`, `APP_MAIL_FROM=trial@localhost.test`, `SPRING_MAIL_PROPERTIES_MAIL_SMTP_SSL_TRUST=mail`을 넣는다. 가입 코드는 `http://127.0.0.1:8025`에서 본다.
5. **시험 계정:** 관찰자가 시험 전에 `trial-1`…`trial-5`를 가입해 두고(진행표 §1), 참가자는 로그인한 상태의 홈에서 시작한다.
6. **끝나면:** `docker compose down -v`로 자료를 지운다. 시험 기록은 진행표의 표에만 남긴다.

## 5. 고친 것

- `MailService`: 보내는 주소 = `app.mail.from`(`APP_MAIL_FROM`), 비면 `spring.mail.username`.
- `deploy/pilot/env.example`: STARTTLS 필요, `APP_MAIL_FROM` 설명.
- `e2e/novice-task-real-api.spec.ts`: 로그인 계정을 `E2E_USER`·`E2E_PASSWORD`로 바꿀 수 있다(기본은 그대로 `demo-owner`). `playwright.config.ts`: `E2E_IGNORE_HTTPS_ERRORS=1`이면 자체 인증서를 받아들인다. 묶음 리허설에서 같은 과제를 돌리기 위해서다.

같은 과제를 묶음에 대고 다시 돌리는 명령:

```bash
cd flowmat_frontend && BASE_URL=https://localhost E2E_IGNORE_HTTPS_ERRORS=1 REAL_API_E2E=1 FLOWMAT_FEATURE_E2E_DISPOSABLE=1 E2E_USER=<가입한 아이디> E2E_PASSWORD=<비밀번호> npx playwright test e2e/novice-task-real-api.spec.ts --trace off
```
