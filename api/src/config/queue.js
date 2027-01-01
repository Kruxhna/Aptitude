const { Queue, Worker } = require('bullmq');
const redisClient = require('./redis');

const QUEUE_NAME = 'aptitude_async_jobs';

// Job types enum
const JOB_TYPES = {
  ACHIEVEMENT_EVAL: 'ACHIEVEMENT_EVAL',
  DECAY_SCAN: 'DECAY_SCAN',
  DAILY_DECAY_SCAN: 'DECAY_SCAN',
  DAILY_STREAK_SWEEP: 'DAILY_STREAK_SWEEP',
  NOTIFICATION_DISPATCH: 'NOTIFICATION_DISPATCH',
  SPRINT_EVALUATION: 'SPRINT_EVALUATION',
  LEAGUE_RELEGATION_CHECK: 'LEAGUE_RELEGATION_CHECK',
  WEEKLY_LEAGUE_RESET: 'WEEKLY_LEAGUE_RESET',
};

// Repeatable UTC schedules registered on server startup.
const REPEATABLE_SCHEDULES = [
  {
    name: JOB_TYPES.DECAY_SCAN,
    jobId: 'repeat:daily-decay-scan',
    pattern: '0 14 * * *',
    tz: 'UTC',
  },
  {
    name: JOB_TYPES.DAILY_STREAK_SWEEP,
    jobId: 'repeat:daily-streak-sweep',
    pattern: '5 * * * *',
    tz: 'UTC',
  },
  {
    name: JOB_TYPES.LEAGUE_RELEGATION_CHECK,
    jobId: 'repeat:league-relegation-check',
    pattern: '0 18 * * 0',
    tz: 'UTC',
  },
  {
    name: JOB_TYPES.WEEKLY_LEAGUE_RESET,
    jobId: 'repeat:weekly-league-reset',
    pattern: '0 0 * * 1',
    tz: 'UTC',
  },
];

// Handlers registry
const handlers = new Map();

/**
 * Register a handler function for a specific job type.
 * @param {string} type - Job type from JOB_TYPES
 * @param {Function} handler - Async function(payload, jobMeta) => Promise<any>
 */
function registerJobHandler(type, handler) {
  handlers.set(type, handler);
}

// Fallback in-process runner for testing or when Redis is in Mock mode
let bullQueue = null;
let bullWorker = null;

const isMock = process.env.MOCK_REDIS === 'true' || process.env.NODE_ENV === 'test';

function getRedisConnectionOptions() {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  const url = new URL(redisUrl);
  return {
    host: url.hostname || 'localhost',
    port: parseInt(url.port || '6379', 10),
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
}

/**
 * Process a single BullMQ job object.
 * Resolves the job type from data.type (enqueueJob contract) or job.name
 * (repeatable scheduler jobs).
 */
async function processJob(job) {
  const data = job?.data || {};
  const type = data.type || job?.name;
  const payload = data.payload || {};
  const idempotencyKey = data.idempotencyKey || null;
  const handler = handlers.get(type);

  if (!handler) {
    console.warn(`[QueueWorker] No handler registered for job type: ${type}`);
    return { skipped: true, reason: 'UNKNOWN_JOB_TYPE', type };
  }

  return await handler(payload, {
    jobId: job?.id,
    idempotencyKey,
    type,
  });
}

/**
 * Initialize BullMQ Queue and Worker (or mock runner)
 */
function initQueue() {
  if (isMock) {
    console.log('✓ BullMQ: Initialized with In-Process async runner (Mock/Test mode)');
    return;
  }

  try {
    const connection = getRedisConnectionOptions();

    bullQueue = new Queue(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });

    bullWorker = new Worker(
      QUEUE_NAME,
      async (job) => processJob(job),
      { connection, concurrency: 5 }
    );

    bullWorker.on('failed', (job, err) => {
      console.error(
        `[QueueWorker] Job ${job?.id} (${job?.data?.type || job?.name}) failed:`,
        err.message
      );
    });

    console.log('✓ BullMQ Queue & Worker initialized successfully');
  } catch (err) {
    console.warn('⚠️ BullMQ failed to initialize with Redis. Using fallback runner:', err.message);
    bullQueue = null;
    bullWorker = null;
  }
}

/**
 * Register all repeatable UTC schedules idempotently.
 * Safe no-op in test / mock mode unless explicitly forced with an injected queue.
 *
 * BullMQ v6 removed `repeat` from Queue.add in favor of upsertJobScheduler;
 * we use upsertJobScheduler when available and fall back to Queue.add repeat
 * for older queue instances / test mocks.
 */
