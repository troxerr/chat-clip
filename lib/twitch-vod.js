"use strict";

// Twitch VOD metadata and chat replay over Twitch's public GraphQL endpoint.
// No account or OAuth: this is the same anonymous access the Twitch web player uses.

const { setTimeout: delay } = require("node:timers/promises");

const GQL_URL = "https://gql.twitch.tv/gql";
const PUBLIC_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const COMMENTS_HASH = "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a";

function parseTimestamp(value) {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value).trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  const colon = text.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/);
  if (colon) return Number(colon[1] || 0) * 3600 + Number(colon[2]) * 60 + Number(colon[3]);
  const units = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (units && (units[1] || units[2] || units[3])) {
    return Number(units[1] || 0) * 3600 + Number(units[2] || 0) * 60 + Number(units[3] || 0);
  }
  return null;
}

function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Accepts https://www.twitch.tv/videos/123, twitch.tv/videos/123?t=1h2m3s,
// m.twitch.tv/videos/123, twitch.tv/<channel>/video/123, or a bare numeric id.
function parseVodUrl(input) {
  const text = String(input || "").trim();
  if (/^\d{5,}$/.test(text)) return { id: text, startAt: null };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!/(^|\.)twitch\.tv$/i.test(url.hostname)) return null;
  const match = url.pathname.match(/\/videos?\/(\d{5,})/);
  if (!match) return null;
  return { id: match[1], startAt: parseTimestamp(url.searchParams.get("t")) };
}

