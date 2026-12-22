# 파일럿 배포 준비 점검표

> **현행 문서** · 확인 2026-12-18(`main` `9854432`, 접근 검사 위치 칸은 `d1cb7a7`). 코드나 배포 구성을 바꾸면 같은 변경에서 고친다. 이 문서는 코드를 읽고 테스트 이름을 확인한 것이다. 쓰기 훑기(§1의 외부인·viewer 쓰기 칸, §1.1)와 접근 검사 위치 칸만 2026-12-18에 테스트를 돌린 결과다. §1 "파일(첨부) 저장소" 칸과 P-7은 2026-12-19에 `d224656`의 첨부 코드를 읽고 테스트를 더한 결과다. §3 "로그인 기록"·"이상 징후 알림" 칸과 P-10은 2026-12-19에 `7a4f7fd`의 인증 코드를 읽고 버리는 컨테이너에서 시험한 결과다.

[배포안](pilot-deployment-options.md)의 **A안(국내 리전 VM 1대)** 기준으로, 공장(조직·프로젝트)별 데이터 격리, 매일 백업, 로그인 보안이 지금 어디까지 있는지 적는다. 칸은 "있는 것 / 없는 것 / 근거(코드·테스트·문서)"다. 없는 것마다 다음 일 하나를 §4에 적었다. 사람이 배포 장소에서 확인할 것은 [배포 절차](pilot-deployment.md) §4·§5와 [로그인 보안](login-security.md) §4가 정한다. 여기서 되풀이하지 않고 가리킨다.

## 1. 공장별 데이터 격리

공장은 조직과 프로젝트다. 프로젝트 자료의 읽기·쓰기는 서비스가 `ProjectAccessService`(`flowmat_backend/modules/project/.../application/ProjectAccessService.java`)의 `requireProjectReadAccess`·`requireProjectWriteAccess`·`requireProjectOwnerAccess`를 불러 막는다. 모듈 안의 서비스 316곳이 이 클래스를 쓴다.

