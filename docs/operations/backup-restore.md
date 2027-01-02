# 백업과 복원 리허설

> **현행 문서** · 확인 2026-11-14(`main` V134). 절차나 스크립트를 바꾸면 같은 변경에서 고친다. 복원 리허설은 §1~4, 업그레이드 리허설은 §5, 매일 백업은 §7, 실패 알림과 신선도 확인은 §8이다(§8은 2026-12-19).

[월간 계획](../status/MONTH-PLAN-2026-11-16.md) 3주차 1번이다. 백업이 실제로 되살아나는지를 정해진 절차로 확인한다. 덤프를 만드는 데서 끝나지 않는다. 빈 DB에 복원하고, 앱을 그 위에 띄우고, 두 여정(구매·창고, 생산·품질·LOT)의 재고·원장·금액이 복원 전과 같은지 본다.

## 1. 한 번에 돌리기

저장소 루트에서 실행한다. Docker, 로컬 Compose DB(`flowmat_backend/.env`), JDK 21이 있어야 한다.

```bash
scripts/ops/restore-rehearsal.sh
```

원본 DB는 읽기만 한다. 복원용 컨테이너는 확인할 수 있게 남겨 둔다. `CLEANUP=1`이면 끝에 지운다. 포트와 이름은 스크립트 머리말의 환경 변수로 바꾼다. 기본값은 DB 5444, Redis 6390, 앱 8091이다.

두 여정의 자료가 DB에 있어야 5단계가 뜻을 가진다. 없으면 먼저 실 API 브라우저 테스트를 돌린다.

```bash
cd flowmat_frontend
```

```bash
REAL_API_E2E=1 npx playwright test e2e/purchase-warehouse-live.spec.ts e2e/production-quality-live.spec.ts
```

## 2. 스크립트가 확인하는 것

| 단계 | 하는 일 | 통과 기준 |
|---|---|---|
| 1 | 원본 컨테이너에서 `pg_dump -Fc`. 덤프와 그 sha256을 `flowmat_backend/build/restore-rehearsal/`에 둔다. 원본 지문을 뜬다 | 덤프가 만들어짐 |
| 2 | 새 `postgres:16` 컨테이너를 띄우고, 비어 있는지 확인한 뒤 `pg_restore --exit-on-error --no-owner` | 오류 0 |
| 3 | 복원본의 지문을 떠서 원본과 `diff` | 한 글자도 다르지 않음 |
| 4 | 같은 커밋의 jar(`bootJar`)를 `dev` 프로필로 복원본 위에 띄운다. Redis는 따로 띄운 빈 것을 쓴다 | `Successfully validated N migrations`, `Schema "public" is up to date`. `Migrating schema`가 나오면 실패 |
| 5 | `demo-owner`로 로그인해 두 여정의 프로젝트마다 `GET /api/inventories`의 수량 합을 지문의 DB 합과 비교 | 모든 여정 프로젝트에서 같음 |
| 6 | 앱이 뜨고 읽은 뒤 지문을 다시 떠서 마이그레이션·여정 내용·프로젝트 합계를 원본과 비교 | 같음(로그인 기록 같은 인증 표는 비교하지 않는다) |

지문(`scripts/ops/restore-fingerprint.sql`)은 읽기만 하는 질의다.

- **마이그레이션:** 적용된 수, 마지막 버전, 체크섬 합.
- **표마다 행 수:** `public`의 모든 표.
- **여정 표 15개의 전체 내용 해시:** 재고, 원장, LOT, 계보, 구매 주문·줄·입고·반품, 창고 작업, 작업지시, 할당, 실행, 실행 항목, 검사, 부적합. 행을 글자로 바꿔 정렬한 뒤 md5를 낸다.
- **프로젝트마다 합계:** 재고, 예약, 원장, 이동 수, 구매 금액.

시간대는 UTC로 고정해 두 DB의 글자가 같게 나온다.

## 3. 백업에 들어가지 않는 것