async function gql(body, { fetchImpl = fetch, retries = 4, timeoutMs = 15000, signal, replayBudget } = {}) {
  let lastError;
  let retryDelay = 0;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    signal?.throwIfAborted();
    if (attempt) await delay(retryDelay, undefined, { signal });
    while (replayBudget?.resumeAt > Date.now()) {
      await delay(Math.min(60_000, replayBudget.resumeAt - Date.now()), undefined, { signal });
    }
    retryDelay = Math.min(8000, 500 * 2 ** attempt) + Math.random() * 250;
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      const response = await fetchImpl(GQL_URL, {
        method: "POST",
        headers: { "Client-ID": PUBLIC_CLIENT_ID, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      });
      if (!response.ok) {
        const status = response.status;
        const retryAfter = response.headers?.get("Retry-After");
        const retryMs = retryAfter === null || retryAfter === undefined ? 0
          : /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        if (Number.isFinite(retryMs)) retryDelay = Math.max(retryDelay, retryMs);
        if (replayBudget && status === 429) {
          replayBudget.resumeAt = Math.max(replayBudget.resumeAt, Date.now() + retryDelay);
        }
        await response.body?.cancel().catch(() => {});
        throw Object.assign(new Error(`Twitch returned ${status}`), {
          status, fatal: status !== 429 && status < 500
        });
      }
      return await response.json();
    } catch (error) {
      signal?.throwIfAborted();
      if (error.fatal) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

async function fetchVodInfo(id, options = {}) {
  const data = await gql({
    query: "query($id:ID!){video(id:$id){id title lengthSeconds createdAt owner{id login displayName}}}",
    variables: { id: String(id) }
  }, options);
  if (data?.errors?.length) throw new Error(`Twitch VOD metadata error: ${data.errors[0].message || "unknown"}`);
  const video = data && data.data && data.data.video;
  if (!video) throw new Error("That VOD was not found. It may be deleted, subscriber-only, or still processing.");
  return {
    id: String(video.id),
    title: video.title || "",
    lengthSeconds: Number(video.lengthSeconds) || 0,
    createdAt: video.createdAt || null,
    channel: video.owner ? String(video.owner.login || "").toLowerCase() : "",
    channelName: video.owner ? video.owner.displayName || video.owner.login : "",
    channelId: video.owner ? String(video.owner.id || "") : ""
  };
}

async function fetchViewerNomination(id, { start, end, fixed, signal, fetchImpl }) {
  const vodId = String(id);
  const data = await gql({
    query: "query($id:ID!){video(id:$id){clips(first:50){edges{node{slug title viewCount curator{id} durationSeconds videoOffsetSeconds video{id}}}}}}",
    variables: { id: vodId }
  }, { signal, fetchImpl, retries: 0, timeoutMs: 5_000 });
  if (data?.errors?.length) throw new Error("Twitch viewer nominations are unavailable.");
  const candidates = (data?.data?.video?.clips?.edges ?? [])
    .map(edge => edge?.node)
    .filter(clip => clip?.video?.id === vodId &&
      typeof clip.slug === "string" && clip.slug.length && !/[^\w-]/.test(clip.slug) &&
      Number.isFinite(clip.videoOffsetSeconds) && Number.isFinite(clip.durationSeconds) && clip.durationSeconds >= 10)
    .map(clip => {
      // Twitch's replay offset marks the end of the nominated clip.
      const start = Math.max(0, clip.videoOffsetSeconds - clip.durationSeconds);
      return { ...clip, start, end: start + clip.durationSeconds };
    })
    .filter(clip => clip.start >= start && clip.end <= end &&
      fixed.every(range => clip.end <= range.start || clip.start >= range.end));
  return candidates.map(clip => {
    const peers = candidates.filter(peer =>
      Math.abs(clip.videoOffsetSeconds - peer.videoOffsetSeconds) <= 25 &&
      Math.min(clip.end, peer.end) - Math.max(clip.start, peer.start) >=
        Math.min(clip.durationSeconds, peer.durationSeconds) / 2);
    const nominators = new Set(peers.map(peer => peer.curator?.id).filter(Boolean)).size;
    return { slug: clip.slug, title: clip.title, start: clip.start, end: clip.end, nominators, views: clip.viewCount ?? 0 };
  }).sort((a, b) => b.nominators - a.nominators || b.views - a.views)[0];
}

function normalizeComment(node) {
  if (!node) return null;
  const fragments = (node.message && node.message.fragments) || [];
  const text = fragments.map((fragment) => fragment.text || "").join("");
  const emotes = fragments.filter((fragment) => fragment.emote).map((fragment) => (fragment.text || "").trim()).filter(Boolean);
  const user = node.commenter ? String(node.commenter.login || node.commenter.id || "") : "";
  return {
    id: String(node.id || ""),
    offset: Number(node.contentOffsetSeconds) || 0,
    user: user.toLowerCase(),
    name: node.commenter ? node.commenter.displayName || user : "",
    text,
    emotes
  };
}

async function fetchCommentPage(videoId, offset, options = {}) {
  const data = await gql({
    operationName: "VideoCommentsByOffsetOrCursor",
    variables: { videoID: String(videoId), contentOffsetSeconds: Math.max(0, Math.floor(offset)) },
    extensions: { persistedQuery: { version: 1, sha256Hash: COMMENTS_HASH } }
  }, options);
  const payload = Array.isArray(data) ? data[0] : data;
  if (payload && Array.isArray(payload.errors) && payload.errors.length) {
    throw new Error(`Twitch chat replay error: ${payload.errors[0].message || "unknown"}`);
  }
  const comments = payload && payload.data && payload.data.video && payload.data.video.comments;
  if (!comments) throw Object.assign(new Error("Twitch chat replay is unavailable or restricted."), { code: "REPLAY_UNAVAILABLE" });
  return {
    comments: (comments.edges || []).map((edge) => normalizeComment(edge && edge.node)).filter(Boolean),
    hasNextPage: Boolean(comments.pageInfo && comments.pageInfo.hasNextPage)
  };
}

// When it limits a client, Twitch can answer a replay page with HTTP 200, no
// comments and hasNextPage=false, which looks exactly like the end of chat.
const EMPTY_RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];

// Pages through one slice of the VOD by content offset. Offset paging avoids the
// cursor path, which Twitch gates behind client integrity checks.
async function fetchSlice(videoId, start, end, options, seen, onPage, onEarlyStop) {
  const delays = options.emptyRetryDelaysMs ?? EMPTY_RETRY_DELAYS_MS;
  const out = [];
  let offset = start;
  let emptyReplies = 0;
  let rangeStart = start;
  let stalls = 0;
  let denseRun = 0;
  let boundaryIds;
  const budget = options.replayBudget;
  // The last second may spill onto the next page. Only checkpoint the
  // half-open prefix before it, including while a worker is still running.
  function checkpoint(until) {
    if (until > rangeStart) options.onCoveredRange?.({ start: rangeStart, end: until, messages: out });
  }
  while (offset < end) {
    const page = await fetchCommentPage(videoId, offset, options);
    // Twitch can pad an offset page with earlier seconds. Only join a
    // stalled boundary when a comment from that second appears on both pages.
    if (boundaryIds) {
      if (!page.comments.some(row => boundaryIds.has(row.id))) {
        options.onDensePage?.();
        rangeStart = offset;
      }
      boundaryIds = undefined;
    }
    let last = offset;
    for (const comment of page.comments) {
      if (comment.offset >= end) continue;
      if (comment.offset < start) continue;
      last = Math.max(last, comment.offset);
      if (!comment.id || seen.has(comment.id)) continue;
      if (seen.size >= (options.maxComments ?? Infinity)) {
        throw Object.assign(new Error("Chat replay exceeded the scan limit."), { code: "CHAT_LIMIT" });
      }
      seen.add(comment.id);
      out.push(comment);
    }
    if (onPage) onPage(Math.min(end, last), out.length);
    if (budget) {
      const furthest = Math.max(-1, ...page.comments.map(comment => Math.floor(comment.offset)));
      if (furthest >= end) {
        checkpoint(end);
        break;
      }
      if (furthest > offset) checkpoint(furthest);
      if (page.hasNextPage && furthest > offset) {
        offset = furthest;
        denseRun = stalls = emptyReplies = 0;
        continue;
      }

      // Retry the same public offset before losing a second or accepting a
      // premature end. Keep unique rows from every reply. All workers share
      // the allowance so dense streams cannot double the whole scan cost.
      const attempts = page.comments.length ? Math.min(1, delays.length) : delays.length;
      if (emptyReplies < attempts && budget.remaining > 0) {
        budget.remaining--;
        await delay(delays[emptyReplies++], undefined, { signal: options.signal });
        continue;
      }
      emptyReplies = 0;
      if (!page.hasNextPage && furthest >= offset) {
        onEarlyStop(furthest);
        break;
      }
      if (furthest === offset) {
        offset++;
        if (++denseRun < 8 && offset < end) {
          boundaryIds = new Set(page.comments.filter(row => row.id && Math.floor(row.offset) === furthest)
            .map(row => row.id));
          continue;
        }
        options.onDensePage?.();
        if (offset >= end) break;
        denseRun = 0;
      }
      // Probe past a sustained stall without joining across the gap.
      options.onSkippedPage?.(offset);
      if (++stalls >= 3 || budget.remaining <= 0 || offset + 30 >= end) break;
      budget.remaining--;
      offset += 30;
      rangeStart = offset;
      continue;
    }
    if (!page.comments.length) {
      if (page.hasNextPage) {
        options.onSkippedPage?.(offset);
        offset += 30;
      } else if (emptyReplies < delays.length) {
        await delay(delays[emptyReplies++], undefined, { signal: options.signal });
      } else {
        onEarlyStop(offset);
        break;
      }
      continue;
    }
    emptyReplies = 0;
    const maxOffset = Math.max(...page.comments.map((comment) => comment.offset));
    if (maxOffset >= end) break;
    if (!page.hasNextPage) {
      onEarlyStop(Math.max(offset, maxOffset));
      break;
    }
    // Move forward by at least one second so a burst denser than one page cannot loop.
    if (Math.floor(maxOffset) <= offset) options.onDensePage?.();
    offset = Math.max(offset + 1, Math.floor(maxOffset));
  }
  return out;
}

async function fetchChat(videoId, {
  start = 0,
  end,
  workers = 8,
  sliceSeconds,
  onProgress,
  onSliceComplete,
  signal,
  ...options
} = {}) {
  const from = Math.max(0, Math.floor(start));
  const to = Math.max(from + 1, Math.ceil(end));
  const targetSlices = sliceSeconds > 0 ? Math.max(workers, Math.ceil((to - from) / sliceSeconds)) : workers;
  const sliceCount = Math.max(1, Math.min(targetSlices, Math.ceil((to - from) / 300)));
  const size = Math.ceil((to - from) / sliceCount);
  const seen = new Set();
  const done = new Array(sliceCount).fill(0);
  const report = () => {
    if (!onProgress) return;
    const covered = done.reduce((sum, value) => sum + value, 0);
    onProgress({ fraction: Math.min(1, covered / (to - from)), comments: seen.size });
  };
  const earlyStops = [];
  const cancel = new AbortController();
  const workerSignal = signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal;
  const pageOptions = { ...options, signal: workerSignal };
  if (options.recoverChat) pageOptions.replayBudget = { remaining: 48, resumeAt: 0 };
  let skipped = false;
  const slices = new Array(sliceCount);
  let nextSlice = 0;
  async function work() {
    while (nextSlice < sliceCount) {
      workerSignal.throwIfAborted();
      const index = nextSlice++;
      const sliceStart = from + index * size;
      const sliceEnd = Math.min(to, sliceStart + size);
      let complete = true;
      const sliceOptions = onSliceComplete || options.recoverChat ? {
        ...pageOptions,
        onDensePage() {
          complete = false;
          pageOptions.onDensePage?.();
        },
        onSkippedPage(offset) {
          if (options.recoverChat) {
            skipped = true;
            options.onSkippedPage?.(offset);
          }
          complete = false;
          earlyStops.push(offset);
        }
      } : pageOptions;
      slices[index] = await fetchSlice(videoId, sliceStart, sliceEnd, sliceOptions, seen, (reached) => {
        done[index] = Math.max(done[index], reached - sliceStart);
        report();
      }, (offset) => {
        complete = false;
        earlyStops.push(offset);
      });
      if (complete) onSliceComplete?.({ start: sliceStart, end: sliceEnd, messages: slices[index] });
      done[index] = Math.max(0, sliceEnd - sliceStart);
      report();
    }
  }
  const tasks = Array.from({ length: Math.min(workers, sliceCount) }, work);
  try {
    await Promise.all(tasks);
    const comments = slices.flat().sort((a, b) => a.offset - b.offset);
    if (skipped || (earlyStops.length && await chatIsMissing(videoId, comments, earlyStops, pageOptions))) {
      options.onMissingChat?.();
    }
    return comments;
  } catch (error) {
    cancel.abort(error);
    await Promise.allSettled(tasks);
    throw error;
  }
}

// A "no more chat" answer is only believable if nothing was found after it and
// Twitch still returns a page that is known to hold comments.
async function chatIsMissing(videoId, comments, earlyStops, options) {
  if (!comments.length) return true;
  const latest = comments[comments.length - 1].offset;
  if (earlyStops.some((offset) => latest > offset + 1)) return true;
  try {
    const probe = await fetchCommentPage(videoId, latest, options);
    if (options.recoverChat) {
      const lastIds = new Set(comments.filter(row => row.offset === latest).map(row => row.id));
      return probe.hasNextPage || !probe.comments.some(row => lastIds.has(row.id)) ||
        probe.comments.some(row => row.offset >= latest && !lastIds.has(row.id));
    }
    return !probe.comments.length;
  } catch (error) {
    options.signal?.throwIfAborted();
    if (options.recoverChat && (error.status === 429 || error.fatal || error.code === "REPLAY_UNAVAILABLE")) throw error;
    return true;
  }
}

module.exports = {
  GQL_URL,
  PUBLIC_CLIENT_ID,
  parseTimestamp,
  formatTimestamp,
  parseVodUrl,
  fetchVodInfo,
  fetchViewerNomination,
  fetchCommentPage,
  fetchChat,
  normalizeComment
};
