# 파일럿 배포 절차

> **현행 문서** · 2026-11-28. [배포안 비교](pilot-deployment-options.md)에서 권장한 A(VM 한 대)를 띄우는 순서다. **아직 실제로 띄운 적은 없다.** 이 세션에서 버리는 컨테이너로 리허설만 했다(§7). 클라우드 계정, VM, 도메인, 메일 발송 서비스는 승인한 뒤 사람이 마련한다.

## 1. 구성

[`deploy/pilot/`](../../deploy/pilot)에 있다. 한 기계에서 Docker Compose로 띄운다.

| 서비스 | 이미지 | 바깥에서 닿는가 | 자료 |
|---|---|---|---|
| `caddy` | `caddy:2.10` | 80, 443만 연다. 인증서를 받아 갱신하고, 화면 파일을 내주고, `/api`를 앱에 넘긴다 | 인증서(볼륨 `caddydata`) |
| `app` | `eclipse-temurin:21-jre` + 묶음의 `app.jar` | 닿지 않는다. 8080(API)과 8081(관리용 actuator) 모두 Compose 망 안에만 있다 | 첨부 파일(`./uploads`) |
| `postgres` | `postgres:16` | 닿지 않는다 | 볼륨 `pgdata` |
| `redis` | `redis:7.4`(AOF 켬) | 닿지 않는다 | 볼륨 `redisdata` |

- **앱 실행:** `prod` 프로필로 뜨고, root가 아닌 사용자(1000)로 돈다.
  - 약한 JWT 비밀값, https가 아닌 주소, 빈 메일 설정이면 기동하지 않는다(`ProductionConfigValidator`).
  - 데모 계정과 데모 자료는 들어가지 않는다.
- **설정:** 모두 `deploy/pilot/.env` 하나에 둔다. 권한은 600으로 하고, 저장소에는 넣지 않는다.
  - DB 주소, Redis, 프런트 주소, OAuth 복귀 주소, CORS는 `FLOWMAT_DOMAIN`에서 `compose.yaml`이 만든다.

## 2. 묶음 만들기 (클라우드 세션 또는 CI)

[점검표](../status/RELEASE-CHECKLIST.md)를 통과한 커밋에서 만든다.

```bash
deploy/pilot/package.sh
```

- **결과:** `flowmat_backend/build/pilot/flowmat-pilot-<커밋>.tar.gz`와 그 sha256이 생긴다.
- **들어 있는 것:**
  - `deploy/pilot/`: compose, Caddyfile, env.example, `release/app.jar`, `release/web/`, `release/COMMIT`
  - `scripts/ops/`: 매일 백업, 백업 알림, 지문 SQL, 로그인 이상 징후 확인
- **거절:** 커밋하지 않은 변경이 있으면 만들지 않는다.

서버에서는 빌드하지 않는다. 묶음을 `scp`로 옮기고 sha256을 맞춰 본다.

## 3. VM 준비 (사람, 한 번)

1. **VM:** Ubuntu LTS, 메모리 4 GB(2 GB면 `.env`에 `APP_JAVA_OPTS=-Xms256m -Xmx768m`).
2. **접속:** SSH 키로만 들어가고 비밀번호 로그인은 끈다.
3. **방화벽:** 22(가능하면 관리하는 곳의 IP만), 80, 443만 연다.
4. **보안 업데이트:** OS의 자동 보안 업데이트(`unattended-upgrades`)를 켠다.
5. **Docker:** Docker Engine과 Compose 플러그인을 설치한다.
6. **도메인:** A 레코드가 이 VM을 가리키게 한다. 처음 띄우기 전에 해야 Caddy가 인증서를 받는다.
7. **묶음 풀기:**

```bash
sudo mkdir -p /opt/flowmat && sudo tar -xzf flowmat-pilot-<커밋>.tar.gz -C /opt/flowmat
```

```bash
cd /opt/flowmat/flowmat-pilot/deploy/pilot && cp env.example .env && chmod 600 .env
```

```bash
mkdir -p uploads && sudo chown 1000:1000 uploads
```

8. **설정 채우기:** `.env`를 채운다.
   - 비밀번호와 `JWT_SECRET`은 `openssl rand -base64 36`·`48`로 만든다.
   - 메일은 발송 서비스의 SMTP 값을 넣는다. 서버는 STARTTLS를 요구한다. 로그인 이름이 주소가 아니면(예: `apikey`) `APP_MAIL_FROM`에 보내도 되는 주소를 넣는다. 아니면 가입 코드가 모두 실패한다([리허설](pilot-rehearsal-2026-12-12.md) §3의 1).
   - AI 초안과 개인정보 정리는 꺼진 채로 둔다(기본값).

## 4. 처음 띄우기

```bash
docker compose up -d
```

`docker compose ps`에서 `app`이 `healthy`가 되면(약 1분) 다음을 확인한다.