const registeredByQueue = new WeakMap();

async function registerRepeatableJobs(queueInstance = bullQueue, options = {}) {
  const force = options.force === true;
  const testOrMockMode =
    isMock || process.env.NODE_ENV === 'test' || process.env.MOCK_REDIS === 'true';

  if (process.env.DISABLE_REPEATABLE_JOBS === 'true') {
    return { registered: [], skipped: true };
  }

  if (!force && testOrMockMode) {
    return { registered: [], skipped: true };
  }

  if (!queueInstance) {
    return { registered: [], skipped: true };
  }

  if (!registeredByQueue.has(queueInstance)) {
    registeredByQueue.set(queueInstance, new Set());
  }
  const alreadyRegistered = registeredByQueue.get(queueInstance);
  const pendingSchedules = REPEATABLE_SCHEDULES.filter(
    (schedule) => !alreadyRegistered.has(schedule.jobId)
  );

  if (pendingSchedules.length === 0) {
    return { registered: [], skipped: true };
  }

  const registered = [];

  for (const schedule of pendingSchedules) {
    const repeat = { pattern: schedule.pattern, tz: schedule.tz };
    const jobOptions = {
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 100 },
    };

    // BullMQ v6 removed repeatable scheduling from Queue.add in favor of
    // upsertJobScheduler. Use it for genuine BullMQ Queue instances, and the
    // documented add({ repeat }) contract for mocks / older queues.
    if (queueInstance instanceof Queue && typeof queueInstance.upsertJobScheduler === 'function') {
      await queueInstance.upsertJobScheduler(
        schedule.jobId,
        repeat,
        {
          name: schedule.name,
          data: {},
          opts: jobOptions,
        }
      );
    } else {
      await queueInstance.add(
        schedule.name,
        {},
        {
          repeat,
          jobId: schedule.jobId,
          removeOnComplete: jobOptions.removeOnComplete,
          removeOnFail: jobOptions.removeOnFail,
        }
      );
    }

    alreadyRegistered.add(schedule.jobId);
    registered.push({
      name: schedule.name,
      jobId: schedule.jobId,
      pattern: schedule.pattern,
      tz: schedule.tz,
    });
  }

  return { registered, skipped: false };
}

/**
 * Enqueue a job according to the standard contract: { type, payload, idempotencyKey }
 * @param {string} type - Job type
 * @param {object} payload - Job payload
 * @param {object} options - Optional parameters (e.g. { idempotencyKey, delay })
 */
async function enqueueJob(type, payload = {}, options = {}) {
  const { idempotencyKey, delay, repeat } = options;
  const jobData = {
    type,
    payload,
    idempotencyKey: idempotencyKey || null,
    createdAt: Date.now(),
  };

  // BullMQ atomically deduplicates by jobId. Never claim work before add() succeeds.
  if (!bullQueue && idempotencyKey) {
    const cacheKey = `job_idempotency:${idempotencyKey}`;
    const alreadyProcessed = await redisClient.get(cacheKey);
    if (alreadyProcessed) {
      console.log(`[Queue] IdempotencyKey ${idempotencyKey} already processed. Skipping.`);
      return { skipped: true, reason: 'IDEMPOTENT_DUPLICATE' };
    }
    // Mark as pending/claimed with 1 hour TTL
    await redisClient.set(cacheKey, 'claimed', 'EX', 3600);
  }

  if (bullQueue) {
    const job = await bullQueue.add(type, jobData, {
      jobId: idempotencyKey || undefined,
      delay,
      repeat,
    });
    return { id: job.id, type, queued: true };
  }

  // Fallback in-process runner (Mock / Test mode)
  process.nextTick(async () => {
    try {
      const handler = handlers.get(type);
      if (handler) {
        await handler(payload, { jobId: `mock_${Date.now()}`, idempotencyKey, type });
      } else {
        console.warn(`[MockQueue] No handler registered for job type: ${type}`);
      }
    } catch (err) {
      console.error(`[MockQueue] Error executing job ${type}:`, err.message);
    }
  });

  return { id: `mock_${Date.now()}`, type, queued: true, mock: true };
}

/**
 * Graceful shutdown
 */
async function closeQueue() {
  if (bullWorker) {
    await bullWorker.close();
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close();
    bullQueue = null;
  }
}

module.exports = {
  JOB_TYPES,
  REPEATABLE_SCHEDULES,
  registerJobHandler,
  processJob,
  initQueue,
  registerRepeatableJobs,
  enqueueJob,
  closeQueue,
};