- **첨부 파일.** 작업 지침 첨부와 도면 밑그림 파일은 DB가 아니라 `app.storage`에 있다. 기본값은 `./uploads`이고, S3면 그 버킷이다. DB 덤프와 같은 시점에 따로 복사해야 한다. 이 리허설은 첨부를 확인하지 않는다.
- **Redis.** 캐시와 로그인 제한 계수만 있다. 비워도 앱이 다시 채운다. 복원본을 띄울 때도 빈 Redis를 쓴다.
- **환경 변수와 비밀값.** `.env`나 운영 환경의 설정은 덤프 밖이다. 복원한 DB에는 같은 `JWT_SECRET`이 있어야 기존 토큰이 맞는다. 없으면 다시 로그인하면 된다.

## 4. 실제로 복원할 때

리허설과 같은 순서를 사람이 밟는다. 운영 DB 덮어쓰기는 이 문서의 범위가 아니다. 새 DB에 복원하고 확인한 뒤 연결을 바꾼다.

1. 덤프의 sha256을 확인한다.
2. 빈 DB를 만들고 `pg_restore --exit-on-error --no-owner --role=<앱 사용자>`로 복원한다.
3. 같은 커밋의 앱을 띄워 Flyway가 "up to date"인지 본다. 더 새 앱이라면 마이그레이션이 적용되는 것이 정상이다. 이것은 업그레이드 리허설(3주차 2번)의 일이다.
4. 지문 질의로 원본 시점의 기록과 비교한다. 원본에 지문 기록이 없으면 프로젝트 합계 줄만이라도 확인한다.

## 5. 업그레이드 리허설

새 마이그레이션을 실제 DB에 적용하기 전에, 그 DB의 사본에서 먼저 해 본다([월간 계획](../status/MONTH-PLAN-2026-11-16.md) 3주차 2번).

```bash
DUMP=/path/to/flowmat.dump scripts/ops/upgrade-rehearsal.sh
```

`DUMP`은 올리려는 DB의 `pg_dump -Fc` 파일이다. 떠 있는 컨테이너에서 바로 뜨려면 `SOURCE_CONTAINER=<컨테이너 이름>`을 준다. DB 이름·사용자·비밀번호가 `flowmat_backend/.env`와 다르면 `DB`, `DB_USER`, `DB_PASSWORD`로 준다. 원본 DB는 건드리지 않는다. `.env`를 읽지 않고 돌리려면 `ENV_FILE=none`을 준다. 그러면 DB 설정은 위 세 값에서, 앱의 나머지 설정은 셸 환경에서 가져온다(CI와 같다). 복원 리허설(`restore-rehearsal.sh`)도 같은 설정을 받는다.

| 단계 | 하는 일 | 통과 기준 |
|---|---|---|
| 1 | 덤프를 빈 `postgres:16`에 복원하고 지문을 뜬다 | 복원 오류 0 |
| 2 | 이 커밋의 jar를 사본 위에 띄운다. Flyway가 없는 마이그레이션을 적용한다 | 실패한 마이그레이션 0, 사본의 버전 = 이 커밋의 마지막 버전 |
| 3 | 지문을 다시 떠서 비교한다 | 있던 표가 사라지거나 행이 줄지 않음. 프로젝트별 재고·원장·구매 합계가 같음. 새 표와 늘어난 행은 목록으로 보여 준다. 일부러 지우는 표는 `ALLOW_DROPPED`에 적는다 |
| 4 | `demo-owner`로 프로젝트마다 재고·품목·작업지시·MRP를 읽는다 | 모두 200(데모 계정이 없는 DB면 건너뛴다) |
| 5 | 앱을 다시 띄운다 | `Schema "public" is up to date`, 적용 0. 적용 설정 개정 줄을 보여 준다 |

V170~V201의 잠금, 확인 질의, 앱만 되돌리기는 [적용 안내](apply-V170-V199.md)에 있다. ERP를 옮긴 프로젝트가 있으면 복원한 뒤 [표시](erp-move.md)를 확인한다.

통과하면 같은 jar를 실제 DB에 띄워 적용한다. 그 전에 실제 DB의 백업을 뜬다(위 덤프가 방금 뜬 것이면 그것이 백업이다).

## 6. 기록

