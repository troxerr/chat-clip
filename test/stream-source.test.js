"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSource } = require("../lib/stream-source.js");
const { channelKey } = require("../lib/monitor-policy.js");

test("capture accepts Twitch usernames and live channel links", () => {
  for (const input of [" Example ", "twitch.tv/example", "https://www.twitch.tv/Example/"]) {
    assert.deepEqual(parseSource(input), { platform: "twitch", slug: "example", key: "example", url: "https://twitch.tv/example" });
  }
  assert.throws(() => parseSource("https://twitch.tv/videos/123"), /live channel URL/);
});

test("old Kick capture and monitor inputs are rejected", () => {
  for (const input of ["https://kick.com/example", "kick:example", "kick--example"]) {
    assert.throws(() => parseSource(input), /Twitch channels only/);
  }
  assert.throws(() => channelKey("kick--example"), /Twitch channels only/);
});
