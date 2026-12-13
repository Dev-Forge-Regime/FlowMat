# 엔지니어링 메모 (옮겨 온 기존 README)

> 루트 README를 검토용 안내로 다시 쓰면서 기존 내용을 그대로 옮긴 문서다. 내용은 영어 원문이며 고치지 않았다. 로컬 실행은 루트 [README](../../README.md)와 [local-development](../local-development.md)가 현행이다. 아래 상대 경로는 이 파일 위치에 맞춰 바꿨다.

# FlowMat

From idea to production. FlowMat models what comes in, how it changes and where it goes, and runs and simulates
it. Today you draw a production process in 2D, the editor checks it as you draw and tries it with quantities and
working time, and production runs against stock, BOMs, LOTs and purchasing. Next (this month, roadmap §8): set a
target, see the materials, shortages, time and bottleneck, and confirm it into work orders and purchase orders. The
drawing is one view of the model; the same engine is meant to map software flows later. The one-year plan is
[docs/status/ROADMAP-2026-11-23.md](../status/ROADMAP-2026-11-23.md).

Project documentation starts at [`docs/README.md`](../README.md): current status and work board,
architecture decisions, domain specs, and the archive of superseded documents.

# Local Infra

Run local Redis and PostgreSQL:

```bash
copy flowmat_backend\.env.example flowmat_backend\.env
docker compose --env-file flowmat_backend/.env -f flowmat_backend/compose.yaml up -d
```

Included health checks:
- Redis
- PostgreSQL

The compose services bind to localhost only. Replace the example values in
`flowmat_backend/.env` before using them outside a disposable local database.

# Authentication security

Login and OAuth responses expose only the access token. The refresh token is
stored in the `HttpOnly` `flowmat_rt` cookie and is never persisted by the
frontend JavaScript. Cookie-backed refresh and logout requests require the
`X-XSRF-TOKEN` header obtained from `/api/auth/csrf`; other state-changing API
requests use the bearer access token and are not cookie-authenticated.

The frontend forgets a cookie-backed session only when `/api/auth/refresh`
answers 401 (the refresh cookie is missing, expired or rejected). A network
failure, a CSRF bootstrap failure, a rate limit (429) or a server error keeps
the session hint, so a later attempt can restore the session instead of
forcing a new login.

# Backend Ops

Run backend commands from `flowmat_backend`:

```bash
cd flowmat_backend
./gradlew test
./gradlew build
```

Each bounded context is its own Gradle module under `flowmat_backend/modules/<context>`; shared global code and the
user context live in `modules/platform`. The root project is the Spring Boot application with the configuration,
migrations and all tests ([ADR-035](../architecture/adr/ADR-035-gradle-modules.md)). A module compiles only
against the modules listed in its own `build.gradle`, so a new cross-context dependency starts there.

Run frontend commands from `flowmat_frontend`:

```bash
cd flowmat_frontend
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

The condition language and the flow kernel also have a Rust implementation, in
[flowmat-compute](https://github.com/Dev-Forge-Regime/flowmat-compute), that gives the same answers, messages and
positions as the backend's Java one. The editor runs it as WebAssembly. `compute/COMPUTE_VERSION` names the version
FlowMat uses; `compute.yml` checks it against the fixtures Java writes in `compute/*/fixtures` and checks that it builds
the editor's module byte for byte. The server still uses Java ([performance baseline §5](../operations/performance-baseline.md)); see its
[README](https://github.com/Dev-Forge-Regime/flowmat-compute/blob/main/condition-expression/README.md).

The canonical applications are `flowmat_backend` and `flowmat_frontend`.
`legacy` is retained for historical compatibility and is not part of the
canonical build; no in-repository build, CI, deployment, or import references
were found. Its external compatibility consumers must be confirmed before it
is removed from the repository. The unused standalone canvas prototype has
been archived outside the repository at
`E:\projects\git\FlowMat-archive\flowmat-canvas-prototype`; the active
`/editor-demo` route is unrelated and remains in the canonical frontend.
The repository-root Gradle files are a historical skeleton and are not used by
the CI workflows; do not use them for backend verification.

Backend CI enforces the current JaCoCo baseline of 45% line coverage and 30%
branch coverage. The thresholds are intentionally conservative and should be
raised as security and domain test coverage grows.

Browser E2E uses Playwright with a mocked API/provider plus a separate
backend-services job path. The backend path starts PostgreSQL and Redis,
verifies readiness, and runs the real backend contract and BOM/LOT flow.
The frontend-only workflow runs the deterministic mocked authentication suite;
the backend-services workflow owns the full browser regression suite.
Real Google/Kakao OAuth smoke tests remain a staging-only manual workflow and
require the `staging` environment secrets.

Staging smoke workflows expect:
- OAuth: `STAGING_BASE_URL` and `STAGING_OAUTH_CALLBACK_URL`
- Migration isolation: `STAGING_BASE_URL`, `STAGING_DB_URL`,
  `STAGING_DB_USERNAME`, and `STAGING_DB_PASSWORD`

`STAGING_DB_URL` must be a PostgreSQL connection URL accepted by `psql`, not a
JDBC URL.

The `prod` Spring profile disables demo seed data through a Flyway session
setting. `ProdMigrationIsolationTest` verifies this against a real
PostgreSQL container; development and test profiles retain explicit demo seed
opt-in behavior.

Actuator endpoints:
- `/api/actuator/health`
- `/api/actuator/health/liveness`
- `/api/actuator/health/readiness`
- `/api/actuator/info`
- `/api/actuator/prometheus`

Required production environment variables:
- `DB_URL`
- `DB_USERNAME`
- `DB_PASSWORD`
- `REDIS_HOST`
- `REDIS_PORT`
- `MAIL_HOST`
- `MAIL_PORT`
- `MAIL_USERNAME`
- `MAIL_PASSWORD`
- `JWT_SECRET`
- `FRONTEND_URL`
- `APP_OAUTH2_REDIRECT_URI`
- `APP_CORS_ALLOWED_ORIGINS`

Request tracing:
- incoming `X-Request-Id` is preserved
- missing `X-Request-Id` is generated by the backend
- log lines include `requestId`, `userId`, `projectId`, `workflowId`, `runId`

Rate-limited endpoints:
- `/api/auth/login`
- `/api/auth/refresh`
- `/api/auth/email/send-code`
- `/api/auth/reset-password/request`
- `/api/auth/reset-password/verify`
- `/api/auth/reset-password/confirm`
- `/api/auth/face/match`
- `/api/auth/face/select`
- `/api/auth/face/login`

# License

No license has been chosen yet. All rights are reserved: you may read the code here, but copying, modifying or
redistributing it needs the owners' permission. Third-party components keep their own licenses; see
[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