| 확인 | 기대 |
|---|---|
| `https://<도메인>/` | 로그인 화면 |
| `http://<도메인>/` | `https`로 308 |
| 데모 계정(`demo-owner`) 로그인 | 401 "incorrect" |
| `docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select count(*) from users"'` | 0 |
| `https://<도메인>/api/actuator/health` | 404. actuator는 바깥에 없다 |
| `docker compose ps`의 postgres·redis | 호스트 포트 없음 |
| `docker compose logs app \| grep "Mail check"` | `Mail check: SMTP connection and login OK.` 앱이 뜰 때 메일 서버에 접속·로그인해 본 결과다. `Mail check FAILED: … (AuthenticationFailedException)`처럼 나오면 가입 코드가 가지 않는다. 괄호 안은 실패의 종류뿐이고 호스트·계정·비밀번호는 남지 않는다. `.env`의 `MAIL_*`·`APP_MAIL_FROM`을 고치고 `docker compose up -d app`으로 다시 띄운다 |
| 첫 계정 가입 | 인증 코드 메일이 온다. 메일 설정이 맞는지 이것으로 본다. 가입 화면은 메일이 실패해도 "전송했습니다"라고 한다(계정이 있는지 드러나지 않게). 코드가 오지 않으면 위의 `Mail check` 줄을 본다 |
| 배포 뒤 시험 메일 | 메일 설정을 바꾼 뒤나 코드가 오지 않는다는 말을 들었을 때. 관리자 계정으로 아래 명령을 돌린다 → `"status":"SENT"`이고 그 계정 주소로 "[FlowMat] Test mail"이 온다. `FAILED`면 `failure`가 실패의 종류, `NOT_CONFIGURED`면 보내는 주소가 비었다. 받는 사람은 언제나 부른 사람 자신의 주소이고, 시스템 관리자(`user:manage`)가 아니면 403이다 |
| [로그인 보안](login-security.md) §4 | 그 배포에서 확인한다 |

시험 메일(`jq` 필요. 비밀번호는 화면과 기록에 남지 않게 `read -s`로 받는다):

```bash
read -r -p 'ID: ' U; read -r -s -p 'Password: ' P; echo
T=$(jq -n --arg u "$U" --arg p "$P" '{userIdOrEmail: $u, password: $p}' \
  | curl -s https://<도메인>/api/auth/login -H 'Content-Type: application/json' -d @- | jq -r .data.accessToken)
curl -s -X POST https://<도메인>/api/admin/mail/test -H "Authorization: Bearer $T"; echo; unset P T
```

운영자 계정에 시스템 관리자 역할 주기(가입한 뒤 한 번. `<아이디>`는 자기 로그인 아이디):

```bash
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v uid="$1"' _ '<아이디>' <<'SQL'
insert into user_roles(user_id, role_id, scope_type)
select u.id, r.role_id, 'global' from users u, roles r
 where u.user_id = :'uid' and r.role_name = 'admin'
   and not exists (select 1 from user_roles x where x.user_id = u.id and x.role_id = r.role_id);
SQL
```

## 5. 매일 백업

처음 한 번 `sudo mkdir -p /opt/flowmat/backups`를 한다. 그다음 Docker를 부를 수 있는 root의 `sudo crontab -e`에 알림 명령과 두 줄을 넣는다(백업 매일 03:17 UTC, 신선도 확인 매일 09:47 UTC). 알림 명령은 서버에서 실제로 나가는 것으로 바꾼다([백업](backup-restore.md) §8).

```bash
BACKUP_ALERT_CMD=mail -s 'FlowMat backup failed' ops@example.com
17 3 * * * cd /opt/flowmat/flowmat-pilot && SOURCE_CONTAINER=flowmat-pilot-postgres-1 ENV_FILE=deploy/pilot/.env BACKUP_DIR=/opt/flowmat/backups ATTACHMENTS_DIR=deploy/pilot/uploads scripts/ops/daily-backup.sh >> /opt/flowmat/backups/cron.log 2>&1
47 9 * * * cd /opt/flowmat/flowmat-pilot && BACKUP_DIR=/opt/flowmat/backups scripts/ops/backup-freshness.sh >> /opt/flowmat/backups/cron.log 2>&1
```

- **알림:** 백업이 실패하면(빈 덤프, 복원·지문 실패 포함) 백업 줄이, 가장 최근 백업이 26시간보다 오래됐거나 비면 신선도 줄이 `BACKUP_ALERT_CMD`를 부른다. 넣은 뒤 일부러 한 번 실패시켜 알림이 오는지 본다([백업](backup-restore.md) §8 "사람이 서버에서 할 것").
- **하는 일:** 덤프를 빈 PostgreSQL에 복원해 확인하고, 첨부를 같이 묶고, 14벌을 남긴다([백업](backup-restore.md) §7).
- **기계 밖 복사(아직 없음):** 백업은 기계 밖에도 있어야 한다. 저장소는 승인 뒤에 정하고([배포안](pilot-deployment-options.md) §4), 올리기 전에 암호화한다.
- **복원 리허설:** 한 달에 한 번 그날의 덤프를 클라우드 세션으로 가져와 `restore-rehearsal.sh`로 한다.

