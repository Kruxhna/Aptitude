import React from 'react';
import renderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = jest.fn();
const mockGetReviewItems = jest.fn();
const mockUpdateReviewItem = jest.fn();
const mockStartReviewSession = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('expo-image', () => {
  const R = require('react');
  const { View } = require('react-native');
  return { Image: (props: any) => R.createElement(View, props) };
});

jest.mock('react-native-safe-area-context', () => {
  const R = require('react');
  const { View } = require('react-native');
  return { SafeAreaView: ({ children, ...p }: any) => R.createElement(View, p, children) };
});

jest.mock('../../api', () => ({
  resolveAssetUrl: (u?: string | null) => u || null,
  api: {
    getReviewItems: (...args: any[]) => mockGetReviewItems(...args),
    updateReviewItem: (...args: any[]) => mockUpdateReviewItem(...args),
    startReviewSession: (...args: any[]) => mockStartReviewSession(...args),
  },
}));

import { AnswerReview } from '../../components/sprint/AnswerReview';
import ReviewScreen from '../review';

function textContent(node: any): string {
  const out: string[] = [];
  const walk = (curr: any) => {
    if (curr === null || curr === undefined || typeof curr === 'boolean') return;
    if (typeof curr === 'string' || typeof curr === 'number') {
      out.push(String(curr));
      return;
    }
    if (Array.isArray(curr)) {
      curr.forEach(walk);
      return;
    }
    if (Array.isArray(curr.children)) curr.children.forEach(walk);
  };
  walk(node);
  return out.join(' ');
}

describe('Review queue screen and answer review actions (T12)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetReviewItems.mockResolvedValue({
      items: [
        {
          _id: 'rev_1',
          itemId: 'q_1',
          revision: 1,
          lastSprintId: 's_1',
          lastQuestionId: 'qid_1',
          reason: 'calculation',
          saved: false,
          reported: false,
          dueDay: '2027-01-01',
          correctDays: [],
          snapshot: {
            questionId: 'qid_1',
            correct: false,
            userAnswer: 25,
            correctAnswer: 30,
            explanation: '0.15 * 200 = 30',
            timeMs: 3000,
            skill: 'quantitative',
            type: 'numerical',
            prompt: '15% of 200?',
          },
        },
      ],
      dueCount: 1,
    });
  });

  test('AnswerReview renders Retry missed, Save for later, Report question, and mistake tags', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <AnswerReview
          sprintId="s_1"
          item={{
            questionId: 'qid_1',
            correct: true,
            userAnswer: 30,
            correctAnswer: 30,
            explanation: 'Good job',
            timeMs: 2000,
            skill: 'quantitative',
            type: 'numerical',
            prompt: '15% of 200?',
          }}
        />
      );
    });
    const txt = textContent(tree.toJSON());
    expect(txt).toContain('Save for later');
    expect(txt).toContain('Report question');
    expect(txt).toContain('concept gap');
    expect(txt).toContain('calculation');
    act(() => tree.unmount());
  });

  test('ReviewScreen loads due items and exposes Retry now / selection', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ReviewScreen />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const txt = textContent(tree.toJSON());
    expect(txt).toContain('Review Queue');
    expect(txt).toContain('15% of 200?');
    expect(txt).toContain('Retry now');
    act(() => tree.unmount());
  });
});