| 항목 | 있는 것 | 없는 것 | 근거 |
|---|---|---|---|
| 프로젝트 멤버가 아니면 읽기 거절 | 모든 GET 조회를 핸들러 매핑에서 찾아 다른 프로젝트의 ID로 불러 보고, 데이터가 오면 실패하는 훑기 테스트. 새 조회가 생겨도 목록에 더할 필요가 없다. 데모에 없는 종류의 행(생산 실행·흐름 실행, LOT, 판매 주문·출하·청구·입금, 구매 주문·청구·지급, 기회, 부적합, 작업 지침, 재고 실사, HTTP 프로필, 장비·근무 일정)은 테스트가 데모 소유자의 프로젝트 하나에 만들고, 날짜·수량 같은 필수 값은 기본값을 넣는다. 혼자 돌 때 조회 216개를 불러(2026-12-19, 전에는 156개) 모두 403이었다. **알려진 구멍은 없다** | 빠진 36개는 이유와 함께 §1.2에 있다. 프로젝트 자료가 아닌 것 27, 프로젝트 ID가 없는 것 5, 아직 채우지 못하는 ID 4다. 빠진 수는 36을 넘으면 실패하고, 부른 조회가 216개 아래로 줄면 실패한다 | `ProjectIsolationSweepIntegrationTest`, `ProjectSweepIds`(쓰기 훑기와 함께 쓰는 ID 채우기) |
| 외부인의 쓰기·민감 읽기 거절 | 핸들러 매핑의 모든 POST·PUT·PATCH·DELETE를 데모 프로젝트의 ID로 채워 그 프로젝트 멤버가 아닌 사람으로 부르고, 403·404가 아니면 실패하는 훑기 테스트. 400·409·422처럼 본문 검사가 먼저 답해도 실패다. 새 쓰기 API도 목록에 더할 필요 없이 불린다. 혼자 돌 때 쓰기 324개 중 135개를 불러(2026-12-18) 외부인은 모두 403·404였다. 손으로 고른 69개 요청(`outsiderIsForbidden`)도 그대로 있다 | 채우지 못하는 189개는 빠진다(§1.1). 빠진 수는 189를 넘으면 실패하고, 부른 요청은 270개 아래로 줄면 실패한다 | `ProjectWriteIsolationSweepIntegrationTest`, `ProjectAccessIntegrationTest.outsiderIsForbidden` |
| 보기 권한(viewer)의 쓰기 거절 | 같은 훑기가 같은 135개 쓰기를 데모 프로젝트의 viewer로도 부른다. 403·404가 아닌 것은 여섯이고 원인을 읽었다: 읽기만 하는 POST와 자기 알림 설정 넷(계획 미리보기, 작업지시 계획 제안·순서 제안, 알림 구독)은 읽기 권한으로 되는 것이 설계이고, 근무 날짜·근무표 복사 둘은 본문 검사 뒤에 쓰기 검사가 막는다. 실제로 viewer가 쓸 수 있는 구멍은 찾지 못했다. 손으로 고른 열 곳(`viewerCannotWrite`)도 그대로 있다 | 위와 같은 189개는 viewer로도 불리지 않는다. 위 여섯은 테스트 안의 목록(`VIEWER_MAY` 넷, `CHECKED_EXCEPTIONS` 둘)에 이유와 함께 있고 개수가 고정돼 늘면 실패한다 | `ProjectWriteIsolationSweepIntegrationTest`, `ProjectAccessIntegrationTest.viewerCannotWrite` |
| 조직 경계 | 다른 조직의 멤버 ID는 소유자도 쓸 수 없고, 조직을 다시 들어와도 취소된 프로젝트 멤버십이 되살아나지 않으며, 소유자 변경·프로젝트 생성의 동시 실행이 소유자를 둘로 만들지 않는다 | — | `OrganizationSecurityRegressionIntegrationTest`, `OrganizationIntegrationTest` |
| 프로젝트 목록 | 호출자가 속한 프로젝트만 보인다 | — | `ProjectAccessIntegrationTest.projectListsOnlyShowProjectsTheCallerBelongsTo` |
| 접근 검사 위치 | 서비스 안에서 호출한다. 컨트롤러에 빠져도 서비스가 막는다. 구조 검사가 컴파일된 코드를 읽어, `domain` 아래 `@Service`·`@Component`의 공개 메서드 중 `projectId` 파라미터나 `projectId`가 있는 HTTP 요청 본문(`api.dto.request`)을 받는 것(2026-12-18에 299개)이 `ProjectAccess`·`ProjectAccessService`의 프로젝트 검사나 `ProjectMemberQuery.canRead`·`canWrite`를 직접·간접으로 부르는지 본다. 호출은 클래스·모듈을 넘어 끝까지 따라가고, 인터페이스 호출은 구현이 모두 검사할 때 친다. 검사하지 않는 89개는 이유와 함께 예외 목록에 있고, 이유를 테스트가 다시 확인한다: 그 메서드를 부르는 곳을 위로 따라가 검사하는 호출자에서만 끝나면(83개) 상위가 검사한 것, 일정 작업(`FlowRunTimeoutWatcher.sweep`)에서도 끝나면 사용자 없는 작업(3개), 부르는 곳이 없으면 미사용(3개)이다. 검사하지 않는 컨트롤러에 닿으면 구멍으로 실패한다. **알려진 구멍은 없다.** 예외 89개와 구멍 0개는 개수가 고정돼 새 메서드가 검사를 빼면 실패한다 | 같은 프로젝트 ID를 검사했는지(데이터 흐름), 모든 분기에서 검사하는지, 데이터를 읽기 전에 검사하는지는 보지 않는다. 리플렉션, 이벤트 발행에서 수신자로 가는 길, Spring이 자기 인터페이스로 부르는 메서드는 따라가지 않는다. `projectId` 없이 다른 ID(작업지시 등)로 프로젝트를 찾는 메서드는 대상이 아니다. 이것들은 읽기·쓰기 훑기가 부를 수 있는 요청만큼 덮는다 | `ProjectAccessStructureTest`, `ProjectAccessService`, `ModuleBoundaryTest` |
| 하위 자원의 격리 | 첨부, 알림, 일정 이력, 장비 일정, 실행 단계, 작업 노동 등 자원별 회귀 테스트가 있다 | 자원마다 따로 쓴 테스트라 목록이 다 찼는지 보장하지 않는다 | `InstructionAttachmentAccessRegressionIntegrationTest`, `NotificationSecurityRegressionIntegrationTest`, `ScheduleVersionHistoryAccessRegressionIntegrationTest`, `EquipmentCalendarVersionAccessRegressionIntegrationTest`, `ProductionRunStepAccessRegressionIntegrationTest`, `RunLaborAccessRegressionIntegrationTest` 외 |
| 파일(첨부) 저장소 | 앱은 `STORAGE_UPLOAD_DIR`(`app.storage.upload-dir`, 파일럿은 `/var/lib/flowmat/uploads`) 아래 `instructions/<작업지시 ID>/<서버가 만든 UUID>.<확장자>`에 둔다. 백업 스크립트의 `ATTACHMENTS_DIR`은 이 폴더를 가리키는 값이다. 원래 파일 이름은 DB의 표시용 값일 뿐 경로에 들어가지 않는다(경로 부분은 떼고, 제어 문자·255자 넘는 이름은 400). 모든 첨부 API는 경로가 아니라 작업지시 ID와 첨부 ID(정규 UUID만)를 받고, 작업지시의 프로젝트 권한을 먼저 본 뒤 첨부 행이 그 작업지시의 것일 때만 쓴다. 저장 키는 응답에 나오지 않는다. 열기·지우기는 저장 폴더 밖으로 가는 `..`·절대 경로·심볼릭 링크를 거절한다. 다른 프로젝트 멤버(owner·editor·viewer)가 남의 첨부 ID로 받기·지우기·바꾸기를 하면 403·404·409이고 파일과 행은 그대로다. 같은 이름을 두 프로젝트가 올려도 파일이 둘이다. **알려진 구멍은 없다**(2026-12-19) | 디스크 폴더는 프로젝트가 아니라 작업지시 단위다(작업지시는 한 프로젝트에만 속하고, 판 복사는 같은 프로젝트 안에서 파일을 같이 쓴다). 첨부 ID는 클라이언트가 정하고 전체에서 하나라, 다른 프로젝트가 이미 쓰인 ID로 올리면 409로 그 ID가 있다는 것만 알 수 있다(내용·덮어쓰기는 없다). 지운 첨부의 파일은 판 이력 때문에 남는다. S3 저장소는 같은 키 규칙을 쓰지만 실제 버킷으로는 돌리지 않았다 | `InstructionAttachmentPathIsolationIntegrationTest`, `AttachmentStorageLinkEscapeTest`, `InstructionAttachmentAccessRegressionIntegrationTest`, `InstructionAttachmentIntegrationTest`, `UploadSecurityRegressionTest`, `LocalStorageServiceTest` |
| 데모 자료가 운영 DB에 없다 | 비데모 환경에서는 V18이 V2 시드를 지우고, 운영 마이그레이션 격리 테스트가 있다. 배포 첫 확인에 `users`가 0, `demo-owner` 로그인 401 | — | `ProdMigrationIsolationTest`, [배포 절차](pilot-deployment.md) §4 |
| 데이터베이스 수준 격리 | — | 행 단위 보안(RLS)이나 공장별 스키마는 없다. 격리는 앱 코드가 지킨다. 앱 계정이 모든 행을 읽을 수 있다 | `flowmat_backend`의 마이그레이션에서 `row level security` 정책을 찾지 못했다(코드 읽기) |

