import React from 'react';
import renderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { Image: (props: any) => React.createElement(View, props) };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...p }: any) => {
    const React = require('react');
    return React.createElement(require('react-native').View, p, children);
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

import { AnswerReview } from '../../components/sprint/AnswerReview';

function textContent(tree: renderer.ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (node: any) => {
    if (node == null) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node === 'string' || typeof node === 'number') {
      out.push(String(node));
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  walk(tree.toJSON());
  return out.join(' ');
}

describe('AnswerReview formatting & history survival', () => {
  test('renders C · 110 label for MCQ index 2, skips, timeouts, and spatial image grid', () => {
    const originalExplanation = 'Original explanation preserved.';
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <>
          <AnswerReview
            item={{
              questionId: 'q1',
              type: 'mcq',
              skill: 'quantitative',
              prompt: 'Pick 110',
              options: ['2', '105', '110', '115'],
              userAnswer: 2,
              correctAnswer: 2,
              correct: true,
              explanation: originalExplanation,
              activeMs: 4200,
              timeMs: 4200,
            }}
          />
          <AnswerReview
            item={{
              questionId: 'q2',
              type: 'mcq',
              skill: 'verbal',
              prompt: 'Skipped Q',
              options: ['a', 'b', 'c', 'd'],
              userAnswer: 'SKIPPED',
              correctAnswer: 0,
              correct: false,
              explanation: 'A is right.',
              timeMs: 1200,
            }}
          />
          <AnswerReview
            item={{
              questionId: 'q3',
              type: 'spatial',
              skill: 'spatial',
              prompt: 'Rotate shape',
              imagePath: '/assets/spatial/starter_spatial_01_r1_prompt.png',
              imageOptions: ['/a.png', '/b.png', '/c.png', '/d.png'],
              userAnswer: null,
              correctAnswer: 1,
              correct: false,
              explanation: 'B matches 90° CW.',
              timeMs: 30000,
            }}
          />
        </>
      );
    });

    const text = textContent(tree);
    expect(text).toContain('C · 110');
    expect(text).toContain(originalExplanation);
    expect(text).toContain('Skipped');
    expect(text).toContain('Timed out');
    expect(text).toContain('B');
    act(() => tree.unmount());
  });
});
