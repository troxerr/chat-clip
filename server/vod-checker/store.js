const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cacheSeconds = 7 * 86400;
const fallbackCacheSeconds = 300;
const lockSeconds = 75;
const claimScript = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 'cached' end
if redis.call('EXISTS', KEYS[2]) == 1 then return 'running' end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[4]) then return 'limited' end
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[2])
redis.call('INCR', KEYS[3])
redis.call('EXPIRE', KEYS[3], ARGV[3])
return 'claimed'
`;
const finishScript = `
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
if ARGV[2] ~= '' then redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) end
redis.call('DEL', KEYS[2])
return 1
`;

function createStore(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const key = (type, id) => `clipspike:vod:${type === 'result' && id.includes(':') ? 'v3' : 'v1'}:${type}:${id}`;
  if (url && token) {
    async function run(...command) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(4_000)
      });
      const payload = await response.json();
      if (!response.ok || payload.error) throw new Error('VOD store unavailable');
      return payload.result;
    }
    return {
      async get(id) { return JSON.parse(await run('GET', key('result', id))); },
      claim(id, visitor, lease, ttl, limit = 2) {
        return run('EVAL', claimScript, 3, key('result', id), key('lock', id), key('quota', visitor), lease, lockSeconds, ttl, limit);
      },
      finish(id, lease, result) {
        return run('EVAL', finishScript, 2, key('result', id), key('lock', id), lease,
          result ? JSON.stringify(result) : '', result?.replayFallback ? fallbackCacheSeconds : cacheSeconds);
      }
    };
  }
  if (env.NODE_ENV === 'production' || env.VERCEL) throw new Error('Configure a shared Redis store for deployment');

  // Development fallback. Use one Node process per backing file.
  const file = env.VOD_CACHE_FILE || path.join(os.tmpdir(), 'clipspike-vod-cache.json');
  function read() {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
    return Object.fromEntries(Object.entries(data).filter(([, entry]) => entry.expires > Date.now()));
  }
  function write(data) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }
  const entry = (value, ttl) => ({ value, expires: Date.now() + ttl * 1000 });
  return {
    get(id) { return read()[key('result', id)]?.value ?? null; },
    claim(id, visitor, lease, ttl, limit = 2) {
      const data = read();
      const lock = key('lock', id);
      const quota = key('quota', visitor);
      if (data[key('result', id)]) return 'cached';
      if (data[lock]) return 'running';
      const used = data[quota]?.value ?? 0;
      if (used >= limit) return 'limited';
      data[lock] = entry(lease, lockSeconds);
      data[quota] = entry(used + 1, ttl);
      write(data);
      return 'claimed';
    },
    finish(id, lease, result) {
      const data = read();
      const lock = key('lock', id);
      if (data[lock]?.value !== lease) return;
      delete data[lock];
      if (result) data[key('result', id)] = entry(result, result.replayFallback ? fallbackCacheSeconds : cacheSeconds);
      write(data);
    }
  };
}

module.exports = { createStore };
