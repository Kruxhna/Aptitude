import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  api,
  toApiError,
  type FriendListItem,
  type FriendRequestItem,
} from '../api';
import { useAccessibility } from '../services/AccessibilityProvider';
import { useFeedback } from '../services/FeedbackProvider';
import { HomeButton } from '../components/home/HomeButton';
import { HOME_COLORS } from '../components/home/homeTheme';
import { useHomeTypography } from '../components/home/useHomeTypography';
import { FriendRowCard } from '../components/friends/FriendRowCard';

export default function FriendsScreen() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { fontFamily, isReducedMotionActive } = useAccessibility();
  const { feedback } = useFeedback();
  const typography = useHomeTypography(fontFamily);

  const [friends, setFriends] = useState<FriendListItem[]>([]);
  const [requests, setRequests] = useState<FriendRequestItem[]>([]);
  const [identifier, setIdentifier] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      const [listRes, reqRes] = await Promise.all([
        api.getFriendsList(),
        api.getFriendRequests(),
      ]);
      setFriends(listRes.friends || []);
      setRequests(reqRes.requests || []);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Could not load friends right now.').message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(false).catch(() => {});
  }, [loadData]);

  const handleAdd = async () => {
    const trimmed = identifier.trim();
    if (!trimmed) {
      setErrorMsg('Enter a username or email address.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyId('add');
    try {
      const res = await api.addFriend(trimmed);
      feedback.haptics?.successHeavy?.();
      setNoticeMsg(res.message || 'Friend request sent.');
      setIdentifier('');
      await loadData(true);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Could not send friend request.').message);
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (reqId: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyId(reqId);
    try {
      await api.acceptFriendRequest(reqId);
      feedback.haptics?.successHeavy?.();
      setNoticeMsg('Friend request accepted.');
      await loadData(true);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Could not accept request.').message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveOrDecline = async (targetUserId: string, label: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyId(targetUserId);
    try {
      await api.removeFriend(targetUserId);
      feedback.haptics?.lightTap?.();
      setNoticeMsg(label);
      await loadData(true);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Could not update friendship.').message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <HomeButton
          reducedMotion={isReducedMotionActive}
          onPress={() => (router.canGoBack() ? router.back() : router.push('/(tabs)/leaderboard' as any))}
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Text style={[styles.backText, typography.heading]}>‹</Text>
        </HomeButton>
        <Text accessibilityRole="header" style={[styles.headerTitle, typography.heading]}>
          Friends
        </Text>
        <HomeButton
          reducedMotion={isReducedMotionActive}
          onPress={() => router.push('/(tabs)/settings' as any)}
          accessibilityLabel="Social privacy settings"
          style={styles.privacyBtn}
        >
          <Text style={[styles.privacyText, typography.label]}>Privacy</Text>
        </HomeButton>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(40, bottom + 24) }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />
        }
      >
        <View style={styles.container}>
          <View style={styles.addRow}>
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="Username or email"
              placeholderTextColor={HOME_COLORS.inkMuted}
              autoCapitalize="none"
              testID="friend-identifier-input"
              style={[styles.input, typography.body]}
            />
            <HomeButton
              reducedMotion={isReducedMotionActive}
              disabled={busyId === 'add'}
              onPress={handleAdd}
              accessibilityLabel="Send friend request"
              testID="friend-add-btn"
              style={styles.addBtn}
            >
              <Text style={[styles.addBtnText, typography.label]}>
                {busyId === 'add' ? '...' : 'Add'}
              </Text>
            </HomeButton>
          </View>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Text style={[styles.errorText, typography.body]}>{errorMsg}</Text>
            </View>
          ) : null}
          {noticeMsg ? (
            <View style={styles.noticeBanner}>
              <Text style={[styles.noticeText, typography.label]}>{noticeMsg}</Text>
            </View>
          ) : null}

          {loading ? (
            <ActivityIndicator size="large" color={HOME_COLORS.tealDome} style={styles.loader} />
          ) : (
            <>
              <Text style={[styles.sectionTitle, typography.label]}>
                PENDING REQUESTS ({requests.length})
              </Text>
              {requests.length === 0 ? (
                <Text style={[styles.emptyText, typography.body]}>No incoming requests.</Text>
              ) : (
                <View style={styles.list}>
                  {requests.map((req) => (
                    <FriendRowCard
                      key={req.id}
                      title={req.displayName}
                      subtitle={`${req.currentLeague} League`}
                      badgeText="Pending"
                      typography={typography}
                      reducedMotion={isReducedMotionActive}
                      disabled={busyId === req.id || busyId === req.userId}
                      primaryActionLabel="Accept"
                      primaryActionTestID={`friend-accept-${req.id}`}
                      onPrimaryAction={() => handleAccept(req.id)}
                      secondaryActionLabel="Decline"
                      secondaryActionTestID={`friend-decline-${req.userId}`}
                      onSecondaryAction={() => handleRemoveOrDecline(req.userId, 'Request declined.')}
                    />
                  ))}
                </View>
              )}

              <Text style={[styles.sectionTitle, typography.label]}>
                YOUR FRIENDS ({friends.length})
              </Text>
              {friends.length === 0 ? (
                <Text style={[styles.emptyText, typography.body]}>
                  Add friends by username or email to compare weekly XP.
                </Text>
              ) : (
                <View style={styles.list}>
                  {friends.map((friend) => (
                    <FriendRowCard
                      key={friend.userId}
                      title={friend.displayName}
                      subtitle={`${friend.weeklyXP} weekly XP · 🔥 ${friend.streak}d`}
                      badgeText={friend.currentLeague}
                      typography={typography}
                      reducedMotion={isReducedMotionActive}
                      disabled={busyId === friend.userId}
                      secondaryActionLabel="Remove"
                      secondaryActionTestID={`friend-remove-${friend.userId}`}
                      onSecondaryAction={() => handleRemoveOrDecline(friend.userId, 'Friend removed.')}
                    />
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME_COLORS.settingsCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: HOME_COLORS.settingsHeaderBg,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.settingsCardBorder,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: HOME_COLORS.settingsBackBtn,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { color: HOME_COLORS.inkPrimary, fontSize: 22, lineHeight: 24 },
  headerTitle: { color: HOME_COLORS.inkPrimary, fontSize: 20 },
  privacyBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: HOME_COLORS.creamSurface },
  privacyText: { color: HOME_COLORS.inkPrimary, fontSize: 12 },
  scroll: { paddingHorizontal: 16, paddingTop: 16, alignItems: 'center' },
  container: { width: '100%', maxWidth: 520, gap: 12 },
  addRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    flex: 1,
    backgroundColor: HOME_COLORS.white,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.settingsCardBorder,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
  addBtn: {
    backgroundColor: HOME_COLORS.tealDome,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  addBtnText: { color: HOME_COLORS.white, fontSize: 14 },
  errorBanner: { backgroundColor: '#FEE2E2', borderRadius: 14, padding: 12 },
  errorText: { color: '#991B1B', fontSize: 13 },
  noticeBanner: { backgroundColor: HOME_COLORS.settingsMintBadgeBg, borderRadius: 14, padding: 12 },
  noticeText: { color: HOME_COLORS.settingsMintText, fontSize: 13 },
  loader: { marginVertical: 32 },
  sectionTitle: { color: HOME_COLORS.settingsMuted, fontSize: 11, letterSpacing: 1, marginTop: 8 },
  emptyText: { color: HOME_COLORS.inkMuted, fontSize: 13 },
  list: { gap: 10 },
});
