# Deployment Runbook

Production stack: `api/Dockerfile.production`, `engine/Dockerfile.production`, `Caddyfile`, `client/eas.json`, MongoDB, and Redis.

## Required Production Environment Variables
- `NODE_ENV=production`
- `DEV_MOCK_AUTH=false`
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (distinct random 32+ byte values)
- `CORS_ORIGINS` (comma-separated HTTPS origins)
- `MONGO_URI`, `REDIS_URL`, `ENGINE_URL`, `APP_DOMAIN`
- Client (`eas.json` / EAS environment): inject `EXPO_PUBLIC_API_URL=https://<APP_DOMAIN>/api` via EAS env vars or build-time shell env. `client/app.config.js` fails `preview` and `production` builds if the URL is missing, uses a placeholder (`example.com`, `your-domain`, `<APP_DOMAIN>`), is not HTTPS, or does not end with `/api`.

## Secret Rotation
1. Generate new `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values.
2. Deploy updated API environment variables; all existing tokens issued with the old secret fail verification and force clean re-authentication.
3. Verify `/health` on both `api` and `engine` and smoke-test `/api/auth/login` → `/api/auth/refresh` → `/api/auth/logout`.

## Personal Transactional Stack & Backup
1. **Back up the legacy database, manifest, and media before switching:**
   - Run `mongodump --uri="$OLD_MONGO_URI" --archive=backup-aptitude.gz --gzip` and copy `public/spatial/` plus `api/content/` into dated backup storage.
   - Keep the legacy `aptitude_mongodb_data` Docker volume untouched.
2. **Start the isolated personal replica-set stack:**
   - `docker compose config --quiet && docker compose up -d --build`
   - Wait until `mongo` initiates `rs0` and becomes primary, then seed the reviewed starter pack inside the API container:
     `docker compose exec api npm run seed:personal`
   - Confirm `GET /ready` returns `200` (writable replica primary, real Redis, and required starter spatial PNGs) and `GET /health` returns `200`.
   - `DEV_MOCK_AUTH` defaults to `false` on the personal stack — sign in with real credentials.
3. **Verify image URLs and persistence:**
   - Check `/assets/spatial/starter_spatial_01_r1_prompt.png` and `/spatial/starter_spatial_01_r1_prompt.png` return `200` with non-empty bodies.
   - Restart the stack and verify active question counts stay at 40 (`npm run audit --workspace api -- --profile starter`).

## Study Export, Restore to a Different DB & Local Admin Recovery
1. **Versioned learner study export (excludes email, passwordHash, authId, tokens):**
   - `node api/src/scripts/export-study.js "$MONGO_URI" "<userId>" study-export.json api/content/spatial`
2. **Restore backup into a DIFFERENT database and verify parity + diagrams:**
   - Restore the archive into a separate DB name (never overwrite the live DB first):
     `mongorestore --uri="$RESTORE_MONGO_URI" --archive=backup-aptitude.gz --gzip --nsFrom="aptitude_personal.*" --nsTo="aptitude_restore_test.*"`
   - Verify collection counts and every active spatial image on disk:
     `node api/src/scripts/verify-restore.js "$MONGO_URI" "$RESTORE_MONGO_URI" api/content/spatial`
   - Smoke-test sign-in against the restored database and check last score, streak, review schedule, and diagrams; confirm the original database counts are untouched.
3. **Local admin password recovery (public email recovery flow deferred):**
   - Hash a new temporary password with the API's installed `bcryptjs` helper (`node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 10))" "<new-password>"`) and update `passwordHash` on the owner's `User` document directly via `mongosh`, then clear stored refresh token hashes so the owner signs in cleanly with the new password.
4. **Target Android preview install checklist (requires live HTTPS host + device):**
   - Set `EXPO_PUBLIC_API_URL` in EAS `preview` environment, run `eas build --platform android --profile preview`, install the APK on the target phone, sign in, open all five spatial assets, and record device/build/endpoint results before declaring T13 complete.

## Rollback
1. Re-deploy the previous immutable container image tag for `api` and `engine` (never run `--reload` or `nodemon` in production).
2. Confirm `api` `/health` returns `200` and MongoDB/Redis connectivity is healthy.
3. For mobile regressions, publish the previous compatible EAS update/build channel (`preview` or `production`).
