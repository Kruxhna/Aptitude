const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const startReplica = require('./helpers/startReplica');

const app = require('../src/index');
const { User, Question } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const {
  PATH_TOPOLOGY,
  normalizeQuestionSkill,
  getPathNodeById,
  getNodeQuestionFilter,
} = require('../src/config/pathTopology');
const { seed } = require('../src/scripts/seed');

jest.setTimeout(60_000);

describe('Path Topology, Topic-Matched Sprints & Idempotent Seeding', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await startReplica();
    await mongoose.connect(mongoServer.getUri());

    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const { port } = httpServer.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
    jest.restoreAllMocks();
    await redisClient.flushdb();
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  describe('Shared PATH_TOPOLOGY config & helpers', () => {
    test('normalizes every node skill cleanly to valid Question.skill enum values', () => {
      const validSkills = new Set(['verbal', 'quantitative', 'logical', 'spatial']);
      expect(PATH_TOPOLOGY.length).toBeGreaterThan(0);

      for (const node of PATH_TOPOLOGY) {
        const filter = getNodeQuestionFilter(node.id);
        expect(filter).toBeTruthy();
        expect(validSkills.has(filter.skill)).toBe(true);
        expect(filter.topic).toBe(node.topic);
      }

      expect(normalizeQuestionSkill('Quant')).toBe('quantitative');
      expect(normalizeQuestionSkill('Verbal Reasoning')).toBe('verbal');
      expect(normalizeQuestionSkill('Analytical')).toBe('logical');
      expect(getPathNodeById('nonexistent-node')).toBeNull();
      expect(getNodeQuestionFilter('nonexistent-node')).toBeNull();
    });
  });

  describe('Clean Initial Path Tree (GET /api/path/tree)', () => {
    test('starts fresh user at node-1 CURRENT, node-2 LOCKED, without writing fake progress', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_fresh_path',
        displayName: 'Fresh Learner',
        pathProgress: [],
      });

      const treeRes = await axios.get(`${baseUrl}/api/path/tree`);
      expect(treeRes.status).toBe(200);

      const { nodes, stats } = treeRes.data;
      const node1 = nodes.find((n) => n.id === 'node-1');
      const node2 = nodes.find((n) => n.id === 'node-2');

      expect(node1.state).toBe('CURRENT');
      expect(node2.state).toBe('LOCKED');
      expect(stats.completedCount).toBe(0);
      expect(stats.currentNodeId).toBeNull();
      expect(node1.availableCounts).toEqual([]);

      // Confirm GET /api/path/tree did not mutate User.pathProgress in MongoDB
      const dbUser = await User.findById(MOCK_USER_ID).lean();
      expect(dbUser.pathProgress).toEqual([]);
    });

    test('rejects direct client asserted path completion without mutating progress', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_direct_path_forbidden',
        displayName: 'Direct Path User',
        pathProgress: [],
      });

      const response = await axios.post(`${baseUrl}/api/path/complete`, {
        nodeId: 'node-1',
        accuracy: 1,
      }).catch((error) => error.response);

      expect(response.status).toBe(403);
      expect(response.data.code).toBe('DIRECT_PATH_COMPLETE_FORBIDDEN');
      expect((await User.findById(MOCK_USER_ID).lean()).pathProgress).toEqual([]);
    });

    test('rejects a sprint session for a locked node before awarding XP or progress', async () => {
      const user = await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_locked_path_session',
        displayName: 'Locked Path User',
        pathProgress: [],
      });
      const question = await Question.create({
        text: 'Locked node question',
        type: 'numerical',
        skill: 'verbal',
        topic: 'Vocabulary & Synonyms',
        difficulty: 1000,
        explanation: 'Explanation',
        correctAnswer: 1,
        active: true,
      });
      const sprintId = 'locked-node-sprint';
      await redisClient.set(
        `sprint:${sprintId}`,
        JSON.stringify({
          userId: user._id.toString(),
          questionIds: [question._id.toString()],
          sprintType: 'quick',
          mode: 'learn',
          nodeId: 'node-2',
          createdAt: Date.now() - 1000,
        }),
        'EX',
        1800
      );

      const response = await axios.post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: [{ questionId: question._id.toString(), answer: 1, timeMs: 1000 }],
      }).catch((error) => error.response);

      expect(response.status).toBe(403);
      expect(response.data.code).toBe('PATH_NODE_LOCKED');
      const unchanged = await User.findById(MOCK_USER_ID).lean();
      expect(unchanged.xpTotal).toBe(0);
      expect(unchanged.weeklyXP).toBe(0);
      expect(unchanged.pathProgress).toEqual([]);
    });

    test('requires every node sprint question before recording path progress', async () => {
      const user = await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_partial_path_session',
        displayName: 'Partial Path User',
        pathProgress: [],
      });
      const questions = await Question.insertMany([
        {
          text: 'Path question one', type: 'numerical', skill: 'quantitative',
          topic: 'Algebra & Ratios', difficulty: 1000, explanation: 'One', correctAnswer: 1, active: true,
        },
        {
          text: 'Path question two', type: 'numerical', skill: 'quantitative',
          topic: 'Algebra & Ratios', difficulty: 1000, explanation: 'Two', correctAnswer: 2, active: true,
        },
      ]);
      const sprintId = 'partial-path-sprint';
      await redisClient.set(
        `sprint:${sprintId}`,
        JSON.stringify({
          userId: user._id.toString(),
          questionIds: questions.map((q) => q._id.toString()),
          sprintType: 'quick',
          mode: 'learn',
          nodeId: 'node-1',
          createdAt: Date.now() - 1000,
        }),
        'EX',
        1800
      );

      const response = await axios.post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: [{ questionId: questions[0]._id.toString(), answer: 1, timeMs: 1000 }],
      }).catch((error) => error.response);

      expect(response.status).toBe(400);
      expect((await User.findById(MOCK_USER_ID).lean()).pathProgress).toEqual([]);
    });

    test('transitions node-1 to PERFECT/COMPLETED and unlocks node-2 on genuine completion', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_unlock_path',
        displayName: 'Advancing Learner',
        pathProgress: [],
      });

      const [q] = await Question.insertMany(Array.from({length:5},(_,i)=>({
        text: i+' If 3x = 12, what is x?',
        type: 'numerical',
        skill: 'quantitative',
        topic: 'Algebra & Ratios',
        difficulty: 1000,
        explanation: 'Dividing both sides by 3 gives x = 4.',
        correctAnswer: 4,
        active: true,
      })));

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [q._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1000, quantitative: 1016, logical: 1000, spatial: 1000 },
        xpEarned: 20,
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
      });

      await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: startRes.data.sprintId,
          responses: startRes.data.questions.map(item=>({ questionId: item.id, answer: 4, timeMs: 3000 })),
        },
        { headers: { 'Idempotency-Key': 'path-unlock-001' } }
      );

      const treeRes = await axios.get(`${baseUrl}/api/path/tree`);
      const node1 = treeRes.data.nodes.find((n) => n.id === 'node-1');
      const node2 = treeRes.data.nodes.find((n) => n.id === 'node-2');

      expect(node1.state).toBe('PERFECT');
      expect(node2.state).toBe('CURRENT');
      expect(treeRes.data.stats.completedCount).toBe(1);
    });
  });

  describe('Topic-Matched Sprint Questions (GET /api/sprint?nodeId=...)', () => {
    async function seedMixedQuestions({ exactVerbalCount = 5, otherVerbalCount = 5 }) {
      const docs = [];
      for (let i = 0; i < exactVerbalCount; i++) {
        docs.push({
          text: `Exact Vocabulary Question ${i + 1}: synonym check`,
          type: 'mcq',
          skill: 'verbal',
          conceptId: 'Vocabulary & Synonyms',
          topic: 'Vocabulary & Synonyms',
          difficulty: 1000,
          explanation: 'Vocabulary & Synonyms concept explanation text.',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 0,
          active: true,
        });
      }
      for (let i = 0; i < otherVerbalCount; i++) {
        docs.push({
          text: `Other Verbal Grammar Question ${i + 1}: tense check`,
          type: 'mcq',
          skill: 'verbal',
          conceptId: 'Grammar & Error Spotting',
          topic: 'Grammar & Error Spotting',
          difficulty: 1000,
          explanation: 'Grammar concept explanation text long enough.',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 1,
          active: true,
        });
      }
      for (let i = 0; i < 5; i++) {
        docs.push({
          text: `Quant Question ${i + 1}: evaluate expression`,
          type: 'numerical',
          skill: 'quantitative',
          topic: 'Algebra & Ratios',
          difficulty: 1000,
          explanation: 'Quantitative calculation explanation text.',
          correctAnswer: 10,
          active: true,
        });
        docs.push({
          text: `Logical Question ${i + 1}: deduction check`,
          type: 'mcq',
          skill: 'logical',
          topic: 'Deductive Syllogisms',
          difficulty: 1000,
          explanation: 'Logical deduction explanation text here.',
          options: ['True', 'False', 'Maybe', 'None'],
          correctOptionIndex: 0,
          active: true,
        });
      }
      return Question.insertMany(docs);
    }

    test('forwards skillFilter/conceptId/topic to engineClient and returns 100% topic-matched questions', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_sprint_topic',
        displayName: 'Topic Tester',
        pathProgress: [{ nodeId: 'node-1', state: 'COMPLETED', accuracy: 1 }],
      });
      await seedMixedQuestions({ exactVerbalCount: 5, otherVerbalCount: 5 });

      // Simulate engine unavailable/fallback so Mongo fallback also runs directly
      const calcSpy = jest
        .spyOn(engineClient, 'calculateNext')
        .mockResolvedValue({ questionIds: [], fallback: true });

      const res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-2' },
      });

      expect(res.status).toBe(200);
      expect(calcSpy).toHaveBeenCalledWith(
        MOCK_USER_ID,
        expect.any(Object),
        5,
        {
          skillFilter: 'verbal',
          conceptId: 'vocabulary-synonyms',
          topic: 'Vocabulary & Synonyms',
        }
      );

      expect(res.data.questions).toHaveLength(5);
      for (const q of res.data.questions) {
        expect(q.skill).toBe('verbal');
        expect(q.text).toContain('Exact Vocabulary Question');
      }
    });

    test('reports a shortage rather than awarding off-topic practice', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_sprint_fallback',
        displayName: 'Fallback Tester',
        pathProgress: [{ nodeId: 'node-1', state: 'COMPLETED', accuracy: 1 }],
      });
      // Only 2 exact-topic verbal questions, 5 other verbal questions, plus quant/logical distractors
      await seedMixedQuestions({ exactVerbalCount: 2, otherVerbalCount: 5 });

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({ questionIds: [], fallback: true });

      const res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type:'quick',mode:'test',nodeId:'node-2' },validateStatus:()=>true,
      });
      expect(res.status).toBe(422);
      expect(res.data.availableCounts).toEqual([]);
    });

    test('optional branch and main lesson are both available at the advertised length',async()=>{
      await User.create({_id:MOCK_USER_ID,authId:'branch',displayName:'Branch',
        pathProgress:['node-1','node-2'].map(nodeId=>({nodeId,state:'COMPLETED',accuracy:1}))});
      for(const [skill,conceptId] of [['logical','deductive-syllogisms'],['spatial','2d-rotations-mirrors']]) {
        await Question.insertMany(Array.from({length:5},(_,i)=>({skill,conceptId,type:'numerical',text:skill+i,correctAnswer:i,explanation:'Example'})));
      }
      const {data:{nodes,stats}}=await axios.get(baseUrl+'/api/path/tree');
      expect(stats.currentNodeId).toBe('node-3');
      for (const nodeId of ['node-3','node-2-branch-spatial']) {
        const node=nodes.find(n=>n.id===nodeId);
        expect(node.unlocked).toBe(true);
        expect(node.availableCounts).toEqual([5]);
        const {data}=await axios.get(baseUrl+'/api/sprint',{params:{type:'quick',mode:'learn',nodeId}});
        expect(data.questionCount).toBe(node.questionCount);
      }
    });

    test('learn mode also returns topic-matched questions without invoking engineClient', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_learn_topic',
        displayName: 'Learn Tester',
        pathProgress: [{ nodeId: 'node-1', state: 'COMPLETED', accuracy: 1 }],
      });
      await seedMixedQuestions({ exactVerbalCount: 5, otherVerbalCount: 3 });

      const calcSpy = jest.spyOn(engineClient, 'calculateNext');
      const res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'learn', nodeId: 'node-2' },
      });

      expect(res.status).toBe(200);
      expect(calcSpy).not.toHaveBeenCalled();
      expect(res.data.questions).toHaveLength(5);
      expect(res.data.questions.every((q) => q.skill === 'verbal' && q.conceptId === 'Vocabulary & Synonyms')).toBe(true);
    });
  });

  describe('Non-Destructive & Idempotent seed.js', () => {
    test('preserves existing user XP/streak/ELO/pathProgress and avoids duplicate questions unless reset=true', async () => {
      await seed({ reset: false });

      const initialCount = await Question.countDocuments();
      expect(initialCount).toBe(20);

      const seededUser = await User.findById(MOCK_USER_ID).lean();
      expect(seededUser.pathProgress).toEqual([]);

      // Mutate real user progress and add a custom batch question
      await User.updateOne(
        { _id: MOCK_USER_ID },
        {
          $set: {
            xpTotal: 999,
            'streak.current': 14,
            'elo.verbal': 1234,
            pathProgress: [
              { nodeId: 'node-1', state: 'PERFECT', accuracy: 1.0, timesCompleted: 1 },
            ],
          },
        }
      );
      await Question.create({
        text: 'Custom Batch Question kept across seed re-runs',
        type: 'numerical',
        skill: 'quantitative',
        difficulty: 1050,
        explanation: 'Custom batch seeded question.',
        correctAnswer: 7,
        contentHash: 'custom_batch_hash_001',
      });

      // Second idempotent run must not overwrite user or duplicate/wipe questions
      await seed({ reset: false });

      const afterUser = await User.findById(MOCK_USER_ID).lean();
      expect(afterUser.xpTotal).toBe(999);
      expect(afterUser.streak.current).toBe(14);
      expect(afterUser.elo.verbal).toBe(1234);
      expect(afterUser.pathProgress).toHaveLength(1);
      expect(afterUser.pathProgress[0].nodeId).toBe('node-1');
      expect(await Question.countDocuments()).toBe(21);

      // Explicit reset wipes collections and restores baseline state
      await seed({ reset: true });

      const resetUser = await User.findById(MOCK_USER_ID).lean();
      expect(resetUser.xpTotal).toBe(250);
      expect(resetUser.pathProgress).toEqual([]);
      expect(await Question.countDocuments()).toBe(20);
    });
  });
});