| 날짜 | 원본 | 결과 |
|---|---|---|
| 2027-01-02 | 업그레이드와 앱 되돌리기: V190 판 앱으로 만든 버리는 DB, 가짜 자료(목록 표마다 30,000행 안팎, 덤프 9 MB) | 통과. V190 → V199(8개 적용, 실패 0), `dev`와 `prod` 설정으로 한 번씩. 표 178개의 행과 합계가 그대로, 새 표 10개, 다시 띄우면 적용 0. V199 DB에 V190 판 앱을 띄우는 것도 했다. 시간, 잠금, 앞 판에서 되는 것은 [적용 안내](apply-V170-V199.md) §6 |
| 2027-01-01 | 업그레이드와 앱 되돌리기: V169 판 앱으로 만든 버리는 DB, 가짜 자료(목록 표마다 30,000행 안팎, 덤프 26 MB) | 통과. V169 → V190(20개 적용, 실패 0), `dev`와 `prod` 설정으로 한 번씩. 표 167개의 행과 프로젝트 4개의 합계가 그대로, 새 표 11개, 다시 띄우면 적용 0. 백업을 복원해 V169 판 앱을 띄우는 것과 V190 DB에 그 앱을 띄우는 것도 했다. 시간과 앞 판에서 되는 것은 [적용 안내](apply-V170-V199.md) §6 |
| 2026-12-19 | 실패 알림과 신선도 확인(§8): 버리는 `postgres:16`에 이 커밋의 마이그레이션 169개를 적용한 원본, 버리는 임시 디렉터리. 알림 명령은 받은 줄을 파일에 적는 셸 한 줄, `logger`는 가짜로 바꿈. 빈 덤프와 지문 실패는 `docker`를 감싼 가짜 명령으로 만듦 | 17개 통과. 성공 때 알림·syslog 없음(덤프 684 KB, 마이그레이션 169개 일치, 확인 컨테이너 남지 않음). 없는 컨테이너·빈 덤프·지문 SQL 실패·빈 지문·읽을 수 없는 `ENV_FILE`에서 1로 끝나고 사유 한 줄이 표준 입력과 `$1`로 같게 감. 알림 명령이 없으면 stderr와 syslog, 알림 명령이 실패해도 1과 syslog. 실패한 판은 `.dump.part`로 남고 지난 백업은 그대로, `KEEP=2`는 2벌. 신선도: 방금 것 ok, 27시간 된 것·빈 최신 파일·`.dump.part`만 있는 곳·없는 디렉터리는 1(`MAX_AGE_HOURS=30`이면 27시간도 ok). 실제 서버의 메일은 보지 않았다 |
| 2026-11-24 | 업그레이드와 적용: 개발 DB(5434), V140. 사람이 맡겨 그 PC(Windows, Git Bash)에서 §5대로 했다. `ENV_FILE=none`, `SOURCE_CONTAINER=flowmat-session1-db`. DB 설정은 컨테이너 변수에서 읽었고, JWT_SECRET은 일회용이다. `ALLOW_DROPPED`는 없다(V141·V142는 지우는 표가 없다). 리허설과 적용 기동 모두 `APP_PRIVACY_SWEEP_CRON=-`로 개인정보 정리 작업을 껐다 | 백업 827,042바이트, sha256 `83a073e8…`. 사본 리허설: V140 → V142(2개 적용, 실패 0). 표 129개의 행과 프로젝트 37개의 합계가 그대로였다. 새 표는 `resource_capacity`(0행), 지문이 바뀐 줄은 3개, 내용 해시는 바뀌지 않았다. API 읽기 4건 모두 200, 다시 띄우면 적용 0. 같은 jar로 개발 DB에 적용했다: 첫 기동 2개 적용(v142), 두 번째 기동 up to date. ERROR 없음 |
| 2026-11-22 | 업그레이드와 적용: 개발 DB(5434), V132. 사람이 그 PC(Windows, Git Bash)에서 §5대로 했다. `.env`가 없어 `ENV_FILE=none`으로 돌렸고, DB 설정은 실행 중인 컨테이너의 변수에서 읽었다. JWT_SECRET은 일회용으로 만들었다. `ALLOW_DROPPED`에는 V135가 지우는 표 12개를 넣었다(모두 빈 것을 먼저 확인). Git Bash에서는 `/tmp` 인자 변환을 막아야 했다(스크립트가 이제 스스로 막는다) | 백업 864 KB, sha256 `b2b9f7ea…`. 사본 리허설을 통과한 뒤 같은 jar로 적용했다. V132 → V140(8개). 2026-11-14 줄에 적었던 "개발 DB의 사본으로는 아직 하지 않았다"를 이 줄로 끝냈다 |
| 2026-11-22 | 매일 백업(§7): 버리는 DB(V140), `KEEP=2`, 첨부 폴더 있음, 세 번 연달아 | 통과. 매번 복원 확인과 마이그레이션 140개 일치, 지문을 남김(덤프 776 KB, 한 번에 5초 안팎). 세 번째에 가장 오래된 백업 한 벌(덤프·sha256·지문·첨부)이 지워짐. 확인 컨테이너가 남지 않음. 없는 컨테이너를 주면 1로 끝남 |
| 2026-11-14 | 업그레이드: 두 여정 자료가 있는 로컬 Compose DB(V134)의 사본, `ALLOW_DROPPED`에 V135가 지우는 12개 | 통과. V134 → V135(1개 적용, 실패 0). 빈 표 12개가 지워지고 남은 표의 행과 프로젝트 20개의 합계가 그대로. API 읽기 68건 200. 다시 띄우면 적용 0 |
| 2026-11-14 | 업그레이드: 데모 자료만 있는 V132 DB(이 커밋의 jar를 `spring.flyway.target=132`로 띄워 만듦) | 통과. V132 → V134(2개 적용, 실패 0). 표 135개의 행과 프로젝트 합계가 그대로, 새 표 1개(`work_order_optional_item`), 다시 띄우면 적용 0. 개발 DB(5434)의 사본으로는 아직 하지 않았다 |
| 2026-11-14 | 로컬 Compose DB, V134. 프로젝트 17개(구매·창고 여정 1, 생산·품질 여정 5 포함) | 통과. 덤프 sha256 `3aea958a…`. 표 136개·내용 해시 15개·프로젝트 17개 줄이 같음. 앱이 134개 검증, 적용 0. API로 읽은 여정 6개 프로젝트의 재고(26·26·26·26·12·10)가 DB와 같음. 앱 기동 뒤에도 여정 내용이 같음 |

