const test = require("node:test");
const assert = require("node:assert/strict");
const { parseVodUrl, parseTimestamp, formatTimestamp, fetchVodInfo, fetchChat, fetchViewerNomination } = require("../lib/twitch-vod.js");
const { scanChat } = require("../lib/vodscan.js");
const { rankVodMoments, suggestVodMoment } = require("../lib/vod-rank.js");
const { parseArgs, clipStamp } = require("../vod.cjs");

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("parseVodUrl accepts common VOD link shapes", () => {
  assert.deepEqual(parseVodUrl("https://www.twitch.tv/videos/2281234567"), { id: "2281234567", startAt: null });
  assert.deepEqual(parseVodUrl("twitch.tv/videos/2281234567?t=1h2m3s"), { id: "2281234567", startAt: 3723 });
  assert.equal(parseVodUrl("https://m.twitch.tv/videos/2281234567").id, "2281234567");
  assert.equal(parseVodUrl("https://www.twitch.tv/somechannel/video/2281234567").id, "2281234567");
  assert.equal(parseVodUrl("2281234567").id, "2281234567");
  assert.equal(parseVodUrl("https://www.youtube.com/videos/2281234567"), null);
  assert.equal(parseVodUrl("https://www.twitch.tv/somechannel"), null);
  assert.equal(parseVodUrl(""), null);
});

test("timestamps parse and format", () => {
  assert.equal(parseTimestamp("1:02:03"), 3723);
  assert.equal(parseTimestamp("2:03"), 123);
  assert.equal(parseTimestamp("90"), 90);
  assert.equal(parseTimestamp("1h"), 3600);
  assert.equal(parseTimestamp("5m30s"), 330);
  assert.equal(parseTimestamp("nonsense"), null);
  assert.equal(formatTimestamp(3723), "1:02:03");
  assert.equal(formatTimestamp(65), "1:05");
  assert.equal(clipStamp(3723), "1h02m03s");
});

test("parseArgs reads options", () => {
  const options = parseArgs(["https://twitch.tv/videos/123456", "--top", "5", "--start", "10:00", "--end", "1:00:00", "--scan-only"]);
  assert.equal(options.url, "https://twitch.tv/videos/123456");
  assert.equal(options.top, 5);
  assert.equal(options.start, 600);
  assert.equal(options.end, 3600);
  assert.equal(options.scanOnly, true);
  assert.equal(options.aiRank, undefined);
  assert.equal(parseArgs(["--ai-rank", "123456"]).aiRank, true);
  assert.equal(options.full, false);
});

test("fetchVodInfo maps the GraphQL video", async () => {
  let sent = null;
  const fetchImpl = async (url, init) => {
    sent = { url, init };
    return jsonResponse({ data: { video: { id: "123456", title: "Ranked grind", lengthSeconds: 7200, createdAt: "2026-11-01T00:00:00Z", owner: { id: "99", login: "SomeStreamer", displayName: "SomeStreamer" } } } });
  };
  const info = await fetchVodInfo("123456", { fetchImpl });
  assert.equal(sent.url, "https://gql.twitch.tv/gql");
  assert.ok(sent.init.headers["Client-ID"]);
  assert.equal(info.channel, "somestreamer");
  assert.equal(info.channelId, "99");
  assert.equal(info.lengthSeconds, 7200);
});

test("fetchVodInfo explains a missing VOD", async () => {
  const fetchImpl = async () => jsonResponse({ data: { video: null } });
  await assert.rejects(fetchVodInfo("123456", { fetchImpl }), /not found/);
});

// Fake chat: one message every second for 600 seconds, pages of 50 from the requested offset.
function fakeChatServer(total = 600, pageSize = 50) {
  const all = Array.from({ length: total }, (_, i) => ({
    id: `c${i}`,
    commenter: { id: String(i % 37), login: `user${i % 37}`, displayName: `User${i % 37}` },
    contentOffsetSeconds: i,
    message: { fragments: [{ text: i % 5 ? "hello" : "KEKW", emote: i % 5 ? null : { emoteID: "1" } }] }
  }));
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const offset = body.variables.contentOffsetSeconds;
    calls.push(offset);
    const edges = all.filter((c) => c.contentOffsetSeconds >= offset).slice(0, pageSize).map((node) => ({ node }));
    const hasNextPage = all.some((c) => c.contentOffsetSeconds > (edges.length ? edges.at(-1).node.contentOffsetSeconds : offset));
    return jsonResponse({ data: { video: { comments: { edges, pageInfo: { hasNextPage } } } } });
  };
  return { fetchImpl, calls };
}

