const test = require("node:test");
const assert = require("node:assert/strict");
const reactions = require("../dist/reactions.js");

function historyOf(value, length = 12) {
  return Array.from({ length }, () => value);
}

test("does not trigger during warmup", () => {
  const result = reactions.evaluateReaction({ history: historyOf(1, 11), participants: 50, reactions: 20 });
  assert.equal(result.trigger, false);
  assert.match(result.reasons[0], /warming up/);
});

test("quiet chat and a small bump do not trigger", () => {
  assert.equal(reactions.evaluateReaction({ history: historyOf(10), participants: 12, reactions: 6 }).trigger, false);
  assert.equal(reactions.evaluateReaction({ history: historyOf(10), participants: 10, reactions: 8 }).trigger, false);
});

test("a real spike triggers", () => {
  const result = reactions.evaluateReaction({ history: historyOf(10), participants: 20, reactions: 8 });
  assert.equal(result.trigger, true);
  assert.ok(result.threshold > 10);
  assert.ok(result.threshold < 20);
});

test("low-chat channels can trigger", () => {
  const result = reactions.evaluateReaction({ history: historyOf(2), participants: 5, reactions: 2 });
  assert.equal(result.trigger, true);
  assert.ok(result.threshold <= 5);
});

test("a previous raid does not mask the next highlight", () => {
  const history = [...historyOf(10, 59), 200];
  const result = reactions.evaluateReaction({ history, participants: 20, reactions: 8 });
  assert.equal(result.trigger, true);
  assert.ok(result.threshold < 30);
});

test("reaction share is enforced", () => {
  const result = reactions.evaluateReaction({ history: historyOf(10), participants: 30, reactions: 3 });
  assert.equal(result.trigger, false);
  assert.match(result.reasons.join(" "), /reactions/);
});

test("strongReaction remains a boolean wrapper", () => {
  assert.equal(reactions.strongReaction(historyOf(10), 20, 8, 12), true);
  assert.equal(reactions.strongReaction(historyOf(10), 12, 6, 12), false);
});

test("isReaction recognizes words and emote names", () => {
  const emotes = new Set(["KEKW", "PogChamp"]);
  assert.equal(reactions.isReaction("KEKW", emotes), true);
  assert.equal(reactions.isReaction("PogChamp PogChamp", emotes), true);
  assert.equal(reactions.isReaction("lol that was insane", emotes), true);
  assert.equal(reactions.isReaction("hello there", emotes), false);
  assert.equal(reactions.isReaction("hello", null), false);
});

test("collectEmotes counts occurrences and topEmotes sorts them", () => {
  const emotes = new Map([["KEKW", "1"], ["PogChamp", "2"]]);
  const counts = reactions.collectEmotes("KEKW KEKW PogChamp hello", emotes);
  assert.equal(counts.get("KEKW"), 2);
  assert.equal(counts.get("PogChamp"), 1);
  assert.equal(counts.has("hello"), false);
  assert.deepEqual(reactions.topEmotes(counts), [
    { name: "KEKW", count: 2 },
    { name: "PogChamp", count: 1 }
  ]);
});

test("rank caps pace and clip requests without bypassing the reaction floor", () => {
  const window = { history: historyOf(0), participants: 50, reactions: 25 };
  const rank = reactions.evaluateReaction(window).rank;
  assert.equal(rank, 8);
  assert.equal(reactions.evaluateReaction({ ...window, clipRequests: 1 }).rank, rank + 0.5);
  assert.equal(reactions.evaluateReaction({ ...window, clipRequests: 20 }).rank, rank + 1.5);
  assert.equal(reactions.evaluateReaction({ ...window, reactions: 3, clipRequests: 3 }).vodCandidate, false);
  assert.equal(reactions.isReaction("clip this"), true);
});

test("highlight bounds clamp to a partial recording at both ends", () => {
  const result = reactions.highlightBounds({ first: 0, last: 5, peak: 5, windowSec: 5, from: 1, to: 3 });
  assert.deepEqual(result, { start: 1, end: 3 });
});

