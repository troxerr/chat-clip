(function () {
  const consentKey = 'clipspike:consent';
  const config = fetch('/analytics-config.json').then((response) => response.ok ? response.json() : null).catch(() => null);

  function readConsent() {
    try {
      const consent = JSON.parse(localStorage.getItem(consentKey) || 'null');
      return consent?.v === 1 ? consent : null;
    } catch {
      return null;
    }
  }

  // One count per stage per consenting document. No client identifier.
  const counted = new Set();
  let channel;
  function sourceGroup() {
    const params = new URLSearchParams(location.search);
    let source = params.get('utm_source')?.toLowerCase();
    const post = params.get('utm_content');
    const postSources = { y: 'youtube', t: 'tiktok', i: 'instagram' };
    if (params.get('utm_campaign') === 'clipspike_video' && /^[yti][a-f0-9]{10}$/.test(post) &&
        source === postSources[post[0]]) return source + ':' + post;
    if (!source && document.referrer) {
      try {
        const ref = new URL(document.referrer);
        source = ref.origin === location.origin ? 'internal' : ref.hostname;
      } catch { source = 'other'; }
    }
    if (!source) return 'direct';
    if (source === 'clipspike_share' || source === 'clipspike_chart') return 'share';
    if (/^creator(?:_|$)/.test(source)) return 'creator';
    if (source === 'email') return 'email';
    if (source === 'twitter' || source === 't.co') return 'x';
    for (const name of ['internal','google','bing','whop','reddit','community','youtube','instagram','tiktok','discord','twitch','x','share','guide']) {
      if (source === name || source === name + '.com' || source.endsWith('.' + name + '.com') ||
          (name === 'twitch' && source.endsWith('twitch.tv'))) return name;
    }
    return 'other';
  }

  function count(event) {
    if (!event || counted.has(event) || readConsent()?.analytics !== true ||
        !['clipspike.com', 'www.clipspike.com'].includes(location.hostname)) return;
    try {
      channel ??= sourceGroup();
      counted.add(event);
      fetch('https://clipspike-counts.austintaylor0216.workers.dev/count', {
        method: 'POST', mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer',
        keepalive: true, body: channel + '|' + event
      }).catch(() => {});
    } catch { /* Analytics must never interrupt the page. */ }
  }

  // Return a callback scoped to one completed user-initiated scan.
  // No replay URL, account identifier or browser token leaves the browser.
  const activationKey = 'clipspike:first-open:v1';
  window.clipSpikeScanFinished = () => {
    if (readConsent()?.analytics !== true ||
        !['clipspike.com', 'www.clipspike.com'].includes(location.hostname) ||
        new URLSearchParams(location.search).get('qa') === '1') return;
    count('submitted_result');
    return () => {
      if (readConsent()?.analytics !== true) return;
      count('qualified');
      try {
        const now = Date.now();
        const last = Number(localStorage.getItem(activationKey));
        if (last > 0 && now - last < 30 * 86400000) return;
        localStorage.setItem(activationKey, String(now));
        count('activation');
      } catch { /* Skip the estimate when storage cannot deduplicate. */ }
    };
  };

  function countView() {
    if (location.search && new URLSearchParams(location.search).get('qa') === '1') return;
    count(location.pathname.startsWith('/vod-checker/') ? 'checker' : 'page');
  }

  function init(analytics) {
    countView();
    if (!analytics || window.plausible) return;
    window.plausible = (...args) => (window.plausible.q ||= []).push(args);
    // Plausible's per-site scripts (plausible.io/js/pa-….js) stay idle until init() runs; the legacy script.js ignores it.
    window.plausible.init = window.plausible.init || ((options) => {
      window.plausible.o = options || {};
    });
    window.plausible.init({ transformRequest: (payload) => readConsent()?.analytics === true ? payload : null });
    const script = document.createElement('script');
    script.defer = true;
    script.src = analytics.src;
    script.dataset.domain = analytics.domain;
    document.head.append(script);
    if (location.pathname === '/' && (document.referrer || '').split(/[?#]/, 1)[0] === location.origin + '/privacy.html') {
      window.clipSpikeTrack('privacy_return', { destination: 'overview' });
    }
    window.dispatchEvent(new Event('clipspike-analytics-ready'));
  }

  window.clipSpikeAnalyticsAllowed = () => Boolean(window.plausible && readConsent()?.analytics === true);

  window.clipSpikeTrack = (name, props) => {
    if (readConsent()?.analytics !== true) return;
    countView();
    if (props?.source !== 'sample') {
      const stages = {
        vod_scan_click: 'scan', vod_scan_failed: 'failed',
        vod_scan_complete: props?.source === 'cached' ? 'cached' : 'complete',
        vod_scan_completed: 'complete', vod_timestamp_opened: 'timestamp',
        vod_copy_timestamps_click: 'copy', vod_result_link_copied: 'share', vod_chart_download: 'chart_download',
        windows_download: 'download', pro_checkout_click: 'checkout'
      };
      if (Object.hasOwn(stages, name)) count(stages[name]);
    }
    window.plausible?.(name, { props });
  };

  config.then((analytics) => {
    if (analytics?.provider !== 'plausible') analytics = null;
    const footer = document.querySelector('footer');
    if (!footer) return;
    const consent = readConsent();
    if (consent?.analytics) init(analytics);

    const banner = document.createElement('aside');
    banner.className = 'site-consent wrap';
    banner.id = 'analytics-preferences';
    banner.hidden = Boolean(consent);
    banner.setAttribute('aria-label', 'Analytics preferences');
    const settings = document.createElement('button');
    settings.type = 'button';
    settings.className = 'btn small';
    settings.textContent = 'Privacy settings';
    settings.setAttribute('aria-controls', banner.id);
    const showPreferences = (open) => {
      banner.hidden = !open;
      settings.setAttribute('aria-expanded', String(open));
    };
    settings.addEventListener('click', () => {
      showPreferences(banner.hidden);
      if (!banner.hidden) banner.querySelector('button')?.focus();
    });
    showPreferences(!consent);

    const copy = document.createElement('p');
    copy.textContent = 'Allow anonymous analytics to help improve ClipSpike?';
    banner.append(copy);
    for (const [label, allow] of [['Allow analytics', true], ['Decline', false]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = allow ? 'btn small primary' : 'btn small';
      button.textContent = label;
      button.addEventListener('click', () => {
        const previous = readConsent();
        try {
          localStorage.setItem(consentKey, JSON.stringify({ v: 1, ads: previous?.ads === true, analytics: allow }));
          if (!allow) localStorage.removeItem(activationKey);
          if (allow) init(analytics);
          else if (previous?.analytics) location.reload();
        } catch {
          // Storage is unavailable, so no analytics are enabled.
        }
        showPreferences(false);
        settings.focus();
      });
      banner.append(button);
    }
    footer.before(banner);
    (footer.querySelector('nav, .foot-links') || footer).append(settings);
    window.addEventListener?.('storage', (event) => {
      if (event.key !== consentKey && event.key !== null) return;
      if (window.plausible && readConsent()?.analytics !== true) location.reload();
    });
  });

  document.addEventListener('click', (event) => {
    const funnel = event.target.closest?.('[data-funnel]');
    if (funnel) window.clipSpikeTrack('download_or_upgrade_click', { entry: funnel.dataset.funnel });
    const link = event.target.closest?.('[data-download], [data-checkout]');
    if (link) {
      if (link.dataset.checkout) {
        window.clipSpikeTrack('pro_checkout_click', { entry: link.dataset.checkout });
        return;
      }
      const referrer = document.referrer.split(/[?#]/, 1)[0].replace(/\/$/, '');
      const entry = referrer === location.origin + '/capture.html' ? 'creator'
        : referrer === location.origin ? 'homepage'
        : referrer === location.origin + '/app/pro' ? 'pro' : 'direct';
      window.clipSpikeTrack('windows_download', { installer: link.dataset.download, entry });
    }
  });
})();
