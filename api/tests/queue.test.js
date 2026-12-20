const { Queue } = require('bullmq');
const {
  JOB_TYPES,
  REPEATABLE_SCHEDULES,
  registerJobHandler,
  enqueueJob,
  registerRepeatableJobs,
} = require('../src/config/queue');

describe('Phase 0: BullMQ Queue & Idempotency Infrastructure', () => {
  test('registers and executes a registered job handler', async () => {
    let executedPayload = null;
    registerJobHandler('TEST_JOB_TYPE', async (payload) => {
      executedPayload = payload;
    });

    const res = await enqueueJob('TEST_JOB_TYPE', { message: 'hello async' });
    expect(res.queued).toBe(true);

    // Wait for in-process mock execution tick
    await new Promise((r) => setTimeout(r, 50));
    expect(executedPayload).toEqual({ message: 'hello async' });
  });

  test('skips execution when duplicate idempotencyKey is enqueued', async () => {
    let executionCount = 0;
    registerJobHandler('IDEMPOTENT_TEST_JOB', async () => {
      executionCount++;
    });

    const key = `test_key_${Date.now()}`;
    const res1 = await enqueueJob('IDEMPOTENT_TEST_JOB', { data: 1 }, { idempotencyKey: key });
    expect(res1.queued).toBe(true);

    const res2 = await enqueueJob('IDEMPOTENT_TEST_JOB', { data: 2 }, { idempotencyKey: key });
    expect(res2.skipped).toBe(true);
    expect(res2.reason).toBe('IDEMPOTENT_DUPLICATE');
  });
});

