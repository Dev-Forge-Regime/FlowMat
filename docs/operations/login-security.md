# 로그인 보안 점검

> **현행 문서** · 확인 2026-11-23(`main` V140), §5는 2026-12-19(`main` `7a4f7fd`). 인증 코드나 설정을 바꾸면 같은 변경에서 고친다.

[로드맵](../status/ROADMAP-2026-11-23.md) §8 다음 달 2번(파일럿 배포)의 "로그인 보안 점검"이다. 파일럿 공장에 주소를 열기 전에 로그인, 토큰, 쿠키가 어떻게 지켜지는지 코드로 확인했다. 점검하면서 빈틈 두 곳을 고쳤고, 남겨 둔 넷도 이어서 고쳤다(§2). 남은 것은 §3, 배포할 때 사람이 확인할 것은 §4, 로그인 이상 징후 알림은 §5에 있다.

## 1. 있는 것

| 무엇 | 어떻게 | 어디 |
|---|---|---|
| 비밀번호 저장 | BCrypt(강도 10). 새 비밀번호는 8자~72바이트, ID·이메일 금지(§2). 평문은 로그에 남지 않는다 | `SecurityConfig.passwordEncoder`, `AuthDtoLoggingRegressionTest` |
| 로그인 속도 제한 | IP마다 10분에 12번, 계정마다 10분에 8번. 넘으면 429. 값은 `AUTH_LOGIN_IP_LIMIT`·`AUTH_LOGIN_ACCOUNT_LIMIT`로 바꾼다 | `AuthController.login`, `app.auth.login-rate-limit` |
| 계정 잠금 | 5분 안에 5번 틀리면 5분 동안 잠근다(Redis) | `AuthServiceImpl.login` |
| 다른 인증 요청의 제한 | 이메일 코드, 가입, 이메일 찾기, 비밀번호 재설정, 휴면 해제, 게스트 토큰마다 IP·대상별 제한 | `AuthController` |
| 클라이언트 IP | Tomcat이 신뢰하는 내부 프록시의 `X-Forwarded-For`만 쓴다. 앱이 헤더를 직접 읽지 않으므로, 헤더를 위조해도 새 한도가 생기지 않는다 | `server.forward-headers-strategy: native`, `AuthAbuseProtectionIntegrationTest` |
| 접근 토큰 | HS256, 1시간(`JWT_ACCESS_EXPIRY`). `JWT_SECRET`이 32바이트보다 짧으면 앱이 뜨지 않는다 | `JwtProvider` |
| 갱신 토큰 | 30일(`JWT_REFRESH_EXPIRY`), Redis에 기기와 함께 둔다. 한 번 쓰면 버리고 새로 준다. 기기가 다르면 거절한다. 로그아웃하면 그 토큰을, 전체 로그아웃·비밀번호 재설정·휴면 해제를 하면 그 사람의 모든 토큰을 지운다 | `AuthServiceImpl.refresh`, `AuthRedisStore` |
| 갱신 토큰 쿠키 | `flowmat_rt`: HttpOnly, SameSite=Lax, Path=/api/auth. HTTPS 요청이면 Secure | `RefreshTokenCookieService` |
| CSRF | 쿠키로 인증하는 두 요청(`/auth/refresh`, `/auth/logout`)에 double-submit 토큰을 요구한다. 나머지는 Authorization 헤더로만 인증하므로 CSRF 대상이 아니다 | `SecurityConfig` |
| 세션·CORS | 서버 세션 없음(STATELESS). CORS는 `APP_CORS_ALLOWED_ORIGINS`에 적은 주소만 받는다 | `SecurityConfig` |
| 얼굴 로그인 | 기본으로 꺼져 있다(ADR-030) | `APP_AUTH_FACE_LOGIN_ENABLED` |
| 데모 계정 | `demo-owner`는 `dev`·`test` 프로필에서만 만들어진다. 다른 환경의 DB에서는 V18이 V2의 시드를 지운다 | `DemoDataInitializer`, `V18__remove_demo_data_from_non_demo_environment.sql` |