### 1.1 쓰기 훑기가 빠뜨리는 것

`ProjectWriteIsolationSweepIntegrationTest`는 부른 요청과 응답 코드 전체, 빠진 쓰기를 이유별로 묶은 목록을 테스트 출력(`Write isolation sweep called …`, `Left out … writes:`)에 낸다. CI에서는 `backend.yml` 테스트 결과 XML의 표준 출력에 있다. 혼자 돌 때(2026-12-18) 빠진 189개의 이유는 이렇다.

| 이유 | 수 | 무엇 |
|---|---|---|
| 경로의 ID를 채우지 못함 | 148 | 데모 자료에 그 종류의 행이 없다(`productionRunId` 18, `flowRunId` 14, `purchaseOrderId` 10, `nonconformityId` 9, `instructionId` 8 등). 시험 자료를 더하면 줄어든다 |
| 경로·인자·본문에 프로젝트 ID가 없음 | 17 | 본문의 다른 ID(재고·출하 등)로 프로젝트를 찾는 쓰기와 전역 쓰기(`/units`, `/organizations`, `/projects`, 템플릿 등). 앞의 것은 그 ID의 행이 생기면 불린다 |
| 프로젝트 자료가 아님 | 24 | 로그인·가입(`/auth/`), 자기 계정(`/users/me`, `/me/`), 자기 알림(`/notifications`), 자기에게 온 초대(`/project-invites/me`) |

