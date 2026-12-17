const { classifyChat, evaluateReaction, isScorableChat, isExpressive, isReaction, isClipRequest, highlightBounds, actionTime, continuesBurst, burstRank } = require('../../dist/reactions');

const bucketSeconds = 5;
const settings = { warmupWindows: 3 };
const baselineRadius = 24;
const stop = new Set('THE AND THAT THIS WITH YOU YOUR FOR ARE WAS HAVE JUST ITS BUT NOT FROM WHAT THEY ALL CAN OUT HTTP HTTPS'.split(' '));

function detect(vod, messages, { mergeSeconds = 40, start = 0, end = vod.lengthSeconds, emotes } = {}) {
  const duration = end - start;
  const windows = Array.from({ length: Math.ceil(duration / bucketSeconds) }, () => new Map());
  for (const message of messages) {
    const { text, user } = message;
    const offset = message.offset - start;
    if (!(offset >= 0 && offset < duration) || !isScorableChat(user, text)) continue;
    const window = windows[Math.floor(offset / bucketSeconds)];
    // One representative message per chatter. Prefer a reaction if their
    // first message was ordinary conversation.
    const reaction = isReaction(text, emotes) || /\bholy\b/i.test(text) || Boolean(message.emotes?.length);
    const clipRequest = isClipRequest(text);
    const key = user.toLowerCase();
    const previous = window.get(key);
    const expressive = previous?.expressive || isExpressive(text);
    const kind = classifyChat(text);
    const vibe = previous?.vibe ? { funny: previous.vibe.funny || kind.funny, shock: previous.vibe.shock || kind.shock, hype: previous.vibe.hype || kind.hype, generic: previous.vibe.generic && kind.generic } : kind;
    if (!previous || (reaction && !previous.reaction) || (clipRequest && !previous.clipRequest)) {
      window.set(key, { text, emotes: message.emotes ?? [], reaction, clipRequest, expressive, vibe });
    } else {
      previous.expressive = expressive;
      previous.vibe = vibe;
    }
  }
  const buckets = windows.map(window => window.size);
  const groups = [];
  for (const [index, count] of buckets.entries()) {
    // Exclude the immediate burst from its own baseline, including when the
    // VOD starts with a spike and only later windows are available.
    const neighbors = buckets.slice(Math.max(0, index - baselineRadius), Math.max(0, index - 2))
      .concat(buckets.slice(index + 3, index + baselineRadius + 1));
    let reactions = 0;
    let expressive = 0;
    const vibe = { funny: 0, shock: 0, hype: 0, generic: 0 };
    const requesters = new Set();
    for (const [user, message] of windows[index]) {
      if (message.expressive) expressive += 1;
      for (const key of Object.keys(vibe)) if (message.vibe[key]) vibe[key] += 1;
      if (message.reaction) reactions += 1;
      if (message.clipRequest) requesters.add(user);
    }
    const result = evaluateReaction({ history: neighbors, participants: count, reactions, expressive, vibe, settings });
    if (!result.vodCandidate) continue;
    const previous = groups.at(-1);
    const peak = { index, count, score: result.zScore, rank: result.rank };
    if (previous && continuesBurst(previous, index, bucketSeconds, mergeSeconds)) {
      previous.lastIndex = index;
      for (const user of requesters) previous.requesters.add(user);
      if (peak.rank > previous.peak.rank) previous.peak = peak;
    } else {
      groups.push({ firstIndex: index, lastIndex: index, requesters, peak });
    }
  }

  const rank = group => {
    const duration = (group.lastIndex - group.firstIndex + 1) * bucketSeconds;
    // Independent requests corroborate a highlight. One viewer cannot remove
    // the short-burst penalty or stack credit by repeating the request.
    const corroboration = Math.min(3, Math.max(0, group.requesters.size - 1));
    return burstRank(group.peak.rank, duration, corroboration) + corroboration * 0.5;
  };
  const spikes = groups.sort((a, b) => rank(b) - rank(a) || a.peak.index - b.peak.index).slice(0, 15).map(group => {
    const terms = new Map();
    for (const window of windows.slice(group.firstIndex, group.lastIndex + 1)) {
      for (const [user, message] of window) {
        const uppercase = message.text.toUpperCase();
        const tokens = new Set([
          ...message.emotes.map(word => word.toUpperCase()),
          ...(uppercase.match(/\b(?:CLIP (?:IT|THAT|THIS)|NO WAY|LET['’]S GO)\b/g) ?? []),
          ...(uppercase.match(/\b[A-Z][A-Z0-9]{2,19}\b/g) ?? []).filter(word => !stop.has(word))
        ]);
        for (const token of tokens) {
          if (!terms.has(token)) terms.set(token, new Set());
          terms.get(token).add(user);
        }
      }
    }
    const chatSeconds = group.peak.index * bucketSeconds;
    const peakEnd = chatSeconds + bucketSeconds;
    const range = highlightBounds({
      first: group.firstIndex * bucketSeconds,
      last: (group.lastIndex + 1) * bucketSeconds,
      peak: peakEnd,
      windowSec: bucketSeconds,
      to: duration
    });
    return {
      seconds: start + Math.max(0, actionTime(peakEnd, bucketSeconds)),
      chatSeconds: start + chatSeconds,
      start: start + range.start,
      end: start + range.end,
      score: Math.round(group.peak.score * 10) / 10,
      clipRequests: group.requesters.size,
      chattersPerMinute: group.peak.count * 60 / bucketSeconds,
      // One eligible representative message per chatter for older clients.
      messagesPerMinute: group.peak.count * 60 / bucketSeconds,
      keywords: [...terms].filter(([, users]) => users.size > 1)
        .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b)).slice(0, 5).map(([word]) => word)
    };
  });
  return { vodId: vod.id, title: vod.title, duration: vod.lengthSeconds, scanStart: start, scanEnd: end, bucketSeconds, buckets, spikes, metric: 'chatters' };
}

function publicResult(result) {
  return { ...result, totalSpikes: result.spikes.length, spikes: result.spikes.slice(0, 3) };
}

module.exports = { detect, publicResult };
