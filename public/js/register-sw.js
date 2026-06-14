/* Registers the service worker and configures the bare-mux transport (epoxy/wisp).
 * Exposes connectSW() which resolves once everything is ready,
 * and encodeUrl(url) to build a proxied URL.
 */
import { BareMuxConnection } from '/baremux/index.mjs';

const SW_PATH = '/sw.js';
const swAllowedHostnames = ['localhost', '127.0.0.1'];

let connection;
let ready;

async function registerSW() {
  if (!navigator.serviceWorker) {
    if (
      location.protocol !== 'https:' &&
      !swAllowedHostnames.includes(location.hostname)
    ) {
      throw new Error('Service workers require HTTPS (or localhost).');
    }
    throw new Error('Service workers are not supported in this browser.');
  }

  // Point bare-mux at the epoxy transport, which speaks Wisp to our server.
  connection = new BareMuxConnection('/baremux/worker.js');
  const wispProtocol = location.protocol === 'https:' ? 'wss' : 'ws';
  await connection.setTransport('/epoxy/index.mjs', [
    { wisp: `${wispProtocol}://${location.host}/wisp/` },
  ]);

  await navigator.serviceWorker.register(SW_PATH, { scope: '/' });
  await navigator.serviceWorker.ready;
}

export function connectSW() {
  if (!ready) ready = registerSW();
  return ready;
}

export function encodeUrl(url) {
  // __uv$config is defined via the config script loaded in index.html
  return __uv$config.prefix + __uv$config.encodeUrl(url);
}