test("fetchChat pages by offset across parallel slices without duplicates", async () => {
  const { fetchImpl, calls } = fakeChatServer();
  const progress = [];
  const comments = await fetchChat("123456", { start: 0, end: 600, workers: 2, fetchImpl, onProgress: (p) => progress.push(p) });
  assert.equal(comments.length, 600);
  assert.equal(new Set(comments.map((c) => c.id)).size, 600);
  assert.deepEqual(comments.slice(0, 3).map((c) => c.offset), [0, 1, 2]);
  assert.equal(comments[0].user, "user0");
  assert.deepEqual(comments[0].emotes, ["KEKW"]);
  assert.ok(calls.length >= 12 && calls.length < 40, `unexpected page count ${calls.length}`);
  assert.equal(progress.at(-1).fraction, 1);
});

test("fetchChat terminates when one second holds more messages than a page", async () => {
  const dense = Array.from({ length: 200 }, (_, i) => ({ id: `d${i}`, commenter: { login: `u${i}` }, contentOffsetSeconds: 10, message: { fragments: [{ text: "W" }] } }));
  const fetchImpl = async (url, init) => {
    const offset = JSON.parse(init.body).variables.contentOffsetSeconds;
    const edges = dense.filter((c) => c.contentOffsetSeconds >= offset).slice(0, 50).map((node) => ({ node }));
    return jsonResponse({ data: { video: { comments: { edges, pageInfo: { hasNextPage: offset < 10 } } } } });
  };
  const comments = await fetchChat("1234567", { start: 0, end: 60, fetchImpl });
  assert.ok(comments.length >= 50);
});

test("fetchChat surfaces GraphQL errors", async () => {
  const fetchImpl = async () => jsonResponse([{ errors: [{ message: "PersistedQueryNotFound" }] }]);
  await assert.rejects(fetchChat("123456", { start: 0, end: 30, fetchImpl }), /PersistedQueryNotFound/);
});

function syntheticChat({ length = 1800, spikes = [] }) {
  const comments = [];
  let n = 0;
  for (let t = 0; t < length; t += 1) {
    // Quiet baseline: about 3 chatters per 5-second window.
    if (t % 2 === 0) comments.push({ id: `b${n++}`, offset: t + 0.1, user: `regular${t % 7}`, text: "hi chat", emotes: [] });
  }
  for (const at of spikes) {
    for (let i = 0; i < 40; i += 1) {
      comments.push({ id: `s${n++}`, offset: at + (i % 5) * 0.9, user: `fan${i}`, text: i % 2 ? "KEKW KEKW" : "LMAO no way", emotes: i % 2 ? ["KEKW"] : [] });
    }
  }
  return comments;
}

test("AI ranking can promote a smaller spike using chat and transcript context", async () => {
  const comments = syntheticChat({ spikes: [600, 1200] });
  comments.push(...Array.from({ length: 30 }, (_, i) => ({
    offset: 602, user: `raider${i}`, text: "RAID HYPE KEKW", emotes: ["KEKW"]
  })));
  comments.push({ offset: 1202, user: "private-user", text: "That punchline landed", emotes: [] });
  const { moments } = scanChat(comments);
  const spikeRank = [...moments].sort((a, b) => b.rank - a.rank);
  assert.ok(spikeRank[0].at < 700);

  const ranked = await rankVodMoments(moments, comments, {
    signal: new AbortController().signal,
    readTranscript: async moment => moment.at < 700 ? "" : "Why did my duo bring a fishing rod to the tournament?",
    review: async candidate => {
      assert.equal(JSON.stringify(candidate).includes("private-user"), false);
      if (!candidate.transcript) return { score: 15, reason: "Raid hype" };
      assert.ok(candidate.chat.includes("That punchline landed"));
      return { score: 90, reason: "Clear setup and payoff" };
    }
  });
  assert.deepEqual(ranked.map(moment => moment.at), spikeRank.map(moment => moment.at).reverse());
  assert.deepEqual(ranked[0].aiReview, {
    score: 90, reason: "Clear setup and payoff", rank: 1, spikeRank: 2, transcriptUsed: true
  });
  assert.equal(ranked[1].aiReview.transcriptUsed, false);
  assert.ok(moments.every(moment => !moment.aiReview));
});