본문은 비우지 않고 가장 작게 채운다: ID 필드는 데모 자료의 ID로, 검증 주석(`@NotNull`·`@NotBlank` 등)이 붙은 필드는 가장 작은 값으로, 주석 없이 서비스가 먼저 보는 값 몇 개는 테스트의 `BODY_HINTS`로 채운다.

### 1.2 읽기 훑기가 빠뜨리는 것

`ProjectIsolationSweepIntegrationTest`는 부른 조회와 응답 코드 전체, 빠진 조회를 이유별로 묶은 목록을 테스트 출력(`Isolation sweep covered …`, `Left out … reads:`)에 낸다. CI에서는 `backend.yml` 테스트 결과 XML의 표준 출력에 있다. 경로·인자의 ID는 쓰기 훑기와 같은 규칙(`ProjectSweepIds`)으로 채운다. 혼자 돌 때(2026-12-19) 빠진 것은 94개에서 36개로 줄었다. 줄어든 58개는 시험 자료와 필수 값 기본값으로 불리게 된 것이다(한 경로에 핸들러가 둘인 것이 있어 부른 수는 60 늘었다). 따로 요금제·API 문서·노드 묶음 등 10개는 원래 프로젝트 자료가 아니어서 이유를 "프로젝트 자료 아님"으로 옮겼고, 빠진 수에는 그대로 들어 있다. 남은 36개의 이유는 이렇다.

| 이유 | 수 | 무엇 |
|---|---|---|
| 프로젝트 자료가 아님 | 27 | 로그인(`/auth/`), 자기 계정·알림·조직·초대(`/users/me`, `/notifications`, `/organizations`, `/project-invites/me`·`/preview`), 모두에게 같은 단위·템플릿·노드 묶음·실행기·요금제(`/units`, `/process-templates`, `/workflow-templates`, `/domain-packs`, `/node-executors`, `/plans`), API 문서(`/swagger-ui.html`, `/v3/api-docs`) |
| 경로·인자에 프로젝트 ID가 없음 | 5 | 관리자 조회 셋(`/admin/projects`, `/admin/users`, `/admin/users/roles`), 자기 프로젝트 목록(`/projects`), `/process-drafts/availability` |
| 경로의 ID를 아직 채우지 못함 | 4 | 첨부 내려받기(`attachmentId`, 파일 올리기가 필요하다), 연동 작업 실행 기록(`jobId`), 실행 상태 스냅숏 하나(`runStateSnapshotId`, 기록된 실행이 필요하다), 사용자의 요금 결제(`/payments/{paymentId}`, 프로젝트가 아닌 사용자의 것) |

시험 자료는 테스트가 데모 소유자의 새 프로젝트("Sweep factory")에 API로 만든다. 데모 프로젝트는 건드리지 않아 다른 테스트와 쓰기 훑기가 보는 행이 바뀌지 않는다. HTTP 프로필만 출처 등록 설정이 필요해 표에 직접 넣는다. 개정판·프로필 판·일정 판처럼 자기 흐름·프로젝트·장비 아래에서 찾는 ID는 그 주인의 ID를 함께 넣어(`prefer`) "없음" 404가 아니라 접근 검사가 답하게 한다. 필수 인자 중 ID가 아닌 것(`from`·`to`·`on`·`quantity`)은 `QUERY_DEFAULTS`가 채운다. 데이터를 준 조회는 테스트의 `KNOWN_HOLES`에 두고 개수를 고정하는데, 지금은 비어 있다.

## 2. 매일 백업

