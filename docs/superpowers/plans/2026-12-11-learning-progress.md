# Learning Progress Home page implementation plan for Antigravity

Redesign the Home tab of GATE Aptitude Trainer around the supplied full-page reference. Put a raspberry header and four stat pills above a scrollable lesson map. The current lesson’s **START** badge is the main action. Use the existing Expo SDK 57 client, path API, and Expo Router tabs. [Home page reference](<C:/Users/Krushna/Downloads/Screenshot_2026-12-11-14-19-47-70_f73b71075b1de7323614b647fe394240.jpg_dbca7906.png>)

## 1. Build the header and screen layout

- [ ] In `client/src/app/(tabs)/index.tsx`, replace the “Next up” mascot row, sprint summary card, and path divider with the map directly below the stat strip. Pin the header and strip above the scrolling map. Keep pull-to-refresh on the map.
- [ ] Extend raspberry `#E65671` behind the native status bar. Use light system icons while Home is focused, account for the top safe-area inset once, and set `headerShown: false` for Home in `client/src/app/(tabs)/_layout.tsx`. Align the bold white **Learning Progress** title (20 sp) left, a circular avatar with a pink rim and an outlined settings gear right. The avatar opens `/(tabs)/dashboard` and the gear opens `/(tabs)/settings`. Use a profile photo when supplied and initials from `displayName` otherwise. Use the screenshot portrait for the visual fixture.
- [ ] Give the cream `#FDF7EB` stat strip rounded upper corners, a shallow center notch, the small white dash seen in the reference, and a fine lower divider. At 390 dp wide, the reference scales to about 84 dp from the top of the image to the cream edge and 133 dp to the map. Use these as comparison landmarks, allowing for the device’s own insets.

## 2. Bind the four stat pills

Use four equal-width pills with roughly 14 dp side gutters and 8 dp gaps. The reference fixture reads **🔥 3**, **⚡ 250**, **🎯 Level 22**, and **🏆 Lesson #44**. Use dark foregrounds on the colored fills. Let the pills wrap into two rows at large text sizes. Each icon and value should read as one named statistic in a screen reader.

| Pill | Fill | Value in the app |
| --- | --- | --- |
| Flame | Coral `#FD7D64` | `useUserStore.currentStreak` in days. |
| Bolt | Amber `#F6AF3D` | `useUserStore.totalXp`. Compact large values visually and announce the full XP amount. |
| Target | Teal `#58B2BA` | Show **Level N** for a numeric profile level. Today the profile exposes Elo and spendable XP, with no player-level rule. Use **Level —** for a missing value and **Level 22** in the visual fixture. |
| Trophy | Gold `#E4AE42` | Show **Lesson #N**, where N is the one-based position of the `CURRENT` node in the ordered API path, including branches. For the seeded path this is **Lesson #3**. Show **Path complete** when all nodes are complete, or **Lesson —** when the active lesson is unknown. |

- [ ] Read the path from `client/src/stores/usePathStore.ts` and the profile from `client/src/stores/useUserStore.ts`. Preserve a numeric `level` if supplied. Distinguish known zeroes from unavailable data. Retain a real cached profile when `api.getUserMe()` returns its synthetic `offline_user_01` fallback. Use Home’s `DEFAULT_PATH_NODES` as a design fixture. On a first-load failure, show **Retry** and keep offline practice reachable through Sprint. With a saved path, show it and the existing pending-sync status when applicable. Let a successful empty node list replace an old cache and show “No lessons available.”

## 3. Draw the winding lesson map

- [ ] Adapt `client/src/components/PathCanvas.tsx`. Its node positions, main path, branch links, and merge links already match the structure of the reference. Measure the canvas width with `onLayout` and use the same coordinates for nodes, connectors, and scrolling. At 390 dp wide, start with 41 dp of top padding to the first node center and 94 dp per existing vertical position unit. The first three node centers should land near **50%, 64%, and 20%** of the canvas width and **41, 135, and 210 dp** below the strip. Increase spacing for large text and clamp labels inside the screen.
- [ ] Use the existing `react-native-svg` layer to draw warm taupe dashed Bézier curves with rounded caps and small directional arrows behind the nodes. Preserve both routes at each branch. Use the cream canvas as the base, with translucent mint `#D2E9E3` on the right, apricot `#FBD493` at the lower left, thin orange contour lines, and a few small stars and dots near the edges. Keep decorations outside the text and touch areas.
- [ ] Use free vertical scrolling. Replace the existing delayed scroll with its fixed 220 dp offset. On first layout, keep the opening map in view if the active node is visible. If it is farther down, bring it into view once using the measured viewport. Pull-to-refresh should preserve the learner’s scroll position.