## 2. 이번에 고친 것

- **비밀번호 규칙이 없었다.** 한 글자짜리 비밀번호로도 가입하거나 바꿀 수 있었다. 이제 새 비밀번호는 다음을 지켜야 하고, 어기면 400으로 거절한다.
  - 8자 이상
  - 72바이트 이하: BCrypt는 72바이트까지만 읽으므로, 더 긴 비밀번호는 사용자도 모르게 잘린다.
  - 자기 ID나 이메일과 같지 않을 것
  - 적용하는 곳은 가입, 소셜 가입, 비밀번호 재설정, 프로필에서 바꾸기다. 로그인할 때는 검사하지 않으므로 지금 쓰는 비밀번호는 그대로 된다.
  - 재설정이 거절되면 세션과 재설정 링크는 그대로 남는다.
  - 코드: `PasswordPolicy`. 테스트: `PasswordPolicyTest`, `AuthAbuseProtectionIntegrationTest`.
- **없는 계정의 로그인은 응답이 빨랐다.** 있는 계정은 BCrypt 비교를 하는데 없는 계정은 바로 401을 돌려줬다. 그래서 응답 시간만 재도 어떤 계정이 있는지 알 수 있었다. 이제 없는 계정도 같은 인코더로 한 번 비교한 뒤 같은 401을 돌려준다(`AuthServiceImplTest`).
- **비밀번호를 바꿔도 다른 기기의 세션이 남았다(2026-11-23, 사용자 결정).** 재설정은 모든 세션을 끊었지만, 프로필에서 바꾸면 다른 기기의 갱신 토큰이 최대 30일 남았다.
  - 새 API `POST /auth/password`(현재 비밀번호, 새 비밀번호)는 그 사람의 갱신 토큰을 모두 지운 뒤, 요청한 기기에만 새 토큰을 준다. 기기는 그 요청의 갱신 토큰 쿠키로 알아본다. 현재 비밀번호가 틀리면 아무것도 바뀌지 않는다. 계정마다 10분에 5번까지 받는다. Redis에서 지우다 실패하면 새 비밀번호도 되돌린다.
  - 프로필(`PATCH /users/me`)에서 바꿔도 모든 갱신 토큰을 지운다. 그 기기도 접근 토큰이 끝나면(최대 1시간) 다시 로그인해야 한다. 계속 로그인해 있으려면 `POST /auth/password`를 쓴다.
  - 화면은 `/account/password`다(홈 머리의 "비밀번호 바꾸기", 2026-12-18). `POST /auth/password`를 부르고, 받은 접근 토큰을 로그인과 같은 방식으로 메모리에 두며, 다른 기기는 다시 로그인해야 한다고 알린다. 코드: `PasswordChangeRoute`, `useChangePasswordMutation`. 테스트: `e2e/password-change.spec.ts`, `passwordChange.test.ts`.
  - 테스트: `AuthAbuseProtectionIntegrationTest`(두 기기에서 로그인한 뒤 바꾸면 둘 다 끊기고 이 기기만 같은 기기 ID로 새 토큰, 틀린 현재 비밀번호는 거절), `UserServiceImplTest`(프로필 경로).
