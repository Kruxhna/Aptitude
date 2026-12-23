# GATE Aptitude Trainer

A monorepo for adaptive GATE aptitude practice. It pairs a React Native / Expo client ([client/](client/)) with a Node.js/Express API ([api/](api/)) and a Python/FastAPI scoring and selection service ([engine/](engine/)), backed by MongoDB and Redis.

Students complete short daily sprints, follow a branching skill path ([api/src/config/pathTopology.js](api/src/config/pathTopology.js)), compete in weekly leagues, and play real-time 1v1 battles ([api/src/services/battleEngine.js](api/src/services/battleEngine.js)). The API handles auth, economy, leaderboards, and scheduled jobs; the FastAPI service handles ELO updates ([engine/app/elo.py](engine/app/elo.py)) and adaptive question selection ([engine/app/question_selector.py](engine/app/question_selector.py)). Question generation runs offline as batch scripts—never during live quiz sessions.

## Interesting Techniques

- **Live Redis fallback via `Proxy`:** [api/src/config/redis.js](api/src/config/redis.js) exports a JavaScript [`Proxy`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy) so the module can swap from `ioredis` to an in-memory `MockRedis` after repeated connection failures without updating any callers.
- **Refresh-token family rotation:** [api/src/services/authService.js](api/src/services/authService.js) uses an aggregation-pipeline `findOneAndUpdate` to revoke the old refresh token hash and push a replacement in the same `familyId` atomically. Reusing an already-rotated token revokes every token in that family.
- **Atomic inventory and boost updates:** [api/src/routes/shop.js](api/src/routes/shop.js) guards boost activation with `$elemMatch` (`quantity >= 1`) and decrements/extends expiry inside one MongoDB update pipeline, preventing concurrent double-activation. [api/src/services/economyService.js](api/src/services/economyService.js) keeps XP strictly non-spendable and routes all cosmetics and boosts through Gem accounting.
- **Circuit breaker for Node-to-Python calls:** [api/src/services/engineClient.js](api/src/services/engineClient.js) opens after 3 failures for a 15-second cooldown, allows a half-open probe afterward, and falls back to local XP calculation while preserving existing ratings.
- **Monotonic recency window for seen questions:** [api/src/services/seenQuestions.js](api/src/services/seenQuestions.js) stores per-user question IDs in a Redis sorted set scored with `Math.max(Date.now() * 1000, lastAssignedScore + 1)` so rapid same-millisecond writes stay ordered. On cache miss or Redis outage, it hydrates from MongoDB `QuizSession` history.
- **Per-queue scheduler tracking with `WeakMap`:** [api/src/config/queue.js](api/src/config/queue.js) tracks registered UTC schedules in a [`WeakMap`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap) keyed by queue instance, avoiding duplicate registrations without retaining closed queues. It calls BullMQ v6 `upsertJobScheduler` on real `Queue` instances and falls back to `add({ repeat })` for mocks.
- **Lazy spaced-repetition decay on read:** [api/src/services/decayEngine.js](api/src/services/decayEngine.js) computes memory retention with [`Math.exp()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/exp) (`R = e^(-Δt / S)`) when reading path progress, turning stale nodes into `REVIEW` without batch database writes.
- **Dihedral symmetry matrices for spatial puzzles:** [api/src/scripts/spatial-templates/utils.js](api/src/scripts/spatial-templates/utils.js) composes discrete 2D grid rotations and reflections using group matrices mapped directly to SVG [`transform="matrix(...)"`](https://developer.mozilla.org/en-US/docs/Web/SVG/Tutorials/Basic_transformations). Generators enforce full C1 asymmetry so all 8 orientations stay distinct, and [api/src/scripts/generate-spatial.js](api/src/scripts/generate-spatial.js) deduplicates via visual hashes.
- **Constraint-pruned logic puzzles:** [api/src/scripts/logical-templates/puzzles.js](api/src/scripts/logical-templates/puzzles.js) enumerates all `N!` (linear) or `(N-1)!` (circular) permutations and prunes redundant clues while confirming exactly one valid arrangement survives.
- **Worklet arc-length dial and web touch handling:** [client/src/components/home/HomeProgressDial.tsx](client/src/components/home/HomeProgressDial.tsx) integrates elliptical arc length inside a Reanimated worklet and sets CSS [`touch-action: none`](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) on web so dragging the scrubber does not trigger page scrolling.
- **SVG patterns, clipping, and cross-platform hiding:** [client/src/components/leaderboard/LeaderboardRankBar.tsx](client/src/components/leaderboard/LeaderboardRankBar.tsx) renders diagonal track stripes with SVG [`<pattern>`](https://developer.mozilla.org/en-US/docs/Web/SVG/Element/pattern) and [`patternTransform`](https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/patternTransform). [client/src/components/sprint/SprintProgressSplineChart.tsx](client/src/components/sprint/SprintProgressSplineChart.tsx) masks its gradient area fill using [`<clipPath>`](https://developer.mozilla.org/en-US/docs/Web/SVG/Element/clipPath). Decorative graphics go through [client/src/components/svgHiddenProps.ts](client/src/components/svgHiddenProps.ts) to emit [`aria-hidden`](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-hidden) on web and `accessibilityElementsHidden` on native.
- **Sprite-sheet stepping with transforms:** [client/src/components/SpriteAnimator.tsx](client/src/components/SpriteAnimator.tsx) clips a horizontal strip inside an `overflow: hidden` container and shifts frames with CSS/layout [`transform: translateX`](https://developer.mozilla.org/en-US/docs/Web/CSS/transform) while pausing on frame 0 when reduced motion is enabled.
- **Platform-split token and cache storage:** [client/src/services/authStorage.ts](client/src/services/authStorage.ts) uses encrypted native storage on iOS/Android and [`window.localStorage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) on web (with an in-memory `Map` fallback when storage is restricted). [client/src/services/questionCache.ts](client/src/services/questionCache.ts) uses a versioned SQLite table on native and falls back to `AsyncStorage` on web; ranked grading stays server-side.
- **Color-blind and reduced-motion theming:** [client/src/constants/theme.ts](client/src/constants/theme.ts) and [client/src/services/AccessibilityProvider.tsx](client/src/services/AccessibilityProvider.tsx) expose light, dark, WCAG AAA high-contrast, and protanopia/deuteranopia/tritanopia palette overrides paired with system `reduceMotion` listening.

