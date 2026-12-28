(() => {
  'use strict';
  const key = 'clipspike.checker.library.v1';
  const validPath = /^\/vod-checker\/\?v=\d{1,20}(?:&minutes=15)?(?:&start=\d{1,9})?$/;
  function scan(search, title) {
    const params = new URLSearchParams(search);
    const id = params.get('v');
    if (!/^\d{1,20}$/.test(id) || params.has('sample') || params.has('qa')) return;
    let path = '/vod-checker/?v=' + id;
    if (params.get('minutes') === '15') path += '&minutes=15';
    if (/^\d{1,9}$/.test(params.get('start'))) path += '&start=' + params.get('start');
    return { path, title: title.slice(0, 160) };
  }

  function recent(list, item, limit) {
    return [item, ...list.filter(old => old.path !== item.path || old.range !== item.range)].slice(0, limit);
  }

  function decode(raw) {
    let data;
    try { data = JSON.parse(raw); } catch {}
    function read(name, limit) {
      if (!Array.isArray(data?.[name])) return [];
      return data[name].filter(item => typeof item?.path === 'string' && validPath.test(item.path) &&
        typeof item.title === 'string' && (name === 'saved'
          ? typeof item.range === 'string' && /^\d{1,9}-\d{1,9}$/.test(item.range) &&
            Number(item.range.split('-')[1]) > Number(item.range.split('-')[0])
          : item.range === undefined)).slice(0, limit);
    }
    return { history: read('history', 20), favorites: read('favorites', 100), saved: read('saved', 100) };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { scan, recent, decode };
    return;
  }
  const results = document.getElementById('results');
  const spikes = document.getElementById('spikes');
  if (!results || !spikes || document.getElementById('checker-library')) return;
  const el = (tag, text = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  function button(label, action) {
    const node = el('button', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  const panel = el('details');
  panel.className = 'checker-panel checker-info';
  panel.id = 'checker-library';
  const summary = el('summary');
  const lists = el('div');
  const notice = el('small');
  notice.setAttribute('role', 'status');
  panel.append(summary, el('p', 'Saved in this browser only. Links depend on saved results and Twitch replay availability.'), lists);
  results.before(panel, notice);
  let library = decode(null);
  let current;
  try { library = decode(localStorage.getItem(key)); } catch { notice.textContent = 'Storage unavailable. Changes last until reload.'; }
  const favorite = button('', () => toggle('favorites', current));
  document.getElementById('vod-title').after(favorite);
  const contains = (name, item) => library[name].some(old => old.path === item.path && old.range === item.range);
  function commit(message) {
    try {
      localStorage.setItem(key, JSON.stringify(library));
      notice.textContent = message;
    } catch { notice.textContent = 'Storage unavailable. Changes last until reload.'; }
    draw();
  }
  function toggle(name, item) {
    if (contains(name, item)) {
      library[name] = library[name].filter(old => old.path !== item.path || old.range !== item.range);
      commit('Removed.');
    } else if (library[name].length >= 100) {
      notice.textContent = 'Remove an entry before saving more (100 maximum).';
      panel.open = true;
      notice.scrollIntoView();
    } else {
      library[name] = recent(library[name], item, 100);
      commit('Saved in this browser.');
    }
  }
  let refresh = [];
  function draw() {
    summary.textContent = 'Saved highlights (' + library.saved.length + ') · Favorites (' + library.favorites.length + ') · Recent scans';
    favorite.hidden = !current;
    favorite.textContent = current && contains('favorites', current) ? 'Remove favorite' : 'Favorite replay';
    refresh.forEach(update => update());
    lists.replaceChildren();
    for (const [name, label] of [['saved','Saved highlights'], ['favorites','Favorites'], ['history','Recent scans']]) {
      lists.append(el('h3', label));
      if (!library[name].length) lists.append(el('p', 'Nothing here yet.'));
      for (const item of library[name]) {
        const row = el('p');
        const link = el('a', item.title + (item.range ? ' · ' + item.range + ' seconds' : ''));
        link.href = item.path + (item.range ? '#clip=' + item.range : '');
        // Same-document hash navigation alone does not rerun the checker.
        if (item.range) link.addEventListener('click', event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
              location.pathname + location.search !== item.path) return;
          event.preventDefault();
          history.replaceState(history.state, '', link.href);
          location.reload();
        });
        row.append(link, ' ', button('Remove', () => toggle(name, item)));
        lists.append(row);
      }
    }
    if (library.history.length) lists.append(button('Clear history', () => {
      library.history = [];
      commit('History cleared.');
    }));
  }

  // The checker replaces #spikes children after each successful render, even for quiet scans.
  function attach() {
    if (results.hidden) return;
    current = scan(location.search, document.getElementById('vod-title').textContent);
    refresh = [];
    if (!current) return draw();
    library.history = recent(library.history, current, 20);
    const target = library.saved.find(item => item.path === current.path && location.hash === '#clip=' + item.range);
    let restored = false;
    const preferred = target?.peak && [...spikes.querySelectorAll('.checker-trim')]
      .find(trim => trim.dataset.peak === target.peak);
    for (const trim of spikes.querySelectorAll('.checker-trim')) {
      const fields = [...trim.querySelectorAll('input[type=number]')];
      if (fields.length !== 2) continue;
      const range = () => fields.map(field => field.valueAsNumber).join('-');
      const save = button('', () => toggle('saved', { ...current, range: range(), peak: trim.dataset.peak }));
      const update = () => {
        save.disabled = fields.some(field => !field.validity.valid) || !(fields[1].valueAsNumber > fields[0].valueAsNumber);
        save.textContent = contains('saved', { ...current, range: range() }) ? 'Unsave highlight' : 'Save highlight';
      };
      fields.forEach(field => field.addEventListener('input', update));
      refresh.push(update);
      trim.append(save);
      if (target && !restored && (!preferred || preferred === trim)) {
        const values = target.range.split('-').map(Number);
        if (values[0] >= Number(fields[0].min) && values[1] <= Number(fields[1].max)) {
          fields.forEach((field, i) => { field.value = values[i]; });
          fields[0].dispatchEvent(new Event('input', { bubbles: true }));
          trim.prepend(el('p', 'Saved range loaded into these controls.'));
          trim.scrollIntoView({ block: 'center' });
          restored = true;
        }
      }
    }
    commit(target && !restored ? 'Saved range unavailable in this scan.' : '');
  }
  new MutationObserver(attach).observe(spikes, { childList: true });
  draw();
  attach();
})();
