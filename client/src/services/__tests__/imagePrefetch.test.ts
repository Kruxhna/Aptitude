jest.mock('expo-image', () => ({ Image: { prefetch: jest.fn() } }));
jest.mock('../../api', () => ({ resolveAssetUrl: (path?: string | null) => path ? `https://assets.test/${path.replace(/^\//, '')}` : undefined }));

import { Image as ExpoImage } from 'expo-image';
import { prefetchNextQuestionImages, prefetchQuestionImages } from '../imagePrefetch';

const prefetch = ExpoImage.prefetch as jest.Mock;

describe('question image prefetch', () => {
  beforeEach(() => prefetch.mockReset().mockResolvedValue(true));

  test('prefetches only the next question prompt and unique options into disk cache', async () => {
    const questions = [
      { imagePath: 'current.png' },
      { imagePath: '/prompt.png', imageOptions: ['a.png', 'a.png', null, 'b.png'] },
    ];

    await expect(prefetchNextQuestionImages(questions, 0)).resolves.toBe(true);
    expect(prefetch).toHaveBeenCalledWith(
      ['https://assets.test/prompt.png', 'https://assets.test/a.png', 'https://assets.test/b.png'],
      { cachePolicy: 'disk' }
    );
  });

  test('does not call the cache for a question without remote image sources', async () => {
    await expect(prefetchQuestionImages({ imageOptions: [] })).resolves.toBe(true);
    expect(prefetch).not.toHaveBeenCalled();
  });

  test('limits a single question to eight prefetched sources', async () => {
    await prefetchQuestionImages({ imageOptions: Array.from({ length: 12 }, (_, i) => `${i}.png`) });
    expect(prefetch.mock.calls[0][0]).toHaveLength(8);
  });

  test('swallows prefetch failures so they do not block question rendering', async () => {
    prefetch.mockRejectedValueOnce(new Error('offline'));
    await expect(prefetchQuestionImages({ imagePath: 'prompt.png' })).resolves.toBe(false);
  });
});
