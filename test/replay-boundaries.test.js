const test = require('node:test');
const assert = require('node:assert/strict');
const { detect, publicResult } = require('../server/vod-checker/detect');

function replay(peaks, duration = 300) {
  const start = 901;
  const messages = [];
  for (let i = 0; i < duration; i += 5) {
    for (let n = 0; n < (peaks[i] || 2); n++) {
      messages.push({ offset: start + i, user: 'user' + n, text: peaks[i] ? 'NO WAY' : 'hello', emotes: [] });
    }
  }
  return publicResult(detect({id: '12345',lengthSeconds: 2000}, messages,
    {start, end: start + duration})).spikes;
}

test('a nearby second payoff gets its own cut with setup and a bounded tail', () => {
  const [first] = replay({100:35,105:29,110:24,115:25,120:21,155:20,160:18,165:17});
  assert.equal(first.chatSeconds,1001);
  assert.ok(first.followUp.start <= 901 + 145);
  assert.ok(first.followUp.end >= 901 + 175);
  assert.ok(first.followUp.end > first.end);
  assert.ok(first.followUp.end - first.followUp.start <= 65);
});

test('isolated and far-apart reactions stay tight, bounds respect nonzero scan offsets', () => {
  const spikes = replay({5:40,120:25,295:35});
  assert.equal(spikes.length,3);
  for (const spike of spikes) {
    assert.equal(spike.followUp,undefined);
    assert.ok(901 <= spike.start && spike.end <= 1201);
  }
});
