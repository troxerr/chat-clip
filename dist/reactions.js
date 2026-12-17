(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory(require("./config.js"));
  } else {
    root.HDReactions = factory(root.HDConfig);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (config) {
  "use strict";

  const REACTION_WORDS = /\b(?:l+o+l+|lmao+|lmfao+|omg|wtf|no way|insane|crazy|sheesh|bruh|pog(?:gers|champ)?|kekw?|lulw?|omegalul|monkas)\b/i;

  const EXPRESSIVE = /\b(?:(?:ha){2,}h?|(?:ah){2,}a?|(?:ja){3,}|l+m+f?a+o+|kekw|lulw?|omegalul|rofl|no+\s+wa+y+|let['’]?s\s+go+|holy\s+(?:shit|crap|hell|moly)|omg+|wtf+|insane|pog(?:gers|champ)?)\b|[😂🤣💀🔥🤯]/i;
  const PROMOTION = /\b(?:welcome\s+raiders?|thanks?\s+for\s+(?:the\s+)?raid|raid\s+(?:hype|message)|giveaway|gifted\s+\d+\s+subs?)\b/i;

  function isExpressive(message) {
    return EXPRESSIVE.test(message);
  }

  function isClipRequest(message) {
    return /\bclip\s+(?:it|that|this)\b/i.test(String(message || ""));
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
    return sorted[index];
  }

  const BOTS = new Set(["nightbot", "streamelements", "streamlabs", "fossabot"]);

  function isScorableChat(user, message) {
    const text = String(message || "").trim();
    return Boolean(user && text && !text.startsWith("!") && !PROMOTION.test(text) && !BOTS.has(String(user).toLowerCase()));
  }

  function paceBaseline(values) {
    const center = median(values);
    const mad = median(values.map(value => Math.abs(value - center)));
    // Count noise grows more slowly than chat volume. MAD keeps prior spikes
    // from inflating the variance used to judge a new one.
    return { center, scale: Math.max(1, Math.sqrt(center / 2), mad * 1.4826) };
  }

  function actionTime(peakEnd, windowSec) {
    return peakEnd - windowSec / 2 - 5;
  }

  function highlightBounds({ first, last, peak, windowSec, from = 0, to = Infinity, pre = 15, post = 15 }) {
    const action = actionTime(peak, windowSec);
    // Sustained reactions can outlast the chat peak. Leave room for the payoff.
    const tail = last - first >= 25 ? 15 : 0;
    const clamp = (time) => Math.min(to, Math.max(from, time));
    return {
      start: clamp(Math.min(action, first) - pre),
      end: clamp(Math.max(action + 1, last - windowSec / 2 + post + tail))
    };
  }

  function burstRank(rank, duration, clipRequests = 0) {
    // A brief chat reaction is weaker evidence unless viewers ask for a clip.
    return rank * (clipRequests > 0 ? 1 : Math.min(1, 0.65 + duration * 0.014));
  }

  function continuesBurst({ firstIndex, lastIndex }, index, windowSec, mergeSec) {
    return index === lastIndex + 1 && (index - firstIndex) * windowSec <= mergeSec;
  }

  function evaluateReaction({ history = [], participants = 0, reactions = 0, expressive = 0, clipRequests = 0, settings = {} } = {}) {
    const merged = config.mergeSettings(settings);
    const values = history.map(Number).filter((value) => Number.isFinite(value) && value >= 0);
    const participantCount = Math.max(0, Number(participants) || 0);
    const reactionCount = Math.max(0, Number(reactions) || 0);

    if (values.length < merged.warmupWindows) {
      return {
        trigger: false,
        score: 0,
        rank: 0,
        vodCandidate: false,
        threshold: 0,
        median: 0,
        reactionFloor: 0,
        reasons: [`warming up (${values.length}/${merged.warmupWindows} windows)`]
      };
    }

    const { center: middle, scale } = paceBaseline(values);
    const zScore = (participantCount - middle) / scale;
    const threshold = Math.max(merged.minParticipants, middle + 2.5 * merged.sensitivity * scale);
    const reactionFloor = Math.max(merged.minReactions, Math.ceil(participantCount * merged.minReactionShare));

    // Reward a crowd laughing or cheering together. One viewer gets no
    // bonus, and even unanimous excitement cannot bypass the pace gates.
    const support = Math.min(expressive, reactionCount, participantCount);
    const energy = support >= 2 ? (support - 1) / (participantCount - 1) : 0;
    const reasons = [];
    let trigger = true;
    if (participantCount < threshold) {
      trigger = false;
      reasons.push(`${participantCount} participants below ${round(threshold)} threshold`);
    }
    if (reactionCount < reactionFloor) {
      trigger = false;
      reasons.push(`${reactionCount} reactions below ${reactionFloor} required`);
    }
    if (trigger) {
      reasons.push(`${participantCount} participants above ${round(threshold)} threshold`);
      reasons.push(`${reactionCount} reactions (need ${reactionFloor})`);
    }

    return {
      trigger,
      score: round(participantCount / Math.max(1, middle)),
      zScore: round(zScore),
      rank: Math.min(8, zScore) * (0.5 + reactionCount / Math.max(1, participantCount)) +
        2 * energy + Math.min(1.5, Math.max(0, clipRequests) * 0.5),
      vodCandidate: participantCount >= merged.minParticipants && reactionCount >= reactionFloor && (trigger || zScore >= 2),
      threshold: round(threshold),
      median: round(middle),
      reactionFloor,
      reasons
    };
  }

  // Backwards-compatible wrapper for callers that only need a boolean.
  function strongReaction(history, participants, reactions, warmup = 12) {
    return evaluateReaction({
      history,
      participants,
      reactions,
      settings: { ...config.DEFAULTS, warmupWindows: warmup }
    }).trigger;
  }

  function isReaction(message, emotes) {
    const text = String(message || "");
    if (isClipRequest(text) || isExpressive(text) || REACTION_WORDS.test(text)) return true;
    if (!emotes || typeof emotes.has !== "function") return false;
    return text.split(/\s+/).some((word) => emotes.has(word));
  }

  function collectEmotes(message, emotes, counts = new Map()) {
    if (!emotes || typeof emotes.has !== "function") return counts;
    for (const word of String(message || "").split(/\s+/)) {
      if (!word || !emotes.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
    return counts;
  }

  function topEmotes(counts, limit = 3) {
    if (!counts || typeof counts.entries !== "function") return [];
    return [...counts.entries()]
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));
  }

  return {
    evaluateReaction,
    paceBaseline,
    isScorableChat,
    highlightBounds,
    actionTime,
    continuesBurst,
    burstRank,
    isClipRequest,
    strongReaction,
    isExpressive,
    isReaction,
    collectEmotes,
    topEmotes,
    median,
    quantile
  };
});
