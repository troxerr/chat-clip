const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cacheSeconds = 90 * 86400;
const fallbackCacheSeconds = 300;
const lockSeconds = 75;
// Failed scans give their slot back only this many times a day, so a replay that
// always fails cannot be retried forever.
const maxRefunds = 3;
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
if KEYS[3] then
  local ttl = redis.call('TTL', KEYS[3])
  if ttl > 0 and tonumber(redis.call('GET', KEYS[3])) > 0 then
    local failed = redis.call('INCR', KEYS[4])
    redis.call('EXPIRE', KEYS[4], ttl)
    if failed <= tonumber(ARGV[4]) then redis.call('DECR', KEYS[3]) end
  end
end
return 1
`;

function createStore(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const legacyKey = (type, id) => `clipspike:vod:${type === 'result' && id.includes(':') ? 'v3' : 'v1'}:${type}:${id}`;
  const key = (type, id) => type === 'result' ? `clipspike:vod:v4:result:${id}` : legacyKey(type, id);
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
      async get(id, legacy = false) {
        const value = await run('GET', key('result', id));
        return JSON.parse(value ?? (legacy ? await run('GET', legacyKey('result', id)) : null));
      },
      claim(id, visitor, lease, ttl, limit = 2) {
        return run('EVAL', claimScript, 3, key('result', id), key('lock', id), key('quota', visitor), lease, lockSeconds, ttl, limit);
      },
      finish(id, lease, result, refund) {
        const quota = refund ? [key('quota', refund), key('refunds', refund)] : [];
        return run('EVAL', finishScript, 2 + quota.length, key('result', id), key('lock', id), ...quota, lease,
          result ? JSON.stringify(result) : '', (result?.replayFallback || result?.incomplete) ? fallbackCacheSeconds : cacheSeconds, maxRefunds);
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
    get(id, legacy = false) {
      const data = read();
      return data[key('result', id)]?.value ?? (legacy ? data[legacyKey('result', id)]?.value : null) ?? null;
    },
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
    finish(id, lease, result, refund) {
      const data = read();
      const lock = key('lock', id);
      if (data[lock]?.value !== lease) return;
      delete data[lock];
      if (result) data[key('result', id)] = entry(result, (result.replayFallback || result.incomplete) ? fallbackCacheSeconds : cacheSeconds);
      const quota = refund && data[key('quota', refund)];
      if (quota?.value > 0) {
        const failed = (data[key('refunds', refund)]?.value ?? 0) + 1;
        data[key('refunds', refund)] = { value: failed, expires: quota.expires };
        if (failed <= maxRefunds) quota.value -= 1;
      }
      write(data);
    }
  };
}

module.exports = { createStore };
