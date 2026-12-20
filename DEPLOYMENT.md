# Production deployment and recovery

## Required services and environment

Use a MongoDB Atlas database and a managed Redis service (such as Upstash), or provide equivalent reachable production services. On a VPS, set `APP_DOMAIN` to a DNS name pointing to the host, `MONGO_URI`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `CORS_ORIGINS` (comma-separated exact HTTPS origins). Keep the two JWT secrets independent and at least 32 random bytes. `DEV_MOCK_AUTH` must remain `false`.

Set `EXPO_PUBLIC_API_URL=https://<APP_DOMAIN>/api` for the EAS build. Change the example host in `client/eas.json` before requesting a build. Caddy obtains and renews the HTTPS certificate when DNS and ports 80/443 are configured.

Start with `docker compose -f docker-compose.production.yml up --build -d`; verify `https://<APP_DOMAIN>/health` and `https://<APP_DOMAIN>/api/health` before building the app. EAS preview builds an installable Android APK with `eas build -p android --profile preview`.

## Rollback and secret rotation

Rollback by deploying the previous application image/tag with the same database and Redis services, then verify `/health` and sign-in. Avoid rolling MongoDB data back unless a tested backup restore is required. To rotate JWT secrets, deploy code/config that accepts the new pair, invalidate all existing refresh token records, then deploy with the new pair; users sign in again and receive fresh tokens. If the deployment cannot support an overlap window, schedule the rotation because it signs out all active sessions. Never put secrets in the repository or mobile bundle.

## Phone verification

After DNS and secrets are supplied, install the EAS preview APK on a device and verify registration, login, token refresh, logout, notification permission/token registration, sprint submission, and a Socket.IO battle connection over HTTPS. This requires the deployed services and a physical test device.
