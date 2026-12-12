"use strict";

// Third-party emote names (7TV global and channel sets). Twitch chat replay
// marks only native emotes, so these are needed to tell a reaction from talk.
async function fetchEmoteNames(channelId, { fetchImpl = fetch, timeoutMs = 10000, signal } = {}) {
  const urls = ["https://7tv.io/v3/emote-sets/global"];
  if (channelId) urls.push("https://7tv.io/v3/users/twitch/" + channelId);
  const results = await Promise.allSettled(urls.map(async (url) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetchImpl(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) return [];
    const data = await response.json();
    return (data.emote_set || data).emotes || [];
  }));
  const names = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const emote of result.value) if (emote && emote.name) names.push(emote.name);
  }
  return names;
}

module.exports = { fetchEmoteNames };