| 항목 | 있는 것 | 없는 것 | 근거 |
|---|---|---|---|
| 매일 덤프 | `pg_dump -Fc`를 뜨고, 빈 `postgres:16`에 복원해 마이그레이션 수·버전을 원본과 맞춰 본 뒤 지문을 남긴다. 14벌만 남기고, 실패하면 이전 백업을 지우지 않고 0이 아닌 값으로 끝난다. 첨부는 같은 시각 이름의 `tar.gz`로 묶는다 | 실패(빈 덤프, 복원·지문 실패 포함)하면 `BACKUP_ALERT_CMD`를 사유 한 줄과 함께 부르고, 없으면 stderr·syslog에 남긴다(2026-12-19). 서버에 알림 명령을 넣고 일부러 실패시켜 본 것은 아직 없다. 사람이 한다 | `scripts/ops/daily-backup.sh`, `scripts/ops/backup-alert.sh`, [백업](backup-restore.md) §7·§8 |
| 스케줄 | 배포 절차에 root cron 두 줄(백업 매일 03:17 UTC, 신선도 확인 09:47 UTC)이 있다. 신선도 확인은 가장 최근 덤프가 26시간 안에 만들어졌고 비지 않았는지 보고, 아니면 같은 알림을 부른다. 백업 줄이 빠지거나 돌지 않으면 이것이 잡는다(2026-12-19) | cron 줄은 사람이 서버에 넣는다. 신선도 줄 자체가 빠진 것은 잡지 못한다 | `scripts/ops/backup-freshness.sh`, [배포 절차](pilot-deployment.md) §5, [백업](backup-restore.md) §8 |
| 복원 확인 | 복원 리허설과 업그레이드 리허설 스크립트가 있고 2026-12-12에 한 번 돌렸다 | 한 달에 한 번이라는 주기는 사람이 지킨다. 서버의 실제 덤프로 복원한 기록은 없다(리허설은 버리는 컨테이너) | `scripts/ops/restore-rehearsal.sh`, `scripts/ops/upgrade-rehearsal.sh`, [리허설](pilot-rehearsal-2026-12-12.md) |
| 기계 밖 복사 | — | **없다.** 디스크가 같이 죽으면 백업도 없다. 저장소 선택이 승인 대기다. 올리기 전 암호화 단계도 없다. 스크립트에 암호화가 없다 | [배포 절차](pilot-deployment.md) §5 "기계 밖 복사(아직 없음)", [배포안](pilot-deployment-options.md) §3·§4 |
| 보존 기간과 개인정보 | 백업 14벌, 14일 뒤 덮어쓴다 | 지운 개인정보가 14일 백업에 남는다는 고지가 처리방침에 아직 없다(법률 검토 대기) | [개인정보](personal-data.md) §5 |
| 파일 권한 | 덤프에 고객 자료가 있으므로 `BACKUP_DIR`은 앱 계정만 읽게 둔다고 적혀 있다 | 스크립트가 권한을 확인하거나 설정하지는 않는다. 사람이 한다 | [백업](backup-restore.md) §7 |
| Redis | 앱과 같이 재시작하고 데이터를 볼륨에 둔다 | 백업 대상이 아니다. 잃으면 갱신 토큰이 모두 끊겨 다시 로그인하게 된다(자료 손실은 아님) | `deploy/pilot/compose.yaml` |

## 3. 로그인 보안

