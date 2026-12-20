import React, { useEffect } from 'react';
import { AppState, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useBattleStore } from '../../stores/useBattleStore';
import { useAccessibility } from '../../services/AccessibilityProvider';
import {
  disconnectBattleSocket,
  rejoinBattle,
  submitBattleAnswerEvent,
} from '../../services/battleSocket';
import { QuestionCard } from '../../components/QuestionCard';
import { TimerBar } from '../../components/TimerBar';
import { HomeButton } from '../../components/home/HomeButton';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';

function normalizeAnswerForServer(question: any, rawAnswer: string): string | number {
  if (question.type === 'spatial' && question.imageOptions?.length) {
    const idx = rawAnswer.charCodeAt(0) - 65;
    if (idx >= 0 && idx < question.imageOptions.length) return idx;
  }
  if (question.type === 'mcq' && Array.isArray(question.options)) {
    const idx = question.options.indexOf(rawAnswer);
    if (idx >= 0) return idx;
  }
  if (question.type === 'numerical') {
    const parsed = Number(rawAnswer);
    if (Number.isFinite(parsed)) return parsed;
  }
  return rawAnswer;
}

export default function BattleArenaScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { fontFamily, isReducedMotionActive } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const status = useBattleStore((s) => s.status);
  const battleId = useBattleStore((s) => s.battleId) || id || '';
  const opponent = useBattleStore((s) => s.opponent);
  const questions = useBattleStore((s) => s.questions);
  const currentQuestionIndex = useBattleStore((s) => s.currentQuestionIndex);
  const selectedAnswer = useBattleStore((s) => s.selectedAnswer);
  const myScore = useBattleStore((s) => s.myScore);
  const opponentScore = useBattleStore((s) => s.opponentScore);
  const myProgress = useBattleStore((s) => s.myProgress);
  const opponentProgress = useBattleStore((s) => s.opponentProgress);
  const isWinner = useBattleStore((s) => s.isWinner);
  const isDraw = useBattleStore((s) => s.isDraw);
  const eloDelta = useBattleStore((s) => s.eloDelta);
  const newElo = useBattleStore((s) => s.newElo);
  const gemsEarned = useBattleStore((s) => s.gemsEarned);
  const forfeitCountdown = useBattleStore((s) => s.forfeitCountdown);
  const lastError = useBattleStore((s) => s.lastError);
  const submitBattleAnswer = useBattleStore((s) => s.submitBattleAnswer);
  const resetBattle = useBattleStore((s) => s.resetBattle);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && battleId && status !== 'GAME_OVER') {
        rejoinBattle(battleId).catch(() => {});
      }
    });
    return () => {
      subscription.remove();
    };
  }, [battleId, status]);

  const currentQuestion = questions[currentQuestionIndex];
  const totalQ = Math.max(1, questions.length);
  const myPct = Math.min(100, Math.round((myProgress / totalQ) * 100));
  const oppPct = Math.min(100, Math.round((opponentProgress / totalQ) * 100));

  const handleAnswer = (rawAnswer: string) => {
    if (!currentQuestion || selectedAnswer !== null || status === 'GAME_OVER') return;
    const normalized = normalizeAnswerForServer(currentQuestion, rawAnswer);
    submitBattleAnswer(rawAnswer);
    submitBattleAnswerEvent(battleId, currentQuestionIndex, normalized);
  };

  const handleExit = () => {
    disconnectBattleSocket();
    resetBattle();
    router.replace('/(tabs)');
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      {/* Split VS Header */}
      <View style={styles.vsBar}>
        <View style={styles.playerCol}>
          <Text style={[styles.playerName, typography.label]}>You</Text>
          <Text style={[styles.score, typography.heading]}>{myScore}</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${myPct}%`, backgroundColor: HOME_COLORS.tealDome }]} />
          </View>
        </View>

        <Text style={[styles.vsBadge, typography.heading]}>VS</Text>

        <View style={[styles.playerCol, styles.rightCol]}>
          <Text numberOfLines={1} style={[styles.playerName, typography.label]}>
            {opponent?.displayName || 'Opponent'}
          </Text>
          <Text style={[styles.score, typography.heading]}>{opponentScore}</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${oppPct}%`, backgroundColor: HOME_COLORS.promoPink }]} />
          </View>
        </View>
      </View>

      {status === 'OPPONENT_DISCONNECTED' ? (
        <View style={styles.disconnectBanner} testID="battle-disconnect-banner">
          <Text style={[styles.disconnectText, typography.label]}>
            Opponent disconnected — forfeit in {forfeitCountdown ?? 15}s
          </Text>
        </View>
      ) : null}

      {lastError ? (
        <View style={styles.errorBanner}>
          <Text style={[styles.errorText, typography.body]}>{lastError}</Text>
        </View>
      ) : null}

      <View style={styles.body}>
        {currentQuestion ? (
          <>
            <TimerBar
              key={`battle_q_${currentQuestionIndex}`}
              durationSeconds={currentQuestion.parTimeSeconds || 30}
              isPaused={selectedAnswer !== null || status === 'GAME_OVER'}
              isActive={status !== 'GAME_OVER'}
              onTimeOut={() => {
                if (selectedAnswer === null) {
                  submitBattleAnswer('TIMEOUT');
                  submitBattleAnswerEvent(battleId, currentQuestionIndex, '');
                }
              }}
            />
            <Text style={[styles.qCounter, typography.label]}>
              Question {currentQuestionIndex + 1} of {questions.length}
            </Text>
            <QuestionCard
              question={currentQuestion}
              selectedAnswer={selectedAnswer}
              onAnswer={handleAnswer}
            />
          </>
        ) : (
          <View style={styles.waitingBox}>
            <Text style={[styles.waitingText, typography.heading]}>
              Waiting for opponent to finish…
            </Text>
          </View>
        )}
      </View>

      <Modal visible={status === 'GAME_OVER'} transparent animationType="fade">
        <View style={styles.backdrop} accessibilityViewIsModal>
          <View style={styles.summaryCard} testID="battle-summary-modal">
            <Text style={styles.summaryEmoji}>
              {isDraw ? '🤝' : isWinner ? '🏆' : '💪'}
            </Text>
            <Text style={[styles.summaryTitle, typography.heading]}>
              {isDraw ? 'Draw!' : isWinner ? 'Victory!' : 'Defeat'}
            </Text>
            <Text style={[styles.summarySub, typography.body]}>
              {myScore} – {opponentScore}
            </Text>
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, typography.heading]}>
                  {eloDelta >= 0 ? `+${eloDelta}` : String(eloDelta)}
                </Text>
                <Text style={[styles.statLbl, typography.body]}>
                  ELO{newElo !== null ? ` (${newElo})` : ''}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, typography.heading]}>+{gemsEarned}</Text>
                <Text style={[styles.statLbl, typography.body]}>Gems</Text>
              </View>
            </View>
            <HomeButton
              reducedMotion={isReducedMotionActive}
              onPress={handleExit}
              testID="battle-done-btn"
              style={styles.doneBtn}
            >
              <Text style={[styles.doneText, typography.label]}>Done</Text>
            </HomeButton>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME_COLORS.settingsCanvas },
  vsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: HOME_COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.settingsCardBorder,
    gap: 12,
  },
  playerCol: { flex: 1, gap: 3 },
  rightCol: { alignItems: 'flex-end' },
  playerName: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  score: { color: HOME_COLORS.inkPrimary, fontSize: 22 },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: HOME_COLORS.profileBellBorder,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 3 },
  vsBadge: { color: HOME_COLORS.olympiadBg, fontSize: 16 },
  disconnectBanner: { backgroundColor: HOME_COLORS.amberBand, paddingVertical: 8, paddingHorizontal: 16 },
  disconnectText: { color: HOME_COLORS.inkPrimary, fontSize: 13, textAlign: 'center' },
  errorBanner: { backgroundColor: '#FEE2E2', paddingVertical: 8, paddingHorizontal: 16 },
  errorText: { color: '#991B1B', fontSize: 12, textAlign: 'center' },
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  qCounter: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  waitingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  waitingText: { color: HOME_COLORS.inkPrimary, fontSize: 18, textAlign: 'center' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26,20,17,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  summaryCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: HOME_COLORS.white,
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  summaryEmoji: { fontSize: 42 },
  summaryTitle: { color: HOME_COLORS.inkPrimary, fontSize: 24 },
  summarySub: { color: HOME_COLORS.inkMuted, fontSize: 16 },
  statsRow: { flexDirection: 'row', gap: 12, width: '100%' },
  statBox: {
    flex: 1,
    backgroundColor: HOME_COLORS.creamSurface,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statVal: { color: HOME_COLORS.inkPrimary, fontSize: 20 },
  statLbl: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  doneBtn: {
    width: '100%',
    backgroundColor: HOME_COLORS.olympiadBg,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  doneText: { color: HOME_COLORS.white, fontSize: 15 },
});
