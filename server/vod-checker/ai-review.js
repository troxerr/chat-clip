async function addReviewNote(result, { signal, env = process.env, request = fetch } = {}) {
  const key = env.GEMINI_API_KEY;
  if (!key || !result.spikes.length || signal?.aborted) return;

  const spikes = result.spikes.slice(0, 3).map((spike, index) => ({
    rank: index + 1,
    seconds: spike.seconds,
    clipLength: spike.end - spike.start,
    chattersPerMinute: spike.chattersPerMinute,
    clipRequests: spike.clipRequests,
    score: spike.score
  }));

  const deadline = AbortSignal.timeout(4_000);
  try {
    const response = await request('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
      body: JSON.stringify({
        generationConfig: { maxOutputTokens: 100, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
        systemInstruction: { parts: [{ text: 'Help a Twitch editor decide which listed chat spike to preview first. In one plain-text sentence under 220 characters, reference a spike by rank and explain the choice using the supplied chat metrics. The score reflects how unusual chat activity was relative to nearby windows. Pace is extrapolated from a short window. Limit comparisons to the listed spikes. Never guess what happened in the video. Use no markdown or links.' }] },
        contents: [{ parts: [{ text: JSON.stringify({ coverageIncomplete: Boolean(result.incomplete), spikes }) }] }]
      })
    });
    if (!response.ok) return;
    const body = await response.json();
    const candidate = body.candidates?.[0];
    if (candidate?.finishReason !== 'STOP') return;
    const note = candidate.content?.parts?.find(part => !part.thought && typeof part.text === 'string')?.text.trim();
    if (typeof note === 'string' && note.length > 0 && note.length <= 240) result.aiReviewNote = note;
  } catch {
    // Scans are still useful when the AI provider fails or times out.
  }
}

module.exports = { addReviewNote };
