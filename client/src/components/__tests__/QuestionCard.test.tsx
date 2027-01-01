import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { QuestionCard } from '../QuestionCard';
import { parseNumericInput } from '../../services/quizAnswer';
import type { Question } from '../../api';


jest.mock('../../api', () => ({ resolveAssetUrl: (path: string) => path }));
jest.mock('../../services/AccessibilityProvider', () => ({ useAccessibility: () => ({}) }));
jest.mock('../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../SkillBadge', () => ({ SkillBadge: () => null }));
jest.mock('../SpringPressable', () => ({ SpringPressable: require('react-native').Pressable }));
jest.mock('expo-image', () => ({ Image: 'Image' }));

const mcq: Question = {
  id: 'q1', _id: 'q1', type: 'mcq', skill: 'logical', text: 'Choose', options: ['2', '105', '110', '115'],
};

test.each([mcq, { ...mcq, type: 'spatial' as const, imageOptions: ['a.png','b.png','c.png','d.png'] }])(
  'numeric labels are choices: $type', async (question) => {
    const submitted: number[] = [];
    let keydown: (e: any) => void;
    const original = Platform.OS;
    const add = window.addEventListener, remove = window.removeEventListener;
    Object.assign(Platform, { OS: 'web' });
    Object.assign(window, {
      addEventListener: (type: string, listener: any) => { if (type === 'keydown') keydown = listener; },
      removeEventListener: jest.fn(),
    });
    try {
      await render(<QuestionCard question={question} onAnswer={answer => submitted.push(answer)} />);
      const choices = screen.getAllByRole('radio');
      for (const tile of choices) await fireEvent.press(tile);
      expect(submitted).toEqual([0,1,2,3]);
      submitted.length = 0;
      for (const key of ['1','2','3','4']) keydown!({ key, preventDefault: jest.fn() });
      expect(submitted).toEqual([0,1,2,3]);
      submitted.length = 0;
      for (const tile of choices) await fireEvent(tile, 'accessibilityTap');
      expect(submitted).toEqual([0,1,2,3]);
    } finally {
      await screen.unmount();
      Object.assign(Platform, { OS: original });
      Object.assign(window, { addEventListener: add, removeEventListener: remove });
    }
  });

test('numeric input accepts zero, negatives and decimals and resets on a new question', async () => {
  for (const invalid of ['', ' ', 'NaN', 'Infinity', '-Infinity']) {
    expect(parseNumericInput(invalid)).toBeUndefined();
  }
  expect(['0', '-3', '1.25'].map(parseNumericInput)).toEqual([0, -3, 1.25]);
  const submit = jest.fn();
  const question = { ...mcq, type: 'numerical' as const };
  await render(<QuestionCard question={question} onAnswer={submit} />);
  await fireEvent.changeText(screen.getByLabelText('Numerical answer input'), '-0.25');
  await fireEvent.press(screen.getByLabelText('Check answer'));
  expect(submit).toHaveBeenCalledWith(-0.25);
  await screen.rerender(<QuestionCard question={{ ...question, id: 'q2', _id: 'q2' }} onAnswer={submit} />);
  expect(screen.getByLabelText('Numerical answer input').props.value).toBe('');
});
