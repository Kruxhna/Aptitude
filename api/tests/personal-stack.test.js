const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { startReplica } = require('./helpers/startReplica');

const app = require('../src/index');
const redisClient = require('../src/config/redis');

jest.setTimeout(90_000);

describe('Transactional Study Storage & Packaged Diagrams (T05)', () => {
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const { port } = httpServer.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
  });

  test('standalone is not transaction ready: /ready returns 503 on standalone and 200 on healthy replica set', async () => {
    const standaloneMongo = await MongoMemoryServer.create();
    try {
      await mongoose.connect(standaloneMongo.getUri());
      const standalone = await axios
        .get(`${baseUrl}/ready`)
        .catch((err) => err.response);
      expect(standalone.status).toBe(503);
      await mongoose.disconnect();
    } finally {
      await standaloneMongo.stop();
    }

    const replSet = await startReplica();
    try {
      await mongoose.connect(replSet.getUri());
      jest.spyOn(redisClient, 'ping').mockResolvedValue('PONG');
      // Mock non-mock check so test verifies replica + ping + images cleanly
      const prevIsMock = redisClient.isMock;
      redisClient.isMock = false;
      try {
        const healthyReplica = await axios
          .get(`${baseUrl}/ready`)
          .catch((err) => err.response);
        expect(healthyReplica.status).toBe(200);
        expect(healthyReplica.data.mongo.isWritablePrimary).toBe(true);
      } finally {
        redisClient.isMock = prevIsMock;
      }

      // Liveness stays ok
      const liveness = await axios.get(`${baseUrl}/health`);
      expect(liveness.status).toBe(200);

      // Verify all 5 packaged spatial assets for starter_spatial_01 are served at both prefixes
      for (const suffix of ['prompt', 'opt0', 'opt1', 'opt2', 'opt3']) {
        const filename = `starter_spatial_01_r1_${suffix}.png`;
        for (const prefix of ['/assets/spatial', '/spatial']) {
          const imgRes = await axios.get(`${baseUrl}${prefix}/${filename}`, {
            responseType: 'arraybuffer',
          });
          expect(imgRes.status).toBe(200);
          expect(imgRes.data.byteLength).toBeGreaterThan(0);
        }
      }
      await mongoose.disconnect();
    } finally {
      await replSet.stop();
    }
  });
});
