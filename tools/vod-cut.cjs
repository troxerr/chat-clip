"use strict";
const fs = require("node:fs");
const { transcribe } = require("./benchmark-vod-slate.cjs");

function context(row, lo, hi) {
  if (!row.complete || row.spikes.length < 4 || !(lo < hi)) return null;
  const {start, end, seconds} = row.spikes[3];
  if (!(lo <= start && start <= seconds && seconds < end && end <= hi)) return null;
  for (const clip of row.spikes.slice(0, 3)) {
    if (clip.end <= start) lo = Math.max(lo, clip.end);
    else if (clip.start >= end) hi = Math.min(hi, clip.start);
    else return null;
  }
  return { start: Math.max(lo, start-15), end: Math.min(hi, end+15), seconds };
}

async function collect(input, output, lo, hi) {
  const rows = fs.readFileSync(input,"utf8").trim().split("\n").map(JSON.parse);
  const fd = fs.openSync(output,"wx",0o600);
  async function worker() {
    while (rows.length) {
      const row = rows.shift();
      const range = context(row, Number(lo), Number(hi));
      if (!range) continue;
      const t = Date.now();
      let clip;
      try {
        [clip] = await transcribe(row.id,[range],AbortSignal.timeout(45000),true);
      } catch { clip = null; }
      fs.writeSync(fd, JSON.stringify({id:row.id, ms:row.ms, mediaMs:Date.now()-t, clip})+"\n");
      console.log(row.id,clip?.lines.length);
    }
  }
  try { await Promise.all([worker(),worker()]); } finally { fs.closeSync(fd); }
}
if (require.main === module) collect(...process.argv.slice(2));
module.exports = {context};
