"use strict";

// Finds the moments chat reacted to in a downloaded VOD chat log.
//
// Each 5-second window is scored with the same detector the live recorder uses
// (unique chatters against a rolling median, plus how many of them reacted).
// Live capture needs a hard yes/no, but a VOD is already over, so instead of
// only keeping windows that clear the live threshold we rank reaction bursts and
// keep the strongest N, at least minGapSec apart (5 minutes by default, so one
// long reaction doesn't turn into several near-identical clips). Windows that would have
// triggered live are marked `strong`. This matters on big channels, where chat
// is loud all the time and a real moment is a smaller jump over the baseline.

const { createVibeTally, evaluateReaction, isExpressive, isReaction, isScorableChat, collectEmotes, topEmotes, actionTime, continuesBurst, isClipRequest, burstRank } = require("../dist/reactions.js");
const { settingsFor, mergeSettings } = require("../dist/config.js");

const round = (value) => Math.round((Number(value) || 0) * 100) / 100;

const INVISIBLE = /[\p{Cf}\u034F\u2800\u{E0000}-\u{E007F}]/gu;

// Text-level chat signals for one window, logged with each clip so picking can
// later be tuned against what actually got used.
function chatSignals(comments) {
  const groups = new Map();
  let letters = 0;
  let upper = 0;
  let totalLength = 0;
  let clipMentions = 0;
  for (const comment of comments) {
    const text = String(comment.text || "").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
    totalLength += text.length;
    for (const char of text) {
      if (/\p{L}/u.test(char)) {
        letters += 1;
        if (char !== char.toLowerCase() && char === char.toUpperCase()) upper += 1;
      }
    }
    if (isClipRequest(text)) clipMentions += 1;
    const key = text.toLowerCase();
    if (!key) continue;
    const group = groups.get(key) || { text, users: new Set() };
    group.users.add(comment.user.toLowerCase());
    groups.set(key, group);
  }
  let top = null;
  for (const group of groups.values()) if (!top || group.users.size > top.users.size || (group.users.size === top.users.size && group.text.localeCompare(top.text) > 0)) top = group;
  return {
    topMessage: top ? top.text.slice(0, 60) : null,
    topMessageCount: top ? top.users.size : 0,
    capsRatio: round(letters ? upper / letters : 0),
    avgMessageLength: round(comments.length ? totalLength / comments.length : 0),
    clipMentions
  };
}

function buildEmoteSet(comments, extra = []) {
  const set = new Set(extra);
  for (const comment of comments) {
    for (const name of comment.emotes || []) set.add(name);
  }
  return set;
}

