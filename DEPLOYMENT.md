# Deployment Runbook

Production stack: `api/Dockerfile.production`, `engine/Dockerfile.production`, `Caddyfile`, `client/eas.json`, MongoDB, and Redis.

## Required Production Environment Variables
- `NODE_ENV=production`
- `DEV_MOCK_AUTH=false`
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (distinct random 32+ byte values)
- `CORS_ORIGINS` (comma-separated HTTPS origins)
- `MONGO_URI`, `REDIS_URL`, `ENGINE_URL`, `APP_DOMAIN`
- Client (EAS preview or production environment): `EXPO_PUBLIC_API_URL=https://<APP_DOMAIN>/api`

## Secret Rotation
1. Generate new `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values.
2. Deploy updated API environment variables; all existing tokens issued with the old secret fail verification and force clean re-authentication.
3. Verify `/health` on both `api` and `engine` and smoke-test `/api/auth/login` → `/api/auth/refresh` → `/api/auth/logout`.

## Rollback
1. Re-deploy the previous immutable container image tag for `api` and `engine` (never run `--reload` or `nodemon` in production).
2. Confirm `api` `/health` returns `200` and MongoDB/Redis connectivity is healthy.
3. For mobile regressions, publish the previous compatible EAS update/build channel (`preview` or `production`).


## First personal setup

Follow the [backup and restore guide](api/STUDY_BACKUP.md). Before switching stacks, back up your existing MongoDB database, seed manifest and
`public/spatial`. Stop the old stack without removing volumes. This Compose file
uses **new** volumes `aptitude_personal_mongo` and `aptitude_personal_redis`.
Never run `docker compose down -v` on the original stack.

1. Run `docker compose up -d --build`. MongoDB initiates the single-node
   `rs0` replica set. Both API and engine connect to `aptitude_personal`.
   Local scripts outside Docker need `?replicaSet=rs0&directConnection=true`
   on the localhost MongoDB URL. A standalone database cannot save sprint results.
2. Once the API is running, run `docker compose exec api npm run seed:personal`.
   This operation is repeatable. It refuses a mixed demo database. Avoid the
   legacy seed commands. For the managed stack run the same command with
   `-f docker-compose.production.yml` after `docker compose`, targeting a
   replica set and a dedicated `aptitude_personal` database.
3. Check `http://localhost:3000/ready` for writable replica, Redis and diagrams.
   Readiness is expected to fail before seeding. `/health` is liveness only.
   Open `/spatial/spatial-01-v1-prompt.png` and create a fresh account.
   For a local web client set EXPO_PUBLIC_API_URL to http://localhost:3000/api
   and run `npx expo start --web` in client. Development authentication uses
   real accounts. Only the transaction primary accepts study writes.
4. For Android, set EXPO_PUBLIC_API_URL in the EAS preview environment to your
   actual HTTPS API ending in /api. In client run
   `eas build --platform android --profile preview`. Install the APK and check
   sign-in, image options, resume, offline retry and history on your phone.
