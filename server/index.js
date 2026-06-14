import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import express from 'express';
import compression from 'compression';
import { server as wisp, logging as wispLogging } from '@mercuryworkshop/wisp-js/server';

// Verbose wisp logging for diagnostics
try {
  wispLogging.set_level?.(wispLogging.DEBUG ?? 0);
} catch {
  /* noop */
}

import { uvPath } from '@titaniumnetwork-dev/ultraviolet';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');
app.use(compression());

// --- Static asset paths for the proxy engine ---------------------------------
// Ultraviolet engine bundles
app.use('/uv/', express.static(uvPath, { maxAge: '1h' }));
// bare-mux transport multiplexer
app.use(
  '/baremux/',
  express.static(
    join(ROOT, 'node_modules', '@mercuryworkshop', 'bare-mux', 'dist'),
    { maxAge: '1h' }
  )
);
// epoxy (wisp) client transport
app.use(
  '/epoxy/',
  express.static(
    join(ROOT, 'node_modules', '@mercuryworkshop', 'epoxy-transport', 'dist'),
    { maxAge: '1h' }
  )
);

// --- Our application frontend ------------------------------------------------
app.use('/', express.static(join(ROOT, 'public'), { extensions: ['html'] }));

// Fallback -> custom 404
app.use((req, res) => {
  res.status(404).sendFile(join(ROOT, 'public', '404.html'), (err) => {
    if (err) res.status(404).send('Not found');
  });
});

// --- HTTP server with Wisp websocket transport ------------------------------
const server = createServer();

server.on('request', (req, res) => app(req, res));

server.on('upgrade', (req, socket, head) => {
  if (req.url && req.url.startsWith('/wisp/')) {
    console.log('[wisp] upgrade', req.url);
    try {
      wisp.routeRequest(req, socket, head);
    } catch (err) {
      console.error('[wisp] error', err);
      socket.end();
    }
  } else {
    socket.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Transparent Browser running at http://${HOST}:${PORT}\n`);
});
