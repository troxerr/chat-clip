const test = require("node:test");
const assert = require("node:assert/strict");
const { channelProblem, startBlocker, licenseBanner, bannerButtons, captureIntro, clipProgress } = require("../renderer/start-guide.js");

const ok = { valid: true, mode: "licensed", required: true };

test("channel names and Twitch links pass, anything else says why", () => {
  for (const good of ["abc", "Some_Streamer", "twitch.tv/abc", "https://www.twitch.tv/Some_Streamer/", ""]) assert.equal(channelProblem(good), "", good);
  assert.match(channelProblem("ab"), /3 to 25/);
  assert.match(channelProblem("bad name!"), /3 to 25/);
  for (const oldSource of ["https://kick.com/abc", "kick:abc", "kick--abc"]) {
    assert.match(startBlocker({ license: ok, channel: oldSource }), /Twitch channels only/);
  }
  assert.match(channelProblem("https://twitch.tv/videos/123"), /VOD scanning is unavailable on Windows/);
});

test("Start says what is missing, in the order a person would fix it", () => {
  assert.match(startBlocker({ license: { valid: false, message: "The trial has ended." }, channel: "abc" }), /trial has ended/);
  assert.match(startBlocker({ license: ok, channel: "" }), /Enter a Twitch channel/);
  assert.match(startBlocker({ license: ok, channel: "a" }), /3 to 25/);
  assert.match(startBlocker({ license: ok, channel: "abc", ackNeeded: true, ack: false }), /permission/);
  assert.equal(startBlocker({ license: ok, channel: "abc", ackNeeded: true, ack: true }), "");
});

test("the banner shows trial days, an expired trial, or nothing", () => {
  assert.deepEqual(licenseBanner({ required: true, mode: "trial", daysLeft: 1 }), { kind: "info", text: "Trial: 1 day left.", actions: ["buy"] });
  assert.deepEqual(licenseBanner({ required: true, mode: "expired", message: "Ended." }).actions, ["buy", "key"]);
  assert.equal(licenseBanner({ required: true, mode: "licensed" }), null);
  assert.equal(licenseBanner({ required: false, mode: "development" }), null);
});

test("checkout is the banner's buy button, and an ended trial also offers the key field", () => {
  const offer = { checkoutUrl: "https://buy.polar.sh/x", priceLabel: "$39" };
  assert.deepEqual(bannerButtons({ required: true, mode: "trial", daysLeft: 2, ...offer }), [
    { action: "buy", label: "Buy for $39" }
  ]);
  assert.deepEqual(bannerButtons({ required: true, mode: "expired", message: "Ended.", ...offer }), [
    { action: "buy", label: "Buy for $39" },
    { action: "settings", label: "Enter license key" }
  ]);
  assert.deepEqual(bannerButtons({ required: true, mode: "expired", message: "Ended.", priceLabel: "$39" }), [
    { action: "settings", label: "Enter license key" }
  ]);
  assert.deepEqual(bannerButtons({ required: true, mode: "trial", daysLeft: 2, checkoutUrl: "https://buy.polar.sh/x" }), [
    { action: "buy", label: "Buy a license" }
  ]);
  assert.deepEqual(bannerButtons({ required: true, mode: "rejected", hasKey: true, ...offer }), [
    { action: "settings", label: "Replace license key" }
  ]);
  assert.deepEqual(bannerButtons({ required: true, mode: "expired", hasKey: true, ...offer }), [
    { action: "settings", label: "Open license settings" }
  ]);
});

test("the capture intro is there before recording and gone once it starts", () => {
  assert.match(captureIntro("idle"), /sample session/);
  assert.match(captureIntro("error"), /live Twitch channel/);
  assert.equal(captureIntro("watching"), "");
  assert.equal(captureIntro("buffering"), "");
});

test("clip progress distinguishes buffering, recording the tail, export and a playable clip", () => {
  assert.match(clipProgress({ phase: "buffering" }, false), /Filling the video buffer/);
  assert.match(clipProgress({ phase: "watching" }, false), /Video buffer ready/);
  assert.match(clipProgress({ phase: "watching", clipPending: true }, true), /final seconds/);
  assert.match(clipProgress({ phase: "exporting" }, true), /Exporting/);
  assert.match(clipProgress({ phase: "idle" }, true), /Clip saved/);
  assert.equal(clipProgress({ phase: "idle" }, false), "");
});
