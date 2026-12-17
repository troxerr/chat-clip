#!/usr/bin/env node
"use strict";

// Prints what the scanner would pick from a saved VOD chat file, with what chat
// actually said at each moment, so picks can be judged by eye.
//
//   node tools/moment-report.cjs <chat-*.json> [--top 8] [--gap 300]
//
// Chat files are written by `node vod.cjs <vod> --scan-only` as chat-<start>-<end>.json.

const fs = require("node:fs");
const { scanChat } = require("../lib/vodscan.js");

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? Number(args[index + 1]) || fallback : fallback;
};
if (!file) {
  console.error("usage: node tools/moment-report.cjs <chat.json> [--top 8] [--gap 300]");
  process.exit(2);
}

const stamp = (seconds) => {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
};

const data = JSON.parse(fs.readFileSync(file, "utf8"));
const comments = data.comments;
const result = scanChat(comments, {
  start: data.start,
  reportFrom: Math.min(data.end, data.start + 600),
  end: data.end,
  limit: option("--top", 8),
  minGapSec: option("--gap", 300),
  incomplete: Boolean(data.incomplete)
});

console.log(`${file}\n${comments.length} messages, ${result.moments.length} moments (${result.strong} would trigger live)\n`);
for (const moment of [...result.moments].sort((a, b) => b.rank - a.rank)) {
  const counts = new Map();
  for (const comment of comments) {
    if (comment.offset < moment.at - 15 || comment.offset >= moment.at) continue;
    const key = comment.text.trim().toLowerCase().slice(0, 40);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([text, count]) => `${text} x${count}`);
  const vibe = moment.vibe;
  console.log(
    `${stamp(moment.at).padStart(8)}  rank ${String(moment.rank).padEnd(6)} z ${String(moment.zScore).padEnd(6)} ` +
    `${String(vibe.label).padEnd(5)} funny ${vibe.funny} shock ${vibe.shock} hype ${vibe.hype} generic ${vibe.generic}`
  );
  console.log(`          ${top.join(" | ")}`);
}