### 로그인 이상 징후 (한 시간마다)

같은 root crontab에 한 줄을 더 넣는다(매시 07분). 위의 `BACKUP_ALERT_CMD` 줄이 이 줄에도 적용된다. 알림 제목을 따로 하려면 이 줄 앞에 `BACKUP_ALERT_CMD=…`를 붙인다.

```bash
7 * * * * cd /opt/flowmat/flowmat-pilot && STATE_FILE=/opt/flowmat/login-anomaly.state scripts/ops/login-anomaly-check.sh >> /opt/flowmat/backups/login-anomaly.log 2>&1
```

- **하는 일:** 지난 실행 뒤의 로그인 실패, 429, 잠금, 403을 세고, 기준(30, 20, 3, 50)보다 많으면 알린다. 앱과 DB 컨테이너는 이름(`flowmat-pilot-app-1`, `flowmat-pilot-postgres-1`)으로 찾는다([로그인 보안](login-security.md) §5).
- **첫 주:** 로그(`login-anomaly.log`)에 시간마다 한 줄이 쌓인다. 7일 뒤 [로그인 보안](login-security.md) §5.4로 기준을 고치고, 고친 값을 이 줄의 환경 변수로 넣는다.
- **상태 파일:** `STATE_FILE`은 묶음 밖(`/opt/flowmat`)에 둔다. 새 판을 풀어도 남는다.

## 6. 새 판 올리기

새 마이그레이션이 있는 판은 [§5 절차](backup-restore.md)를 먼저 한다.

1. **리허설:** 그날의 덤프를 클라우드 세션으로 가져와 `DUMP=… scripts/ops/upgrade-rehearsal.sh`를 새 커밋으로 돌린다. 통과해야 올린다.
2. **백업:** 서버에서 올리기 직전에 백업을 한 번 더 뜬다(§5의 명령을 손으로).
3. **올리기:** 새 묶음을 같은 자리에 풀고 앱을 다시 띄운다.
   - `.env`, `uploads/`, Docker 볼륨은 묶음에 없으므로 그대로 남는다.
   - 띄울 때 Flyway가 새 마이그레이션을 적용한다.

```bash
sudo tar -xzf flowmat-pilot-<새 커밋>.tar.gz -C /opt/flowmat && cd /opt/flowmat/flowmat-pilot/deploy/pilot && docker compose up -d
```

4. **되돌리기:** 마이그레이션은 앞으로만 간다. 앞 판으로 돌아가려면 2번의 백업을 복원하고 앞 묶음을 다시 푼다. 그 사이에 들어온 자료는 잃는다.

## 7. 리허설 (2026-11-28)

> 두 번째 리허설(2026-12-12, `cb0b408`)은 [기록](pilot-rehearsal-2026-12-12.md)에 있다: 가입과 비전문가 시험 과제까지 하고, 메일 보내는 주소 문제를 고쳤다.

이 세션의 버리는 컨테이너에서 했다.

- **묶음:** `main`의 `d545c3e`에 이 묶음의 첫 판을 더한 커밋이다.
- **설정:** `FLOWMAT_DOMAIN=localhost`라 Caddy가 자체 인증서를 썼다. 메일 서버는 없는 주소였다.

| 확인 | 결과 |
|---|---|
| 처음 띄우기 | 마이그레이션 142개 적용, 앱 기동 16초, `healthy` |
| `/`, `/projects/abc` | 200, 로그인 화면(`index.html`), `Cache-Control: no-cache` |
| `/assets/*.js` | 200, `immutable` |
| 보안 헤더 | HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` |
| `http://` | 308 → `https://` |
| `/api/projects`(로그인 없이) | 401 |
| `/api/actuator/health` | 404. `/actuator/health`는 로그인 화면이다(actuator는 바깥에 없음) |
| 데모 계정 로그인 | 401, `users` 0행 |
| 협업 웹소켓 `/api/ws/websocket` | 101 |
| 앱 재시작 | `healthy`, `Schema "public" is up to date` |
| 매일 백업 | 복원 확인 통과(`migrations=142\|142`), 첨부 묶음 |
| 브라우저(Playwright) | 로그인 화면, 데모 로그인 거절 문구, 콘솔 오류 0 |

리허설에서 고친 것:

- **헬스체크:** 컨테이너 헬스체크를 전체 health에서 readiness로 바꿨다. 전체 health는 메일 서버까지 세서, 메일이 닿지 않으면 앱이 멀쩡해도 503이었다.
- **데모 계정 안내:** 운영 화면에도 로그인 아래에 데모 계정 안내(`demo-owner / demo1234`)가 보였다. 운영에는 그 계정이 없다. #196에서 운영 빌드에서는 빼도록 고쳤다.
