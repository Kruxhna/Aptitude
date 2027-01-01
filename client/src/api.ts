import axios from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { clearTokens, getTokens, saveTokens } from './services/authStorage';
import type { QuizResponseRecord } from './services/quizAnswer';

/**
 * Dynamically resolves the API Base URL:
 * 1. Explicit env var: process.env.EXPO_PUBLIC_API_URL
 * 2. Physical Android/iOS device (Expo Go / Dev Build): extract host LAN IP from Constants.expoConfig?.hostUri
 * 3. Android Emulator fallback: http://10.0.2.2:3000/api
 * 4. iOS Simulator / Web / Default: http://localhost:3000/api
 */
export function getApiBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    if (process.env.NODE_ENV === 'production' && !process.env.EXPO_PUBLIC_API_URL.startsWith('https://')) {
      throw new Error('EXPO_PUBLIC_API_URL must use HTTPS in production builds');
    }
    return process.env.EXPO_PUBLIC_API_URL;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('EXPO_PUBLIC_API_URL is required for production builds');

  if (Platform.OS === 'web') {
    return 'http://localhost:3000/api';
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest?.debuggerHost ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost;

  if (hostUri) {
    const lanIp = hostUri.split(':')[0];
    if (lanIp && lanIp !== 'localhost' && lanIp !== '127.0.0.1') {
      return `http://${lanIp}:3000/api`;
    }
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:3000/api';
  }

  return 'http://localhost:3000/api';
}

const API_URL = getApiBaseUrl();
export const BASE_HOST_URL = API_URL.replace(/\/api\/?$/, '');