test("AI ranking shows the lead-in without letting a busy chat crowd out the reaction", async () => {
  const say = (count, offset, step, text) => Array.from({ length: count }, (_, i) => ({ offset: offset + i * step, text: `${text} ${i}` }));
  const comments = [
    { offset: 580, text: "too early" },
    ...say(50, 586, 0.25, "setup"),
    { offset: 599, text: "KEKW" },
    { offset: 601, text: "KEKW" },
    ...say(30, 602, 0.1, "reaction")
  ];
  let chat;
  await rankVodMoments([{ at: 605, rank: 1, reactionStart: 600, reactionEnd: 605 }], comments, {
    signal: new AbortController().signal,
    readTranscript: async () => "",
    review: async candidate => { chat = candidate.chat; return { score: 50, reason: "Unclear" }; }
  });
  // The ten messages closest to the reaction, then the first twenty of the reaction itself.
  assert.deepEqual(chat, [
    ...Array.from({ length: 10 }, (_, i) => `setup ${40 + i}`),
    "KEKW",
    ...Array.from({ length: 19 }, (_, i) => `reaction ${i}`)
  ]);
});

test("AI ranking retains spike order on ties and leaves candidates beyond the review cap in spike order", async () => {
  const moments = Array.from({ length: 22 }, (_, rank) => ({ at: rank * 300, rank }));
  const ranked = await rankVodMoments(moments, [], {
    signal: new AbortController().signal,
    readTranscript: async () => "",
    review: async () => ({ score: 50, reason: "Unclear" })
  });
  assert.deepEqual(ranked.map(moment => moment.rank), moments.map(moment => moment.rank).reverse());
  assert.equal(ranked.filter(moment => moment.aiReview).length, 20);
});

test("AI ranking rejects an invalid model response without mutating the baseline", async () => {
  const moment = { at: 600, rank: 1 };
  await assert.rejects(rankVodMoments([moment], [], {
    signal: new AbortController().signal,
    readTranscript: async () => "",
    review: async () => ({ score: 101, reason: "Invalid score" })
  }), /invalid ranking/);
  assert.equal(moment.aiReview, undefined);
});

test("AI suggests only the best extra moment and leaves the standard picks alone", async () => {
  const candidates = [5, 4, 3, 2, 1].map(rank => ({ at: rank * 300, rank }));
  const primary = candidates.slice(0, 3);
  const reads = [];
  const progress = [];
  const suggestion = await suggestVodMoment(primary, candidates, [], {
    signal: new AbortController().signal,
    check: async () => {},
    readTranscript: async moment => {
      reads.push(moment.at);
      return String(moment.rank);
    },
    onProgress: (index, total) => progress.push([index, total]),
    review: async candidate => ({ score: 100 - Number(candidate.transcript), reason: "Payoff" })
  });
  assert.deepEqual(reads, [600, 300]);
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
  assert.equal(suggestion.at, 300);
  assert.equal(suggestion.aiReview.spikeRank, 5);
  assert.deepEqual(primary, [{ at: 1500, rank: 5 }, { at: 1200, rank: 4 }, { at: 900, rank: 3 }]);
});

test("an exhausted shortlist returns no suggestion without calling Ollama", async () => {
  const candidates = [{ at: 600, rank: 1 }];
  assert.equal(await suggestVodMoment(candidates, candidates, [], {
    check: () => assert.fail("The model should not be needed")
  }), undefined);
});

test("the vision beta fixes the standard pick count at three", () => {
  assert.equal(parseArgs(["123456", "--ai-vision", "--top", "10"]).top, 3);
  assert.equal(parseArgs(["123456", "--ai-rank", "--top", "10"]).top, 10);
});