describe('Scheduled / Repeatable BullMQ Jobs', () => {
  test('JOB_TYPES exposes all scheduled job names and keeps DECAY_SCAN compatibility', () => {
    expect(JOB_TYPES.DECAY_SCAN).toBe('DECAY_SCAN');
    expect(JOB_TYPES.DAILY_DECAY_SCAN).toBe(JOB_TYPES.DECAY_SCAN);
    expect(JOB_TYPES.DAILY_STREAK_SWEEP).toBe('DAILY_STREAK_SWEEP');
    expect(JOB_TYPES.LEAGUE_RELEGATION_CHECK).toBe('LEAGUE_RELEGATION_CHECK');
    expect(JOB_TYPES.WEEKLY_LEAGUE_RESET).toBe('WEEKLY_LEAGUE_RESET');
  });

  test('REPEATABLE_SCHEDULES defines the four UTC schedules', () => {
    expect(REPEATABLE_SCHEDULES).toEqual([
      expect.objectContaining({
        name: 'DECAY_SCAN',
        pattern: '0 14 * * *',
        tz: 'UTC',
        jobId: 'repeat:daily-decay-scan',
      }),
      expect.objectContaining({
        name: 'DAILY_STREAK_SWEEP',
        pattern: '5 0 * * *',
        tz: 'UTC',
        jobId: 'repeat:daily-streak-sweep',
      }),
      expect.objectContaining({
        name: 'LEAGUE_RELEGATION_CHECK',
        pattern: '0 18 * * 0',
        tz: 'UTC',
        jobId: 'repeat:league-relegation-check',
      }),
      expect.objectContaining({
        name: 'WEEKLY_LEAGUE_RESET',
        pattern: '0 0 * * 1',
        tz: 'UTC',
        jobId: 'repeat:weekly-league-reset',
      }),
    ]);
  });

  test('registerRepeatableJobs is a no-op in test/mock mode', async () => {
    const mockQueue = { add: jest.fn() };
    const result = await registerRepeatableJobs(mockQueue);
    expect(result).toEqual(
      expect.objectContaining({ registered: [], skipped: true })
    );
    expect(mockQueue.add).not.toHaveBeenCalled();
  });

  test('registerRepeatableJobs skips when DISABLE_REPEATABLE_JOBS=true', async () => {
    const previous = process.env.DISABLE_REPEATABLE_JOBS;
    process.env.DISABLE_REPEATABLE_JOBS = 'true';
    try {
      const mockQueue = { add: jest.fn() };
      const result = await registerRepeatableJobs(mockQueue, { force: true });
      expect(result.skipped).toBe(true);
      expect(result.registered).toEqual([]);
      expect(mockQueue.add).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.DISABLE_REPEATABLE_JOBS;
      else process.env.DISABLE_REPEATABLE_JOBS = previous;
    }
  });

  test('registerRepeatableJobs skips when no queue is available', async () => {
    const result = await registerRepeatableJobs(null, { force: true });
    expect(result).toEqual(
      expect.objectContaining({ registered: [], skipped: true })
    );
  });

  test('registers four repeatable jobs via queue.add and is idempotent on repeat calls', async () => {
    const mockQueue = { add: jest.fn().mockResolvedValue({ id: 'ok' }) };
    const first = await registerRepeatableJobs(mockQueue, { force: true });

    expect(first.skipped).toBe(false);
    expect(first.registered).toHaveLength(4);
    expect(mockQueue.add).toHaveBeenCalledTimes(4);

    const expected = [
      ['DECAY_SCAN', 'repeat:daily-decay-scan', '0 14 * * *'],
      ['DAILY_STREAK_SWEEP', 'repeat:daily-streak-sweep', '5 0 * * *'],
      ['LEAGUE_RELEGATION_CHECK', 'repeat:league-relegation-check', '0 18 * * 0'],
      ['WEEKLY_LEAGUE_RESET', 'repeat:weekly-league-reset', '0 0 * * 1'],
    ];

    expected.forEach(([name, jobId, pattern], index) => {
      expect(mockQueue.add).toHaveBeenNthCalledWith(
        index + 1,
        name,
        {},
        {
          repeat: { pattern, tz: 'UTC' },
          jobId,
          removeOnComplete: { count: 50 },
          removeOnFail: { count: 100 },
        }
      );
    });

    const second = await registerRepeatableJobs(mockQueue, { force: true });
    expect(second.skipped).toBe(true);
    expect(second.registered).toEqual([]);
    expect(mockQueue.add).toHaveBeenCalledTimes(4);
  });

  test('uses BullMQ v6 upsertJobScheduler on Queue instances without calling add', async () => {
    const fakeQueue = Object.create(Queue.prototype);
    fakeQueue.upsertJobScheduler = jest.fn().mockResolvedValue({ id: 'ok' });
    fakeQueue.add = jest.fn();

    const first = await registerRepeatableJobs(fakeQueue, { force: true });
    expect(first.skipped).toBe(false);
    expect(first.registered).toHaveLength(4);
    expect(fakeQueue.upsertJobScheduler).toHaveBeenCalledTimes(4);
    expect(fakeQueue.add).not.toHaveBeenCalled();

    const expected = [
      ['DECAY_SCAN', 'repeat:daily-decay-scan', '0 14 * * *'],
      ['DAILY_STREAK_SWEEP', 'repeat:daily-streak-sweep', '5 0 * * *'],
      ['LEAGUE_RELEGATION_CHECK', 'repeat:league-relegation-check', '0 18 * * 0'],
      ['WEEKLY_LEAGUE_RESET', 'repeat:weekly-league-reset', '0 0 * * 1'],
    ];

    expected.forEach(([name, jobId, pattern], index) => {
      expect(fakeQueue.upsertJobScheduler).toHaveBeenNthCalledWith(
        index + 1,
        jobId,
        { pattern, tz: 'UTC' },
        {
          name,
          data: {},
          opts: {
            removeOnComplete: { count: 50 },
            removeOnFail: { count: 100 },
          },
        }
      );
    });

    const second = await registerRepeatableJobs(fakeQueue, { force: true });
    expect(second.skipped).toBe(true);
    expect(second.registered).toEqual([]);
    expect(fakeQueue.upsertJobScheduler).toHaveBeenCalledTimes(4);
  });
});
