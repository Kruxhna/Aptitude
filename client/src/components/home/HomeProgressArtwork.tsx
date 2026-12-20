import { StyleSheet, Text, View } from 'react-native';
import { svgHiddenProps } from '../svgHiddenProps';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import type { PathNode } from '../../api';
import { HomeButton } from './HomeButton';
import { HomeProgressDial } from './HomeProgressDial';
import { HOME_COLORS, type CardStatus, type HomeTypography } from './homeTheme';
import { STUDY_PHOTO } from './assets';

interface HomeProgressArtworkProps {
  width: number;
  fraction: number;
  percent: number;
  progressDescription: string;
  status: CardStatus;
  lessons: PathNode[];
  soundEnabled: boolean;
  playLabel: string;
  playAccessibilityLabel: string;
  typography: HomeTypography;
  fontScale: number;
  reducedMotion: boolean;
  onPressSound: () => void;
  onPressPlay: () => void;
  onPressLessons: () => void;
  onSelectLesson: (nodeId: string) => void;
  onActivateLesson: (node: PathNode) => void;
  onPressChooseSprint: () => void;
  onPressLeague: () => void;
}

const shortcuts = [
  { title: 'Sprint', glyph: 'M13 2 4 14h7l-1 8 10-12h-7l1-8Z', color: HOME_COLORS.cream },
  { title: 'League', glyph: 'm12 2.5 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.1l6.2-.9L12 2.5Z', color: HOME_COLORS.amberSoft },
] as const;

