"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline");

// Exact word forms keep ordinary words such as "class" and "assess" intact.
const profanity = new Set([
  "ass", "asses", "asshat", "asshole", "assholes", "badass", "dumbass", "dumbfuck", "bastard", "bastards", "bitch", "bitches",
  "bitching", "bitchin", "bullshit", "bullshitting", "cock", "cocksucker", "crap", "cunt", "cunts", "damn",
  "damned", "dick", "dicks", "dipshit", "douchebag", "fuck", "fucked", "fucker",
  "fuckers", "fuckin", "fucking", "fucks", "fuckboy", "fuckface", "horseshit", "goddamn", "goddammit", "hell", "jackass",
  "motherfucker", "motherfuckers", "motherfuckin", "motherfucking", "piss", "pissed", "prick",
  "shit", "shithead", "shits", "shitshow", "shitting", "shitty", "slut", "twat", "whore"
]);

const tokens = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const isProfane = (text) => tokens(text).some(token => profanity.has(token));
// First letter stays so the caption still reads: "Shit!" becomes "S***!".
const censorWord = (text) => text.replace(/[\p{L}\p{N}]+/gu, token => token[0] + "*".repeat(token.length - 1));
const censorText = (text) => String(text ?? "").replace(/[\p{L}\p{N}]+/gu, token => isProfane(token) ? censorWord(token) : token);
const terminalText = (text) => text.replace(/[\p{Cc}\p{Cf}]/gu, "");

function parseWordSelection(input, count) {
  if (!input.trim()) return new Set();
  const numbers = input.trim().split(/\s*,\s*|\s+/);
  if (!numbers.every(number => /^\d+$/.test(number) && +number >= 1 && +number <= count)) return null;
  return new Set(numbers.map(number => Number(number) - 1));
}

async function chooseWords(words, { input = process.stdin, output = process.stdout } = {}) {
  if (!words.length) return new Set();
  const reader = createInterface({ input, output, terminal: true });
  try {
    const lines = reader[Symbol.asyncIterator]();
    for (const [index, word] of words.entries()) {
      output.write(`${index + 1}. [${word.start.toFixed(2)}s] ${terminalText(word.text)}\n`);
    }
    for (;;) {
      output.write("Word numbers to mute (comma separated, Enter for none): ");
      const { value, done } = await lines.next();
      if (done) throw new Error("Transcript selection ended before confirmation.");
      const selected = parseWordSelection(value, words.length);
      if (selected) return selected;
      output.write("Enter numbers from the transcript list.\n");
    }
  } finally {
    reader.close();
  }
}

// One outstanding transcript per desktop export. A request ID prevents a
// response from an earlier clip from affecting the next one in a batch.
function desktopTranscriptInput({ input, emit, signal, cancel }) {
  const { randomUUID } = require("node:crypto");
  const reader = createInterface({ input, terminal: false });
  let pending;
  const abort = () => {
    pending?.reject(signal.reason);
    reader.close();
  };
  signal.addEventListener("abort", abort, { once: true });
  reader.once("close", () => {
    if (!signal.aborted) cancel();
    signal.removeEventListener("abort", abort);
  });
  reader.on("line", line => {
    let command;
    try { command = JSON.parse(line); } catch { return; }
    if (command?.type === "cancel") return cancel();
    if (!pending || command?.type !== "vod-mute-selection" || command.requestId !== pending.id) return;
    const indices = command.indices;
    if (!Array.isArray(indices) || indices.length > pending.count ||
      !indices.every(index => Number.isInteger(index) && index >= 0 && index < pending.count)) return;
    pending.resolve(new Set(indices));
    pending = undefined;
  });
  return (words, clip) => {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      pending = { id, count: words.length, resolve, reject };
      emit("vod-transcript", { requestId: id, words, ...clip });
    });
  };
}

