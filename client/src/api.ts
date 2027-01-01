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

export interface HistoryDayPoint {
  date: string;
  attempted: number;
  correct: number;
  accuracy: number;
  avgSpeed: number;
  rating: number;
}

export interface DailyActivityPoint {
  date: string;
  sessionCount: number;
  activeMs: number;
  xp: number;
}

export interface TopicAccuracyPoint {
  conceptId: string;
  attempted: number;
  correct: number;
}

export interface HistoryResponse {
  history?: Record<string, HistoryDayPoint[]> | any[];
  daily?: DailyActivityPoint[];
  topics?: TopicAccuracyPoint[];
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
  sprintId?: string;
  completedAt?: string;
  rated?: boolean;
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
  userAnswer: string | number | null;
  correctAnswer: string | number | null;
  explanation: string;
  timeMs: number;
  activeMs?: number;
  skill: string;
  conceptId?: string | null;
  itemId?: string;
  revision?: number;
  type?: 'mcq' | 'numerical' | 'spatial';
  prompt?: string;
  options?: string[];
  imagePath?: string | null;
  imageOptions?: string[];
  strategyTip?: string | null;
  wrongAnswerExplanations?: Record<string, string>;
}

export interface SprintHistoryItem {
  id: string;
  sprintId: string | null;
  sprintType: string;
  mode: SprintMode;
  nodeId: string | null;
  accuracy: number;
  totalQuestions: number;
  totalCorrect: number;
  xpEarned: number;
  rated: boolean;
  verified: boolean;
  completedAt: string;
}

export interface SprintHistoryResponse {
  items: SprintHistoryItem[];
  nextCursor: string | null;
}

export type ReviewFilter = 'due' | 'missed' | 'saved';

export interface ReviewItem {
  _id: string;
  userId?: string;
  itemId: string;
  revision: number;
  lastSprintId: string;
  lastQuestionId?: string | null;
  skill?: string | null;
  conceptId?: string | null;
  reason?: string | null;
  saved: boolean;
  reported: boolean;
  missed?: boolean;
  retired?: boolean;
  dueDay?: string | null;
  correctDays?: string[];
  snapshot?: SprintResult | null;
}

export interface ReviewListResponse {
  filter: ReviewFilter;
  today?: string;
  dueCount: number;
  items: ReviewItem[];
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
  unlocked?: boolean;
  availableCounts?: number[];
  playable?: boolean;
  reason?: string | null;
  accuracy?: number | null;
  completedAt?: string | null;
}

export interface PathTreeResponse {
  nodes: PathNode[];
  recommendedNodeId?: string | null;
  recommendedReason?: 'next' | 'revision' | 'mixed' | 'available';
  allCompleted?: boolean;
  availableTopics?: Array<{ id: string; topic: string; skill: SkillCategory; availableCounts: number[] }>;
  mixedPracticeAvailable?: boolean;
  stats: {
    totalNodes: number;
    completedCount: number;
    progressPercent: number;
    currentNodeId: string | null;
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
      throw toApiError(err, 'Could not load sprint. Check your connection and retry.');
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

  getSprintHistory: async (cursor?: string | null): Promise<SprintHistoryResponse> => {
    try {
      const response = await apiClient.get('/sprint/history', {
        params: cursor ? { cursor } : undefined,
      });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load sprint history.');
    }
  },

  getSprintHistoryDetail: async (sprintId: string): Promise<SprintSubmissionResponse & { verified?: boolean }> => {
    try {
      const response = await apiClient.get(`/sprint/history/${encodeURIComponent(sprintId)}`);
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load saved sprint receipt.');
    }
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
    } catch (err) {
      throw toApiError(err, 'Could not load league status.');
    }
  },

  getLeagueLeaderboard: async (
    league: LeagueTier = 'Bronze'
  ): Promise<LeagueLeaderboardResponse> => {
    try {
      const response = await apiClient.get('/leagues/leaderboard', { params: { league } });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load league leaderboard.');
    }
  },

  getFriendLeaderboard: async (): Promise<FriendLeaderboardResponse> => {
    try {
      const response = await apiClient.get('/friends/leaderboard');
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load friend leaderboard.');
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
    } catch (err) {
      throw toApiError(err, 'Could not load onboarding status.');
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

  // ─── Mistake Notebook & Review Queue ────────────────────────
  getReviewItems: async (filter: ReviewFilter = 'due'): Promise<ReviewListResponse> => {
    try {
      const response = await apiClient.get('/review', { params: { filter } });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not load review queue.');
    }
  },

  updateReviewItem: async (
    sprintId: string,
    questionId: string,
    patch: { saved?: boolean; reason?: string | null; reported?: boolean; reportNote?: string }
  ): Promise<{ item: ReviewItem }> => {
    try {
      const response = await apiClient.put(`/review/${encodeURIComponent(sprintId)}/${encodeURIComponent(questionId)}`, patch);
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not update review item.');
    }
  },

  startReviewSession: async (itemIds: string[]): Promise<SprintSession> => {
    try {
      const response = await apiClient.post('/review/start', { itemIds });
      return response.data;
    } catch (err) {
      throw toApiError(err, 'Could not start review session.');
    }
  },

};