export function HomeProgressArtwork({
  width,
  fraction,
  percent,
  progressDescription,
  status,
  lessons,
  soundEnabled,
  playLabel,
  playAccessibilityLabel,
  typography,
  fontScale,
  reducedMotion,
  onPressSound,
  onPressPlay,
  onPressLessons,
  onSelectLesson,
  onActivateLesson,
  onPressChooseSprint,
  onPressLeague,
}: HomeProgressArtworkProps) {
  const stageHeight = Math.round(Math.min(width * 0.46, 198) + Math.max(0, fontScale - 1.2) * 30);
  const photoSize = Math.min(150, Math.round(width * 0.35));
  const shortcutSize = Math.round(Math.min(72, Math.max(50, width * 0.18)));
  const sideSize = Math.round(Math.min(76, Math.max(56, width * 0.175)));
  const playSize = Math.round(Math.min(104, Math.max(80, width * 0.25)));

  return (
    <View>
      <View style={{ height: stageHeight }}>
        <View
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 360 170"
            preserveAspectRatio="none"
          >
            <Path d="M0 43 Q180 -41 360 43 V170 H0Z" fill={HOME_COLORS.amber} />
            <Path
              d="M3 139 Q172 36 357 132"
              stroke={HOME_COLORS.amberDot}
              strokeOpacity={0.55}
              strokeWidth={4}
              strokeDasharray="1 13"
              strokeLinecap="round"
              fill="none"
            />
            <Path
              d="M0 166 Q82 112 167 102 L176 90 Q180 85 184 90 L193 102 Q278 112 360 166 V170 H0Z"
              fill={HOME_COLORS.teal}
            />
          </Svg>
        </View>

        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.photoWrap,
            { width: photoSize, height: photoSize, top: stageHeight * 0.25 },
          ]}
        >
          <Svg width={23} height={30} viewBox="0 0 23 30" style={styles.photoTail}>
            <Path d="M2 2 21 3 6 26Z" fill={HOME_COLORS.white} stroke={HOME_COLORS.white} strokeWidth={2} strokeLinejoin="round" />
          </Svg>
          <View style={styles.photoFrame}>
            <Image testID="study-photo" source={STUDY_PHOTO} style={styles.photo} contentFit="cover" />
          </View>
        </View>

        <View pointerEvents="box-none" style={[styles.shortcutRow, { top: stageHeight * 0.09 }]}>
          {shortcuts.map(({ title, glyph, color }, index) => (
            <HomeButton
              key={title}
              reducedMotion={reducedMotion}
              accessibilityLabel={`Open ${title}`}
              onPress={index === 0 ? onPressChooseSprint : onPressLeague}
              style={[styles.shortcut, index === 1 && { marginTop: stageHeight * 0.14 }]}
            >
              <View style={[styles.shortcutDisc, { backgroundColor: color, width: shortcutSize, height: shortcutSize }]}>
                <Svg width={27} height={27} viewBox="0 0 24 24" {...svgHiddenProps}>
                  <Path d={glyph} fill={HOME_COLORS.ink} strokeLinejoin="round" />
                </Svg>
              </View>
              <Text style={[styles.shortcutLabel, typography.label]}>{title}</Text>
            </HomeButton>
          ))}
        </View>
      </View>

      <View style={styles.controlsBand}>
        {status === 'ready' && (
          <View style={{ marginTop: -Math.round(Math.min(40, width * 0.10)) }}>
            <HomeProgressDial
              width={width}
              fraction={fraction}
              percent={percent}
              progressDescription={progressDescription}
              lessons={lessons}
              typography={typography}
              reducedMotion={reducedMotion}
              onSelectLesson={onSelectLesson}
              onActivateLesson={onActivateLesson}
            />
          </View>
        )}

        <View style={styles.controlsRow} testID="home-controls">
          <HomeButton
            reducedMotion={reducedMotion}
            accessibilityLabel={soundEnabled ? 'Sound effects on. Tap to turn off' : 'Sound effects off. Tap to turn on'}
            onPress={onPressSound}
            style={[styles.sideControl, { width: sideSize, height: sideSize }]}
          >
            <Svg width={25} height={25} viewBox="0 0 24 24" {...svgHiddenProps}>
              <Path d="M3 9h4l5-4v14l-5-4H3Z" fill={HOME_COLORS.ink} />
              <Path
                d={soundEnabled ? 'M15 9a4 4 0 0 1 0 6m3-8a7 7 0 0 1 0 10' : 'm16 9 6 6m0-6-6 6'}
                stroke={HOME_COLORS.ink}
                strokeWidth={2}
                strokeLinecap="round"
                fill="none"
              />
            </Svg>
          </HomeButton>

          <HomeButton
            reducedMotion={reducedMotion}
            accessibilityLabel={playAccessibilityLabel}
            onPress={onPressPlay}
            style={[styles.playControl, { width: playSize, height: playSize }]}
          >
            <View style={[styles.playInner, { width: playSize - 18, height: playSize - 18 }]}>
              <Svg width={30} height={30} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path
                  d={playLabel === 'Start sprint' ? 'M8 6Q8 4 10 5l10 6q2 1 0 2l-10 6q-2 1-2-1Z' : 'M4 5h16v3H4Zm0 6h13v3H4Zm0 6h16v3H4Z'}
                  fill={HOME_COLORS.ink}
                />
              </Svg>
            </View>
          </HomeButton>

          <HomeButton
            reducedMotion={reducedMotion}
            accessibilityLabel="Open lesson list"
            onPress={onPressLessons}
            style={[styles.sideControl, { width: sideSize, height: sideSize }]}
          >
            <Svg width={25} height={25} viewBox="0 0 24 24" {...svgHiddenProps}>
              <Path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" stroke={HOME_COLORS.ink} strokeWidth={2.4} strokeLinecap="round" />
            </Svg>
          </HomeButton>
        </View>
        <Text style={[styles.playLabel, typography.label]}>{playLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  photoWrap: { position: 'absolute', left: '4%', zIndex: 2 },
  photoFrame: {
    flex: 1,
    borderWidth: 4,
    borderRadius: 999,
    borderColor: HOME_COLORS.white,
    backgroundColor: HOME_COLORS.creamMuted,
    overflow: 'hidden',
  },
  photoTail: { position: 'absolute', right: -8, top: '15%' },
  photo: { width: '100%', height: '100%' },
  shortcutRow: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    left: '43%',
    right: '7%',
    gap: 4,
  },
  shortcut: { gap: 3, borderRadius: 20, flexShrink: 1 },
  shortcutDisc: { alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  shortcutLabel: { color: HOME_COLORS.ink, fontSize: 13, textAlign: 'center' },
  controlsBand: { backgroundColor: HOME_COLORS.teal, paddingBottom: 16 },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingTop: 10,
  },
  sideControl: { borderRadius: 999, backgroundColor: HOME_COLORS.tealControlBg },
  playControl: { borderRadius: 999, backgroundColor: HOME_COLORS.tealControlBg },
  playInner: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3.5,
    borderColor: HOME_COLORS.tealRingLight,
    borderRadius: 999,
    backgroundColor: HOME_COLORS.tealControlBg,
  },
  playLabel: {
    color: HOME_COLORS.ink,
    fontSize: 15,
    paddingHorizontal: 18,
    paddingTop: 5,
    textAlign: 'center',
  },
});