## Notable Libraries, Services, and Fonts

- **[BullMQ](https://bullmq.io/) (v6):** Redis-backed queue and UTC repeatable job scheduler for decay scans, streak sweeps, relegation checks, and Monday weekly league resets.
- **[ioredis](https://github.com/redis/ioredis):** Drives sorted-set leaderboards, rate limits ([api/src/middleware/rateLimiter.js](api/src/middleware/rateLimiter.js)), idempotency locks, and seen-question windows.
- **[sharp](https://sharp.pixelplumbing.com/):** Rasterizes generated SVG spatial questions and option tiles into PNGs served under `/spatial` and `/assets/spatial`.
- **[Zod](https://zod.dev/):** Runtime schema validation middleware for `params`, `query`, and `body` ([api/src/middleware/validate.js](api/src/middleware/validate.js)).
- **[Motor](https://motor.readthedocs.io/):** Async MongoDB driver inside the [FastAPI](https://fastapi.tiangolo.com/) adaptive engine.
- **[Socket.IO](https://socket.io/):** Real-time 1v1 matchmaking and battles with JWT handshake authentication and a 15-second disconnect grace window.
- **[mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server):** Runs isolated MongoDB instances inside Jest integration suites without an external database.
- **[React Native Reanimated](https://docs.swmansion.com/react-native-reanimated/) & [react-native-worklets](https://docs.swmansion.com/react-native-worklets/):** UI-thread animations, shared values, and worklet helpers respecting reduced-motion settings.
- **[expo-audio](https://docs.expo.dev/versions/latest/sdk/audio/):** Preloaded audio playback across native and web ([client/src/services/audio.ts](client/src/services/audio.ts)), loaded lazily so static web rendering does not evaluate it at module load.
- **[expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/):** Native read-only question prefetch cache with schema-version invalidation.
- **[expo-secure-store](https://docs.expo.dev/versions/latest/sdk/secure-store/):** OS keychain/keystore storage for JWT access and refresh tokens on mobile devices.
- **[Zustand](https://zustand.docs.pmnd.rs/):** Lightweight persisted client stores with atomic selectors.
- **[OpenRouter](https://openrouter.ai/):** Offline multi-model router ([api/src/scripts/model-router.js](api/src/scripts/model-router.js)) pairing `z-ai/glm-5.3:free` and `qwen/qwen3.7-flash` for generation and second-pass verification.
- **[Caddy](https://caddyserver.com/):** Production reverse proxy ([Caddyfile](Caddyfile)) terminating TLS and applying `zstd`/`gzip` compression in front of `api` and `engine`.
- **Fonts:**
  - **[Outfit](https://github.com/Outfitio/Outfit-Fonts):** Bundled TTF weights (`500`, `700`, `800`) loaded via `expo-font` in [client/src/components/home/useHomeTypography.ts](client/src/components/home/useHomeTypography.ts) (SIL Open Font License 1.1).
  - **[OpenDyslexic](https://opendyslexic.org/):** Referenced in [client/src/constants/theme.ts](client/src/constants/theme.ts) for the dyslexia-friendly font toggle; the font files themselves are not bundled in the repository yet.

## Project Structure

```text
.
├── .dockerignore
├── .env.example
├── .gitignore
├── .mcp.json
├── Caddyfile
├── DEPLOYMENT.md
├── GEMINI.md
├── README.md
├── docker-compose.production.yml
├── docker-compose.yml
├── optimized-implementation-plan.md
├── package-lock.json
├── package.json
├── pyrightconfig.json
├── tsconfig.json
├── .planning/
│   ├── knowledge/
│   ├── phases/
│   └── research/
├── api/
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── scripts/
│   │   │   ├── logical-templates/
│   │   │   ├── prompts/
│   │   │   └── spatial-templates/
│   │   ├── services/
│   │   ├── utils/
│   │   └── validation/
│   └── tests/
├── client/
│   ├── assets/
│   │   ├── audio/
│   │   ├── expo.icon/
│   │   │   └── Assets/
│   │   ├── images/
│   │   │   └── tabIcons/
│   │   └── sprites/
│   ├── scripts/
│   └── src/
│       ├── app/
│       │   ├── (tabs)/
│       │   ├── __tests__/
│       │   ├── auth/
│       │   ├── battle/
│       │   ├── onboarding/
│       │   └── sprint/
│       ├── components/
│       │   ├── __tests__/
│       │   ├── achievements/
│       │   ├── friends/
│       │   ├── home/
│       │   │   └── outfit/
│       │   ├── leaderboard/
│       │   ├── onboarding/
│       │   ├── profile/
│       │   ├── settings/
│       │   ├── shop/
│       │   ├── sprint/
│       │   └── ui/
│       ├── constants/
│       ├── hooks/
│       ├── mascot/
│       ├── services/
│       │   └── __tests__/
│       └── stores/
│           └── __tests__/
├── docs/
│   └── superpowers/
│       ├── plans/
│       └── specs/
├── engine/
│   ├── app/
│   ├── scripts/
│   └── tests/
├── generated/
└── public/
    └── spatial/
```

- [api/](api/): Express 5 gateway, Mongoose models, JWT auth, BullMQ queues/workers, Socket.IO battles, and offline question pipeline scripts (`prompts/`, `logical-templates/`, `spatial-templates/`).
- [api/tests/](api/tests/): Jest unit and integration suites covering auth, economy, queues, workers, spatial generation, and pipeline validation.
- [client/](client/): Expo SDK 57 / React Native 0.86 app using Expo Router file-based navigation under `src/app/` (tab routes, auth, onboarding, sprint, and 1v1 battle screens).
- [client/assets/](client/assets/): Static audio cues (10 MP3s in `audio/`), app icons (`expo.icon/` and `images/`), and mascot sprite sheets (`sprites/`).
- [client/src/components/home/outfit/](client/src/components/home/outfit/): Bundled `Outfit` TTF weights and license file.
- [client/src/services/](client/src/services/): Cross-platform audio, haptics, accessibility, token storage, SQLite question cache, and offline sprint sync queue.
- [engine/](engine/): FastAPI microservice holding ELO math, adaptive question selection, and simulation/test scripts.
- [generated/](generated/) and [public/spatial/](public/spatial/): Gitignored local outputs for generated question bank JSONs and `sharp`-rendered PNG assets.
- [docs/](docs/) and [.planning/](.planning/): Architecture specs, execution plans, and phase notes.
- [DEPLOYMENT.md](DEPLOYMENT.md), [docker-compose.production.yml](docker-compose.production.yml), and [Caddyfile](Caddyfile): Production container setup, secret rotation, and rollback notes.