## 7. 매일 백업

파일럿 배포에서는 매일 백업을 뜨고, 그 백업이 실제로 복원되는지 같은 자리에서 확인한다([로드맵](../status/ROADMAP-2026-11-23.md) §8 다음 달 2번).

```bash
SOURCE_CONTAINER=<DB 컨테이너> BACKUP_DIR=/srv/flowmat/backups ATTACHMENTS_DIR=/srv/flowmat/uploads scripts/ops/daily-backup.sh
```

| 단계 | 하는 일 | 실패하면 |
|---|---|---|
| 1 | 원본 컨테이너에서 `pg_dump -Fc`. 한 스냅숏이라 쓰는 중에 떠도 일관된다 | 끝낸다. 원본은 읽기만 한다 |
| 2 | 덤프가 비었으면 끝낸다. 덤프를 이름 없는 포트의 빈 `postgres:16`에 `pg_restore --exit-on-error`로 복원한다. 적용된 마이그레이션 수·버전이 원본과 같은지 보고, 복원본의 지문을 덤프 옆(`.fingerprint`)에 남긴다. 지문 SQL이 오류를 내거나 지문이 비면 실패다. 실제 복원(§4의 4단계)은 이 지문과 비교한다 | 덤프를 `.dump.part`로 남기고 끝낸다. 지난 백업은 지우지 않는다 |
| 3 | `ATTACHMENTS_DIR`이 있으면 첨부를 같은 시각 이름의 `tar.gz`로 묶는다(§3) | 끝낸다 |
| 4 | `flowmat-*.dump`를 최신 `KEEP`개(기본 14)만 남기고, 같은 이름의 sha256·지문·첨부를 함께 지운다. 이 스크립트가 만든 이름만 지운다 | — |

한 줄 기록이 `BACKUP_DIR/backup.log`에 쌓인다(시각, 크기, sha256 앞 12자, 마이그레이션, 복원 확인, 남은 수). 실패하면 0이 아닌 값으로 끝나고, 사유 한 줄로 알림 명령을 부른다(§8). 확인용 컨테이너는 끝에 지운다.

