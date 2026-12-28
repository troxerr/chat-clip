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
