import { Image as ExpoImage } from 'expo-image';
import { resolveAssetUrl } from '../api';

export type QuestionImageSource = {
  imagePath?: string | null;
  imageOptions?: Array<string | null | undefined> | null;
};

const MAX_QUESTION_IMAGES = 8;

/** Warm only the immediately upcoming question's images into the disk cache. */
export async function prefetchQuestionImages(question?: QuestionImageSource | null): Promise<boolean> {
  if (!question) return true;

  const urls = [...new Set(
    [question.imagePath, ...(question.imageOptions || [])]
      .map((path) => resolveAssetUrl(path))
      .filter((url): url is string => Boolean(url))
  )].slice(0, MAX_QUESTION_IMAGES);

  if (urls.length === 0) return true;
  try {
    return await ExpoImage.prefetch(urls, { cachePolicy: 'disk' });
  } catch {
    // Prefetch is opportunistic. Image rendering remains responsible for loading/fallback.
    return false;
  }
}

export function prefetchNextQuestionImages(
  questions: QuestionImageSource[] | null | undefined,
  currentIndex: number
): Promise<boolean> {
  return prefetchQuestionImages(questions?.[currentIndex + 1]);
}
