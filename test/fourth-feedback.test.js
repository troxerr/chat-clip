const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/fourth-feedback');
const body = { vod:'12345', short:true, start:1800, from:2000, to:2040, token:require('node:crypto').randomUUID(), revision:1, decision:'keep', share:true };
const origin = 'https://clipspike.com';

test('feedback validates cached fourth, excludes partial scans and stores only ranking signals', async t => {
  const clip = {start:2000,end:2040,score:7,chattersPerMinute:80,clipRequests:2,keywords:['secret']};
  const result = {spikes:[{}, {}, {score:8}, clip],incomplete:false};
  const commands = [];
  t.mock.method(global,'fetch',async (_,opts) => {
    commands.push(JSON.parse(opts.body));
    return Response.json({result:1});
  });
  const handler = createHandler({KV_REST_API_URL:'https://invalid',KV_REST_API_TOKEN:'test'},()=>({
    get(key) {assert.equal(key,'12345:1800:15');return result;}
  }));
  async function submit(changes={}, site=origin) {
    const res={setHeader(){},end(){}};
    await handler({method:'POST',headers:{origin:site,'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'},body:{...body,...changes}},res);
    return res.statusCode;
  }
  assert.equal(await submit({},'https://invalid'),403);
  assert.equal(await submit({share:false}),400);
  assert.equal(await submit({decision:'other'}),400);
  assert.equal(await submit({reason:'menu'}),400);
  assert.equal(await submit({decision:'skip',reason:'free text'}),400);
  assert.equal(commands.length,0);
  assert.equal(await submit({from:1999}),409);
  result.incomplete=true;
  assert.equal(await submit(),409);
  result.incomplete=false;
  assert.equal(commands.length,2);
  assert.equal(await submit({score:999}),204);
  const first=commands.at(-1);
  assert.equal(await submit({revision:2,decision:'skip'}),204);
  const last=commands.at(-1);
  assert.equal(last[3],first[3]);
  const record=JSON.parse(last[5]);
  assert.deepEqual(record,{day:record.day,revision:2,decision:'skip',score:7,scan:'15m',duration:40,chattersPerMinute:80,clipRequests:2,thirdScore:8});
  assert.equal(await submit({revision:3,decision:'skip',reason:'menu'}),204);
  assert.equal(JSON.parse(commands.at(-1)[5]).reason,'menu');
  assert.equal(commands.at(-1)[3],first[3]);
  assert.equal(await submit({revision:4,decision:'keep'}),204);
  assert.equal(JSON.parse(commands.at(-1)[5]).reason,undefined);
  assert.equal(first[6],7776000);
  assert.equal(await submit({token:'qa-'+body.token}),204);
  assert.match(commands.at(-1)[3],/^clipspike:qa-fourth:/);
  assert.equal(commands.at(-1)[6],1800);
  assert.equal(result.spikes[3],clip);
});

test('daily counts require consent, isolate QA and omit rating content', async t => {
  const commands=[];
  t.mock.method(global,'fetch',async (_,opts)=>{
    commands.push(JSON.parse(opts.body));
    return Response.json({result:1});
  });
  const handle=createHandler({KV_REST_API_URL:'https://invalid',KV_REST_API_TOKEN:'test'},undefined,true);
  async function event(changes={}) {
    const res={setHeader(){},end(){}};
    await handle({method:'POST',headers:{origin,'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'},
      body:{consent:true,stage:'rated',token:body.token,...changes}},res);
    return res.statusCode;
  }
  for (const invalid of [{consent:false},{decision:'keep'},{reason:'menu'},{stage:'skip'}])
    assert.equal(await event(invalid),400);
  assert.equal(commands.length,0);
  assert.equal(await event(),204);
  assert.equal(await event(),204);
  assert.deepEqual(commands[0],commands[1]);
  assert.match(commands[0][4],/^clipspike:funnel:v1:.*:rated$/);
  assert.equal(await event({token:'qa-'+body.token}),204);
  assert.match(commands[2][4],/^clipspike:qa-funnel:/);
  for (const stage of ['beta_visit','beta_started','beta_watched','beta_shared','beta_complete','beta_review1','beta_review2','beta_review3','beta_converted']) {
    assert.equal(await event({stage}),204);
    assert.match(commands.at(-1)[4],/^clipspike:beta-events:v1:/);
    assert.equal(await event({stage,token:'qa-'+body.token}),204);
    assert.match(commands.at(-1)[4],/^clipspike:qa-beta-events:/);
  }
  assert.equal(JSON.stringify(commands).includes(body.token),false);
});
