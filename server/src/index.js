/* DrawStrike — сервер: Cloudflare Worker и один Durable Object. Секретов не нужно. */
import {Hub} from './hub.js';
export {Hub};

export default {
  fetch(req, env) { return env.HUB.get(env.HUB.idFromName('main')).fetch(req); }
};