- **DB의 실패 횟수와 잠금 시각이 남지 않았다(2026-11-23).** 로그인 실패는 예외로 끝나 트랜잭션이 롤백됐으므로 `failed_login_count`·`locked_at`이 저장되지 않았다(잠금 자체는 Redis라 동작했다). 이제 로그인은 거절 예외로 끝나도 쓴 것을 남긴다. 성공하면 둘을 비운다(`AuthAbuseProtectionIntegrationTest`).
- **갱신 토큰을 다시 쓰는지 감지하지 않았다(2026-11-23).** 도둑맞은 갱신 토큰이 먼저 쓰이면 정당한 사용자만 끊기고, 훔친 쪽은 계속 갱신할 수 있었다.
  - 이제 쓴 토큰은 원래 만료될 때까지 누가·언제 썼는지 Redis에 남긴다(`auth:rt:used:<jti>`).
  - 쓴 지 30초가 지난 토큰이 다시 오면 다른 사람이 사본을 가진 것으로 보고, 그 사람의 갱신 토큰을 모두 지운다.
  - 30초 안에 다시 온 것은 탭 둘이 같은 쿠키를 동시에 보낸 경우로 보고, 지금처럼 거절만 한다. 쿠키는 브라우저의 탭이 같이 쓰므로, 한 탭이 갱신하면 다른 탭은 새 쿠키를 보낸다. 그래서 정상 사용자가 30초 뒤에 옛 토큰을 보낼 일은 응답을 잃은 경우뿐이다.
  - 테스트: `AuthAbuseProtectionIntegrationTest`. 곧바로 다시 보내면 새 토큰이 살아 있고, 30초 뒤 다시 보내면 모두 끊긴다.
- **잠금 응답을 보면 계정이 있다는 것을 알 수 있었다(2026-11-23).** 없는 이름은 아무리 틀려도 잠기지 않았기 때문이다. 이제 없는 이름도 같은 횟수(5분 안에 5번)에 잠기고, 같은 문구를 같은 차례로 낸다. 정상 사용자가 보는 문구는 그대로다. 테스트: `AuthAbuseProtectionIntegrationTest`(있는 계정과 없는 이름을 여섯 번씩 틀린 답이 같다).

## 3. 남은 것

2026-11-22 점검에서 남긴 넷을 모두 고쳤다(§2). 새로 찾은 것이 생기면 여기에 적는다.

## 4. 배포할 때 사람이 확인할 것

- `JWT_SECRET`은 32바이트 이상 무작위 값이어야 한다. 환경마다 따로 두고, 저장소나 채팅에 남기지 않는다.
- HTTPS는 앞단 프록시에서 끝내고 `X-Forwarded-Proto: https`를 넘긴다. 그래야 갱신 토큰 쿠키에 Secure가 붙는다. Tomcat이 그 프록시를 내부 프록시로 믿는지도 확인한다(기본은 사설 대역).
- `APP_CORS_ALLOWED_ORIGINS`, `FRONTEND_URL`, `APP_OAUTH2_REDIRECT_URI`에는 운영 주소만 넣는다.
- 앱을 `dev`·`test` 프로필로 띄우지 않는다. 띄우면 데모 계정이 생긴다. 떠 있는 DB에 `demo-owner`가 없는지도 본다.
- Redis가 꺼지면 속도 제한과 잠금도 같이 꺼진다. Redis는 앱과 같이 감시한다.
- 로그인 실패·429·잠금·403이 갑자기 늘면 알리게 한다. 셈과 알림은 §5의 `login-anomaly-check.sh`가 하고, 기준은 파일럿 첫 주의 기록을 보고 고친다(§5.4).

## 5. 이상 징후 알림

[파일럿 점검표](pilot-readiness.md) §4의 P-10이다. 로그인 실패, 속도 제한(429), 계정 잠금, 권한 거절(403)이 한 시간에 기준보다 많으면 사람에게 알린다. 인증 코드는 고치지 않고 앱이 이미 남기는 것만 센다.

### 5.1 이미 남는 기록

2026-12-19에 코드를 읽고, 버리는 컨테이너에서 `prod` 프로필 앱을 띄워 확인했다(§5.5).

