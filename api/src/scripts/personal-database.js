const mongoose = require('mongoose');

function isPersonalDatabase() {
  return /^aptitude_personal(?:_[a-zA-Z0-9_-]+)?$/.test(mongoose.connection.name || '');
}

function refusePersonalDatabase() {
  if (isPersonalDatabase()) {
    throw Error('This is a personal study database. Use npm run seed:personal instead.');
  }
}

module.exports = { isPersonalDatabase, refusePersonalDatabase };
