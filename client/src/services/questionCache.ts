import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Question } from '../api';

const QUESTION_CACHE_KEY = '@gate_aptitude_question_cache_buffer_v1';
const SQLITE_DB_NAME = 'gate_aptitude_cache.db';
export const QUESTION_SCHEMA_VERSION = 'v1.2.0';
const CACHE_CAPACITY = 50;

interface CachedQuestionEntry {
  question: Question;
  cachedAt: number;
  schemaVersion: string;
}

interface QuestionCacheState {
  version: string;
  questions: Record<string, CachedQuestionEntry>;
  lastRefreshedAt: number;
}

let sqliteDbPromise: Promise<any | null> | null = null;

async function getSqliteDb(): Promise<any | null> {
  if (Platform.OS === 'web') return null;
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      try {
        const SQLite = require('expo-sqlite');
        if (typeof SQLite?.openDatabaseAsync !== 'function') return null;
        const db = await SQLite.openDatabaseAsync(SQLITE_DB_NAME);
        await db.execAsync(
          'CREATE TABLE IF NOT EXISTS cache_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);' +
            'CREATE TABLE IF NOT EXISTS cached_questions (id TEXT PRIMARY KEY NOT NULL, skill TEXT, payload TEXT NOT NULL, cached_at INTEGER NOT NULL, schema_version TEXT NOT NULL);'
        );
        const row = await db.getFirstAsync(
          'SELECT value FROM cache_meta WHERE key = ?',
          ['schema_version']
        );
        if (row?.value !== QUESTION_SCHEMA_VERSION) {
          await db.execAsync('DELETE FROM cached_questions;');
          await db.runAsync(
            'INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)',
            ['schema_version', QUESTION_SCHEMA_VERSION]
          );
        }
        return db;
      } catch {
        return null;
      }
    })();
  }
  return sqliteDbPromise;
}

/**
 * Initialize SQLite question cache with schema/content version tracking.
 * Ranked scoring remains strictly server-authoritative; cache is read-only prefetch.
 */
export async function initQuestionCache(): Promise<{ backend: 'sqlite' | 'async-storage'; version: string }> {
  const db = await getSqliteDb();
  if (db) {
    return { backend: 'sqlite', version: QUESTION_SCHEMA_VERSION };
  }
  await loadQuestionCache();
  return { backend: 'async-storage', version: QUESTION_SCHEMA_VERSION };
}

export async function loadQuestionCache(): Promise<QuestionCacheState> {
  try {
    const raw = await AsyncStorage.getItem(QUESTION_CACHE_KEY);
    if (!raw) {
      return { version: QUESTION_SCHEMA_VERSION, questions: {}, lastRefreshedAt: 0 };
    }

    const state: QuestionCacheState = JSON.parse(raw);
    if (state.version !== QUESTION_SCHEMA_VERSION) {
      await AsyncStorage.removeItem(QUESTION_CACHE_KEY);
      return { version: QUESTION_SCHEMA_VERSION, questions: {}, lastRefreshedAt: 0 };
    }

    return state;
  } catch (err) {
    console.warn('[QuestionCache] Error loading question cache:', err);
    return { version: QUESTION_SCHEMA_VERSION, questions: {}, lastRefreshedAt: 0 };
  }
}

export async function cacheQuestions(newQuestions: Question[]): Promise<void> {
  const now = Date.now();
  const db = await getSqliteDb();
  if (db) {
    try {
      for (const q of newQuestions) {
        const qId = q.id || q._id;
        if (!qId) continue;
        await db.runAsync(
          'INSERT OR REPLACE INTO cached_questions (id, skill, payload, cached_at, schema_version) VALUES (?, ?, ?, ?, ?)',
          [qId, q.skill || null, JSON.stringify(q), now, QUESTION_SCHEMA_VERSION]
        );
      }
      await db.runAsync(
        'DELETE FROM cached_questions WHERE id NOT IN (SELECT id FROM cached_questions ORDER BY cached_at DESC LIMIT ?)',
        [CACHE_CAPACITY]
      );
      return;
    } catch (err) {
      console.warn('[QuestionCache] SQLite write failed, falling back:', err);
    }
  }

  try {
    const state = await loadQuestionCache();
    for (const q of newQuestions) {
      const qId = q.id || q._id;
      if (qId) {
        state.questions[qId] = {
          question: q,
          cachedAt: now,
          schemaVersion: QUESTION_SCHEMA_VERSION,
        };
      }
    }

    const entries = Object.entries(state.questions);
    if (entries.length > CACHE_CAPACITY) {
      entries.sort((a, b) => b[1].cachedAt - a[1].cachedAt);
      state.questions = Object.fromEntries(entries.slice(0, CACHE_CAPACITY));
    }

    state.lastRefreshedAt = now;
    await AsyncStorage.setItem(QUESTION_CACHE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('[QuestionCache] Error saving questions to cache:', err);
  }
}

export async function getCachedQuestions(skill?: string, count: number = 5): Promise<Question[]> {
  const db = await getSqliteDb();
  if (db) {
    try {
      let rows = skill
        ? await db.getAllAsync(
            'SELECT payload FROM cached_questions WHERE LOWER(skill) = LOWER(?) ORDER BY cached_at DESC LIMIT ?',
            [skill, count]
          )
        : [];
      if (!rows || rows.length === 0) {
        rows = await db.getAllAsync(
          'SELECT payload FROM cached_questions ORDER BY cached_at DESC LIMIT ?',
          [count]
        );
      }
      return (rows || []).map((r: any) => JSON.parse(r.payload));
    } catch {
      // Fall through to AsyncStorage
    }
  }

  try {
    const state = await loadQuestionCache();
    const all = Object.values(state.questions).map((e) => e.question);
    let filtered = skill
      ? all.filter((q) => q.skill?.toLowerCase() === skill.toLowerCase())
      : all;
    if (filtered.length === 0) filtered = all;
    return filtered.slice(0, count);
  } catch {
    return [];
  }
}

export async function clearQuestionCache(): Promise<void> {
  const db = await getSqliteDb();
  if (db) {
    try {
      await db.execAsync('DELETE FROM cached_questions;');
    } catch {
      // Ignore SQLite clear failure
    }
  }
  await AsyncStorage.removeItem(QUESTION_CACHE_KEY);
}
