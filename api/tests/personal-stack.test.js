const { checkReadiness } = require('../src/routes/health');
const { mediaManifest } = require('../src/services/studyMedia');

test('standalone Mongo, a secondary, mock Redis and missing media cannot report ready', async()=>{
  const db = hello=>({db:{admin:()=>({command:async()=>hello})}});
  const replica = db({setName:'rs0',isWritablePrimary:true});
  const cache={ping:async()=>'PONG'};
  const good=()=>true;
  expect(await checkReadiness(db({isWritablePrimary:true}),cache,good)).toBe(false);
  expect(await checkReadiness(db({setName:'rs0',isWritablePrimary:false}),cache,good)).toBe(false);
  expect(await checkReadiness(replica,{...cache,isMock:true},good)).toBe(false);
  expect(await checkReadiness(replica,cache,()=>false)).toBe(false);
  expect(await checkReadiness(replica,cache,good)).toBe(true);
  await expect(mediaManifest([{type:'spatial',imagePath:'/spatial/a.png'}])).rejects.toThrow('Five');
});
