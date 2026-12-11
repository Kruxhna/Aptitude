# Sprint Home implementation plan

Build Home around one tall, rounded panel with a coral greeting, a cream progress summary, an amber study illustration and a teal sprint launcher. The learner’s **current aptitude sprint** opens from the large central play button. [Visual reference](<C:/Users/Krushna/Downloads/image_f40903f0.png>)

Use the committed work on `feat/learning-progress` at `ad76ec8` as the implementation base. Its `LearningProgressCard` already formats the greeting, calculates lesson completion, draws a gauge and distinguishes loading, empty, cached and complete paths. Its sprint route also forwards the lesson ID and refreshes progress after a confirmed submission. The file paths below are relative to that checkout.

## 1. Make the panel the first thing on Home

- [ ] In `client/src/app/(tabs)/index.tsx`, place the panel first in the existing scroll view. Move the streak, XP, Elo and league row to the start of the learning path below it. Keep pull-to-refresh, the pending-sync message and node previews accessible. Open Home at the greeting. Scroll to a lesson when the learner asks to see it.
- [ ] In `client/src/app/(tabs)/_layout.tsx`, set `headerShown: false` on the Home tab. Account for the top safe area once and allow the final control and map node to scroll clear of the tab bar. Use the measured column width for the artwork and path canvas.
- [ ] On phones, fill the available width. On wide web screens, center the panel at the existing 440 dp maximum on a warm-gray surround. Compare the design against the inner panel in the reference, approximately 872 × 1,890 image pixels. The cream edge starts 26% down that panel, the amber crest at 50%, and the teal crest at 67%. Use these landmarks at normal text size and let text determine the height when enlarged.

## 2. Build the greeting and progress summary

- [ ] Restyle `client/src/components/LearningProgressCard.tsx` with the sampled coral `#F36380`, cream `#FDFCE9` and near-black `#1A1206`. At 390 dp wide, use about 32 dp side padding, a 24 dp bold greeting and a 36–38 dp heavy **Learning progress** heading. Use the app’s sans-serif and accessibility font preference. Set small text on coral in ink for contrast.
- [ ] Put the learner’s greeting and local date at upper left, with slightly overlapping search and avatar circles at upper right. Use the profile initial in the avatar and the existing **Hi there** fallback for a missing name. Below them, place **Choose sprint** in the wide black pill and **View stats** beside the up-right arrow.
- [ ] Shape the top of the cream sheet with rounded shoulders, a shallow center notch and the small white dash. Above the heading, show the current skill, such as **Spatial aptitude**. Below it, pair **Current activity** with the actual topic and **Lessons completed** with the count. Allow long topics to wrap and stack the two metrics when needed.
- [ ] Feed the card real or cached `usePathStore` nodes and stats. Reuse `deriveLearningProgress` for both the count and the gauge. The seeded example reads **2D Rotations & Mirrors**, **2 of 15** and **13% complete**. Loading shows a placeholder, a failed first load offers **Retry**, and a confirmed empty path shows **No lessons available**. A refresh failure with cached lessons leaves that progress readable.

## 3. Draw the amber and teal sections

- [ ] Extract the decorative curves and gauge into `client/src/components/home/HomeProgressArtwork.tsx`. Use the existing `react-native-svg` dependency for two broad overlapping arcs. Sampled fills are amber `#FBB036` and teal `#429386`. Place the small briefcase and star motifs on the amber band as decorative artwork.
- [ ] Bundle a square photograph of a student studying with headphones at `client/src/components/home/study-session.jpg`. Use `expo-image` to crop it to a cream-rimmed circle about 36% of the panel width. Anchor it on the left, crossing the amber–teal boundary. The photo and motifs should pass touches through.
- [ ] Widen the existing gauge across the teal section. Draw a pale dotted track, a solid cream completed portion and a dark endpoint with a light center. Drive the fill from the same completion fraction as the summary. Center **13% complete** below the arc for the seeded example, with a deep-teal backing for legibility. Set the frosted play circle between two smaller translucent circles. Target roughly 96 dp and 64 dp diameters respectively at phone width.

## 4. Wire each control

| Control | Behavior |
| --- | --- |
| Search | Open a local lesson search over loaded path topics and skills. Selecting a result scrolls to its node on the map. A locked lesson keeps its existing locked preview. |
| Avatar | Open account preferences at `/(tabs)/settings`. |
| Choose sprint | Open `/(tabs)/sprint` for the Quick, Standard and Deep choices. |
| View stats | Reuse `onPressStats` to open `/(tabs)/dashboard`. |
| Speaker | Toggle sprint sound effects through the same persisted preference used by Settings. Announce the new on/off state. |
| **Play** | Use the `CURRENT` node and the existing `onStartSprint(node.id)` callback to open `/sprint/[type]` with `type=standard` and `nodeId`. If all lessons are complete, offer **Review path**. If a partial path has no current node, offer **View path**. |
| Lesson list | Reuse `onPressPath` to scroll to the current node, or to the path heading when there is no current node. |

- [ ] Keep routing in Home. Implement the search sheet in `client/src/components/home/LessonSearch.tsx`. Filter the cached or fetched nodes by topic or skill, show an empty-result message, and dismiss on selection or Back. Extend Home’s measured map scroll helper to accept a target node ID. Use the same real or cached node list for search, launch and map interactions.
- [ ] Share the existing sound-toggle behavior from `client/src/app/(tabs)/settings.tsx` through `client/src/services/FeedbackProvider.tsx`, including local persistence and the existing best-effort API update. Give icon controls distinct 48 dp minimum touch targets, visible keyboard focus and descriptive accessibility labels. Announce the gauge as one progress value and respect the app’s reduced-motion setting for map scrolling.

## 5. Verify the result

- [ ] Compare screenshots at **390 × 844** with the reference. Check the cream notch, centered crests, study-photo overlap, dotted arc and three circular controls. At **360 × 740**, 150% text size and tablet width, verify that the greeting wraps, the metrics reflow and every control is reachable. Check safe-area placement on a native device and keyboard navigation on web.
- [ ] Start the seeded **2D Rotations & Mirrors** sprint from Play. Verify that the node ID reaches the sprint request and a first confirmed completion changes **2 of 15 / 13%** to **3 of 15 / 20%**. Replay that lesson and verify the unique count. Check cached offline use, pending sync, Retry, a completed path and a partial path with no current node.
- [ ] Extend the existing card and Home tests for the new controls. Verify that search selects the requested node, a locked result cannot start a sprint, and the speaker state agrees with Settings. From the implementation checkout’s `client` directory, run the three focused suites and the type check below. The checked-out starting point passed **27 tests** across these suites and passed TypeScript.

```powershell
node ../node_modules/jest/bin/jest.js --runInBand --runTestsByPath 'src/components/__tests__/LearningProgressCard.test.tsx' 'src/app/(tabs)/__tests__/index.test.tsx' 'src/app/sprint/__tests__/sprintPath.test.ts'
node ../node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
npm run web
```

Use the client’s versioned Expo guidance when implementing. [Expo SDK 57 documentation](https://docs.expo.dev/versions/v57.0.0/)
