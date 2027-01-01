const path = require('node:path');
const fs = require('node:fs/promises');
const Question = require('../models/Question');

const spatialRoot = path.resolve(__dirname,'../../content/spatial');
async function mediaManifest(questions, root=spatialRoot) {
  const names = new Set();
  for (const question of questions) {
    if (question.type !== 'spatial') continue;
    const paths = [question.imagePath,...(question.imageOptions || [])];
    if (paths.length !== 5 || new Set(paths).size !== 5) throw Error('Five distinct diagrams required.');
    for (const uri of paths) {
      const name = uri?.match(/^\/?(?:assets\/)?spatial\/([a-zA-Z0-9_.-]+)$/)?.[1];
      if (!name || name === '.' || name === '..') throw Error('Invalid diagram name');
      names.add(name);
    }
  }
  return Promise.all([...names].sort().map(async name=>{
    const file = await fs.stat(path.join(root,name));
    if (!file.isFile() || !file.size) throw Error('Empty diagram: '+name);
    return {name,bytes:file.size};
  }));
}

async function checkMedia() {
  const items = await Question.find({active:true,type:'spatial'},'type imagePath imageOptions').lean();
  if (!items.length) return false;
  await mediaManifest(items);
  return true;
}

module.exports = {checkMedia,mediaManifest,spatialRoot};