export function resolveAssetUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('file://') ||
    path.startsWith('data:')
  ) {
    return path;
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_HOST_URL}${cleanPath}`;
}

const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 8000,
});

let refreshPromise: Promise<string> | null = null;
let authFailureHandler: (() => void) | null = null;
export function setAuthFailureHandler(handler: () => void) { authFailureHandler = handler; }

apiClient.interceptors?.request?.use(async (config) => {
  const { accessToken } = await getTokens();
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

apiClient.interceptors?.response?.use((response) => response, async (error) => {
  const request = error.config;
  if (error.response?.status !== 401 || !request || request._authRetried || request.url?.startsWith('/auth/')) throw error;
  request._authRetried = true;
  try {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        const { refreshToken } = await getTokens();
        if (!refreshToken) throw new Error('No refresh token');
        const response = await axios.post(`${API_URL}/auth/refresh`, { refreshToken }, { timeout: 8000 });
        await saveTokens(response.data.accessToken, response.data.refreshToken);
        return response.data.accessToken as string;
      })().finally(() => { refreshPromise = null; });
    }
    const token = await refreshPromise;
    request.headers = { ...request.headers, Authorization: `Bearer ${token}` };
    return apiClient(request);
  } catch (refreshError) {
    await clearTokens();
    authFailureHandler?.();
    throw refreshError;
  }
});

// ─── Interfaces & Types ──────────────────────────────────────────────────────

export interface UserMeResponse {
  userId?: string;
  id?: string;
  displayName?: string;
  currentStreak?: number;
  totalXp?: number;
  xpTotal?: number;
  gems?: number;
  inventory?: Array<{ itemId: string; quantity: number }>;
  activeBoosts?: Array<{ boostType: string; expiresAt: string; multiplier: number }>;
  achievements?: Array<{
    id: string;
    title?: string;
    description?: string;
    icon?: string;
    gemReward?: number;
    unlockedAt?: string;
  }>;
  timezone?: string;
  dailyGoal?: number;
  dailyXPTarget?: number;
  battleStats?: { wins: number; losses: number; draws?: number; totalBattles: number };
  socialOptOut?: { friendLeaderboard: boolean; battles: boolean; clubVisibility: boolean };
  preferences?: UserPreferences;
  elo?: Record<string, number>;
  streak?: {
    current: number;
    freezesAvailable: number;
    lastCompletedUTCDate?: string | null;
  };
  mascot?: {
    activeCostume: string;
    unlockedCostumes: string[];
  };
  lastActiveAt?: string | null;
  currentLeague?: string;
  [key: string]: any;
}

export interface ProgressResponse {
  overallElo?: number;
  skills?: Record<string, { elo: number; score?: number }>;
  [key: string]: any;
}

export interface HistoryResponse {
  history?: any[];
  [key: string]: any;
}

export type LeagueTier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Titan';

export interface LeagueThreshold {
  min: number;
  max: number | null;
}

export interface LeagueHistoryItem {
  league: LeagueTier | string;
  weekStart: string;
  weekEnd: string;
  change: 'promoted' | 'demoted' | 'same';
}

export interface CurrentLeagueResponse {
  currentLeague: LeagueTier;
  weeklyXP: number;
  nextTier: LeagueTier | null;
  progressPercent: number;
  threshold: LeagueThreshold;
  rank: number | null;
  recentHistory: LeagueHistoryItem[];
  isOfflineFallback?: boolean;
}

export interface LeagueLeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  weeklyXP: number;
  currentLeague: LeagueTier | string;
  isYou?: boolean;
  activeCostume?: string;
}

export interface LeagueLeaderboardResponse {
  league: LeagueTier | string;
  leaderboard: LeagueLeaderboardEntry[];
  isOfflineFallback?: boolean;
}

export interface FriendLeaderboardResponse {
  leaderboard: LeagueLeaderboardEntry[];
  optedOut?: boolean;
  message?: string;
  isOfflineFallback?: boolean;
}

export interface LeaderboardResponse {
  leaderboard?: any[];
  userRank?: number | null;
  currentLeague?: string;
  league?: string;
  [key: string]: any;
}

export interface UserPreferences {
  hapticsEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number; // 0–100
}

export interface Question {
  id: string;
  _id: string;
  type: 'mcq' | 'numerical' | 'spatial';
  skill: 'verbal' | 'quantitative' | 'logical' | 'spatial';
  text: string;
  prompt?: string;
  explanation?: string;
  correctAnswer?: string | number;
  options?: string[];
  imageOptions?: string[];
  imagePath?: string;
  difficulty?: number;
  parTimeSeconds?: number;
  // Learn mode fields
  strategyTip?: string | null;
  tipDuration?: number;
  tipAnimation?: 'slideUp' | 'fadeIn' | 'springIn';
  hintLevels?: { level1?: string; level2?: string; level3?: string } | null;
  wrongAnswerExplanations?: Record<string, string> | null;
  conceptId?: string | null;
}

export type SprintMode = 'learn' | 'test';

export interface SprintSession {
  id?: string;
  sprintId: string;
  type: string;
  mode: SprintMode;
  timerEnabled?: boolean;
  expiresAt?: string;
  nodeId?: string | null;
  isOfflineFallback?: boolean;
  questionCount: number;
  questions: Question[];
}

export interface SprintCheckResponse {
  correct: boolean;
  correctAnswer: string | number | null;
  explanation: string;
  wrongAnswerExplanation?: string | null;
}

export interface SprintSubmissionResponse {
  message: string;
  mode: SprintMode;
  accuracy: number;
  totalCorrect: number;
  totalQuestions: number;
  xpEarned: number;
  xpMultiplier: number;
  xpTotal: number;
  gemsEarned?: number;
  gems?: number;
  totalGems?: number;
  streak: { current: number; freezesAvailable: number; freezeUsed?: boolean; [key: string]: any };
  eloBefore: Record<string, number>;
  eloAfter: Record<string, number>;
  eloDeltas?: Record<string, number>;
  ratingDeltas?: Record<string, number>;
  results: SprintResult[];
  timingFlagged?: boolean;
  speedBonusXp?: number;
  effectiveTotalTimeMs?: number;
  pathProgressUpdate?: {
    nodeId: string;
    state: 'COMPLETED' | 'PERFECT';
    accuracy: number;
    xpEarned: number;
  } | null;
}

export interface UserProfilePatch {
  displayName?: string;
  timezone?: string;
  dailyGoal?: 10 | 20 | 30;
  socialOptOut?: {
    friendLeaderboard?: boolean;
    battles?: boolean;
    clubVisibility?: boolean;
  };
}

export interface UserProfileResponse {
  displayName: string;
  timezone: string;
  dailyGoal: number;
  dailyXPTarget: number;
  socialOptOut: {
    friendLeaderboard: boolean;
    battles: boolean;
    clubVisibility: boolean;
  };
}

export interface SprintResult {
  questionId: string;
  correct: boolean;
  userAnswer: string | number;
  correctAnswer: string | number;
  explanation: string;
  timeMs: number;
  skill: string;
  strategyTip?: string | null;
  wrongAnswerExplanations?: Record<string, string>;
}

// ─── Onboarding Types ──────────────────────────────────────────

export interface OnboardingStatus {
  placementCompleted: boolean;
  goalsSet: boolean;
  onboardingCompleted: boolean;
}

export interface PlacementQuestion {
  id: string;
  skill: string;
  prompt: string;
  options: string[];
  difficulty: number;
}

export interface PlacementSubmitResponse {
  message: string;
  initialElo: Record<string, number>;
  skillBreakdown: Record<string, { correct: boolean; prompt: string }>;
  totalCorrect: number;
  totalQuestions: number;
}

// ─── Path & DAG Types ──────────────────────────────────────────

export type NodeState = 'LOCKED' | 'CURRENT' | 'COMPLETED' | 'PERFECT' | 'REVIEW';
export type SkillCategory = 'QUANTITATIVE' | 'LOGICAL' | 'VERBAL' | 'SPATIAL';

export interface PathNode {
  id: string;
  skill: SkillCategory;
  topic: string;
  description?: string;
  questionCount: number;
  estimatedMinutes: number;
  state: NodeState;
  eloRequirement?: number;
  xpReward?: number;
  isBranch: boolean;
  branchParentId?: string;
  mergeTargetId?: string;
  position: { x: number; y: number };
  accuracy?: number | null;
  completedAt?: string | null;
}

export interface PathTreeResponse {
  nodes: PathNode[];
  stats: {
    totalNodes: number;
    completedCount: number;
    progressPercent: number;
    currentNodeId: string;
    currentTopic: string;
  };
}

// ─── Mascot & Costume Types ────────────────────────────────────

export interface CostumeItem {
  id: string;
  name: string;
  description: string;
  priceGems: number;
  icon: string;
  category: 'HEAD' | 'FACE' | 'BACK';
  slot?: 'HEAD' | 'FACE' | 'BACK';
  isUnlocked: boolean;
  isEquipped: boolean;
}

export interface CostumeCatalogResponse {
  costumes: CostumeItem[];
  activeCostume: string;
  unlockedCostumes: string[];
  gems: number;
}

export interface PurchaseCostumeResponse {
  success: boolean;
  message: string;
  item?: CostumeItem;
  unlockedCostumes: string[];
  activeCostume: string;
  gems: number;
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  priceGems: number;
  category: 'STREAK' | 'BOOST' | 'CONSUMABLE' | 'COSMETIC' | string;
  icon?: string;
  slot?: string;
  durationMs?: number;
  effect?: {
    type: string;
    amount?: number;
    boostType?: string;
    durationMinutes?: number;
    multiplier?: number;
    costumeId?: string;
  };
}

export interface ShopInventoryEntry {
  itemId: string;
  quantity: number;
}

export interface ActiveBoost {
  boostType: string;
  expiresAt: string;
  multiplier: number;
}

export interface ShopCatalogResponse {
  gems: number;
  items: ShopItem[];
  inventory: ShopInventoryEntry[];
  activeBoosts: ActiveBoost[];
  freezesAvailable: number;
  unlockedCostumes: string[];
}

export interface ShopMutationResponse {
  success: boolean;
  message?: string;
  item?: ShopItem;
  itemId?: string;
  gems: number;
  inventory: ShopInventoryEntry[];
  activeBoosts: ActiveBoost[];
  freezesAvailable?: number;
  unlockedCostumes?: string[];
  activeCostume?: string;
}

export interface SprintHintResponse {
  sprintId: string;
  questionId: string;
  mode: SprintMode;
  level: 1 | 2 | 3;
  hint: string;
  charged: boolean;
  hintsRemaining: number | null;
  eliminatedOptionIndexes: number[];
  eliminatedOptions: string[];
}

export interface FriendListItem {
  userId: string;
  displayName: string;
  xpTotal: number;
  weeklyXP: number;
  streak: number;
  currentLeague: string;
  optedOut?: boolean;
}

export interface FriendRequestItem {
  id: string;
  userId: string;
  displayName: string;
  currentLeague: string;
  createdAt?: string;
}

export interface EquipCostumeResponse {
  success: boolean;
  activeCostume: string;
  unlockedCostumes: string[];
  gems?: number;
}

// ─── Offline Fallback Sprint Generator ─────────────────────────

function createOfflineSprintFallback(type: string, mode: SprintMode = 'test'): SprintSession {
  return {
    id: `offline_sprint_${Date.now()}`,
    sprintId: `offline_sprint_${Date.now()}`,
    type,
    mode,
    isOfflineFallback: true,
    questionCount: 5,
    questions: [
      {
        id: 'off_q1',
        _id: 'off_q1',
        type: 'mcq',
        skill: 'quantitative',
        text: 'If a car travels 240 km in 3 hours, what is its average speed in m/s?',
        options: ['20 m/s', '22.2 m/s', '25 m/s', '80 m/s'],
        correctAnswer: '22.2 m/s',
        explanation: 'Speed = 240 km / 3 h = 80 km/h. Convert to m/s: 80 * (5/18) = 22.22 m/s.',
        strategyTip: 'To convert km/h to m/s quickly, multiply by 5/18.',
      },
      {
        id: 'off_q2',
        _id: 'off_q2',
        type: 'mcq',
        skill: 'verbal',
        text: 'Choose the word that is most nearly OPPOSITE in meaning to EPHEMERAL:',
        options: ['Transient', 'Permanent', 'Fleeting', 'Momentary'],
        correctAnswer: 'Permanent',
        explanation: 'Ephemeral means lasting for a very short time. The opposite is Permanent.',
        strategyTip: 'Look for root clues: "epi" (upon) + "hemera" (day) = lasting only a day.',
      },
      {
        id: 'off_q3',
        _id: 'off_q3',
        type: 'mcq',
        skill: 'logical',
        text: 'Find the missing number in the sequence: 2, 6, 12, 20, 30, ?',
        options: ['40', '42', '44', '48'],
        correctAnswer: '42',
        explanation: 'Differences are +4, +6, +8, +10, +12. So 30 + 12 = 42 (or n*(n+1)).',
        strategyTip: 'Check consecutive first and second differences in series puzzles.',
      },
      {
        id: 'off_q4',
        _id: 'off_q4',
        type: 'mcq',
        skill: 'spatial',
        text: 'A standard cube has 6 faces numbered 1 to 6. Opposite faces sum to 7. If face 3 is on top, what is on the bottom?',
        options: ['2', '4', '5', '6'],
        correctAnswer: '4',
        explanation: 'Opposite faces sum to 7. Therefore, 7 - 3 = 4.',
        strategyTip: 'On standard dice, opposite face pairs are (1,6), (2,5), (3,4).',
      },
      {
        id: 'off_q5',
        _id: 'off_q5',
        type: 'mcq',
        skill: 'quantitative',
        text: 'The price of an item is increased by 20% and then decreased by 20%. What is the net change?',
        options: ['No change', '4% increase', '4% decrease', '2% decrease'],
        correctAnswer: '4% decrease',
        explanation: 'Net change = x + y + (xy/100) = 20 - 20 - (400/100) = -4%.',
        strategyTip: 'Equal percentage increase and decrease x% always results in an x^2/100 percent decrease.',
      },
    ],
  };
}

// ─── API Client Object ───────────────────────────────────────────────────────

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: Array<{ path?: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: Array<{ path?: string; message: string }>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function toApiError(error: any, fallbackMessage: string): ApiError {
  if (error instanceof ApiError) return error;
  const response = error?.response;
  if (!response) {
    const isNetwork =
      error?.code === 'ERR_NETWORK' ||
      error?.code === 'ECONNABORTED' ||
      error?.name === 'TypeError' ||
      /network error|failed to fetch/i.test(String(error?.message || ''));
    if (isNetwork) {
      return new ApiError('Cannot reach the server. Make sure the API is running.', 0, 'NETWORK_ERROR');
    }
    return new ApiError(error?.message || fallbackMessage, 0);
  }
  const body = response.data || {};
  const details = Array.isArray(body.details) ? body.details : undefined;
  const message =
    body.error === 'Validation failed' && details?.[0]?.message
      ? details[0].message
      : body.error || fallbackMessage;
  return new ApiError(message, response.status || 0, body.code, details);
}

export const api = {
  register: async (email: string, password: string, displayName: string) => {
    let response;
    try {
      response = await apiClient.post('/auth/register', { email, password, displayName });
    } catch (err) {
      throw toApiError(err, 'Unable to create the account. Check your details and try again.');
    }
    await saveTokens(response.data.accessToken, response.data.refreshToken);
    return response.data;
  },
  login: async (email: string, password: string) => {
    let response;
    try {
      response = await apiClient.post('/auth/login', { email, password });
    } catch (err) {
      throw toApiError(err, 'Unable to sign in. Check your details and try again.');
    }
    await saveTokens(response.data.accessToken, response.data.refreshToken);
    return response.data;
  },
  logout: async () => {
    const { refreshToken } = await getTokens();
    try { if (refreshToken) await axios.post(`${API_URL}/auth/logout`, { refreshToken }, { timeout: 8000 }); }
    finally { await clearTokens(); }
  },
  getUserMe: async (): Promise<UserMeResponse> => {
    const response = await apiClient.get('/users/me');
    return response.data;
  },

  updateUserProfile: async (patch: UserProfilePatch): Promise<UserProfileResponse> => {
    const response = await apiClient.patch('/users/profile', patch);
    return response.data;
  },

  getSprint: async (
    type: string,
    mode: SprintMode = 'test',
    nodeId?: string
  ): Promise<SprintSession> => {
    try {
      const params: Record<string, string> = { type, mode };
      if (nodeId) params.nodeId = nodeId;
      const response = await apiClient.get('/sprint', { params });
      return response.data;
    } catch (err) {
      console.warn('[api.getSprint] Failed to fetch remote sprint. Serving offline fallback quiz:', err);
      return createOfflineSprintFallback(type, mode);
    }
  },

  submitSprint: async (
    payload: {
      sprintId: string;
      responses: QuizResponseRecord[];
    },
    idempotencyKey?: string
  ): Promise<SprintSubmissionResponse> => {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
    const response = await apiClient.post('/sprint/submit', payload, { headers });
    return response.data;
  },

  checkSprintAnswer: async (payload: {
    sprintId: string;
    questionId: string;
    answer: QuizResponseRecord['answer'];
  }): Promise<SprintCheckResponse> => {
    try {
      const response = await apiClient.post('/sprint/check', payload);
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not verify answer right now.');
    }
  },

  requestHint: async (
    payload: { sprintId: string; questionId: string; level: 1 | 2 | 3 },
    idempotencyKey?: string
  ): Promise<SprintHintResponse> => {
    const headers = idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;
    try {
      const response = await apiClient.post('/sprint/hint', payload, { headers });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load hint right now.');
    }
  },

  getProgress: async () => {
    const response = await apiClient.get('/analytics/progress');
    return response.data;
  },

  getHistory: async () => {
    const response = await apiClient.get('/analytics/history');
    return response.data;
  },

  getLeaderboard: async (): Promise<LeaderboardResponse> => {
    const response = await apiClient.get('/leaderboard');
    return response.data;
  },

  getCurrentLeague: async (): Promise<CurrentLeagueResponse> => {
    try {
      const response = await apiClient.get('/leagues/current');
      return response.data;
    } catch {
      return {
        currentLeague: 'Bronze',
        weeklyXP: 18,
        nextTier: 'Silver',
        progressPercent: 12,
        threshold: { min: 0, max: 50 },
        rank: 3,
        recentHistory: [],
        isOfflineFallback: true,
      };
    }
  },

  getLeagueLeaderboard: async (
    league: LeagueTier = 'Bronze'
  ): Promise<LeagueLeaderboardResponse> => {
    try {
      const response = await apiClient.get('/leagues/leaderboard', { params: { league } });
      return response.data;
    } catch {
      return {
        league,
        isOfflineFallback: true,
        leaderboard: [
          { rank: 1, userId: 'offline_lb_1', displayName: 'Vineet', weeklyXP: 48, currentLeague: league },
          { rank: 2, userId: 'offline_lb_2', displayName: 'Priya', weeklyXP: 39, currentLeague: league },
          { rank: 3, userId: 'offline_lb_3', displayName: 'You', weeklyXP: 28, currentLeague: league, isYou: true },
          { rank: 4, userId: 'offline_lb_4', displayName: 'Alex', weeklyXP: 21, currentLeague: league },
          { rank: 5, userId: 'offline_lb_5', displayName: 'Riya', weeklyXP: 14, currentLeague: league },
        ],
      };
    }
  },

  getFriendLeaderboard: async (): Promise<FriendLeaderboardResponse> => {
    try {
      const response = await apiClient.get('/friends/leaderboard');
      return response.data;
    } catch {
      return {
        isOfflineFallback: true,
        leaderboard: [
          { rank: 1, userId: 'offline_fr_1', displayName: 'Priya', weeklyXP: 44, currentLeague: 'Silver' },
          { rank: 2, userId: 'offline_fr_2', displayName: 'You', weeklyXP: 28, currentLeague: 'Bronze', isYou: true },
          { rank: 3, userId: 'offline_fr_3', displayName: 'Karan', weeklyXP: 19, currentLeague: 'Bronze' },
        ],
      };
    }
  },

  // ─── User Preferences ──────────────────────────────────────
  getPreferences: async (): Promise<{ preferences: UserPreferences }> => {
    try {
      const response = await apiClient.get('/users/preferences');
      return response.data;
    } catch {
      return {
        preferences: { hapticsEnabled: true, soundEnabled: true, soundVolume: 70 },
      };
    }
  },

  updatePreferences: async (
    patch: Partial<UserPreferences>
  ): Promise<{ preferences: UserPreferences }> => {
    const response = await apiClient.put('/users/preferences', patch);
    return response.data;
  },

  // ─── Onboarding ────────────────────────────────────────────
  getOnboardingStatus: async (): Promise<OnboardingStatus> => {
    try {
      const response = await apiClient.get('/onboarding/status');
      return response.data;
    } catch {
      return { placementCompleted: true, goalsSet: true, onboardingCompleted: true };
    }
  },

  startPlacement: async (): Promise<{ sessionId: string }> => {
    const response = await apiClient.post('/onboarding/placement/start');
    return response.data;
  },

  getPlacementQuestions: async (): Promise<{ questions: PlacementQuestion[]; totalCount: number }> => {
    const response = await apiClient.get('/onboarding/placement/questions');
    return response.data;
  },

  submitPlacement: async (payload: {
    sessionId: string;
    answers: { questionId: string; selectedIndex: number; timeMs?: number }[];
  }): Promise<PlacementSubmitResponse> => {
    const response = await apiClient.post('/onboarding/placement/submit', payload);
    return response.data;
  },

  saveGoal: async (dailyGoal: number): Promise<{ ok: boolean }> => {
    const response = await apiClient.post('/onboarding/goals', { dailyGoal });
    return response.data;
  },

  completeOnboarding: async (): Promise<{ ok: boolean }> => {
    const response = await apiClient.patch('/onboarding/tutorial/complete');
    return response.data;
  },

  // ─── Mascot & Costumes ──────────────────────────────────────
  getCostumeCatalog: async (): Promise<CostumeCatalogResponse> => {
    const response = await apiClient.get('/mascot/costumes');
    return response.data;
  },

  purchaseCostume: async (costumeId: string): Promise<PurchaseCostumeResponse> => {
    const response = await apiClient.post('/mascot/costumes/purchase', { costumeId });
    return response.data;
  },

  equipCostume: async (costumeId: string): Promise<EquipCostumeResponse> => {
    const response = await apiClient.post('/mascot/costumes/equip', { costumeId });
    return response.data;
  },

  // ─── Shop & Boosts ──────────────────────────────────────────
  getShopCatalog: async (): Promise<ShopCatalogResponse> => {
    try {
      const response = await apiClient.get('/shop/catalog');
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load shop catalog.');
    }
  },

  buyShopItem: async (itemId: string, idempotencyKey?: string): Promise<ShopMutationResponse> => {
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    try {
      const response = await apiClient.post('/shop/buy-item', { itemId }, { headers });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not complete purchase.');
    }
  },

  activateBoost: async (itemId: string, idempotencyKey?: string): Promise<ShopMutationResponse> => {
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    try {
      const response = await apiClient.post('/shop/activate-boost', { itemId }, { headers });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not activate boost.');
    }
  },

  // ─── Friends & Social ──────────────────────────────────────
  getFriendsList: async (): Promise<{ friends: FriendListItem[] }> => {
    try {
      const response = await apiClient.get('/friends/list');
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load friends.');
    }
  },

  getFriendRequests: async (): Promise<{ requests: FriendRequestItem[] }> => {
    try {
      const response = await apiClient.get('/friends/requests');
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load friend requests.');
    }
  },

  addFriend: async (identifier: string): Promise<{ message: string; friendRequest?: any }> => {
    try {
      const response = await apiClient.post('/friends/add', { identifier });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not send friend request.');
    }
  },

  acceptFriendRequest: async (friendRequestId: string): Promise<{ message: string; status: string }> => {
    try {
      const response = await apiClient.post('/friends/accept', { friendRequestId });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not accept friend request.');
    }
  },

  removeFriend: async (friendId: string): Promise<{ message: string }> => {
    try {
      const response = await apiClient.delete(`/friends/${friendId}`);
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not remove friend.');
    }
  },

  // ─── Push Notifications ────────────────────────────────────
  registerPushToken: async (pushToken: string): Promise<{ success: boolean }> => {
    const response = await apiClient.post('/notifications/register-token', { pushToken });
    return response.data;
  },

  unregisterPushToken: async (pushToken: string): Promise<{ success: boolean }> => {
    const response = await apiClient.delete('/notifications/unregister-token', { data: { pushToken } });
    return response.data;
  },

  // ─── Learning Path / DAG ────────────────────────────────────
  getPathTree: async (): Promise<PathTreeResponse> => {
    const response = await apiClient.get('/path/tree');
    return response.data;
  },

};
