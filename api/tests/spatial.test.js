const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const axios = require('axios');
const sharp = require('sharp');

const app = require('../src/index');
const { computeContentHash, resolveInputPath } = require('../src/scripts/batch-seed');
const rotationTemplate = require('../src/scripts/spatial-templates/rotation');
const reflectionTemplate = require('../src/scripts/spatial-templates/reflection');
const patternTemplate = require('../src/scripts/spatial-templates/pattern');
const {
  PALETTES,
  createAsymmetricGrid,
  isGridAsymmetric,
} = require('../src/scripts/spatial-templates/utils');

describe('Spatial Question Serving, Generator Templates & Batch Seeder', () => {
  describe('Static Asset Serving (/assets/spatial)', () => {
    const publicSpatialDir = path.resolve(__dirname, '../../public/spatial');
    const tempFilename = `test_spatial_serve_${Date.now()}.png`;
    const tempFilePath = path.join(publicSpatialDir, tempFilename);
    let server;
    let baseUrl;

    beforeAll(async () => {
      if (!fs.existsSync(publicSpatialDir)) {
        fs.mkdirSync(publicSpatialDir, { recursive: true });
      }
      const pngBuffer = await sharp(
        Buffer.from('<svg width="40" height="40" xmlns="http://www.w3.org/2000/svg"><rect width="40" height="40" fill="#2563EB"/></svg>')
      )
        .png()
        .toBuffer();
      fs.writeFileSync(tempFilePath, pngBuffer);

      server = http.createServer(app);
      await new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const { port } = server.address();
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    test('GET /assets/spatial/<valid>.png serves HTTP 200 image/png with non-empty body', async () => {
      const res = await axios.get(`${baseUrl}/assets/spatial/${tempFilename}`, {
        responseType: 'arraybuffer',
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^image\/png/);
      expect(Buffer.byteLength(res.data)).toBeGreaterThan(0);

      // Backward-compatible legacy /spatial mount still works
      const legacyRes = await axios.get(`${baseUrl}/spatial/${tempFilename}`, {
        responseType: 'arraybuffer',
      });
      expect(legacyRes.status).toBe(200);
    });

    test('GET /assets/spatial/does-not-exist-404.png returns HTTP 404', async () => {
      const res = await axios.get(`${baseUrl}/assets/spatial/does-not-exist-404.png`, {
        validateStatus: () => true,
      });
      expect(res.status).toBe(404);
    });
  });

  describe('Spatial Templates (rotation, reflection, pattern)', () => {
    const templates = [
      { name: 'rotation', mod: rotationTemplate },
      { name: 'reflection', mod: reflectionTemplate },
      { name: 'pattern', mod: patternTemplate },
    ];

    test.each(templates)(
      '$name generates structurally valid, visually unique options across difficulties 1..5',
      async ({ mod }) => {
        for (let diff = 1; diff <= 5; diff++) {
          const batch = mod.generate(3, diff);
          expect(batch).toHaveLength(3);

          for (const q of batch) {
            expect(typeof q.text).toBe('string');
            expect(q.text.length).toBeGreaterThan(10);
            expect(typeof q.explanation).toBe('string');
            expect(q.explanation.length).toBeGreaterThan(20);
            expect(q.svgMain).toContain('<svg');
            expect(Array.isArray(q.svgOptions)).toBe(true);
            expect(q.svgOptions).toHaveLength(4);
            expect(Number.isInteger(q.correctIndex)).toBe(true);
            expect(q.correctIndex).toBeGreaterThanOrEqual(0);
            expect(q.correctIndex).toBeLessThanOrEqual(3);
            expect(q.difficulty).toBeGreaterThanOrEqual(800);
            expect(q.difficulty).toBeLessThanOrEqual(1200);

            const optionHashes = q.svgOptions.map((svg) =>
              crypto.createHash('md5').update(svg).digest('hex')
            );
            expect(new Set(optionHashes).size).toBe(4);
          }
        }

        // Verify Sharp successfully rasterizes both main prompt and option SVGs to PNG
        const sample = mod.generate(1, 5)[0];
        const mainPng = await sharp(Buffer.from(sample.svgMain)).png().toBuffer();
        const optPng = await sharp(Buffer.from(sample.svgOptions[sample.correctIndex])).png().toBuffer();
        expect(mainPng.byteLength).toBeGreaterThan(0);
        expect(optPng.byteLength).toBeGreaterThan(0);
      }
    );

    test.each(templates)(
      '$name Fisher-Yates shuffles correctIndex across 0..3 (>= 3 distinct slots in 40 runs)',
      ({ mod }) => {
        const indices = new Set();
        for (let i = 0; i < 40; i++) {
          const difficulty = (i % 5) + 1;
          const [q] = mod.generate(1, difficulty);
          indices.add(q.correctIndex);
        }
        expect(indices.size).toBeGreaterThanOrEqual(3);
      }
    );

    test('createAsymmetricGrid guarantees 8 distinct dihedral orientations', () => {
      for (const size of [3, 4]) {
        const cells = createAsymmetricGrid(size, size === 3 ? 4 : 5, PALETTES[0]);
        expect(isGridAsymmetric(size, cells)).toBe(true);
      }
    });
  });

  describe('Batch Seeder Deduplication & Input Resolution', () => {
    test('generates 10 unique hashes for 10 spatial questions with identical text and distinct imagePaths', () => {
      const hashes = [];
      for (let i = 0; i < 10; i++) {
        hashes.push(
          computeContentHash({
            skill: 'spatial',
            type: 'spatial',
            text: 'Which shape completes the rotation series?',
            imagePath: `/assets/spatial/spatial_q${i}.png`,
            imageOptions: [
              `/assets/spatial/spatial_q${i}_opt0.png`,
              `/assets/spatial/spatial_q${i}_opt1.png`,
              `/assets/spatial/spatial_q${i}_opt2.png`,
              `/assets/spatial/spatial_q${i}_opt3.png`,
            ],
          })
        );
      }
      expect(new Set(hashes).size).toBe(10);
    });

    test('catches true duplicates when spatial text and imagePath/visualHash match', () => {
      const h1 = computeContentHash({
        skill: 'spatial',
        type: 'spatial',
        text: 'Which figure is rotated 90 degrees clockwise?',
        imagePath: '/assets/spatial/same.png',
        imageOptions: ['/a.png', '/b.png', '/c.png', '/d.png'],
      });
      const h2 = computeContentHash({
        skill: 'spatial',
        type: 'spatial',
        text: 'Which figure is rotated 90 degrees clockwise?',
        imagePath: '/assets/spatial/same.png',
        imageOptions: ['/a.png', '/b.png', '/c.png', '/d.png'],
      });
      expect(h1).toBe(h2);

      const vh1 = computeContentHash({
        skill: 'spatial',
        type: 'spatial',
        text: 'Same prompt',
        imagePath: '/assets/spatial/run1.png',
        visualHash: 'abc123',
      });
      const vh2 = computeContentHash({
        skill: 'spatial',
        type: 'spatial',
        text: 'Same prompt',
        imagePath: '/assets/spatial/run2.png',
        visualHash: 'abc123',
      });
      expect(vh1).toBe(vh2);
    });

    test('deduplicates non-spatial text questions purely on skill + type + text', () => {
      const t1 = computeContentHash({
        skill: 'quantitative',
        type: 'numerical',
        text: 'What is 5 + 5?',
        options: ['9', '10', '11', '12'],
      });
      const t2 = computeContentHash({
        skill: 'quantitative',
        type: 'numerical',
        text: 'What is 5 + 5?',
        options: ['8', '10', '14', '16'],
      });
      expect(t1).toBe(t2);

      const t3 = computeContentHash({
        skill: 'quantitative',
        type: 'numerical',
        text: 'What is 6 + 6?',
      });
      expect(t3).not.toBe(t1);
    });

    test('resolveInputPath locates repo-root generated/ even when cwd is api/', () => {
      const resolved = resolveInputPath('generated');
      expect(resolved).toBe(path.resolve(__dirname, '../../generated'));
    });
  });

  describe('API Package Scripts', () => {
    test('defines seed:batch and all chained pipeline scripts cleanly', () => {
      const pkg = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')
      );
      expect(pkg.scripts['seed:batch']).toBe('node src/scripts/batch-seed.js --input generated');
      expect(pkg.scripts.pipeline).toContain('npm run seed:batch');
      expect(pkg.scripts['generate:all']).toBeDefined();
      expect(pkg.scripts.validate).toBeDefined();
    });
  });
});