test("sustained reactions get fifteen extra seconds of tail, bounded by the source", () => {
  const sustained = { first: 100, last: 125, peak: 120, windowSec: 5 };
  assert.equal(reactions.highlightBounds(sustained).end, 152.5);
  assert.equal(reactions.highlightBounds({ ...sustained, to: 140 }).end, 140);
  assert.equal(reactions.highlightBounds({ ...sustained, last: 120 }).end, 132.5);
});

test("an unsupported single-window spike ranks below a sustained reaction", () => {
  assert.ok(reactions.burstRank(12, 5) < reactions.burstRank(10, 25));
  assert.equal(reactions.burstRank(12, 5, 1), 12);
});

test("energy requires independent support and cannot bypass the pace gate", () => {
  const score = expressive => reactions.evaluateReaction({
    history: historyOf(10), participants: 10, reactions: 10, expressive
  });
  assert.equal(score(1).rank, score(0).rank);
  assert.ok(score(8).rank > score(2).rank);
  assert.equal(score(10).trigger, false);
  assert.equal(score(10).vodCandidate, false);
  for (const text of ["welcome raiders 😂", "RAID HYPE pog", "giveaway LETS GOOO"]) {
    assert.equal(reactions.isScorableChat("viewer", text), false);
  }
  assert.equal(reactions.isReaction("LET’S GOOOO"), true);
  assert.equal(reactions.isReaction("lets gossip"), false);
});

test("classifies funny, shocking, hype and filler chat", () => {
  const kind = (text) => reactions.classifyChat(text);
  assert.equal(kind("LMAOOO 💀").funny, true);
  assert.equal(kind("wtf did he just say").shock, true);
  assert.equal(kind("is this real???").shock, true);
  assert.equal(kind("LETS GOOOO").hype, true);
  assert.equal(kind("gg").generic, true);
  assert.equal(kind("hi").funny, false);
  assert.equal(kind("lol gg").generic, false);
});

test("funny or shocking crowds outrank plain hype and filler of equal size", () => {
  const base = { history: historyOf(10), participants: 20, reactions: 10 };
  const rank = (vibe) => reactions.evaluateReaction({ ...base, vibe }).rank;
  const plain = rank({});
  assert.ok(rank({ funny: 12 }) > rank({ hype: 12 }));
  assert.ok(rank({ shock: 12 }) > rank({ hype: 12 }));
  assert.ok(rank({ hype: 12 }) > plain);
  assert.ok(rank({ generic: 12 }) < plain);
  assert.equal(reactions.evaluateReaction({ ...base, vibe: { funny: 12 } }).vibe.label, "funny");
  assert.equal(reactions.evaluateReaction(base).vibe.label, null);
});

test("vibe tally counts each chatter once per category", () => {
  const tally = reactions.createVibeTally();
  tally.add("a", "KEKW");
  tally.add("a", "LMAO");
  tally.add("b", "gg");
  tally.add("c", "wtf");
  assert.deepEqual(tally.counts(), { funny: 1, shock: 1, hype: 0, generic: 1 });
  tally.clear();
  assert.deepEqual(tally.counts(), { funny: 0, shock: 0, hype: 0, generic: 0 });
});

test("a funny crowd keeps most of its bonus when the jump over a busy chat is modest", () => {
  // About 2 standard deviations over baseline, like a laugh in an always-loud chat.
  const base = { history: historyOf(60), participants: 75, reactions: 40 };
  const plain = reactions.evaluateReaction(base);
  const funny = reactions.evaluateReaction({ ...base, vibe: { funny: 38 } });
  assert.ok(plain.zScore > 1 && plain.zScore < 3, `z ${plain.zScore}`);
  assert.ok(funny.rank - plain.rank >= 1.5, `bonus ${funny.rank - plain.rank}`);
});

test("a big chat jump with no funny, shocking or hype character ranks lower once chat is classified", () => {
  const base = { history: historyOf(10), participants: 30, reactions: 12 };
  const unclassified = reactions.evaluateReaction(base).rank;
  const bland = reactions.evaluateReaction({ ...base, vibe: { funny: 0, shock: 0, hype: 0, generic: 0 } }).rank;
  const laughing = reactions.evaluateReaction({ ...base, vibe: { funny: 12, shock: 0, hype: 0, generic: 0 } }).rank;
  assert.ok(bland < unclassified, `${bland} < ${unclassified}`);
  assert.ok(laughing > unclassified, `${laughing} > ${unclassified}`);
});
