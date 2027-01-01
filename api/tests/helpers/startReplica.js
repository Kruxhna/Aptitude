const { MongoMemoryReplSet } = require('mongodb-memory-server');

/** Starts an isolated single-node MongoDB replica set for transaction tests. */
async function startReplica() {
  return MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
}

module.exports = { startReplica };
