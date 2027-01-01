const mongoose = require('mongoose');

/**
 * Connect to MongoDB using the MONGO_URI environment variable.
 * Retries are handled by Mongoose's built-in reconnection logic.
 */
async function connectDB() {
  try {
    const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';
    await mongoose.connect(uri);
    console.log(`✓ MongoDB connected: ${uri}`);
  } catch (error) {
    console.error('✗ MongoDB connection failed:', error.message);
    process.exit(1);
  }
}

async function checkReplicaPrimary() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return { ready: false, isWritablePrimary: false, setName: null, reason: 'disconnected' };
  }
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    const isWritablePrimary = Boolean(hello.isWritablePrimary || hello.ismaster);
    const setName = hello.setName || null;
    if (!isWritablePrimary || !setName) {
      return {
        ready: false,
        isWritablePrimary,
        setName,
        reason: !setName ? 'standalone_not_replica_set' : 'not_writable_primary',
      };
    }
    return { ready: true, isWritablePrimary, setName };
  } catch (err) {
    return { ready: false, isWritablePrimary: false, setName: null, reason: err.message };
  }
}

module.exports = { connectDB, checkReplicaPrimary };
