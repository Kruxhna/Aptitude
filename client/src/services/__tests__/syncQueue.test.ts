import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { api } from '../../api';
import { loadDraft, saveDraft, SprintDraft } from '../sprintDraft';
import { flushOfflineQueue } from '../syncQueue';

const mockUser = { userId: 'A', setUserFromResponse: jest.fn(), setPendingSync: jest.fn() };
const mockPath = jest.fn().mockResolvedValue(undefined);
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ fetch: jest.fn() }));
jest.mock('../../api', () => ({ api: { submitSprint: jest.fn() } }));
jest.mock('../../stores/useUserStore', () => ({ useUserStore: { getState: () => mockUser } }));
jest.mock('../../stores/usePathStore', () => ({ usePathStore: { getState: () => ({ fetchPathTree: mockPath }) } }));

const draft: SprintDraft = {
  session: { sprintId: 's1', type: 'standard', nodeId: 'path', mode: 'learn', timerEnabled: false,
    expiresAt: '2020-01-01T00:00:00Z', questionCount: 1, questions: [
      { id: 'q1', _id: 'q1', type: 'mcq', skill: 'logical', text: 'Choose', options: ['2', '3'] },
    ] },
  currentIndex: 0, deadline: null, elapsedMs: 0, status: 'pending',
  responses: [{ questionId: 'q1', answer: 0, timeMs: 2000 }],
};
const submit = api.submitSprint as jest.Mock;

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockUser.userId = 'A';
  (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: true });
  await saveDraft('A', draft);
});

test('a pending retry belongs to its author even after session expiry', async () => {
  (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({ isConnected: false });
  await flushOfflineQueue('A');
  mockUser.userId = 'B';
  await flushOfflineQueue('B');
  await flushOfflineQueue('A');
  expect(submit).not.toHaveBeenCalled();
  expect(mockUser.setUserFromResponse).not.toHaveBeenCalled();
  mockUser.userId = 'A';
  submit.mockResolvedValue({ sprintId: 's1', xpTotal: 0 });
  await Promise.all([flushOfflineQueue('A'), flushOfflineQueue('A')]);
  await flushOfflineQueue('A');
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith({ sprintId: 's1', responses: draft.responses }, 'A');
  expect(mockUser.setUserFromResponse).toHaveBeenCalledWith(expect.objectContaining({ xpTotal: 0 }));
  expect(mockPath).toHaveBeenCalledWith(true);
  expect((await loadDraft('A'))?.status).toBe('saved');
});

test.each([[400,'rejected'],[410,'expired'],[401,'pending'],[429,'pending'],[503,'pending'],[0,'pending']])(
  'retains unsaved attempts on %s', async (status, result) => {
    submit.mockRejectedValue({ response: { status } });
    await flushOfflineQueue('A');
    await flushOfflineQueue('A');
    const stored = await loadDraft('A');
    expect(stored?.status).toBe(result);
    expect(stored?.reason).toBeTruthy();
    expect(stored?.responses).toEqual(draft.responses);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(mockUser.setUserFromResponse).not.toHaveBeenCalled();
  });

test('legacy global entries are never replayed', async () => {
  await AsyncStorage.setItem('@gate_aptitude_offline_sprint_queue_v1', JSON.stringify([draft]));
  mockUser.userId = 'B';
  await flushOfflineQueue('B');
  expect(submit).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('@gate_aptitude_offline_sprint_queue_v1')).toBeTruthy();
});
