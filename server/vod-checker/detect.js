const { paceBaseline, isScorableChat, isReaction, highlightBounds } = require('../../dist/reactions');

const bucketSeconds = 5;
const baselineRadius = 24;
const stop = new Set('THE AND THAT THIS WITH YOU YOUR FOR ARE WAS HAVE JUST ITS BUT NOT FROM WHAT THEY ALL CAN OUT HTTP HTTPS'.split(' '));

function detect(vod, messages, { mergeSeconds = 40 } = {}) {
  const windows = Array.from({ length: Math.ceil(vod.lengthSeconds / bucketSeconds) }, () => new Map());
  for (const message of messages) {
    const { offset, text, user } = message;
    if (!(offset >= 0 && offset < vod.lengthSeconds) || !isScorableChat(user, text)) continue;
    const window = windows[Math.floor(offset / bucketSeconds)];
    // One representative message per chatter. Prefer a reaction if their
    // first message was ordinary conversation.
    const reaction = isReaction(text) || Boolean(message.emotes?.length);
    const key = user.toLowerCase();
    if (!window.has(key) || (reaction && !window.get(key).reaction)) {
      window.set(key, { text, emotes: message.emotes ?? [], reaction });
    }
  }
  const buckets = windows.map(window => window.size);
  const groups = [];
  for (const [index, count] of buckets.entries()) {
    if (count < 3) continue;
    // Exclude the immediate burst from its own baseline, including when the
    // VOD starts with a spike and only later windows are available.
    const neighbors = buckets.slice(Math.max(0, index - baselineRadius), Math.max(0, index - 2))
      .concat(buckets.slice(index + 3, index + baselineRadius + 1));
    if (!neighbors.length) continue;
    const { center, scale } = paceBaseline(neighbors);
    const score = (count - center) / scale;
    if (score < 3) continue;
    const previous = groups.at(-1);
    if (previous && (index - previous.last) * bucketSeconds <= mergeSeconds) {
      previous.last = index;
      if (score > previous.score) Object.assign(previous, { index, count, score });
    } else {
      groups.push({ first: index, last: index, index, count, score });
    }
  }

  const spikes = groups.sort((a, b) => b.score - a.score || b.count - a.count).slice(0, 15).map(group => {
    const terms = new Map();
    for (const window of windows.slice(group.first, group.last + 1)) {
      for (const [user, message] of window) {
        const uppercase = message.text.toUpperCase();
        const tokens = new Set([
          ...message.emotes.map(word => word.toUpperCase()),
          ...(uppercase.match(/\b(?:CLIP IT|NO WAY|LET['’]S GO)\b/g) ?? []),
          ...(uppercase.match(/\b[A-Z][A-Z0-9]{2,19}\b/g) ?? []).filter(word => !stop.has(word))
        ]);
        for (const token of tokens) {
          if (!terms.has(token)) terms.set(token, new Set());
          terms.get(token).add(user);
        }
      }
    }
    const chatSeconds = group.index * bucketSeconds;
    const range = highlightBounds({
      first: group.first * bucketSeconds,
      last: (group.last + 1) * bucketSeconds,
      to: vod.lengthSeconds
    });
    return {
      seconds: Math.max(0, chatSeconds + Math.floor(bucketSeconds / 2) - 5),
      chatSeconds,
      start: range.start,
      end: range.end,
      score: Math.round(group.score * 10) / 10,
      chattersPerMinute: group.count * 60 / bucketSeconds,
      // One eligible representative message per chatter for older clients.
      messagesPerMinute: group.count * 60 / bucketSeconds,
      keywords: [...terms].filter(([, users]) => users.size > 1)
        .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b)).slice(0, 5).map(([word]) => word)
    };
  });
  return { vodId: vod.id, title: vod.title, duration: vod.lengthSeconds, bucketSeconds, buckets, spikes, metric: 'chatters' };
}

function publicResult(result) {
  return { ...result, totalSpikes: result.spikes.length, spikes: result.spikes.slice(0, 3) };
}

module.exports = { detect, publicResult };
