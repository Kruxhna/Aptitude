const fs = require('node:fs/promises');
const mongoose = require('mongoose');
const { buildStudyExport } = require('../services/studyExport');

async function main() {
  const [id,output] = process.argv.slice(2);
  if (!process.env.MONGO_URI || !id || !output) {
    throw Error('Set MONGO_URI and run: node src/scripts/export-study.js LEARNER_ID NEW_FILE');
  }
  await mongoose.connect(process.env.MONGO_URI,{autoCreate:false,autoIndex:false});
  const study = await buildStudyExport(mongoose.connection,id,process.env.STUDY_MEDIA_DIR);
  await fs.writeFile(output,JSON.stringify(study,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Exported study data:',study.counts);
}

main().catch(err=>{
  console.error('Export failed:',err.message);
  process.exitCode = 1;
}).finally(()=>mongoose.disconnect());
