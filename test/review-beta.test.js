const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const handler = require('../api/beta-review');
const {valid, moments} = require('../server/vod-checker/beta');

test('only four distinct reviews activate Pro, with no rating required', async t => {
  const id = randomUUID();
  const seen = new Set();
  const original = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_TOKEN='test';
  t.after(()=>{if(original===undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN=original;});
  t.mock.method(global,'fetch',async (_,opts)=>{
    const args=JSON.parse(opts.body);
    assert.equal(args[0],'EVAL');
    assert.equal(args[7],4);
    seen.add(args[6]);
    return Response.json({result:seen.size===4?args[8]:0});
  });
  const submit = async body=>{
    const res={setHeader(){},end(value){this.data=value && JSON.parse(value);}};
    await handler({method:'POST',headers:{origin:'https://clipspike.com','x-vercel-forwarded-for':'127.0.0.1'},
      socket:{remoteAddress:'127.0.0.1'},body},res);
    return res;
  };
  assert.equal((await submit({id,vod:'unknown'})).statusCode,400);
  assert.equal((await submit({id,vod:moments[0].vod,decision:'keep'})).statusCode,400);
  for (const m of [moments[0],...moments.slice(0,3)]) {
    assert.equal((await submit({id,vod:m.vod})).data.complete,false);
  }
  const {pass}=(await submit({id,vod:moments[3].vod})).data;
  assert.ok(valid(pass));
  assert.ok(!valid(pass.replace(id,randomUUID())));
  assert.ok(!valid(pass,process.env,Date.now()+30*86400000));
  assert.ok(!valid('forged'));
});
