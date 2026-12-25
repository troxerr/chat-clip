const SLUG = /^[a-z0-9_-]+$/i;

function usable(clip) {
  return Boolean(clip) && !clip.mature && !(Array.isArray(clip.matureLabels) && clip.matureLabels.length) &&
    typeof clip.slug === 'string' && SLUG.test(clip.slug) && typeof clip.id === 'string' && SLUG.test(clip.id) &&
    typeof clip.thumbnailUrl === 'string' && /^https:\/\//i.test(clip.thumbnailUrl);
}

async function getJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
  return response.json();
}

// Prefer the pinned/ranked featured clip; otherwise fall back to the most-viewed eligible clip in the feed.
async function pickClip() {
  try {
    const featured = await getJson('/app/data/featured.json');
    if (usable(featured)) return featured;
  } catch (error) {
    console.warn('Featured clip unavailable, falling back to the clip feed.', error);
  }
  const feed = await getJson('/app/data/clips.json');
  const clips = Array.isArray(feed?.clips) ? feed.clips.filter(usable) : [];
  clips.sort((a, b) => (b.views || 0) - (a.views || 0));
  return clips[0] ?? null;
}

function showFallback() {
  document.getElementById('featured-media').hidden = true;
  document.getElementById('featured-skeleton').hidden = true;
  document.getElementById('featured-fallback').hidden = false;
}

async function loadHighlight() {
  const clip = await pickClip();
  if (!clip) return showFallback();

  const container = document.getElementById('featured-media');
  const link = document.getElementById('featured-link');
  link.href = '/app/clips/' + encodeURIComponent(clip.id) + '/';
  link.textContent = clip.title;
  link.hidden = false;
  document.getElementById('featured-fallback').hidden = true;
  document.getElementById('featured-skeleton').hidden = true;

  document.getElementById('featured-streamer').textContent = clip.streamer;
  document.getElementById('featured-game').textContent = clip.game;
  const timestamp = document.getElementById('featured-time');
  const createdAt = new Date(clip.createdAt);
  if (Number.isFinite(createdAt.getTime())) {
    timestamp.dateTime = createdAt.toISOString();
    timestamp.textContent = new Intl.DateTimeFormat(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(createdAt);
    timestamp.hidden = false;
  }
  document.getElementById('featured-meta').hidden = false;

  const play = document.createElement('button');
  play.className = 'featured-play';
  play.type = 'button';
  play.setAttribute('aria-label', 'Play clip: ' + clip.title);
  const poster = document.createElement('img');
  poster.src = clip.thumbnailUrl;
  poster.alt = `Thumbnail for ${clip.streamer}’s Twitch clip: ${clip.title}`;
  const label = document.createElement('span');
  label.className = 'featured-play-label';
  label.textContent = 'Play clip';
  play.append(poster, label);
  if (Number.isFinite(clip.duration) && clip.duration > 0) {
    const duration = document.createElement('span');
    duration.className = 'featured-duration';
    const seconds = Math.round(clip.duration);
    duration.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    play.append(duration);
  }
  play.addEventListener('click', () => {
    const query = new URLSearchParams({ clip: clip.slug, parent: location.hostname, autoplay: 'true' });
    const player = document.createElement('iframe');
    player.src = 'https://clips.twitch.tv/embed?' + query;
    player.title = clip.title;
    player.allow = 'autoplay; fullscreen';
    player.allowFullscreen = true;
    play.replaceWith(player);
    player.focus();
    window.clipSpikeTrack?.('homepage_clip_play');
  });
  container.replaceChildren(play);
  container.setAttribute('aria-busy', 'false');
}

void loadHighlight().catch((error) => {
  console.warn('Featured highlight failed to load.', error);
  showFallback();
});
