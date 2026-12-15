// Compare two sets of review packets for the same fourth spikes.
const { judge } = require("./benchmark-vod-slate.cjs");
const { resolve } = require("node:path");
function fourths(dir) {
  const packets = require(resolve(dir, "blind/packets.json"));
  return require(resolve(dir, "key.json")).filter(k => k.method === "fourth")
    .map(k => ({ ...k, text: packets.find(p => p.label === k.label)?.transcript }));
}
async function main(base, ...variants) {
  const originals = fourths(base);
  const changes = variants.flatMap(fourths);
  for (const id of new Set(changes.map(k => k.id))) {
    const a = originals.find(k => k.id === id);
    const b = changes.find(k => k.id === id && k.text);
    if (!a?.text || !b || b.start !== a.start - 15 || b.end !== a.end + 15)
      throw Error("Missing or misaligned pair " + id);
    const clips = [{ ...a, rank: "original" }, { ...b, rank: "extended" }];
    const signal = AbortSignal.timeout(30000);
    const first = await judge(clips, signal);
    const second = await judge(clips.reverse(), signal);
    console.log(JSON.stringify({ id, first, second, extend: first === "extended" && second === first }));
  }
}
main(...process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