| 항목 | 있는 것 | 없는 것 | 근거 |
|---|---|---|---|
| 비밀번호 | BCrypt(10). 새 비밀번호는 8자 이상 72바이트 이하이고 ID·이메일과 달라야 한다 | 비밀번호 복잡도나 유출 목록 검사는 없다. 로그인 때는 검사하지 않으므로 옛 약한 비밀번호가 남는다 | `PasswordPolicy`, `PasswordPolicyTest`, [로그인 보안](login-security.md) §2 |
| 비밀번호 바꾸기 | 서버 API `POST /auth/password`(다른 기기 세션을 끊고 이 기기만 새 토큰)와 재설정. 화면 `/account/password`(홈 머리의 "비밀번호 바꾸기")가 이 API를 부르고, 받은 새 토큰으로 이 기기의 로그인을 잇고, 다른 기기는 다시 로그인해야 한다고 알린다. 지금 비밀번호 틀림과 429를 따로 알린다(2026-12-18) | 실제 서버로 두 기기를 띄워 화면에서 바꾸는 브라우저 테스트는 없다. 화면은 모의 E2E, 다른 기기가 끊기는 것은 서버 통합 테스트가 본다 | `PasswordChangeRoute`, `e2e/password-change.spec.ts`, `AuthAbuseProtectionIntegrationTest`, `UserServiceImplTest`, [로그인 보안](login-security.md) §2 |
| 속도 제한 | IP 10분 12회, 계정 10분 8회(429). 다른 인증 요청도 IP·대상별로 제한 | 한도 값은 파일럿 기록으로 정하지 않았다 | `AuthController.login`, `LoginRateLimitDefaultsIntegrationTest`, `LoginRateLimitPropertiesTest` |
| 잠금 | 5분 안에 5번 틀리면 5분 잠금. 없는 계정도 같은 횟수·문구라 계정 존재를 알 수 없다 | 잠금을 풀거나 잠긴 것을 보는 관리 화면은 이번에 찾지 못했다. 자동으로 풀리기를 기다린다 | `AuthServiceImpl.login`, `AuthAbuseProtectionIntegrationTest` |
| 세션 | 접근 토큰 1시간, 갱신 토큰 30일. 한 번 쓰면 폐기, 기기 불일치 거절, 재사용 감지(30초 뒤 재사용은 그 사람 전체 세션 폐기), 쿠키 HttpOnly·SameSite=Lax·Secure | 서버의 활성 세션 목록을 사용자가 보거나 하나씩 끄는 화면이 없다(로그아웃·전체 로그아웃만) | `AuthServiceImpl.refresh`, `RefreshTokenCookieService`, `AuthSecurityIntegrationTest` |
| 추가 인증 | 얼굴 로그인은 있지만 기본 꺼짐 | **2단계 인증(OTP 등)이 없다.** 계정 하나가 뚫리면 그 사람의 모든 프로젝트가 열린다. 소셜 로그인은 있다 | `APP_AUTH_FACE_LOGIN_ENABLED`, 코드에서 OTP 구현을 찾지 못했다 |
| 로그인 기록 | `user_login_history` 표(IP, 브라우저, 시각, 결과)와 지우는 정리 작업(보관 1년은 법률 검토 전, 기본 꺼짐)이 있다 | **앱이 이 표에 쓰지 않는다**(2026-12-19, 쓰는 코드가 없고 지우는 코드만 있다). 로그인 실패·잠금·429·403마다 남는 로그 줄도 없다. 사용자가 자기 로그인 기록을 보는 화면도 없다. 무엇을 어디에 남길지는 P-12 | `UserLoginHistory`, `PersonalDataRetentionService`, [로그인 보안](login-security.md) §5.1 |
| 이상 징후 알림 | `scripts/ops/login-anomaly-check.sh`가 한 시간마다 로그인 실패(`/auth/login` 401), 429, 잠금(`users.locked_at`), 403을 세고 기준(30, 20, 3, 50)보다 많으면 `backup_alert`로 알린다. 수는 관리 포트의 요청 지표 차이와 읽기 전용 쿼리에서 나오고, 숫자와 종류만 낸다. 버리는 컨테이너에서 기준 위·아래, 재시작, 앱 내려감을 시험했다(2026-12-19) | 기준은 기록 없이 정한 출발점이다. 첫 주 기록으로 고치는 것과 실제 알림 명령으로 한 번 받는 것은 사람이 서버에서 한다. 사건마다의 시각·출처는 남지 않아 알림 뒤에 되짚을 수 없다(P-12) | `login-anomaly-check.sh`, [로그인 보안](login-security.md) §5, [배포 절차](pilot-deployment.md) §5 |
| 운영 설정 | `prod` 프로필은 약한 비밀값과 localhost 주소로는 뜨지 않는다. `JWT_SECRET` 32바이트 미만이면 앱이 뜨지 않는다 | 값이 실제로 무작위인지, 환경마다 다른지는 사람이 본다 | `ProductionConfigValidatorTest`, `ProductionConfigurationTest`, [로그인 보안](login-security.md) §4 |
| 데모 계정 | `demo-owner`는 `dev`·`test`에서만 생긴다. 운영 DB에서는 로그인 401 | — | `DemoDataInitializer`, [배포 절차](pilot-deployment.md) §4 |

## 4. 다음 일

