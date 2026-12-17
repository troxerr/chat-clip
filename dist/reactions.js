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

  // What chat is reacting WITH tells us what kind of moment it was. Laughter
  // and "did he really just say that" reactions make the clips people share and
  // argue about, so they outrank plain hype, and filler like "gg" or "hi" is
  // discounted.
  const FUNNY = /\b(?:l+o+l+(?:ol)*|lmf?a+o+|rofl\w*|(?:ha){2,}h?|(?:he){3,}|kekw\w*|lulw?|omegalul\w*|icant|i\s*can['’]?t|i['’]?m\s*dead|im\s*dead|dying|crying|clown\w*|bozo|pepelaugh)\b|[😂🤣💀😭]/i;
  const SHOCK = /\b(?:wtf+|w+h+a+t+\s+the|did\s+(?:he|she|they|you)\s+(?:just|really)|(?:he|she|they)\s+(?:really|actually)\s+(?:said|did|went)|no+\s*wa+y+|is\s+this\s+real|are\s+you\s+(?:serious|kidding)|you\s+can['’]?t\s+(?:say|do)\s+that|unhinged|deranged|insane|cringe|yikes|sus|monkas|weirdchamp|na+h+\s*(?:bro|fr|wtf)?|ban\s+(?:him|her|them|this)|banned|cancel(?:l?ed)?|jail|arrest\w*|lawsuit|tos|cap|ratio|L\s+take|hot\s+take|unreal|out\s+of\s+pocket|down\s+bad|touch\s+grass|caught|exposed|red\s+flag)\b|\?{2,}|!+\?+|\?+!+|[‼⁉😳🤨😬]/i;
  const HYPE = /\b(?:let['’]?s\s+go+|lfg|poggers|pogchamp|pog+|hype|clutch|cracked|goated|massive|sheesh|clip\s+(?:it|that|this)|w+\s+streamer|ez|gigachad)\b|[🔥🤯]/i;
  const GENERIC = /^\s*(?:gg+|w+|o7|f+|rip|hi+|hello|hey+|gm|gn|ty|thx|thanks|first|nice|ok|yo|sup|lul|hype train)\W*$/i;

  function isShout(text) {
    const letters = text.replace(/[^\p{L}]/gu, "");
    return letters.length >= 6 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  }

  function classifyChat(message) {
    const text = String(message || "").trim();
    const funny = FUNNY.test(text);
    const shock = SHOCK.test(text);
    const hype = HYPE.test(text) || (isShout(text) && !funny && !shock);
    return { funny, shock, hype, generic: !funny && !shock && !hype && GENERIC.test(text) };
  }

  // Counts each chatter once per category per window so one spammer cannot
  // pretend to be a crowd.
  function createVibeTally() {
    const sets = { funny: new Set(), shock: new Set(), hype: new Set(), generic: new Set() };
    return {
      add(user, message) {
        const kind = classifyChat(message);
        for (const key of Object.keys(sets)) if (kind[key]) sets[key].add(user);
        return kind;
      },
      counts() {
        let generic = 0;
        for (const user of sets.generic) {
          if (!sets.funny.has(user) && !sets.shock.has(user) && !sets.hype.has(user)) generic += 1;
        }
        return { funny: sets.funny.size, shock: sets.shock.size, hype: sets.hype.size, generic };
      },
      clear() {
        for (const set of Object.values(sets)) set.clear();
      }
    };
  }

  // Pick the single clearest label for a window, or null when nothing stands out.
  function vibeLabel({ funny = 0, shock = 0, hype = 0 } = {}, participants = 0) {
    if (participants <= 0) return null;
    const scored = [["funny", funny * 1.2], ["wild", shock * 1.1], ["hype", hype * 0.8]]
      .filter(([, value]) => value / participants >= 0.25)
      .sort((a, b) => b[1] - a[1]);
    return scored.length ? scored[0][0] : null;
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

  function evaluateReaction({ history = [], participants = 0, reactions = 0, expressive = 0, clipRequests = 0, vibe = {}, settings = {} } = {}) {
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
    // What kind of reaction it was. Laughter and "wait, what?!" shock pull
    // comments and shares, so they outrank plain hype; filler chatter ("gg",
    // "hi") dilutes the rank.
    const share = (count) => participantCount ? Math.min(1, Math.max(0, Number(count) || 0) / participantCount) : 0;
    const funnyShare = share(vibe.funny);
    const shockShare = share(vibe.shock);
    const hypeShare = share(vibe.hype);
    const genericShare = share(vibe.generic);
    const kinds = [funnyShare, shockShare, hypeShare].filter(value => value >= 0.2).length;
    // Scaled by how big the jump is, so a tiny funny blip cannot beat a huge one.
    const intensity = Math.min(1, Math.max(0.7, zScore / 8));
    // The dominant kind counts in full; secondary kinds add a little, so a
    // mixed crowd cannot out-score a much bigger one that is all laughing.
    const weighted = [3.5 * funnyShare, 3 * shockShare, 1.2 * hypeShare].sort((x, y) => y - x);
    const flavor = intensity * (weighted[0] + 0.35 * (weighted[1] + weighted[2]) + (kinds >= 2 ? 0.4 : 0));
    // A sudden jump in a funny or shocking window reads as a punchline.
    const previous = values.length ? values[values.length - 1] : 0;
    // Past the pace cap, a much bigger funny or shocking crowd still wins.
    const crowd = flavor > 0 ? Math.min(2, 0.6 * Math.log2(Math.max(1, zScore / 8))) : 0;
    const surge = flavor > 0 ? Math.min(1.25, Math.max(0, (participantCount - previous) / scale) * 0.25) : 0;
    // A big jump in chat that is neither funny, shocking nor hyped (greetings,
    // command spam, a lull ending) is weak evidence of a clip-worthy moment.
    // Only applied when the caller classified the chat.
    const classified = Object.prototype.hasOwnProperty.call(vibe, "funny");
    const character = Math.max(funnyShare, shockShare, 0.8 * hypeShare);
    const paceWeight = classified ? 0.7 + 0.3 * Math.min(1, character / 0.25) : 1;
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
      rank: Math.min(8, zScore) * (0.5 + reactionCount / Math.max(1, participantCount)) * (1 - 0.4 * genericShare) * paceWeight +
        2 * energy + flavor + crowd + surge + Math.min(1.5, Math.max(0, clipRequests) * 0.5),
      vibe: {
        label: vibeLabel(vibe, participantCount),
        funny: round(funnyShare),
        shock: round(shockShare),
        hype: round(hypeShare),
        generic: round(genericShare)
      },
      // A clearly funny or shocking burst is worth considering even when a busy
      // chat makes it a smaller jump over its baseline.
      vodCandidate: participantCount >= merged.minParticipants && reactionCount >= reactionFloor &&
        (trigger || zScore >= 2 || (zScore >= 1.5 && funnyShare + shockShare >= 0.4)),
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
    const kind = classifyChat(text);
    if (kind.funny || kind.shock || kind.hype) return true;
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
    classifyChat,
    createVibeTally,
    vibeLabel,
    isReaction,
    collectEmotes,
    topEmotes,
    median,
    quantile
  };
});
