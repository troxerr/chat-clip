// Maps Twitch "Get Channel Information" rows to their content classification labels
// (e.g. SexualThemes, ViolentGraphic, MatureGame), keyed by broadcaster id.
// Helix documents the labels as plain strings; `{ id, is_enabled }` objects (the shape the
// modify-channel endpoint uses) are accepted too, keeping only enabled ones.
// Labels are channel-level and current, not per-clip: they describe how the streamer
// classifies their channel now.
const labelId = (l) => {
  if (typeof l === 'string') return l
  if (l && typeof l === 'object' && l.is_enabled !== false && typeof l.id === 'string') return l.id
  return null
}

export function labelsByBroadcaster(channels) {
  const out = new Map()
  for (const ch of Array.isArray(channels) ? channels : []) {
    if (!ch || typeof ch.broadcaster_id !== 'string') continue
    const labels = Array.isArray(ch.content_classification_labels)
      ? ch.content_classification_labels.map(labelId).filter(Boolean)
      : []
    out.set(ch.broadcaster_id, labels)
  }
  return out
}
