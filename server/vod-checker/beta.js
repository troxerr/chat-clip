const {createHmac, timingSafeEqual} = require('node:crypto');
const moments = require('../../site/beta/moments.json');
const duration = 30 * 86400;
const campaign = 'four-reviews-1';
function sign(value, env = process.env) {
  const secret = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (!secret) throw Error('Missing storage configuration');
  return createHmac('sha256', secret).update(campaign + ':' + value).digest('hex');
}
function valid(pass, env = process.env, now = Date.now()) {
  if (typeof pass !== 'string' || !/^\d{10}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(pass)) return false;
  const [expires, id, mac] = pass.split('.');
  return expires * 1000 > now && timingSafeEqual(Buffer.from(mac), Buffer.from(sign(expires+'.'+id, env)));
}
const accepted = [...moments,...require("./previous-beta.json")];
module.exports = {accepted, moments, duration, campaign, sign, valid};