test("vision review sends three frames and text to local Ollama and skips missing evidence", async t => {
  const frames = ["frame-one", "frame-two", "frame-three"];
  const requests = t.mock.method(globalThis, "fetch", async (url, request) => {
    assert.equal(url, "http://127.0.0.1:11434/api/chat");
    const body = JSON.parse(request.body);
    assert.equal(body.model, "qwen3.5:9b");
    assert.equal(body.format, undefined);
    assert.deepEqual(body.messages[1].images, frames);
    assert.deepEqual(JSON.parse(body.messages[1].content), { chat: ["great play"], transcript: "The payoff" });
    return new Response(JSON.stringify({ message: { content: '{"score":75,"reason":"Clear payoff"}' } }));
  });
  const moments = [{ at: 5, rank: 2 }, { at: 10, rank: 1, reactionStart: 10, reactionEnd: 15 }];
  const suggestion = await suggestVodMoment([], moments, [{ offset: 10, text: "great play" }], {
    signal: new AbortController().signal,
    check: async () => {},
    readEvidence: async moment => moment.at === 10 ? { transcript: "The payoff", frames } : null
  });
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(suggestion.at, 10);
  assert.equal(suggestion.aiReview.framesUsed, 3);
});

test("scanChat finds spikes and ignores quiet chat", () => {
  const comments = syntheticChat({ spikes: [600, 1200] });
  const result = scanChat(comments, { start: 0, end: 1800 });
  assert.equal(result.total, 2);
  assert.deepEqual(result.moments.map((m) => Math.round(m.at)), [605, 1205]);
  assert.ok(result.moments[0].participants >= 40);
  assert.equal(result.moments[0].topEmotes[0].name, "KEKW");
  assert.equal(result.activity.length, 360);
  const signals = result.moments[0].signals;
  assert.ok(signals.chatterJump > 3, `jump ${signals.chatterJump}`);
  assert.equal(signals.chatters, result.moments[0].participants);
  assert.equal(signals.topMessage, "LMAO no way");
  assert.equal(signals.emoteDiversity, 1);
  assert.equal(typeof signals.strong, "boolean");

  const quiet = scanChat(syntheticChat({}), { start: 0, end: 1800 });
  assert.equal(quiet.total, 0);
});

test("scanChat keeps the strongest moments up to the limit, in time order", () => {
  const comments = syntheticChat({ length: 3600, spikes: [400, 900, 1500, 2100, 2700] });
  // Make the 2100 spike much stronger.
  for (let i = 0; i < 80; i += 1) comments.push({ id: `x${i}`, offset: 2100 + (i % 5) * 0.9, user: `big${i}`, text: "OMEGALUL", emotes: [] });
  const result = scanChat(comments, { start: 0, end: 3600, limit: 2 });
  assert.equal(result.strong, 5);
  assert.equal(result.total, 2);
  assert.equal(result.moments.length, 2);
  assert.ok(result.moments.some((m) => Math.round(m.at) === 2105));
  assert.ok(result.moments[0].at < result.moments[1].at);
});

test("scanChat keeps picks at least five minutes apart by default", () => {
  const comments = syntheticChat({ spikes: [600, 630, 840, 1000] });
  const result = scanChat(comments, { start: 0, end: 1800 });
  assert.equal(result.gapSec, 300);
  const times = result.moments.map((m) => m.at);
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i] - times[i - 1] >= 300, `${times[i - 1]} and ${times[i]} are too close`);
  assert.equal(result.total, 2);
});

test("scanChat minGapSec can be shortened", () => {
  const comments = syntheticChat({ spikes: [600, 840] });
  assert.equal(scanChat(comments, { start: 0, end: 1800 }).total, 1);
  assert.equal(scanChat(comments, { start: 0, end: 1800, minGapSec: 120 }).total, 2);
});

test("scanChat keeps only the stronger of two strong spikes three minutes apart", () => {
  const comments = syntheticChat({ spikes: [600, 780] });
  for (let i = 0; i < 60; i += 1) comments.push({ id: `big${i}`, offset: 780 + (i % 5) * 0.9, user: `big${i}`, text: "OMEGALUL", emotes: [] });
  const result = scanChat(comments, { start: 0, end: 1800 });
  assert.ok(result.strong >= 2, `expected both spikes to be strong, got ${result.strong}`);
  assert.deepEqual(result.moments.map((m) => Math.round(m.at)), [785]);
});

