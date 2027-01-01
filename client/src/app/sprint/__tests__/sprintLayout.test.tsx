import { start } from './quizHarness';
import { fireEvent, screen } from '@testing-library/react-native';

test('one accessible exit; long prompt and named answer remain visible during feedback', async () => {
  const text = 'Read the following passage. '.repeat(80);
  await start('test', { text });
  expect(screen.getAllByLabelText('Close sprint')).toHaveLength(1);
  await fireEvent.press(screen.getByLabelText('Option A: 2'));
  expect(screen.getByText(text.trim())).toBeVisible();
  expect(screen.getByLabelText('Option A: 2')).toBeVisible();
  expect(screen.getByText('Continue')).toBeVisible();
});

test('enlarging an image does not choose the option', async () => {
  await start('test', { type: 'spatial', imagePath: '/prompt.png', imageOptions: ['/a.png','/b.png'] });
  await fireEvent.press(screen.getByLabelText('Enlarge option A'));
  await fireEvent.press(screen.getByLabelText('Close enlarged image'));
  expect(screen.queryByText('Answer recorded')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Option A'));
  expect(screen.getByText('Answer recorded')).toBeVisible();
});
