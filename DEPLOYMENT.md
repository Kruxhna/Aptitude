# Deployment Runbook

Production stack: `api/Dockerfile.production`, `engine/Dockerfile.production`, `Caddyfile`, `client/eas.json`, MongoDB, and Redis.

## Required Production Environment Variables
- `NODE_ENV=production`
- `DEV_MOCK_AUTH=false`
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (distinct random 32+ byte values)
- `CORS_ORIGINS` (comma-separated HTTPS origins)
- `MONGO_URI`, `REDIS_URL`, `ENGINE_URL`, `APP_DOMAIN`
- Client (`eas.json`): `EXPO_PUBLIC_API_URL=https://<APP_DOMAIN>/api`

## Secret Rotation
1. Generate new `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values.
2. Deploy updated API environment variables; all existing tokens issued with the old secret fail verification and force clean re-authentication.
3. Verify `/health` on both `api` and `engine` and smoke-test `/api/auth/login` → `/api/auth/refresh` → `/api/auth/logout`.

## Rollback
1. Re-deploy the previous immutable container image tag for `api` and `engine` (never run `--reload` or `nodemon` in production).
2. Confirm `api` `/health` returns `200` and MongoDB/Redis connectivity is healthy.
3. For mobile regressions, publish the previous compatible EAS update/build channel (`preview` or `production`).