cron 예(매일 02:17 UTC, 일요일 03:41에 앱까지 띄우는 복원 리허설). 알림 명령과 신선도 확인을 더한 줄은 §8이다:

```cron
17 2 * * * cd /srv/flowmat/FlowMat && SOURCE_CONTAINER=flowmat-db BACKUP_DIR=/srv/flowmat/backups ATTACHMENTS_DIR=/srv/flowmat/uploads scripts/ops/daily-backup.sh >> /srv/flowmat/backups/cron.log 2>&1
41 3 * * 0 cd /srv/flowmat/FlowMat && SOURCE_CONTAINER=flowmat-db CLEANUP=1 scripts/ops/restore-rehearsal.sh >> /srv/flowmat/backups/rehearsal.log 2>&1
```

- **같은 기계 밖으로 옮기는 것은 이 스크립트의 일이 아니다.** 디스크가 같이 죽으면 백업도 없다. 배포 장소를 정할 때(로드맵 §9) 다른 기계나 저장소로 복사하는 일을 정한다.
- 덤프에는 고객 자료가 들어 있다. `BACKUP_DIR`은 앱을 돌리는 계정만 읽게 둔다.

## 8. 실패 알림과 신선도 확인

백업이 실패하거나 오래되면 사람에게 알린다([파일럿 점검표](pilot-readiness.md) §4 P-8). 새 외부 서비스는 쓰지 않는다. 알리는 방법은 서버에 이미 있는 명령 하나를 환경 변수로 준다.

| 스크립트 | 실패로 보는 것 | 하는 일 |
|---|---|---|
| `daily-backup.sh` | 0이 아닌 종료 값으로 끝나는 모든 경우. 덤프가 빈 파일, 복원 실패, 마이그레이션 수·버전 불일치, 지문 SQL 오류, 빈 지문, 읽을 수 없는 `ENV_FILE`, 실패한 명령(줄 번호와 명령을 사유로 남긴다) | 사유 한 줄로 알리고 0이 아닌 값으로 끝난다. 기존 동작(파일 이름, `KEEP`, 지문, 실패 때 `.dump.part`를 남기고 지난 백업을 지우지 않음)은 그대로다 |
| `backup-freshness.sh` | 가장 최근 `flowmat-*.dump`(이름순, `.dump.part`는 세지 않는다)가 `MAX_AGE_HOURS`(기본 26)보다 오래됐거나 비었거나 없다. `BACKUP_DIR`이 없다 | 같은 알림 명령을 부르고 1로 끝난다. 괜찮으면 `ok <파일> age=… size=…` 한 줄을 내고 0으로 끝난다. `BACKUP_DIR`을 읽기만 한다 |

신선도 확인은 백업 스크립트가 스스로 알릴 수 없는 경우를 잡는다. cron 줄이 빠졌거나, 기계가 꺼져 있었거나, 스크립트가 끝까지 가기 전에 죽은 경우다.

**알림 설정.** 두 스크립트가 같은 `scripts/ops/backup-alert.sh`를 쓴다.

| 변수 | 기본 | 뜻 |
|---|---|---|
| `BACKUP_ALERT_CMD` | 없음 | 실패 때 `bash -c`로 부르는 명령. 사유 한 줄(`flowmat <스크립트> FAILED on <호스트> at <UTC 시각>: <사유>`)을 표준 입력과 첫 인자(`$1`)로 받는다 |
| `BACKUP_ALERT_TIMEOUT` | 60 | 알림 명령이 멈추면 이 초 뒤에 끊는다(`timeout` 명령이 있을 때) |
| `MAX_AGE_HOURS` | 26 | 신선도 확인의 한도(시간). 매일 백업이면 하루에 두 시간 여유다 |

- 사유 줄은 언제나 표준 오류(cron 줄이 남기는 `cron.log`)에 남는다.
- `BACKUP_ALERT_CMD`가 없거나 그 명령이 실패하면 syslog에도 남긴다(`logger -t flowmat-backup -p user.err`, `journalctl -t flowmat-backup`로 본다). 알림이 실패해도 스크립트는 0이 아닌 값으로 끝난다.
- 값은 배포 설정의 crontab에 둔다. 앱의 `.env`에는 넣지 않는다(앱이 그 파일 전부를 읽는다). 비밀값은 넣지 않는다.

