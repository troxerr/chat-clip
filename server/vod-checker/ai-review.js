async function addReviewNote(result, { signal, env = process.env, request = fetch } = {}) {
  const { VERCEL_OIDC_TOKEN: token, VOD_AI_MODEL: configuredModel } = env;
  if (!token || !configuredModel || !result.spikes.length || signal?.aborted) return;
  const model = configuredModel === 'gpt-4.1-nano' ? 'openai/gpt-4.1-nano' : configuredModel;

  const spikes = result.spikes.slice(0, 3).map((spike, index) => ({
    rank: index + 1,
    seconds: spike.seconds,
    clipLength: spike.end - spike.start,
    chattersPerMinute: spike.chattersPerMinute,
    score: spike.score
  }));

  const deadline = AbortSignal.timeout(4_000);
  try {
    const response = await request('https://ai-gateway.vercel.sh/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
      body: JSON.stringify({
        model,
        store: false,
        max_output_tokens: 200,
        instructions: 'Help a Twitch editor decide which of the ranked chat spikes to preview first. In one plain-text sentence under 220 characters, reference a spike by rank and explain the choice using the supplied chat metrics. The score reflects how unusual chat activity was relative to nearby windows. Pace is extrapolated from a short window. Never guess what happened in the video. Use no markdown or links.',
        input: JSON.stringify({ coverageIncomplete: Boolean(result.incomplete), spikes })
      })
    });
    if (!response.ok) return;
    const body = await response.json();
    if (body.status !== 'completed') return;
    const note = body.output?.find(item => item.type === 'message')?.content
      ?.find(content => content.type === 'output_text')?.text?.trim();
    if (typeof note === 'string' && note.length > 0 && note.length <= 240) result.aiReviewNote = note;
  } catch {
    // Scans are still useful when the AI provider fails or times out.
  }
}

module.exports = { addReviewNote };
