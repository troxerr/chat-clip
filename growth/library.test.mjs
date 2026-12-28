import test from 'node:test'
import assert from 'node:assert/strict'
import library from '../site/vod-checker/retention.js'
test('saved replay keeps the scan window and drops tracking and unrelated fields',()=>{
  const item=library.scan('?v=123456&minutes=15&start=60&utm_source=reddit&secret=no','Replay')
  assert.equal(item.path,'/vod-checker/?v=123456&minutes=15&start=60')
  assert.equal(library.scan('?sample=ranked','Sample'),undefined)
  assert.equal(library.scan('?qa=1&v=12345','QA'),undefined)
  assert.deepEqual(library.recent([item],item,20),[item])
})
test('saved ranges reject malformed paths and reversed bounds',()=>{
  const item={...library.scan('?v=123456','Test'),range:'5-20'}
  const saved=[item,{...item,path:'https://example.org'},{...item,range:'20-5'}]
  assert.deepEqual(library.decode(JSON.stringify({saved})).saved,[item])
  assert.deepEqual(library.decode('bad').history,[])
})
