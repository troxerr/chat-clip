"use strict";

function parseSource(input) {
  const value = String(input || "").trim().toLowerCase();
  let slug = value;
  if (/^(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\//.test(value)) {
    const url = new URL(/^https?:/.test(value) ? value : `https://${value}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Invalid stream URL.");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 1 || url.username || url.password) throw new Error("Use a live channel URL, not a clip or VOD URL.");
    slug = parts[0];
  }
  if (!/^[a-z0-9_]{1,25}$/.test(slug)) {
    throw new Error("ClipSpike records Twitch channels only. Enter a Twitch username or live twitch.tv channel URL.");
  }
  return { platform: "twitch", slug, key: slug, url: "https://twitch.tv/" + slug };
}

module.exports = { parseSource };