빈칸마다 일 하나다. 위험은 [AGENTS.md](https://github.com/Dev-Forge-Regime/.rules/blob/main/AiAgent/FlowMat/AGENTS.md)의 등급이다. 번호는 이 문서 안의 이름이다. 로드맵에 올리는 것은 사람이 정한다.

| 일 | 무엇 | 끝난 기준 | 위험 |
|---|---|---|---|
| P-2 | **기계 밖 백업 복사.** 객체 저장소를 정하고(승인 필요), 올리기 전에 암호화하고, 복사 실패를 알리고, 한 번은 그 사본으로 복원한다 | 새 VM에서 사본만으로 복원해 지문이 같다. 복사 실패가 사람에게 알려진다 | 높음(운영 설정·비용) |
| P-3 | **비밀번호 바꾸기 화면.** `POST /auth/password`를 부르는 화면과 모의 E2E 하나. 다른 기기가 끊긴다는 안내 | **됐다(2026-12-18).** `/account/password`에서 바꾼 뒤 이 기기는 새 토큰으로 로그인이 이어지고(`e2e/password-change.spec.ts`, `useChangePasswordMutation.test.ts`), 다른 기기는 서버가 끊는다(`AuthAbuseProtectionIntegrationTest`) | 중간(인증 흐름) |
| P-4 | **쓰기 격리 훑기.** 모든 POST·PUT·PATCH·DELETE를 외부인과 viewer로 불러 403·404가 아닌 것을 잡는 테스트. 본문을 채우지 못하는 것은 목록으로 남기고 개수를 고정한다 | **됐다(2026-12-18).** `ProjectWriteIsolationSweepIntegrationTest`가 135개 쓰기를 두 사람으로 불러 모두 403·404이거나 이유를 적은 예외 여섯이다. 알려진 구멍은 없다. 빠진 189개는 테스트 출력과 §1.1에 모이고 개수가 고정됐다. 빠진 것을 줄이는 일은 P-5처럼 시험 자료를 더하는 일로 남는다 | 중간(테스트 추가). 고친 것이 나오면 높음 |
| P-5 | **훑기가 비운 읽기의 목록.** 지금 채우지 못해 빠지는 조회를 모아 하나씩 시험 자료를 더해 덮는다 | **됐다(2026-12-19).** `ProjectIsolationSweepIntegrationTest`가 빠진 조회를 이유별로 내고, 시험 자료와 필수 값 기본값으로 부른 조회가 156개에서 216개로 늘었다(모두 403). 빠진 것은 94개에서 36개이고 이유가 §1.2에 있다. 빠진 수 36과 부른 수 216이 고정돼, 빠진 것이 늘면 실패하고 줄면 상수를 낮추라고 출력한다. 알려진 구멍은 없다 | 낮음(테스트) |
| P-6 | **접근 검사 누락 정적 검사.** 프로젝트 ID를 받는 서비스 공개 메서드가 `ProjectAccessService`를 부르는지 보는 구조 검사(ArchUnit). 예외는 목록으로 | **됐다(2026-12-18).** `ProjectAccessStructureTest`가 299개 메서드를 보고, 검사하지 않는 89개를 이유(상위가 검사 83, 일정 작업도 부름 3, 미사용 3)와 함께 고정된 목록에 둔다. 이유는 호출자를 따라가 테스트가 다시 확인한다. 알려진 구멍은 없다. 새 서비스가 검사를 빼면 이 테스트가 막는다(검사 하나를 지워 보면 컨트롤러 이름과 함께 실패한다). 데이터 흐름(같은 프로젝트인지)은 보지 않는다(§1) | 중간(테스트 추가). 고친 것이 나오면 높음 |
| P-7 | **첨부 파일 경로 격리 확인.** 저장 경로 구조와 다른 공장이 경로를 짐작해 얻을 수 있는지 읽고 테스트 | **됐다(2026-12-19).** 경로 구조와 확인 결과는 §1 "파일(첨부) 저장소" 칸이다. `InstructionAttachmentPathIsolationIntegrationTest`가 다른 프로젝트 멤버의 받기·지우기·바꾸기, 디스크 이름·대문자 ID로 짐작하기, 원래 이름의 `../`·절대 경로·NUL(이름 안은 400, 떼어지는 경로 부분 안은 이름만 남음)·긴 이름, 두 프로젝트의 같은 이름을 보고, `AttachmentStorageLinkEscapeTest`가 저장 폴더 안의 심볼릭 링크를 본다. 알려진 구멍은 없다. 409로 첨부 ID의 존재가 드러나는 것은 사람이 볼 일로 남긴다 | 높음(데이터 접근) |
| P-8 | **백업 실패 알림과 cron 확인.** 종료 값이 0이 아니면 메일 등으로 알리고, 백업이 어제 것인지 보는 확인 한 줄 | 일부러 실패시키면 알림이 온다. **저장소 쪽은 됐다(2026-12-19).** `daily-backup.sh`가 실패하면, `backup-freshness.sh`가 최근 백업이 26시간보다 오래됐거나 비면 `BACKUP_ALERT_CMD`를 사유와 함께 부른다. 버리는 DB에서 실패 경우마다 알림이 불리고 성공 때 불리지 않는 것을 확인했다([백업](backup-restore.md) §6). **남은 것(사람):** 서버에 알림 명령과 cron 두 줄을 넣고, 일부러 실패시켜 알림이 사람에게 닿는지 본다(§8) | 중간 |
| P-9 | **2단계 인증 필요 여부 결정.** 파일럿 3곳에 필요한지 ADR로 정한다(필요하면 방식도) | **ADR-089 Proposed**(2026-12-19, [ADR-089](../architecture/adr/ADR-089-two-factor-for-pilot.md)). 권고는 파일럿에는 두지 않음. 사람이 정하면 Accepted로 바꾼다. 필요하다고 정하면 구현 일이 따로 선다 | 높음(인증, 결정만이면 낮음) |
| P-10 | **로그인 이상 징후 알림.** 429·403·잠금 횟수를 보고 알릴 기준과 곳을 정한다 | 파일럿 첫 주 기록으로 기준이 있고 알림이 한 번 시험됐다. **셀 길·기본 기준·고치는 절차까지 됐다(2026-12-19).** `login-anomaly-check.sh`가 넷을 세고 기준을 넘으면 `backup_alert`를 부른다. 버리는 컨테이너에서 기준을 넘기면 알림 명령이 한 번 불리고 넘지 않으면 불리지 않는 것을 봤다([로그인 보안](login-security.md) §5.5). 남은 것은 사람이 서버에서 한다: cron 줄 넣기, 실제 알림 한 번 받기, 첫 주 뒤 §5.4로 기준 고치기. 그때 "됐다"로 바꾼다 | 중간 |
| P-12 | **로그인·권한 사건 줄 남기기.** 지금은 수만 셀 수 있고 사건마다의 시각·종류·출처가 없다. 계획: `AuthServiceImpl.login`의 실패·잠금, `AuthController.enforceRateLimit`의 429, `RestAccessDeniedHandler`와 `GlobalExceptionHandler`의 403에서 한 줄(`auth_event kind=login_failed\|locked\|rate_limited\|forbidden`, 요청 ID, 경로 틀, IP는 앞 세 자리(/24)까지)을 남긴다. 이메일·계정 이름·토큰은 넣지 않는다. 쓰지 않는 `user_login_history`는 채울지 지울지 함께 정한다(개인정보 보관 기간과 묶인다) | 사람이 승인한 계획대로 줄이 남고, 그 줄에 이메일·전체 IP가 없다는 테스트가 있다 | 높음(인증 코드) |
| P-11 | **서버의 실제 백업으로 복원한 기록.** 한 달 주기를 지키고 [백업](backup-restore.md) §6에 남긴다 | 서버 덤프 하나가 클라우드 세션에서 복원돼 지문이 같다 | 중간 |

## 5. 사람이 확인할 것

- 배포 장소에서 확인할 항목은 [배포 절차](pilot-deployment.md) §4(처음 띄우기 표)와 §5(매일 백업), [로그인 보안](login-security.md) §4다.
- 법률 검토가 정할 것(보관 기간, 처리방침, 백업 안의 지운 자료)은 [개인정보](personal-data.md) §5다.
- 계정 개설, 결제, 도메인, 메일 발송 서비스는 승인 전이다([배포안](pilot-deployment-options.md) §4).

## 6. 이 점검표가 보지 않은 것

- 테스트를 새로 돌리지 않았다. 통과 여부는 CI와 [릴리스 점검표](../status/RELEASE-CHECKLIST.md)가 말한다.
- 프런트의 권한 표시(버튼 숨김)는 보지 않았다. 서버가 막는 것이 기준이다.
- 부하, 가용성, 장애 대응은 A안의 한계(VM 1대)로 이 표 밖이다.