test("scanChat still ranks moments on a loud channel where nothing clears the live threshold", () => {
  const comments = [];
  let n = 0;
  for (let t = 0; t < 1800; t += 0.2) comments.push({ id: `b${n++}`, offset: t, user: `u${n % 400}`, text: "chatting", emotes: [] });
  for (const at of [700, 1300]) {
    for (let i = 0; i < 14; i += 1) comments.push({ id: `m${n++}`, offset: at + (i % 5), user: `hype${at}-${i}`, text: "KEKW", emotes: ["KEKW"] });
  }
  const result = scanChat(comments, { start: 0, end: 1800, limit: 5, settings: { sensitivity: 2 } });
  assert.equal(result.strong, 0);
  assert.deepEqual(result.moments.map((m) => Math.round(m.at)), [705, 1305]);
  assert.equal(result.moments[0].strong, false);
});

test("scanChat uses chat before reportFrom only as a baseline", () => {
  const comments = syntheticChat({ spikes: [300, 1200] });
  const result = scanChat(comments, { start: 0, reportFrom: 600, end: 1800 });
  assert.deepEqual(result.moments.map((m) => Math.round(m.at)), [1205]);
  assert.equal(result.activity[0].at, 600);
});

test("parseArgs reads the gap, hook and captions flags", () => {
  const { parseArgs: parse } = require("../vod.cjs");
  const defaults = parse(["https://www.twitch.tv/videos/1"]);
  assert.equal(defaults.gap, 300);
  assert.equal(defaults.hook, false);
  assert.equal(defaults.captions, false);
  assert.equal(parse(["x", "--gap", "5"]).gap, 30);
  assert.equal(parse(["x", "--gap", "99999"]).gap, 1800);
  assert.equal(parse(["x", "--gap", "120"]).gap, 120);
  const options = parse(["x", "--hook", "--hook-text", "HE DID IT", "--captions"]);
  assert.equal(options.hook, true);
  assert.equal(options.hookText, "HE DID IT");
  assert.equal(options.captions, true);
});

test("scanChat rejects a noisy spike with too few distinct reactors", () => {
  const comments = syntheticChat({ length: 600 });
  for (let i = 0; i < 50; i++) {
    comments.push({ offset: 400, text: "hi chat", user: "visitor" + i });
    comments.push({ offset: 400, text: "clip this", user: i % 2 ? "fanA" : "FaNA" });
    comments.push({ offset: 400, text: "lol", user: "fanB" });
  }
  assert.equal(scanChat(comments, { end: 600 }).total, 0);
});

test("scanChat caps bursts and excludes chatter after the scan interval", () => {
  const comments = syntheticChat({ length: 600, spikes: [400, 405, 410, 415, 420, 425] });
  const { moments } = scanChat(comments, { end: 423, minGapSec: 1, mergeSec: 10 });
  assert.deepEqual(moments.map(m => [m.reactionStart, m.reactionEnd]), [[400, 415], [415, 425]]);
  assert.equal(scanChat(comments, { end: 420, minGapSec: 1, mergeSec: 10 }).moments.at(-1).reactionEnd, 420);
});

test("a spoken reaction near the action can open a clip without changing its end", () => {
  const { findSpokenOpening } = require("../lib/captions.js");
  const json = { transcription: [
    { text: "They are dying laughing.", offsets: { from: 300 } },
    { text: "Oh my gosh, Faxuty's laughing his ass off.", offsets: { from: 12440 } },
    { text: "They just won!", offsets: { from: 38000 } },
  ] };
  assert.equal(findSpokenOpening(json, 15), 12.44);
  assert.equal(findSpokenOpening(json, 34), null);
  assert.equal(findSpokenOpening({ transcription: [{ text: "Let's check another stream.", offsets: { from: 12000 } }] }, 15), null);
});

