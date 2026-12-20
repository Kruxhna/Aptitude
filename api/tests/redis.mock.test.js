process.env.MOCK_REDIS = 'true';

const redis = require('../src/config/redis');

describe('MockRedis ZSET Operations', () => {
  beforeEach(async () => {
    await redis.flushdb();
  });

  test('zadd inserts single and multi-pair members and counts only newly added members', async () => {
    const addedFirst = await redis.zadd('league:Bronze', 10, 'u1');
    expect(addedFirst).toBe(1);

    const addedBatch = await redis.zadd('league:Bronze', 20, 'u1', 30, 'u2', 15, 'u3');
    expect(addedBatch).toBe(2); // u1 was updated, u2 and u3 were newly added

    expect(await redis.zscore('league:Bronze', 'u1')).toBe('20');
    expect(await redis.zcard('league:Bronze')).toBe(3);
  });

  test('zincrby creates missing keys/members, increments accurately, and updates ordering', async () => {
    expect(await redis.zincrby('league:Bronze', 25, 'u1')).toBe('25');
    expect(await redis.zincrby('league:Bronze', 15, 'u2')).toBe('15');
    expect(await redis.zincrby('league:Bronze', 30, 'u2')).toBe('45');

    const top = await redis.zrevrange('league:Bronze', 0, -1, 'WITHSCORES');
    expect(top).toEqual(['u2', '45', 'u1', '25']);
  });

  test('zrevrange handles full range, sub-ranges, negative indices, out-of-bounds, and missing keys', async () => {
    expect(await redis.zrevrange('missing:zset', 0, -1)).toEqual([]);

    await redis.zadd('scores', 10, 'a', 20, 'b', 30, 'c', 30, 'd');

    // Descending score, tie-break lexicographically descending ('d' before 'c')
    expect(await redis.zrevrange('scores', 0, -1)).toEqual(['d', 'c', 'b', 'a']);
    expect(await redis.zrevrange('scores', 1, 2)).toEqual(['c', 'b']);
    expect(await redis.zrevrange('scores', -2, -1)).toEqual(['b', 'a']);
    expect(await redis.zrevrange('scores', -10, 1)).toEqual(['d', 'c']);
    expect(await redis.zrevrange('scores', 3, 1)).toEqual([]);
    expect(await redis.zrevrange('scores', 10, 20)).toEqual([]);
    expect(await redis.zrevrange('scores', 0, 1, 'withscores')).toEqual(['d', '30', 'c', '30']);
  });

  test('zrevrank returns 0-based descending rank and null for missing keys or members', async () => {
    expect(await redis.zrevrank('missing:zset', 'u1')).toBeNull();

    await redis.zadd('ranks', 100, 'alice', 250, 'bob', 150, 'carol');
    expect(await redis.zrevrank('ranks', 'bob')).toBe(0);
    expect(await redis.zrevrank('ranks', 'carol')).toBe(1);
    expect(await redis.zrevrank('ranks', 'alice')).toBe(2);
    expect(await redis.zrevrank('ranks', 'unknown')).toBeNull();
  });

  test('zcard and zrem accurately track cardinality, remove members, and clean up empty sets', async () => {
    expect(await redis.zcard('missing:zset')).toBe(0);

    await redis.zadd('team', 10, 'm1', 20, 'm2', 30, 'm3');
    expect(await redis.zcard('team')).toBe(3);

    expect(await redis.zrem('team', 'm2', 'nonexistent')).toBe(1);
    expect(await redis.zcard('team')).toBe(2);
    expect(await redis.zrevrank('team', 'm1')).toBe(1);
    expect(await redis.zrevrank('team', 'm2')).toBeNull();

    expect(await redis.zrem('team', ['m1', 'm3'])).toBe(2);
    expect(await redis.zcard('team')).toBe(0);
    expect(await redis.exists('team')).toBe(0);
  });

  test('pipeline executes zincrby, zadd, zrem, and zscore in sequence', async () => {
    const pipeline = redis.pipeline();
    pipeline.zadd('pipe:zset', 10, 'u1', 20, 'u2');
    pipeline.zincrby('pipe:zset', 15, 'u1');
    pipeline.zrem('pipe:zset', 'u2');
    pipeline.zscore('pipe:zset', 'u1');
    const results = await pipeline.exec();

    expect(results).toEqual([
      [null, 2],
      [null, '25'],
      [null, 1],
      [null, '25'],
    ]);
  });
});
