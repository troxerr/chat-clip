// Keep drafts out of the shared-result ?v= route, which loads immediately.
const entry = document.querySelector('#vod-entry');
entry?.addEventListener('submit', event => {
  event.preventDefault();
  const draft = entry.elements.draft.value.trim();
  if (!draft) return entry.elements.draft.focus();
  location.assign(entry.action + '#' + new URLSearchParams({ draft }));
});

const vod = document.querySelector('#vod');
if (vod && !location.search) {
  const draft = new URLSearchParams(location.hash.slice(1)).get('draft');
  if (draft && draft.length <= vod.maxLength) {
    vod.value = draft;
    history.replaceState(history.state, '', location.pathname);
    vod.focus({ preventScroll: true });
  }
}

const line = document.querySelector('#peak-line');
if (line) {
  import('./samples.js').then(({ samples }) => {
    const { buckets } = samples.ranked;
    const peak = Math.max(...buckets);
    line.setAttribute('points', buckets.map((n, i) => [i * 3, 140 - n * 128 / peak].join(',')).join(' '));
  });
}