test("spoken evidence can promote a candidate across the export cutoff", () => {
  const { selectReviewedMoments } = require("../vod.cjs");
  const moments = [{ at: 100, rank: 9 }, { at: 500, rank: 8.9, spokenOpening: 12 }, { at: 900, rank: 7 }];
  // A spoken opening breaks a near-tie...
  assert.deepEqual(selectReviewedMoments(moments, 1).map(m => m.at), [500]);
  assert.deepEqual(selectReviewedMoments(moments, 2).map(m => m.at), [100, 500]);
  // ...but cannot lift a clearly weaker moment over a funnier, stronger one.
  const crowd = [{ at: 100, rank: 2.74 }, { at: 500, rank: 2.4, spokenOpening: 12 }];
  assert.deepEqual(selectReviewedMoments(crowd, 1).map(m => m.at), [100]);
  assert.deepEqual(selectReviewedMoments(moments.map(m => ({ ...m, spokenOpening: null })), 1).map(m => m.at), [100]);
});

test("confirmed incomplete replay lowers confidence when the local chat baseline is sparse", () => {
  const comments = Array.from({ length: 20 }, (_, i) => ({ offset: 100, user: "fan" + i, text: "lol" }));
  const complete = scanChat(comments, { end: 180 });
  const partial = scanChat(comments, { end: 180, incomplete: true });
  assert.equal(partial.incomplete, true);
  assert.equal(partial.moments[0].at, complete.moments[0].at);
  assert.ok(partial.moments[0].rank < complete.moments[0].rank);
});

test("auto muting matches whole profanity; manual selection targets a single occurrence", () => {
  const { isProfane, maskWords, muteIntervals, parseWordSelection } = require("../lib/vod-edit");
  const words = [
    { text: "Damn!", start: 0.18, end: 0.35 },
    { text: "class", start: 0.39, end: 0.58 },
    { text: "damn", start: 0.8, end: 1.01 }
  ];
  assert.deepEqual(words.map(word => isProfane(word.text)), [true, false, true]);
  assert.equal(parseWordSelection("4", words.length), null);
  assert.deepEqual([...parseWordSelection("", words.length)], []);
  const selected = parseWordSelection("3, 3", words.length);
  assert.deepEqual(maskWords(words, selected).map(word => word.text), ["Damn!", "class", "d***"]);
  assert.deepEqual(muteIntervals(words, selected, 1).map(({ start, end }) => [start.toFixed(2), end]), [["0.70", 1]]);
});

test("VOD titles prefer nearby speech, scrub muted words, and fall back to VOD context", () => {
  const { clipTitle, titleSlug } = require("../lib/vod-edit");
  const words = ["We", "won", "the", "damn", "final", "round!"].map((text, index) => ({
    text, start: index / 3, end: (index + 1) / 3
  }));
  const context = { words, selected: new Set([3]), reason: "Selected VOD range", vodTitle: "Ranked / playoffs" };
  assert.equal(clipTitle({ ...context, actionOffset: 1 }), "We won the final round");
  assert.equal(titleSlug(clipTitle({ ...context, actionOffset: 90 })), "ranked-playoffs");
  assert.equal(titleSlug("Win: second round? <ranked>/playoffs."), "win-second-round-ranked-playoffs");
  assert.equal(titleSlug("Are you stealing stacks again the pressure on he’s got"), "are-you-stealing-stacks-again");
});


test("desktop manual selection ignores other clips and validates word indices", async () => {
  const { PassThrough } = require("node:stream");
  const { desktopTranscriptInput } = require("../lib/vod-edit");
  const input = new PassThrough();
  const controller = new AbortController();
  const events = [];
  const selectWords = desktopTranscriptInput({
    input, signal: controller.signal, emit: (type, event) => events.push({ type, ...event }),
    cancel: () => controller.abort(new Error("cancelled"))
  });
  const reply = (requestId, indices) =>
    input.write(JSON.stringify({ type: "vod-mute-selection", requestId, indices }) + "\n");
  const words = [{ text: "again", start: 0, end: 0.5 }, { text: "again", start: 1, end: 1.5 }];
  const first = selectWords(words, { index: 1, at: 25, duration: 3 });
  assert.equal(events[0].type, "vod-transcript");
  assert.deepEqual(events[0].words, words);
  const firstId = events[0].requestId;
  reply("old", [0]);
  reply(firstId, [2]);
  reply(firstId, [1]);
  assert.deepEqual([...await first], [1]);
  const second = selectWords(words, { index: 2, at: 50, duration: 3 });
  reply(firstId, [0]);
  reply(events[1].requestId, []);
  assert.deepEqual([...await second], []);
  const third = selectWords(words, { index: 3, at: 75, duration: 3 });
  input.end();
  await assert.rejects(third, /cancelled/);
});

