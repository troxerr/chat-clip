const bucketSeconds = 20;
const stop = new Set('THE AND THAT THIS WITH YOU YOUR FOR ARE WAS HAVE JUST ITS BUT NOT FROM WHAT THEY ALL CAN OUT LOL HTTP HTTPS'.split(' '));

function detect(vod, messages) {
  const buckets = Array(Math.ceil(vod.lengthSeconds / bucketSeconds)).fill(0);
  for (const { offset } of messages) {
    if (offset >= 0 && offset < vod.lengthSeconds) buckets[Math.floor(offset / bucketSeconds)]++;
  }

  const groups = [];
  for (const [index, count] of buckets.entries()) {
    const neighbors = buckets.slice(Math.max(0, index - 9), index)
      .concat(buckets.slice(index + 1, index + 10)).sort((a, b) => a - b);
    const median = neighbors[Math.floor(neighbors.length / 2)] ?? 0;
    const deviations = neighbors.map(value => Math.abs(value - median)).sort((a, b) => a - b);
    const scale = Math.max(2, Math.sqrt(median), 1.4826 * (deviations[Math.floor(deviations.length / 2)] ?? 0));
    const score = (count - median) / scale;
    if (count < 5 || score < 2.5 || count < median * 1.4) continue;
    const previous = groups.at(-1);
    if (previous && (index - previous.last) * bucketSeconds <= 45) {
      previous.last = index;
      if (score > previous.score) Object.assign(previous, { index, count, score });
    } else {
      groups.push({ first: index, last: index, index, count, score });
    }
  }

  const spikes = groups.sort((a, b) => b.score - a.score || b.count - a.count).slice(0, 15).map(group => {
    const terms = new Map();
    for (const message of messages) {
      if (message.offset < group.first * bucketSeconds || message.offset >= (group.last + 1) * bucketSeconds) continue;
      const uppercase = message.text.toUpperCase();
      const tokens = new Set([
        ...message.emotes,
        ...uppercase.match(/\b(?:CLIP IT|NO WAY|LET'S GO|LET’S GO)\b/g) ?? [],
        ...(uppercase.match(/\b[A-Z][A-Z0-9]{2,19}\b/g) ?? []).filter(word => !stop.has(word))
      ].map(word => word.toUpperCase()));
      for (const token of tokens) terms.set(token, (terms.get(token) ?? 0) + 1);
    }
    return {
      seconds: group.index * bucketSeconds,
      messagesPerMinute: group.count * 60 / bucketSeconds,
      keywords: [...terms].filter(([, count]) => count > 1)
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 5).map(([word]) => word)
    };
  });
  return { vodId: vod.id, title: vod.title, duration: vod.lengthSeconds, bucketSeconds, buckets, spikes };
}

function publicResult(result) {
  return { ...result, totalSpikes: result.spikes.length, spikes: result.spikes.slice(0, 3) };
}

module.exports = { detect, publicResult };
