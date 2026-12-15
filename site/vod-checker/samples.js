// Precomputed peak positions and deterministic background for illustrative replays.
function sample(title, peaks, keywords) {
  const buckets = Array.from({ length: 180 }, (_, index) =>
    Math.round(4 + (index * 37 % 13) + 3 * Math.sin(index / 11)));
  for (const [index, height] of peaks) {
    buckets[index - 1] += Math.round(height * .3);
    buckets[index] = height;
    buckets[index + 1] += Math.round(height * .45);
  }
  return {
    title, duration: 3600, bucketSeconds: 20, buckets,
    totalSpikes: peaks.length, spikes: peaks.slice(0, 3).map(([index, height], rank) => ({
      seconds: index * 20, messagesPerMinute: height * 3, keywords: keywords[rank]
    }))
  };
}

export const samples = {
  ranked: sample('Ranked match', [[122, 142], [47, 114], [158, 89], [18, 65], [72, 51], [91, 42]], [
    ['NO WAY', 'CLIP IT', 'POG'], ['LULW', 'CLUTCH', 'WOW'], ['GG', 'LET’S GO', 'WP']
  ]),
  speedrun: sample('Speedrun', [[163, 171], [85, 120], [22, 98], [140, 74], [64, 54]], [
    ['WORLD RECORD', 'POG', 'GG'], ['NO WAY', 'SAVE', 'CLEAN'], ['RESET', 'LULW', 'WILD']
  ]),
  tournament: sample('Tournament final', [[149, 204], [102, 147], [57, 125], [24, 81], [41, 68],
    [74, 93], [88, 58], [118, 77], [132, 70], [169, 82]], [
    ['CHAMPIONS', 'GG', 'POG'], ['CLUTCH', 'NO WAY', 'CLIP IT'], ['OVERTIME', 'LET’S GO', 'HYPE']
  ])
};
