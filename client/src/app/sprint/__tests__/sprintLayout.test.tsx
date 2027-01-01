import { start } from './quizHarness';
import { act, fireEvent, screen } from '@testing-library/react-native';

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
  await start('test', { type: 'spatial', imagePath: '/prompt.png', imageOptions: ['/a.png','/b.png','/c.png','/d.png'] });
  await fireEvent(screen.getByTestId('diagram-2'),'error');
  await act(()=>jest.advanceTimersByTime(31000));
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.getByText(/hasn’t been graded/)).toBeVisible();
  await fireEvent.press(screen.getByText('Retry diagrams'));
  for (const id of ['prompt','0','1','2','3']) await fireEvent(screen.getByTestId('diagram-'+id),'load');
  expect(screen.getByRole('timer').props.accessibilityLabel).toBe('30 seconds remaining');
  await fireEvent.press(screen.getByLabelText('Enlarge option A'));
  await fireEvent.press(screen.getByLabelText('Close enlarged image'));
  expect(screen.queryByText('Answer recorded')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Option A'));
  expect(screen.getByText('Answer recorded')).toBeVisible();
});
