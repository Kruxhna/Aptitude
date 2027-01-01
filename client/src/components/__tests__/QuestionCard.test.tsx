import React from 'react';
import renderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    Image: (props: any) => React.createElement(View, { ...props, testID: props.testID || 'expo-image' }),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: {
      createAnimatedComponent: (Comp: any) => Comp,
      View: (props: any) => React.createElement(require('react-native').View, props),
    },
    useSharedValue: (v: any) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    cancelAnimation: jest.fn(),
    withTiming: (v: any) => v,
    withSpring: (v: any) => v,
  };
});

jest.mock('../../services/haptics', () => ({
  __esModule: true,
  default: { lightTap: jest.fn() },
  HapticPatterns: { lightTap: jest.fn() },
}));

jest.mock('../../hooks/useAccessibleAnimation', () => ({
  useAccessibleAnimation: () => ({
    isReducedMotion: true,
    accessibleSpring: (v: any) => v,
  }),
}));

jest.mock('../../services/imagePrefetch', () => ({
  prefetchQuestionImages: jest.fn().mockResolvedValue(true),
}));

jest.mock('../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    feedback: {
      haptics: {
        correctAnswerCombo: jest.fn(),
        failureDoubleTap: jest.fn(),
        lightTap: jest.fn(),
      },
      audio: {
        correct: jest.fn(),
        wrong: jest.fn(),
        buttonTap: jest.fn(),
      },
    },
  }),
}));

jest.mock('../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({
    isHighContrast: false,
    fontFamily: undefined,
    isReducedMotionActive: true,
  }),
}));

jest.mock('../../hooks/use-theme', () => ({
  useTheme: () => ({
    card: '#FFFFFF',
    cardBorder: '#E2E8F0',
    contrastBorder: '#000000',
    duoGreen: '#58CC02',
    duoGreenLight: '#D7FFB8',
    duoGreenDark: '#46A302',
    duoRed: '#FF4B4B',
    duoRedLight: '#FFDFE0',
    duoRedDark: '#EA2B2B',
    duoGold: '#FFC800',
    duoGoldDark: '#D9A900',
    duoPurple: '#CE82FF',
    backgroundElement: '#F1F5F9',
    text: '#0F172A',
    textMuted: '#64748B',
    statusCorrectText: '#166534',
    statusIncorrectText: '#991B1B',
  }),
}));

jest.mock('../SkillBadge', () => ({
  SkillBadge: () => null,
}));

jest.mock('../themed-text', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    ThemedText: ({ children, ...props }: any) => React.createElement(Text, props, children),
  };
});

import { QuestionCard } from '../QuestionCard';
import { mapShortcutKeyToIndex, parseNumericInput } from '../../services/quizAnswer';

function mount(element: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return {
    tree,
    findByLabel: (matcher: string | RegExp) => {
      const matches = tree.root.findAll((node) => {
        const label = node.props?.accessibilityLabel;
        if (typeof label !== 'string') return false;
        const hasHandler =
          typeof node.props?.onPress === 'function' ||
          typeof node.props?.onChangeText === 'function';
        if (!hasHandler) return false;
        return typeof matcher === 'string' ? label === matcher : matcher.test(label);
      });
      if (matches.length === 0) {
        throw new Error(`No control found matching accessibilityLabel ${String(matcher)}`);
      }
      return matches[0];
    },
    press: (node: renderer.ReactTestInstance) => {
      act(() => {
        if (!node.props.disabled) node.props.onPress();
      });
    },
    activate: (node: renderer.ReactTestInstance) => {
      act(() => {
        if (node.props.disabled) return;
        if (typeof node.props.onAccessibilityAction === 'function') {
          node.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } });
        } else if (typeof node.props.onAccessibilityTap === 'function') {
          node.props.onAccessibilityTap();
        } else {
          node.props.onPress();
        }
      });
    },
    changeText: (node: renderer.ReactTestInstance, value: string) => {
      act(() => {
        node.props.onChangeText(value);
      });
    },
    rerender: (next: React.ReactElement) => {
      act(() => {
        tree.update(next);
      });
    },
    unmount: () => {
      act(() => {
        tree.unmount();
      });
    },
  };
}