function muteIntervals(words, selected, duration) {
  const intervals = [...selected].map(index => ({
    // Whisper's word timings drift, so leave a margin on both sides.
    start: Math.max(0, words[index].start - 0.1),
    end: Math.min(duration, words[index].end + 0.1)
  })).filter(({ start, end }) => end > start).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of intervals) {
    const previous = merged.at(-1);
    if (previous && previous.end >= interval.start) previous.end = Math.max(previous.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

function muteFilter(intervals) {
  const enable = intervals.map(({ start, end }) => `between(t,${start.toFixed(4)},${end.toFixed(4)})`).join("+");
  return `asetnsamples=n=256:p=0,volume=0:enable='${enable}'`;
}

function maskWords(words, selected) {
  return words.map((word, index) => selected.has(index) ? { ...word, text: censorWord(word.text) } : word);
}

async function renderMutedClip({ run, input, workDir, intervals, signal }) {
  const output = path.join(workDir, "muted.mp4");
  const filter = path.join(workDir, "mute-filter.txt");
  fs.writeFileSync(filter, muteFilter(intervals));
  const render = (filterOption) => run("ffmpeg", [
    "-v", "error", "-nostdin", "-y", "-i", input, "-map", "0:v:0", "-map", "0:a",
    "-c:v", "copy", filterOption, filter, "-c:a", "aac", "-movflags", "+faststart", output
  ]);
  let result = await render("-/filter:a");
  if (result.code !== 0 && /Unrecognized option.*\/?filter:a/i.test(result.stderr)) {
    signal?.throwIfAborted();
    result = await render("-filter_script:a");
  }
  if (result.code !== 0) throw new Error(`Could not mute the selected words: ${result.stderr}`);
  return output;
}

// A word timing that drifts leaves part of the swear audible, so listen to the
// muted clip and widen the mute until none is heard. `render` mutes the source
// for the given intervals; `listen` returns the words heard in that output.
async function muteUntilClean({ intervals, duration, render, listen, rounds = 3 }) {
  let output = await render(intervals);
  for (let round = 0; ; round++) {
    const heard = await listen(output);
    // The model can guess a swear from context inside a silenced stretch.
    const silenced = (word) => intervals.some(({ start, end }) => word.start >= start && word.end <= end + 0.1);
    const left = new Set(heard.flatMap((word, index) => isProfane(word.text) && !silenced(word) ? [index] : []));
    if (!left.size || round === rounds) return { output, intervals, remaining: left.size };
    intervals = [...intervals, ...muteIntervals(heard, left, duration)];
    output = await render(intervals);
  }
}

function clipTitle({ words, selected, actionOffset, reason, vodTitle }) {
  const hidden = new Set([...selected].flatMap(index => tokens(words[index].text)));
  function clean(text = "") {
    return terminalText(text).match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)
      ?.filter(word => !isProfane(word) && !tokens(word).some(token => hidden.has(token)))
      .join(" ") ?? "";
  }

  // Rank nearby phrases by their position at the highlight, with a preference
  // for phrases that contain enough words to describe a moment.
  const phrases = [];
  let phrase = [];
  for (const word of words) {
    const previous = phrase.at(-1);
    if (previous && (word.start - previous.end > 0.7 || /[.!?][”"]?$/.test(previous.text) || phrase.length >= 10)) {
      phrases.push(phrase);
      phrase = [];
    }
    phrase.push(word);
  }
  if (phrase.length) phrases.push(phrase);
  const ranked = phrases.map(group => {
    const title = clean(group.map(word => word.text).join(" "));
    const distance = Math.max(0, group[0].start - actionOffset, actionOffset - group.at(-1).end);
    return { title, distance };
  }).filter(({ title, distance }) => distance <= 8 && title.split(" ").length >= 4);
  ranked.sort((a, b) => a.distance - b.distance || b.title.length - a.title.length);
  const highlight = /^(?:Selected VOD range|Chat spike\b)/i.test(reason ?? "") ? "" : clean(reason);
  return ranked[0]?.title || highlight || clean(vodTitle) || "Twitch highlight";
}

function titleSlug(title) {
  const words = title.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const slug = words.join("-");
  if ([...slug].length <= 40) return slug || "highlight";
  const shortened = [];
  for (const word of words) {
    if ([...shortened.concat(word).join("-")].length > 40) break;
    shortened.push(word);
  }
  const connective = /^(?:a|an|the|and|or|but|to|of|at|for|in|on)$/;
  while (shortened.length > 1 && connective.test(shortened.at(-1))) shortened.pop();
  return shortened.join("-") || [...words[0]].slice(0, 40).join("");
}

module.exports = { censorText, chooseWords, clipTitle, desktopTranscriptInput, isProfane, maskWords, muteIntervals, muteUntilClean, parseWordSelection, renderMutedClip, titleSlug };
