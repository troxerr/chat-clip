const test = require("node:test");
const assert = require("node:assert/strict");
const { shortlist, evaluate } = require("../tools/benchmark-vod-slate.cjs");
const spikes = Array.from({ length: 10 }, (_, i) => Object.freeze({ start: i*40, end: i*40 + 35 }));
const row = { id: "12345", fixed: spikes.slice(0, 3), spikes: Object.freeze(spikes), complete: true, ms: 1000 };
const prep = (_, clips) => clips.map(clip => ({ ...clip, text: "example" }));
const forbidden = () => { throw Error("unexpected work"); };

test("require complete scans and an exact top three", async () => {
  assert.equal(await evaluate({ ...row, complete: false }, forbidden), null);
  assert.equal(await evaluate({ ...row, spikes: row.fixed }, forbidden), null);
  await assert.rejects(evaluate({ ...row, fixed: row.fixed.slice().reverse() }, forbidden), /baseline/);
});

test("skip overlaps and never replace an ineligible baseline by renumbering", () => {
  assert.deepEqual(shortlist([...row.fixed, row.fixed[0], ...spikes.slice(4)]), []);
  assert.deepEqual(shortlist([...spikes.slice(0,4), spikes[2], spikes[3], ...spikes.slice(6)]).map(x => x.rank),[4,7,8,9]);
});

test("same physical clip must win in both orders", async () => {
  const orders = [];
  const r = await evaluate(row, prep, clips => { orders.push(clips.map(x=>x.rank)); return 6; });
  assert.equal(r.pick, 6);
  assert.deepEqual(orders[0], orders[1].reverse());
  assert.equal((await evaluate(row, prep, clips => clips[0].rank)).pick, 4);
  assert.equal((await evaluate(row, prep, () => null)).pick, 4);
  assert.equal((await evaluate(row, prep, () => 12)).pick, 4);
  assert.deepEqual(row.fixed, spikes.slice(0, 3));
});

test("timeouts, missing speech and technical failures preserve the baseline", async () => {
  const late = await evaluate({ ...row, ms:68000 }, forbidden, forbidden);
  assert.equal(late.status, "deadline");
  for (const r of [late, await evaluate(row, forbidden), await evaluate(row, prep, forbidden),
    await evaluate(row, (_, clips) => clips, forbidden), await evaluate({...row,spikes:spikes.slice(0,4)}, forbidden)]) {
    assert.equal(r.pick,4);
    assert.ok(!r.votes);
  }
});

test("blind pool retains held fourth picks and excludes incomplete windows", () => {
  const { reviewPool } = require("../tools/benchmark-vod-slate.cjs");
  const pool = reviewPool([row, { ...row, complete: false }, { ...row, spikes: row.fixed },
    { ...row, id: "held", spikes: spikes.slice(0, 4) }]);
  assert.equal(pool.length, 2);
  assert.deepEqual(pool[0].fourth, spikes[3]);
  assert.deepEqual([pool[0].alt1.rank, pool[0].alt2.rank, pool[0].alt3.rank], [5, 6, 7]);
  assert.equal(pool[1].alt1, undefined);
  assert.deepEqual(pool[1].fourth, spikes[3]);
});