| 사건 | 남는 곳 | 셀 수 있는 모양인가 | 개인정보 | 쓰는가 |
|---|---|---|---|---|
| 넷 모두 | 앱 로그(`docker logs`) | **아니다.** `GlobalExceptionHandler`는 `BusinessException`(401·403·429)을 로그 없이 답하고, `RestAccessDeniedHandler`·`AuthController.enforceRateLimit`·`AuthServiceImpl.login`도 줄을 남기지 않는다 | — | 아니다 |
| 넷 모두 | Caddy 접근 로그 | **아니다.** `Caddyfile`에 `log`가 없어 요청 줄이 남지 않는다 | (켜면 전체 IP가 남는다) | 아니다 |
| 로그인 결과 | `user_login_history`(IP, 브라우저, 시각, 결과) | **아니다.** 표는 있지만 앱에 이 표에 쓰는 코드가 없다. 지우는 코드(`PersonalDataRetentionService`)만 있다 | IP, 브라우저 | 아니다 |
| 로그인 실패 | 요청 지표 `http_server_requests_seconds_count{uri="/auth/login",status="401"}`(관리 포트 8081의 `/actuator/prometheus`) | 앱이 뜬 뒤의 누계. 사건마다 줄·시각은 없지만, 두 번 읽은 차이가 그 사이의 수다. 앱을 다시 띄우면 0부터 | 없다(경로 틀과 상태 코드뿐) | **쓴다** |
| 로그인 실패 | `users.failed_login_count` | 계정마다 누계, 시각 없음, 로그인에 성공하면 0. 있는 계정만 | 계정에 묶인다 | 아니다 |
| 429 | 요청 지표 `status="429"`(모든 경로: 로그인, 가입, 이메일 코드, 재설정 등) | 위와 같다 | 없다 | **쓴다** |
| 429 | Redis 한도 키 | 10분 뒤 사라진다. 키에 IP·계정 이름이 들어간다 | IP, 계정 이름 | 아니다 |
| 잠금 | `users.locked_at` | 계정마다 마지막 시각 하나. 잠길 때와 잠긴 동안 다시 시도할 때 바뀐다. 있는 계정만(없는 이름의 잠금은 Redis에만 있다) | 계정에 묶인다. 스크립트는 수만 읽는다 | **쓴다**(읽기 전용 트랜잭션으로 수만) |
| 잠금 | 요청 지표 `uri="/auth/login",status="403"` | 잠금 응답의 수. 없는 이름의 잠금, 잠긴 동안의 시도, 로그인할 수 없는 계정(정지 등)의 403이 섞인다 | 없다 | DB를 못 볼 때(`DB_CONTAINER=none`) |
| 권한 거절 | 요청 지표 `status="403"`, `uri`가 `/auth/login`이 아닌 것 | 위와 같다. 보안 필터가 막은 403은 `uri="UNKNOWN"`으로 같이 센다 | 없다 | **쓴다** |

넷 모두 셀 수 있으므로 인증 코드를 고칠 일은 없다. 다만 사건마다 시각·종류가 있는 줄이 없어서, 알림이 온 뒤 "언제, 어느 쪽에서"를 되짚을 수는 없다. 그 줄을 어디에 남길지는 [점검표](pilot-readiness.md) §4의 P-12다.

### 5.2 셈

`scripts/ops/login-anomaly-check.sh`를 cron이 한 시간마다 부른다([배포 절차](pilot-deployment.md) §5).