test("desktop cancel works while the engine is waiting for transcript selection", async () => {
  const { PassThrough } = require("node:stream");
  const { desktopTranscriptInput } = require("../lib/vod-edit");
  const input = new PassThrough();
  const controller = new AbortController();
  const selectWords = desktopTranscriptInput({
    input, signal: controller.signal, emit() {}, cancel: () => controller.abort(new Error("cancelled"))
  });
  const selection = selectWords([{ text: "word", start: 0, end: 0.5 }], {});
  input.write('{"type":"cancel"}\n');
  await assert.rejects(selection, /cancelled/);
});


test("a Twitch local range uses exact segment boundaries, init files, and discontinuities", () => {
  const { parseVodSegments } = require("../lib/vod-playlist");
  const segments = parseVodSegments([
    "#EXTM3U", '#EXT-X-MAP:URI="init.mp4"', "#EXTINF:9.8,", "first.mp4",
    "#EXTINF:10.2,", "second.mp4", "#EXT-X-DISCONTINUITY", '#EXT-X-MAP:URI="new-init.mp4"',
    "#EXTINF:4,", "third.mp4", "#EXT-X-ENDLIST"
  ].join("\n"), "https://example.com/replay/index.m3u8");
  assert.deepEqual(segments.map(({ start, end }) => [start, end]), [[0, 9.8], [9.8, 20], [20, 24]]);
  assert.deepEqual(segments[2], { start: 20, end: 24, duration: 4,
    init: "https://example.com/replay/new-init.mp4", uri: "https://example.com/replay/third.mp4", discontinuity: true });
});

// Twitch limiting a client: HTTP 200, no comments, "no next page".
const throttledReply = () => jsonResponse({ data: { video: { comments: { edges: [], pageInfo: { hasNextPage: false } } } } });
const askedOffset = (init) => JSON.parse(init.body).variables.contentOffsetSeconds;

async function scanThrottled(isThrottled, { total = 600, end = 600, workers = 2 } = {}) {
  const server = fakeChatServer(total);
  let request = 0;
  let missing = 0;
  const comments = await fetchChat("123456", {
    start: 0, end, workers, emptyRetryDelaysMs: [1, 1],
    onMissingChat: () => { missing += 1; },
    fetchImpl: async (url, init) => isThrottled(askedOffset(init), request++) ? throttledReply() : server.fetchImpl(url, init)
  });
  return { comments, missing };
}

test("fetchChat retries an empty reply that Twitch sends when limiting requests", async () => {
  const { comments, missing } = await scanThrottled((offset, request) => request % 3 === 1);
  assert.equal(comments.length, 600);
  assert.equal(missing, 0);
});

test("fetchChat reports a gap when a slice stays empty but later chat exists", async () => {
  const { comments, missing } = await scanThrottled((offset) => offset > 0 && offset < 300);
  assert.ok(comments.length < 600);
  assert.equal(missing, 1);
});

test("fetchChat reports missing chat when the end of a replay stays empty", async () => {
  let limited = false;
  const { missing } = await scanThrottled((offset) => (limited ||= offset >= 450));
  assert.equal(missing, 1);
});

test("fetchChat reports missing chat when no page returns anything", async () => {
  const { comments, missing } = await scanThrottled(() => true);
  assert.equal(comments.length, 0);
  assert.equal(missing, 1);
});

test("fetchChat accepts chat that ends before the video does", async () => {
  const { comments, missing } = await scanThrottled(() => false, { total: 200, workers: 4 });
  assert.equal(comments.length, 200);
  assert.equal(missing, 0);
});

test("swear words are starred in text and ordinary words are left alone", () => {
  const { censorText, maskWords } = require("../lib/vod-edit");
  assert.equal(censorText("WHAT THE FUCK, that class was bullshit"), "WHAT THE F***, that class was b*******");
  assert.equal(maskWords([{ text: "fuckin'", start: 0, end: 1 }], new Set([0]))[0].text, "f*****'");
});