describe('QuestionCard canonical choice answers', () => {
  test('numeric labels are choices: taps submit indexes [0, 1, 2, 3]', () => {
    const question = {
      id: 'q_num_labels',
      _id: 'q_num_labels',
      type: 'mcq',
      skill: 'quantitative',
      text: 'Choose the correct value',
      options: ['2', '105', '110', '115'],
    };

    const submitted: any[] = [];
    for (let i = 0; i < 4; i += 1) {
      const view = mount(
        <QuestionCard question={question} onAnswer={(ans) => submitted.push(ans)} />
      );
      const letter = String.fromCharCode(65 + i);
      view.press(view.findByLabel(new RegExp(`Option ${letter}: ${question.options[i]}`)));
      view.unmount();
    }

    expect(submitted).toEqual([0, 1, 2, 3]);
  });

  test('numeric labels are choices: accessible activate submits indexes [0, 1, 2, 3]', () => {
    const question = {
      id: 'q_a11y',
      _id: 'q_a11y',
      type: 'mcq',
      skill: 'quantitative',
      text: 'Choose via screen reader activate',
      options: ['2', '105', '110', '115'],
    };

    const submitted: any[] = [];
    for (let i = 0; i < 4; i += 1) {
      const view = mount(
        <QuestionCard question={question} onAnswer={(ans) => submitted.push(ans)} />
      );
      const letter = String.fromCharCode(65 + i);
      view.activate(view.findByLabel(new RegExp(`Option ${letter}: ${question.options[i]}`)));
      view.unmount();
    }

    expect(submitted).toEqual([0, 1, 2, 3]);
  });

  test('spatial image tiles submit indexes [0, 1, 2, 3] via taps and accessible activation', () => {
    const question = {
      id: 'q_spatial',
      _id: 'q_spatial',
      type: 'spatial',
      skill: 'spatial',
      text: 'Pick rotated shape',
      imagePath: '/assets/spatial/prompt.png',
      imageOptions: [
        '/assets/spatial/a.png',
        '/assets/spatial/b.png',
        '/assets/spatial/c.png',
        '/assets/spatial/d.png',
      ],
    };

    const tapped: any[] = [];
    for (let i = 0; i < 4; i += 1) {
      const view = mount(
        <QuestionCard question={question} onAnswer={(ans) => tapped.push(ans)} />
      );
      const letter = String.fromCharCode(65 + i);
      view.press(view.findByLabel(`Option ${letter}`));
      view.unmount();
    }
    expect(tapped).toEqual([0, 1, 2, 3]);

    const activated: any[] = [];
    for (let i = 0; i < 4; i += 1) {
      const view = mount(
        <QuestionCard question={question} onAnswer={(ans) => activated.push(ans)} />
      );
      const letter = String.fromCharCode(65 + i);
      view.activate(view.findByLabel(`Option ${letter}`));
      view.unmount();
    }
    expect(activated).toEqual([0, 1, 2, 3]);
  });

  test('numerical input emits finite numbers (zero, negative, decimal), rejects invalid text, and clears between questions', () => {
    const q1 = {
      id: 'q_num_1',
      _id: 'q_num_1',
      type: 'numerical',
      skill: 'quantitative',
      text: 'Enter number 1',
    };
    const q2 = {
      id: 'q_num_2',
      _id: 'q_num_2',
      type: 'numerical',
      skill: 'quantitative',
      text: 'Enter number 2',
    };

    const submitted: any[] = [];
    const view = mount(
      <QuestionCard question={q1} onAnswer={(ans) => submitted.push(ans)} />
    );

    const input = view.findByLabel('Numerical answer input');
    const check = view.findByLabel('Check answer');

    for (const bad of ['', '   ', 'abc', 'NaN', 'Infinity', '-Infinity']) {
      view.changeText(input, bad);
      view.press(check);
    }
    expect(submitted).toEqual([]);

    for (const [raw, expected] of [
      ['0', 0],
      ['-2.5', -2.5],
      [' 12.35 ', 12.35],
    ] as const) {
      view.changeText(input, raw);
      view.press(check);
      expect(submitted[submitted.length - 1]).toBe(expected);
    }

    view.changeText(input, '99');
    expect(view.findByLabel('Numerical answer input').props.value).toBe('99');
    view.rerender(<QuestionCard question={q2} onAnswer={(ans) => submitted.push(ans)} />);
    expect(view.findByLabel('Numerical answer input').props.value).toBe('');
    view.unmount();
  });

  test('hint elimination disables matching numeric indexes', () => {
    const question = {
      id: 'q_elim',
      _id: 'q_elim',
      type: 'mcq',
      skill: 'quantitative',
      text: 'Eliminated by index',
      options: ['2', '105', '110', '115'],
    };
    const onAnswer = jest.fn();
    const view = mount(
      <QuestionCard
        question={question}
        eliminatedOptions={[0, 2]}
        onAnswer={onAnswer}
      />
    );

    view.press(view.findByLabel(/Option A: 2/));
    view.press(view.findByLabel(/Option C: 110/));
    expect(onAnswer).not.toHaveBeenCalled();

    view.press(view.findByLabel(/Option B: 105/));
    expect(onAnswer).toHaveBeenCalledWith(1);
    view.unmount();
  });

  test('keyboard shortcuts 1-4 map to zero-based indexes and parseNumericInput enforces finite numbers', () => {
    const keys = ['1', '2', '3', '4'];
    expect(keys.map((k) => mapShortcutKeyToIndex(k, 4))).toEqual([0, 1, 2, 3]);
    expect(mapShortcutKeyToIndex('0', 4)).toBeNull();
    expect(mapShortcutKeyToIndex('5', 4)).toBeNull();
    expect(mapShortcutKeyToIndex('4', 3)).toBeNull();
    expect(mapShortcutKeyToIndex('a', 4)).toBeNull();

    expect(parseNumericInput('0')).toBe(0);
    expect(parseNumericInput(' -3.14 ')).toBe(-3.14);
    expect(parseNumericInput('')).toBeUndefined();
    expect(parseNumericInput('   ')).toBeUndefined();
    expect(parseNumericInput('NaN')).toBeUndefined();
    expect(parseNumericInput('Infinity')).toBeUndefined();
  });
});
