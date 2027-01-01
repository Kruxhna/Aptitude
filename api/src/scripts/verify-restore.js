const fs = require('node:fs/promises');
const mongoose = require('mongoose');
const { verifyRestore } = require('../services/studyExport');

async function main() {
  const [id,input] = process.argv.slice(2);
  const {RESTORE_MONGO_URI,RESTORE_MEDIA_DIR} = process.env;
  if (!RESTORE_MONGO_URI || !RESTORE_MEDIA_DIR || !id || !input) {
    throw Error('Set RESTORE_MONGO_URI and RESTORE_MEDIA_DIR and run: node src/scripts/verify-restore.js LEARNER_ID EXPORT_FILE');
  }
  const expected = JSON.parse(await fs.readFile(input,'utf8'));
  await mongoose.connect(RESTORE_MONGO_URI,{autoCreate:false,autoIndex:false});
  const restored = await verifyRestore(mongoose.connection,id,expected,RESTORE_MEDIA_DIR);
  console.log('Restore matches the study export:',restored.counts);
}

main().catch(err=>{
  console.error('Verification failed:',err.message);
  process.exitCode = 1;
}).finally(()=>mongoose.disconnect());