test("muting widens until no swear is heard, and reports one that stays", async () => {
  const { muteUntilClean } = require("../lib/vod-edit");
  const rendered = [];
  const render = async (intervals) => { rendered.push(intervals.length); return rendered.length; };
  const late = { text: "fuck", start: 1.1, end: 1.3 };
  const fixed = await muteUntilClean({ intervals: [{ start: 0.5, end: 1.1 }], duration: 5, render, listen: async (pass) => pass === 1 ? [late] : [] });
  assert.deepEqual(rendered, [1, 2]);
  assert.equal(fixed.remaining, 0);
  assert.equal(fixed.intervals[1].start.toFixed(2), "1.00");
  let pass = 0;
  const moving = async () => [{ text: "fuck", start: pass, end: ++pass - 0.5 }];
  const stuck = await muteUntilClean({ intervals: [], duration: 5, render, listen: moving, rounds: 2 });
  assert.equal(stuck.remaining, 1);
  const guessed = await muteUntilClean({ intervals: [{ start: 0.5, end: 2 }], duration: 5, render, listen: async () => [late] });
  assert.equal(guessed.intervals.length, 1);
});

test("speech signal reads real clip transcripts", () => {
  const { speechSignal, speechAdjust } = require("../lib/captions.js");
  const say = (...lines) => ({ transcription: lines.map(text => ({ text })) });
  // Music only, and a muted stretch whisper hears as "You".
  assert.equal(speechSignal(say("[Music]", "[Music]", "[Music]")).empty, true);
  assert.equal(speechSignal(say("You", "You")).empty, true);
  assert.equal(speechAdjust(speechSignal(say("[Music]"))), -1);
  // Disbelief and laughter in what the streamer says.
  const disbelief = speechSignal(say("Oh, it's my biggest viewers, okay, hold on", "There's no way there's no way our top five"));
  assert.deepEqual([disbelief.empty, disbelief.shock, disbelief.funny], [false, true, false]);
  const laughing = speechSignal(say("What are you even saying?", "that's not even funny? I just laugh."));
  assert.deepEqual([laughing.empty, laughing.funny], [false, true]);
  assert.equal(speechAdjust(laughing), 0.5);
  assert.equal(speechAdjust(undefined), 0);
});

test("a chat spike over music or silence loses to a slightly weaker moment with real speech", () => {
  const { selectReviewedMoments } = require("../vod.cjs");
  const talking = { transcription: [{ text: "There's no way, are you serious, that's hilarious" }] };
  const { speechSignal } = require("../lib/captions.js");
  const moments = [
    { at: 100, rank: 3.5, speech: speechSignal({ transcription: [{ text: "[Music]" }] }) },
    { at: 500, rank: 3.0, speech: speechSignal(talking) },
    { at: 900, rank: 2.0 }
  ];
  assert.deepEqual(selectReviewedMoments(moments, 1).map(m => m.at), [500]);
  // Moments nobody transcribed keep their chat rank.
  assert.deepEqual(selectReviewedMoments([{ at: 1, rank: 2 }, { at: 2, rank: 3 }], 1).map(m => m.at), [2]);
});

test("weak volume-only moments are dropped instead of padding the export", () => {
  const { selectReviewedMoments, isWeakMoment } = require("../vod.cjs");
  const funny = { at: 100, rank: 3, vibe: { label: "funny" } };
  const bland = { at: 500, rank: 2.9, vibe: { label: null }, signals: { clipMentions: 0 } };
  const asked = { at: 900, rank: 2.5, vibe: { label: null }, signals: { clipMentions: 3 } };
  const spoken = { at: 1300, rank: 2.4, vibe: { label: null }, signals: { clipMentions: 0 }, speech: { funny: true } };
  assert.equal(isWeakMoment(bland), true);
  assert.equal(isWeakMoment(funny), false);
  assert.equal(isWeakMoment(asked), false);
  assert.equal(isWeakMoment(spoken), false);
  // Unclassified moments (no vibe) are never called weak.
  assert.equal(isWeakMoment({ at: 1, rank: 1 }), false);
  assert.deepEqual(selectReviewedMoments([funny, bland, asked, spoken], 4).map(m => m.at), [100, 900, 1300]);
  // Nothing stands out: still export the best one.
  assert.deepEqual(selectReviewedMoments([bland, { ...bland, at: 600, rank: 1 }], 2).map(m => m.at), [500]);
});
