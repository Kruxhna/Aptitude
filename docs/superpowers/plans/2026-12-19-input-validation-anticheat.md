# Input Validation and Server-Side Anti-Cheat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add centralized Zod validation to every mutating API route, enforce server wall-clock timing for sprint submissions, verify path progress server-side, and expose/update complete user profile state.

**Architecture:** Add reusable validation middleware and route-specific schemas in `api/src/validation/schemas.js`. Keep sprint scoring in `routes/sprint.js`, but move path persistence and unlock validation into `pathProgressService.js`; normalize timing before scoring, XP, achievement evaluation, and `QuizSession` persistence. Extend the existing client API types with the new profile response and update helper.

**Tech Stack:** Express, Zod, Mongoose, MockRedis, Jest, Expo SDK 57 / React Native TypeScript.

**Spec:** User-provided “Add Input Validation (Zod) & Server-Side Anti-Cheat” plan in the session.

## Global Constraints

- Preserve all prior economy, league, path topology, scoring, question-bank, audio, and scheduled-job behavior.
- `zod` is already installed in `api/package.json`; do not add a duplicate dependency.
- Use canonical fields already present in this codebase: numeric `dailyGoal` values `10|20|30`, `soundVolume` `0–100`, `streak.*`, `activeBoosts`, and `socialOptOut` subfields.
- Direct `/api/path/complete` requests return `403` and cannot mutate progress.
- Client path flow continues to refresh `/api/path/tree` after verified sprint submission.
- Do not commit or discard pre-existing work without explicit user instruction.

## Review Focus

- A submitted response must belong to the Redis session and must not duplicate a question; test foreign and duplicate IDs in the anti-cheat integration task.
- A real session with client timings far below server elapsed time must lose speed rewards and cannot earn `SPEED_DEMON`; test both sub-500ms and wall-clock discrepancy cases.
- A valid sprint submitted immediately in existing mocked tests must remain usable; test learn mode and normal fixture timing after normalization.
- A profile patch must reject unknown fields and an empty object; test mass assignment and persistence.
- A path node must be unlocked and completed only from server-graded accuracy; test direct completion rejection and verified node unlock.

### Task 1: Validation Middleware and Schemas

**Files:**
- Create: `api/src/middleware/validate.js`
- Create: `api/src/validation/schemas.js`
- Test: `api/tests/validation-anticheat.test.js`

**Interfaces:** Export `validate`, `validateBody`, `validateQuery`, `validateParams`, `formatZodErrors`, `objectIdSchema`, and `ianaTimezoneSchema`; export route schemas for sprint, shop, onboarding, preferences, profile, friends, mascot, and notifications.

- [ ] Write middleware and schema tests for structured `400` responses, trimmed values, strict profile fields, valid IANA zones, and route payload boundaries.
- [ ] Run the new validation tests and confirm failures come from missing middleware/schemas.
- [ ] Implement the middleware factory and route schemas with exact existing field contracts.
- [ ] Run validation tests and confirm they pass.

### Task 2: Wire Validation Across Mutating Routes

**Files:**
- Modify: `api/src/routes/sprint.js`
- Modify: `api/src/routes/shop.js`
- Modify: `api/src/routes/onboarding.js`
- Modify: `api/src/routes/users.js`
- Modify: `api/src/routes/friends.js`
- Modify: `api/src/routes/mascot.js`
- Modify: `api/src/routes/notifications.js`
- Test: `api/tests/validation-anticheat.test.js`

- [ ] Add failing endpoint tests for malformed bodies on each route group.
- [ ] Run those tests and confirm handlers currently accept or return legacy ad hoc errors.
- [ ] Attach `validateBody(...)` before each mutating handler, preserving existing idempotency/rate-limit middleware order and response behavior for valid payloads.
- [ ] Run focused validation tests and the existing route suites.

### Task 3: Server Timing Sanitization and Session Integrity

**Files:**
- Modify: `api/src/routes/sprint.js`
- Modify: `api/src/services/achievementEngine.js` only if the sanitized evaluation contract needs an explicit timing gate.
- Test: `api/tests/validation-anticheat.test.js`

**Interfaces:** Export `MIN_QUESTION_TIME_MS = 500`, `MAX_QUESTION_TIME_MS = 300000`, and `CLOCK_SKEW_GRACE_MS = 2000` from `sprint.js` for tests. Build sanitized response timing before scoring-derived metrics, with `timingFlagged` suppressing speed XP and achievement evaluation.

- [ ] Add failing integration tests for sub-500ms spoofing, 60-second wall-clock discrepancy, legitimate 12-second sprint timing, foreign question IDs, and duplicate question IDs.
- [ ] Run the anti-cheat tests and confirm the exploit cases fail before the fix.
- [ ] Validate session ownership and question membership before deleting the Redis session; reject duplicates; compute server elapsed time; clamp per-question timing; reconcile total timing; suppress speed rewards/achievement evaluation when flagged; persist sanitized values in `QuizSession`.
- [ ] Run focused anti-cheat tests and existing sprint-dependent suites.

### Task 4: Verified Path Progression

**Files:**
- Create: `api/src/services/pathProgressService.js`
- Modify: `api/src/routes/path.js`
- Modify: `api/src/routes/sprint.js`
- Test: `api/tests/path.test.js`

**Interfaces:** Export `recordVerifiedNodeCompletion({ userId, nodeId, accuracy, xpEarned, sessionId })`, returning the persisted progress update and computed path tree data. Use `PATH_TOPOLOGY` to reject unknown/locked nodes and derive `PERFECT` vs `COMPLETED` from server accuracy.

- [ ] Add failing tests for `403 /api/path/complete`, unchanged progress, and a verified node sprint that records node progress and unlocks the next node.
- [ ] Run the path tests and confirm direct completion still mutates or verified sprint does not persist the expected update.
- [ ] Extract shared progression logic, replace the public completion handler with the explicit `403`, and call the service from sprint submission using the Redis session node ID.
- [ ] Return `pathProgressUpdate` from sprint submission and run path/sprint regression tests.

### Task 5: Complete User Profile State and PATCH Endpoint

**Files:**
- Modify: `api/src/models/User.js`
- Modify: `api/src/routes/users.js`
- Modify: `client/src/api.ts`
- Modify: `client/src/stores/useUserStore.ts` only for fields consumed by the profile response/update helper.
- Test: `api/tests/validation-anticheat.test.js`

- [ ] Add failing tests for complete `/api/users/me` state, valid profile updates, invalid timezone, empty patch, and mass assignment.
- [ ] Run the profile tests and confirm missing fields/endpoint and mass assignment behavior.
- [ ] Normalize expired boosts in the response, expose inventory/achievements/timezone/goals/battle/social state, add strict `PATCH /api/users/profile`, and synchronize `dailyXPTarget` through the existing goal map.
- [ ] Add typed `UserMeResponse` fields and `api.updateUserProfile`.
- [ ] Run profile tests and client TypeScript checks.

### Task 6: Full Verification

- [ ] Run `npm test -- --runInBand` in `api/`.
- [ ] Run `npm test` in `client/`.
- [ ] Run `node ../node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` in `client/`.
- [ ] Run `pytest` in `engine/`.
- [ ] Review the final diff for preservation of prior work and confirm no open-handle leaks.