## 4. Style the lesson nodes and study photo

Update `client/src/components/PathNodeItem.tsx`. At the reference scale, standard circles are about 56 dp across and the active lesson’s outer rings are about 86 dp. Use soft shadows, a bold centered topic name, and a smaller uppercase skill or state. Use the API’s aptitude topics, such as **Algebra & Ratios** and **2D Rotations & Mirrors**. Pass the same active ordinal used by the trophy and the path’s completion fraction through `PathCanvas` to the active node. Count `COMPLETED`, `PERFECT`, and `REVIEW` as complete and guard a zero total.

| Path state | Appearance and interaction |
| --- | --- |
| `CURRENT` | Use teal concentric rings, a study illustration in the center, a gold arc, and a teal **START** tag above. Label it **ACTIVE · LESSON N**. The arc shows overall path completion from completed nodes divided by total nodes. Tap **START** to launch the lesson. Tap the circle for its preview. |
| `COMPLETED` / `PERFECT` | Use the skill’s color and symbol, such as a coral lightning bolt or violet book. Add the green check for completed lessons and a gold distinction for perfect lessons. The preview offers practice again. |
| `REVIEW` | Keep the skill symbol, add a visible review marker, and use the existing refresh-skill action. Review nodes still count toward completion. |
| `LOCKED` | Use a pale stone circle with a gold padlock. Keep the topic readable. Tapping opens the existing prerequisite explanation with the launch action disabled. |

- [ ] Bundle a cropped study photo for the floating bubble. The headphone-study portrait in the supplied 1530 × 2720 image is centered near (1031, 1527). Render it around 64 dp across with a white rim, small tail, and soft shadow. For a left-hand active lesson, place the photo to its right and slightly lower. Mirror it or hide it if labels would overlap. Treat it as decorative and let touches pass through it.
- [ ] Keep the current node identifiable under reduced motion using its static rings and **START** label. Give each actionable control a 48 dp touch target and announce each node’s topic, position, and state. Use the existing accessibility settings for text and contrast.

## 5. Connect the quiz and bottom navigation

- [ ] Pass Home’s `handleStartSprint(node)` through `PathCanvas` to a pressable **START** tag. Keep the node circle connected to `NodePreviewTooltip`. Home already passes `type=standard` and `nodeId` to `/sprint/[type]`. In `client/src/app/sprint/[type].tsx`, read the optional ID and forward it to `api.getSprint(type, mode, nodeId?)` in `client/src/api.ts`. The server binds the node to the issued sprint and credits it on submission. After confirmation, call `fetchPathTree(true)` so the check, active rings, and lesson pill update together. For a queued server-issued sprint, replay its sprint ID and refresh the path once after an accepted batch in `client/src/services/syncQueue.ts`. Use the sprint submission as the single completion write for these sessions.
- [ ] Restyle the existing shared tab bar in `client/src/app/(tabs)/_layout.tsx`. Use a cream surface, rounded upper corners, a fine top border, and outlined house, bolt, trophy, chart, and gear icons. Wrap the selected icon **and its label** in a peach `#FFDDB8` capsule with orange foreground. Map **Home**, **Sprint**, **League**, **Progress**, and **Settings** to `index`, `sprint`, `leaderboard`, `dashboard`, and `settings`. Keep tab haptics, selected-state announcements, and the bottom safe-area inset. Allow the final map node to scroll fully above the bar.

## Acceptance checks

- [ ] Capture Home at **390 × 693** logical pixels for a side-by-side comparison with the reference’s 9:16 composition. Check the header notch, four pills, center–right–left opening sequence, study-photo bubble, and selected Home capsule. Repeat at **360 × 800** and with large text. All labels, previews, and controls should fit.
- [ ] On the seeded 15-node path, start **2D Rotations & Mirrors** from **Lesson #3** and finish its sprint. On return, that node has a completion mark, **Deductive Syllogisms** has the active rings, and the trophy shows **Lesson #4**. Replaying a completed lesson preserves the unique completion count. Verify a locked preview, a complete path, and cached offline Home.
- [ ] Test the avatar, gear, and all five tabs. Run `node node_modules/typescript/bin/tsc --noEmit -p client/tsconfig.json` from the repository root. Use `npm run web --workspace client` for the phone-width preview and check native status-bar insets on a device or emulator. Follow the client’s versioned Expo guidance during implementation. [Expo SDK 57 documentation](https://docs.expo.dev/versions/v57.0.0/)
