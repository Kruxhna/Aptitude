const mongoose = require('mongoose');
const { User } = require('../src/models');
const { handleJoinQueue, matchmakingPool } = require('../src/services/battleEngine');

afterEach(() => { matchmakingPool.clear(); jest.restoreAllMocks(); });

test('queue identity comes from authenticated socket and ignores a forged payload userId', async () => {
  const authenticatedId = new mongoose.Types.ObjectId();
  const forgedId = new mongoose.Types.ObjectId().toString();
  jest.spyOn(User, 'findById').mockResolvedValue({
    _id: authenticatedId, displayName: 'Verified user', elo: {}, mascot: { activeCostume: 'DEFAULT' },
  });
  const socket = { id: 'socket-auth-test', userId: authenticatedId.toString(), emit: jest.fn() };
  await handleJoinQueue(socket, { userId: forgedId });
  expect(matchmakingPool.get(socket.id).userId).toBe(authenticatedId.toString());
  expect(User.findById).toHaveBeenCalledWith(authenticatedId.toString());
});
