const Redis = require('ioredis');

class MockRedis {
  constructor() {
    this.store = new Map();
    this.zsets = new Map();
    console.log('✓ Redis: Using In-Memory Mock client');
  }

  _getSortedEntries(key) {
    const zset = this.zsets.get(key);
    if (!zset || zset.size === 0) return [];
    // Sort score descending, breaking ties lexicographically by member descending (Redis ZREVRANGE semantics).
    return [...zset.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      if (b[0] === a[0]) return 0;
      return b[0] > a[0] ? 1 : -1;
    });
  }

  get isMock() { return true; }

  async get(key) {
    const item = this.store.get(key);
    if (!item) return null;
    if (item.expiry && Date.now() > item.expiry) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  async set(key, value, ...args) {
    let expiry = null;
    let nx = false;
    for (let i = 0; i < args.length; i++) {
      const flag = String(args[i]).toUpperCase();
      if (flag === 'EX' && args[i + 1] !== undefined) {
        expiry = Date.now() + Number(args[i + 1]) * 1000;
        i += 1;
      } else if (flag === 'PX' && args[i + 1] !== undefined) {
        expiry = Date.now() + Number(args[i + 1]);
        i += 1;
      } else if (flag === 'NX') {
        nx = true;
      }
    }

    if (nx) {
      const existing = this.store.get(key);
      if (existing && (!existing.expiry || Date.now() <= existing.expiry)) {
        return null;
      }
      if (existing) this.store.delete(key);
    }

    this.store.set(key, { value, expiry });
    return 'OK';
  }

  async clearActiveSprint(key, sprintId) {
    const value = this.store.get(key)?.value;
    if (!value || JSON.parse(value).sprintId !== sprintId) return 0;
    return this.del(key);
  }

  async del(key) {
    const deletedStore = this.store.delete(key);
    const deletedZset = this.zsets.delete(key);
    return (deletedStore || deletedZset) ? 1 : 0;
  }

  async flushdb() {
    this.store.clear();
    this.zsets.clear();
    return 'OK';
  }

  async flushall() {
    return this.flushdb();
  }

  async incr(key) {
    const current = await this.get(key);
    const num = (parseInt(current, 10) || 0) + 1;
    const existing = this.store.get(key);
    this.store.set(key, { value: num.toString(), expiry: existing?.expiry || null });
    return num;
  }

  async expire(key, seconds) {
    const existing = this.store.get(key);
    if (existing) {
      existing.expiry = Date.now() + seconds * 1000;
      return 1;
    }
    return this.zsets.has(key) ? 1 : 0;
  }

  async zadd(key, ...args) {
    const flatArgs = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    if (flatArgs.length < 2) return 0;

    let zset = this.zsets.get(key);
    if (!zset) {
      zset = new Map();
      this.zsets.set(key, zset);
    }

    const greaterOnly = flatArgs[0] === 'GT';
    let added = 0;
    for (let i = greaterOnly ? 1 : 0; i + 1 < flatArgs.length; i += 2) {
      const score = Number(flatArgs[i]);
      const member = String(flatArgs[i + 1]);
      if (!Number.isFinite(score)) continue;
      if (!zset.has(member)) added += 1;
      if (!greaterOnly || !zset.has(member) || score > zset.get(member)) zset.set(member, score);
    }
    return added;
  }

  async zincrby(key, increment, member) {
    const inc = Number(increment);
    const m = String(member);
    let zset = this.zsets.get(key);
    if (!zset) {
      zset = new Map();
      this.zsets.set(key, zset);
    }
    const prev = zset.get(m) ?? 0;
    const next = prev + (Number.isFinite(inc) ? inc : 0);
    zset.set(m, next);
    return String(next);
  }

  _sliceRange(entries, start, stop, withScores) {
    const len = entries.length;
    if (len === 0) return [];

    let s = Number(start);
    let e = Number(stop);
    if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
    if (s < 0) s = Math.max(0, len + s);
    if (e < 0) e = len + e;
    e = Math.min(len - 1, e);
    if (s > e || s >= len || e < 0) return [];

    const slice = entries.slice(s, e + 1);
    const includeScores = typeof withScores === 'string' && withScores.toUpperCase() === 'WITHSCORES';
    if (!includeScores) return slice.map(([m]) => m);

    const out = [];
    for (const [m, sc] of slice) {
      out.push(m, String(sc));
    }
    return out;
  }

  async zrevrange(key, start, stop, withScores) {
    return this._sliceRange(this._getSortedEntries(key), start, stop, withScores);
  }

  async zrange(key, start, stop, withScores) {
    const entries = this._getSortedEntries(key).reverse();
    return this._sliceRange(entries, start, stop, withScores);
  }

  async zrevrank(key, member) {
    const entries = this._getSortedEntries(key);
    const m = String(member);
    const idx = entries.findIndex(([entryMember]) => entryMember === m);
    return idx >= 0 ? idx : null;
  }

  async zscore(key, member) {
    const zset = this.zsets.get(key);
    if (!zset) return null;
    const m = String(member);
    return zset.has(m) ? String(zset.get(m)) : null;
  }

  async zcard(key) {
    return this.zsets.get(key)?.size ?? 0;
  }

  async zrem(key, ...members) {
    const zset = this.zsets.get(key);
    if (!zset) return 0;
    const list = members.flat();
    let removed = 0;
    for (const member of list) {
      if (zset.delete(String(member))) removed += 1;
    }
    if (zset.size === 0) this.zsets.delete(key);
    return removed;
  }

  async zremrangebyrank(key, start, stop) {
    const zset = this.zsets.get(key);
    if (!zset || zset.size === 0) return 0;
    const ascending = this._getSortedEntries(key).reverse();
    const len = ascending.length;

    let s = Number(start);
    let e = Number(stop);
    if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
    if (s < 0) s = Math.max(0, len + s);
    if (e < 0) e = len + e;
    e = Math.min(len - 1, e);
    if (s > e || s >= len || e < 0) return 0;

    let removed = 0;
    for (const [member] of ascending.slice(s, e + 1)) {
      if (zset.delete(member)) removed += 1;
    }
    if (zset.size === 0) this.zsets.delete(key);
    return removed;
  }

  pipeline() {
    const commands = [];
    const self = this;
    return {
      zadd(key, ...args) {
        commands.push(() => self.zadd(key, ...args));
        return this;
      },
      zincrby(key, inc, member) {
        commands.push(() => self.zincrby(key, inc, member));
        return this;
      },
      zrem(key, ...members) {
        commands.push(() => self.zrem(key, ...members));
        return this;
      },
      zremrangebyrank(key, start, stop) {
        commands.push(() => self.zremrangebyrank(key, start, stop));
        return this;
      },
      zscore(key, member) {
        commands.push(() => self.zscore(key, member));
        return this;
      },
      del(key) {
        commands.push(() => self.del(key));
        return this;
      },
      incr(key) {
        commands.push(() => self.incr(key));
        return this;
      },
      expire(key, sec) {
        commands.push(() => self.expire(key, sec));
        return this;
      },
      async exec() {
        const results = [];
        for (const cmd of commands) {
          results.push([null, await cmd()]);
        }
        return results;
      },
    };
  }

  async exists(key) {
    if (this.zsets.has(key)) return 1;
    const val = await this.get(key);
    return val !== null ? 1 : 0;
  }

  on(event, callback) {
    if (event === 'connect') {
      // Simulate async connection
      process.nextTick(callback);
    }
    return this;
  }

  disconnect() {
    console.log('✓ Mock Redis disconnected');
  }
}

let redis;

if (process.env.MOCK_REDIS === 'true' || process.env.NODE_ENV === 'test') {
  redis = new MockRedis();
} else {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
      if (times > 3) {
        console.warn(`Redis connection failed after ${times} retries. Falling back to In-Memory Mock client.`);
        redis = new MockRedis();
        return null; // Stop retrying
      }
      return Math.min(times * 100, 2000);
    }
  });

  redis.defineCommand('clearActiveSprint', {
    numberOfKeys: 1,
    lua: `local value = redis.call('GET', KEYS[1])
      if value and cjson.decode(value).sprintId == ARGV[1] then
        return redis.call('DEL', KEYS[1])
      end
      return 0`,
  });
  redis.on('connect', () => {
    console.log('✓ Redis connected');
  });

  redis.on('error', (err) => {
    console.error('✗ Redis connection error:', err.message);
  });
}

// Proxy export so we can dynamically swap out the instance if the connection strategy falls back
const redisProxy = new Proxy({}, {
  get(target, prop) {
    return redis[prop];
  }
});

module.exports = redisProxy;