1. 앱 컨테이너 안에서 `curl http://127.0.0.1:8081/actuator/prometheus`로 요청 지표를 읽는다(바깥에 열린 포트는 쓰지 않는다).
2. 지난번 읽은 값(`STATE_FILE`)과의 차이를 센다. 첫 실행은 값만 남기고 알리지 않는다. 앱이 다시 떴으면(`process_start_time_seconds`가 바뀌면) 다시 뜬 뒤의 수를 센다. 다시 뜨기 전 마지막 실행 뒤의 사건은 잃는다.
3. 잠금은 PostgreSQL 컨테이너에서 `begin read only; select count(*) from users where locked_at >= <지난 실행 시각>`으로 센다.
4. 한 줄을 낸다: `login anomaly check <시각>: ok, last 60m: login_failed=2/30 rate_limited=0/20 locked=0/3 forbidden=2/50`(수/기준). 숫자와 종류만 쓴다. 이메일, 비밀번호, 토큰, IP는 읽지도 내지도 않는다.
5. 하나라도 기준보다 많으면 `backup-alert.sh`의 `backup_alert`를 첫 인자 `login anomaly check`로 부르고 1로 끝난다. 알림 줄은 `flowmat login anomaly check FAILED on <호스트> at <시각>: over the limit: login_failed; last 60m: …`이다. 백업 알림과 같은 `BACKUP_ALERT_CMD`로 나가고, 명령이 없거나 실패하면 syslog(`flowmat-backup` 태그)에 남는다([백업](backup-restore.md) §8).
6. 지표나 잠금 수를 읽지 못하면(앱·DB가 내려감 등) `could not count: …`로 알리고 2로 끝난다. 알리지 않고 조용히 넘어가지 않는다.

### 5.3 처음 쓸 기준

기준은 한 시간(한 번 실행)의 수이고, 이보다 **많으면** 알린다. 파일럿은 3곳, 곳마다 열 명 안팎을 생각했다. 이 값은 기록이 없을 때의 출발점이고 §5.4로 고친다. 실행마다 `FAILED_LOGIN_LIMIT` 등의 환경 변수로 바꾼다.

| 종류 | 기준 | 근거 |
|---|---|---|
| 로그인 실패(`login_failed`) | 30 | 사람의 오타는 한 명이 하루 몇 번이고, 30명이 한 시간에 30번 틀리는 일은 드물다. 한 IP는 10분에 12번(한 시간 72번)까지 시도할 수 있으므로, 30을 넘으면 한 곳에서 오래 두드리거나 여러 곳에서 이름을 바꿔 가며 시도하는 것이다 |
| 429(`rate_limited`) | 20 | 정상 사용자는 10분에 12번 로그인하지 않는다. 한 IP를 한 시간 내내 두드리면 429가 60번쯤 나오므로, 20이면 그런 시도가 20분 넘게 이어졌다는 뜻이다. **주의:** 한 공장이 한 공인 IP 뒤에 있으면 교대 시작 때 정상 로그인으로도 IP 한도(10분 12번)에 닿을 수 있다. 첫 주에 이것이 보이면 기준보다 한도 값(`AUTH_LOGIN_IP_LIMIT`)을 먼저 본다 |
| 잠금(`locked`) | 3 | 한 사람이 비밀번호를 잊어 잠기는 것은 흔하다. 한 시간에 서로 다른 계정 넷 이상이 잠기면 여러 계정을 맞혀 보는 것이다 |
| 권한 거절(`forbidden`) | 50 | 화면은 쓸 수 없는 버튼을 숨기므로 정상 사용에서 403은 가끔이다. 50을 넘으면 남의 프로젝트 ID를 짐작해 부르거나, 권한을 바꾼 뒤 화면이 막힌 것이다(둘 다 사람이 볼 일) |

### 5.4 첫 주 뒤에 기준을 고치는 법

1. 파일럿을 연 날부터 7일 동안 기본 기준으로 돌린다. 시간마다 한 줄이 `/opt/flowmat/backups/login-anomaly.log`에 쌓인다. 이것이 첫 주 기록이다.
2. 7일 뒤 서버에서 종류별 실행 수·최댓값·평균을 본다.

```bash
grep -o '[a-z_]*=[0-9]*/[0-9]*' /opt/flowmat/backups/login-anomaly.log | awk -F'[=/]' '{n[$1]++; s[$1]+=$2; l[$1]=$3; if ($2 > m[$1]) m[$1] = $2} END {for (k in m) printf "%s runs=%d max=%d mean=%.1f limit=%s\n", k, n[k], m[k], s[k] / n[k], l[k]}' | sort
```