메일로 받는 예. 서버에 이미 있는 `mail`(mailutils 등)이나 `sendmail`을 쓴다. 어느 쪽이 서버에서 실제로 나가는지는 사람이 확인한다.

```cron
BACKUP_ALERT_CMD=mail -s 'FlowMat backup failed' ops@example.com
# 또는: BACKUP_ALERT_CMD={ printf 'Subject: FlowMat backup failed\n\n'; cat; } | sendmail ops@example.com
```

crontab에서는 `%`가 줄바꿈으로 바뀌므로 명령에 `%`를 쓰면 `\%`로 적는다.

**cron 두 줄**(root의 `sudo crontab -e`, 경로는 [배포 절차](pilot-deployment.md) §5와 같다). 백업은 매일 03:17 UTC, 신선도 확인은 매일 09:47 UTC다. 백업이 실패하면 백업 줄이 바로 알리고, 백업 줄이 아예 돌지 않으면 신선도 줄이 그날 알린다.

```cron
BACKUP_ALERT_CMD=mail -s 'FlowMat backup failed' ops@example.com
17 3 * * * cd /opt/flowmat/flowmat-pilot && SOURCE_CONTAINER=flowmat-pilot-postgres-1 ENV_FILE=deploy/pilot/.env BACKUP_DIR=/opt/flowmat/backups ATTACHMENTS_DIR=deploy/pilot/uploads scripts/ops/daily-backup.sh >> /opt/flowmat/backups/cron.log 2>&1
47 9 * * * cd /opt/flowmat/flowmat-pilot && BACKUP_DIR=/opt/flowmat/backups scripts/ops/backup-freshness.sh >> /opt/flowmat/backups/cron.log 2>&1
```

**시험 방법.** 운영 DB에는 하지 않는다. 버리는 디렉터리와 버리는 Postgres 컨테이너에서 한다.

```bash
ALERT='cat >> /tmp/backup-alert.txt'
# 실패: 없는 컨테이너. 1로 끝나고 /tmp/backup-alert.txt에 사유 한 줄이 생긴다
ENV_FILE=none DB=flowmat DB_USER=flowmat SOURCE_CONTAINER=no-such-db BACKUP_DIR=/tmp/bk BACKUP_ALERT_CMD="$ALERT" scripts/ops/daily-backup.sh
# 성공: 버리는 컨테이너. 0으로 끝나고 알림 파일에 줄이 늘지 않는다
ENV_FILE=none DB=flowmat DB_USER=flowmat SOURCE_CONTAINER=<버리는 DB 컨테이너> BACKUP_DIR=/tmp/bk BACKUP_ALERT_CMD="$ALERT" scripts/ops/daily-backup.sh
# 신선도: 방금 것은 ok, 27시간 전으로 돌린 것은 1과 알림
BACKUP_DIR=/tmp/bk BACKUP_ALERT_CMD="$ALERT" scripts/ops/backup-freshness.sh
touch -d '-27 hours' /tmp/bk/flowmat-*.dump && BACKUP_DIR=/tmp/bk BACKUP_ALERT_CMD="$ALERT" scripts/ops/backup-freshness.sh
```

**사람이 서버에서 할 것.** 저장소의 스크립트와 시험은 서버 설정을 대신하지 않는다.

1. 서버에서 메일(또는 쓰기로 한 다른 명령)이 실제로 나가는지 보낸 메일 하나로 확인하고, crontab에 `BACKUP_ALERT_CMD`와 위 두 줄을 넣는다.
2. 일부러 한 번 실패시킨다. 예: `SOURCE_CONTAINER=no-such-db`로 백업 줄을 손으로 한 번 돌리고, `MAX_AGE_HOURS=1`로 신선도 줄을 한 번 돌린다. 두 알림이 사람에게 닿았는지 본다.
3. 다음 날 `cron.log`에 백업 한 줄과 `ok …` 한 줄이 있는지 본다. 결과를 §6 기록에 남긴다.
