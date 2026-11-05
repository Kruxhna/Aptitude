const Redis = require('ioredis');

class MockRedis {
  constructor() {
    this.store = new Map();
    console.log('✓ Redis: Using In-Memory Mock client');
  }

  async get(key) {
    const item = this.store.get(key);
    if (!item) return null;
    if (item.expiry && Date.now() > item.expiry) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  async set(key, value, mode, duration) {
    let expiry = null;
    if (mode === 'EX' && duration) {
      expiry = Date.now() + (duration * 1000);
    }
    this.store.set(key, { value, expiry });
    return 'OK';
  }

  async del(key) {
    return this.store.delete(key) ? 1 : 0;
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
    if (!existing) return 0;
    existing.expiry = Date.now() + seconds * 1000;
    return 1;
  }

  pipeline() {
    const commands = [];
    const self = this;
    return {
      zincrby(key, inc, member) {
        commands.push(() => self.zincrby ? self.zincrby(key, inc, member) : null);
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

  redis.on('connect', () => {
    console.log(`✓ Redis connected: ${redisUrl}`);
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