function scanChat(comments, {
  emotes,
  settings: overrides = {},
  start = 0,
  end,
  reportFrom,
  limit = 15,
  minGapSec = 300,
  mergeSec,
  incomplete = false
} = {}) {
  const settings = mergeSettings(settingsFor("desktop"), overrides);
  const mergeWindow = mergeSec ?? settings.spikeMergeSec;
  const windowSec = settings.sampleMs / 1000;
  const gapSec = Number.isFinite(Number(minGapSec)) && Number(minGapSec) > 0 ? Number(minGapSec) : settings.autoCooldownMs / 1000;
  const sorted = [...comments].sort((a, b) => a.offset - b.offset);
  const emoteSet = emotes instanceof Set ? emotes : buildEmoteSet(sorted, emotes || []);
  const from = Math.max(0, Number(start) || 0);
  // Chat before reportFrom only warms up the baseline; moments are reported from here on.
  const reportStart = Number.isFinite(reportFrom) ? Math.max(from, reportFrom) : from;
  const lastOffset = sorted.length ? sorted[sorted.length - 1].offset : from;
  const to = Number.isFinite(end) ? end : lastOffset + windowSec;

  const history = [];
  const candidates = [];
  const activity = [];
  let index = 0;
  while (index < sorted.length && sorted[index].offset < from) index += 1;

  for (let windowIndex = 0; from + windowIndex * windowSec < to; windowIndex += 1) {
    const windowStart = from + windowIndex * windowSec;
    const windowEnd = windowStart + windowSec;
    const viewers = new Set();
    const reactors = new Set();
    const expressive = new Set();
    const clipRequests = new Set();
    const vibe = createVibeTally();
    const emoteCounts = new Map();
    const representatives = new Map();
    const windowComments = [];
    while (index < sorted.length && sorted[index].offset < Math.min(windowEnd, to)) {
      const comment = sorted[index];
      index += 1;
      if (!isScorableChat(comment.user, comment.text)) continue;
      const user = comment.user.toLowerCase();
      const clipRequest = isClipRequest(comment.text);
      if (isExpressive(comment.text)) expressive.add(user);
      vibe.add(user, comment.text);
      const reaction = isReaction(comment.text, emoteSet);
      if (!representatives.has(user) || (reaction && !reactors.has(user)) || (clipRequest && !clipRequests.has(user))) {
        representatives.set(user, comment);
      }
      if (clipRequest) clipRequests.add(user);
      viewers.add(user);
      if (reaction) reactors.add(user);
    }
    for (const comment of representatives.values()) {
      windowComments.push(comment);
      const terms = collectEmotes(comment.text, emoteSet);
      for (const term of terms.keys()) emoteCounts.set(term, (emoteCounts.get(term) || 0) + 1);
    }
    const messages = representatives.size;

    const result = evaluateReaction({
      history,
      participants: viewers.size,
      reactions: reactors.size,
      expressive: expressive.size,
      clipRequests: clipRequests.size,
      vibe: vibe.counts(),
      settings
    });
    // With a confirmed replay gap, sparse history is weaker evidence for a spike.
    const recent = incomplete ? history.slice(-settings.warmupWindows) : [];
    const coverage = recent.length ? recent.filter(count => count > 0).length / recent.length : 1;
    history.push(viewers.size);
    if (history.length > settings.historyLimit) history.shift();
    if (windowStart < reportStart) continue;

    activity.push({ at: round(windowStart), participants: viewers.size, messages });
    if (!result.vodCandidate) continue;
    const share = reactors.size / viewers.size;
    candidates.push({ windowIndex, windowEnd, result, viewers: viewers.size, reactors: reactors.size, messages, emoteCounts, share, rank: result.rank * (0.75 + 0.25 * coverage), clipRequests: clipRequests.size, windowComments });
  }

  const strongCount = candidates.filter((c) => c.result.trigger).length;
  const groups = [];
  for (const candidate of candidates) {
    let group = groups.at(-1);
    if (!group || !continuesBurst(group, candidate.windowIndex, windowSec, mergeWindow)) {
      group = { firstIndex: candidate.windowIndex, first: candidate.windowEnd - windowSec, peak: candidate, clipRequests: 0, windowComments: [], emoteCounts: new Map() };
      groups.push(group);
    }
    group.lastIndex = candidate.windowIndex;
    group.clipRequests = Math.max(group.clipRequests, candidate.clipRequests);
    group.last = candidate.windowEnd;
    if (candidate.rank > group.peak.rank) group.peak = candidate;
    for (const comment of candidate.windowComments) group.windowComments.push(comment);
    for (const [term, count] of candidate.emoteCounts) {
      group.emoteCounts.set(term, (group.emoteCounts.get(term) || 0) + count);
    }
  }
  const ranked = groups.map(({ peak, ...span }) => ({
    ...peak, ...span, rank: burstRank(peak.rank, span.last - span.first, span.clipRequests)
  }));
  ranked.sort((a, b) => b.rank - a.rank || a.windowEnd - b.windowEnd);
  const kept = [];
  for (const candidate of ranked) {
    if (limit > 0 && kept.length >= limit) break;
    if (kept.some((other) => Math.abs(other.windowEnd - candidate.windowEnd) < gapSec)) continue;
    kept.push(candidate);
  }

  const moments = kept.sort((a, b) => a.windowEnd - b.windowEnd).map((c) => {
    const top = topEmotes(c.emoteCounts);
    return {
      at: round(c.windowEnd),
      actionAt: round(Math.max(reportStart, actionTime(c.windowEnd, windowSec))),
      reactionStart: c.first,
      reactionEnd: c.last,
      chattersPerMinute: round(c.viewers * 60 / windowSec),
      zScore: c.result.zScore,
      trigger: "auto",
      strong: c.result.trigger,
      vibe: c.result.vibe,
      reason: `Chat spike${c.result.vibe.label ? ` · ${c.result.vibe.label}` : ""} · ${c.viewers} chatters${top.length ? ` · ${top[0].name} ×${top[0].count}` : ""}`,
      score: c.result.score,
      rank: round(c.rank),
      threshold: c.result.threshold,
      participants: c.viewers,
      reactions: c.reactors,
      reactionShare: round(c.share),
      messages: c.messages,
      topEmotes: top,
      signals: {
        chatters: c.viewers,
        baseline: c.result.median,
        chatterJump: round(c.viewers / Math.max(1, c.result.median || 0)),
        reactionShare: round(c.share),
        vibe: c.result.vibe,
        messages: c.messages,
        topEmotes: top,
        emoteDiversity: c.emoteCounts.size,
        ...chatSignals(c.windowComments),
        score: c.result.score,
        threshold: c.result.threshold,
        rank: round(c.rank),
        strong: c.result.trigger
      }
    };
  });
  return { moments, total: moments.length, strong: strongCount, activity, windowSec, gapSec, settings, incomplete };
}

module.exports = { scanChat, buildEmoteSet, chatSignals };
