const { MongoMemoryReplSet } = require('mongodb-memory-server');
module.exports = () => MongoMemoryReplSet.create({
  instanceOpts: [{ launchTimeout: 45000 }],
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