3. 알림이 왔던 시간은 사람이 원인을 적는다(오타·교대 시작·공격·화면 문제). 정상이었던 시간만으로 다시 센다.
4. 새 기준은 종류마다 **정상 시간의 최댓값의 두 배**로 하되, 로그인 실패 10, 429 5, 잠금 2, 403 10보다 낮추지 않는다(그보다 낮으면 오타 하나로도 울린다). 정상 시간인데 기본 기준을 넘었다면 그 원인부터 고친다(예: 공용 IP면 IP 한도).
5. 새 값을 cron 줄의 환경 변수(`FAILED_LOGIN_LIMIT=… RATE_LIMITED_LIMIT=… LOCKED_LIMIT=… FORBIDDEN_LIMIT=…`)로 넣고, 이 절 §5.3의 표를 같은 날 고친다(날짜와 근거로 쓴 첫 주 최댓값을 적는다).
6. 그 뒤로는 한 달에 한 번 같은 명령으로 본다. 사람이 늘거나 공장이 늘면 다시 한다.

### 5.5 시험 (2026-12-19)

이 세션의 버리는 컨테이너에서 했다. 개발 DB(5434)나 운영 DB에는 붙지 않았다.

- **구성:** `deploy/pilot/compose.yaml`을 다른 프로젝트 이름(`flowmat-p10`)으로 띄웠다(postgres·redis·app, `prod` 프로필, Caddy 없음, 메일은 없는 주소). 시험 계정 다섯은 버리는 DB에 직접 넣었다. `BACKUP_ALERT_CMD`는 파일에 덧붙이는 명령으로 했다. `backup-alert.sh`는 #315의 판을 썼다.
- **기준 아래:** 실패 로그인 2, 403 2 → `ok, login_failed=2/30 … forbidden=2/50`, 0으로 끝나고 알림 명령이 불리지 않았다.
- **기준 위:** 서로 다른 출처(`X-Forwarded-For`)·이름으로 실패 로그인 35, 한 출처에서 40번(12번 뒤 429 28), 있는 계정 넷을 다섯 번씩 틀려 잠금, 관리자 아닌 계정으로 `/admin/users` 55번 → `over the limit: login_failed rate_limited locked forbidden; last 1m: login_failed=63/30 rate_limited=28/20 locked=4/3 forbidden=55/50`, 1로 끝나고 알림 명령이 한 번 불렸다.
- **바로 다음 실행:** 모두 0, 알림 없음.
- **앱 재시작 뒤:** 다시 뜬 뒤의 실패 3만 셌다.
- **`DB_CONTAINER=none`:** 잠금을 `/auth/login`의 403으로 셌다(1).
- **앱이 내려감:** `could not count: no metrics from …`, 2로 끝나고 알렸다. 기준 값이 숫자가 아니거나 지표가 비어도 2와 알림.
- **실제 서버에서 하지 않은 것:** 메일 등 실제 알림 명령으로 보내기, cron으로 한 시간 간격 돌리기, 공용 IP 뒤의 사용자. §5.6에서 사람이 한다.

### 5.6 사람이 서버에서 할 것

1. [배포 절차](pilot-deployment.md) §5의 cron 줄을 넣는다. `BACKUP_ALERT_CMD`는 백업과 같은 줄을 쓴다.
2. 한 번 직접 돌려 `first reading recorded`를 보고, 다음 정시 뒤 `ok, …` 줄이 로그에 생기는지 본다.
3. 알림을 한 번 시험한다: 로그인 화면에서 일부러 한 번 틀린 뒤, cron 줄을 `FAILED_LOGIN_LIMIT=0`으로 바꿔 손으로 한 번 돌린다. 알림이 사람에게 오는지 본다. 손으로 돌려도 다음 cron 실행은 그때부터 센다.
4. 7일 뒤 §5.4로 기준을 정하고 cron 줄과 §5.3을 고친다. [점검표](pilot-readiness.md)의 P-10은 이때 "됐다"로 바꾼다.
