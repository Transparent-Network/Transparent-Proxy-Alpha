import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import express from 'express'
import compression from 'compression'
import { createBareServer } from '@tomphttp/bare-server-node'
import { uvPath } from '@titaniumnetwork-dev/ultraviolet'
import { scramjetPath } from '@mercuryworkshop/scramjet/path'
import { server as wisp } from '@mercuryworkshop/wisp-js/server'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const PORT = Number(process.env.PORT) || 8080
const HOST = process.env.HOST || '0.0.0.0'

const app  = express()
const bare = createBareServer('/bare/')

app.disable('x-powered-by')
app.use(compression())

// ── プロキシエンジン静的アセット ──────────────────────────────
app.use('/uv/',       express.static(uvPath,       { maxAge: '4h' }))
app.use('/scramjet/', express.static(scramjetPath, { maxAge: '4h' }))
app.use('/baremux/',  express.static(join(ROOT, 'node_modules/@mercuryworkshop/bare-mux/dist'),         { maxAge: '4h' }))
app.use('/epoxy/',    express.static(join(ROOT, 'node_modules/@mercuryworkshop/epoxy-transport/dist'),  { maxAge: '4h' }))
app.use('/baresm/',   express.static(join(ROOT, 'node_modules/@mercuryworkshop/bare-as-module3/dist'),  { maxAge: '4h' }))

// ── アプリ本体 ──────────────────────────────────────────────
app.use('/', express.static(join(ROOT, 'public'), { extensions: ['html'] }))
app.use((_, res) => res.status(404).sendFile(join(ROOT, 'public', '404.html')))

// ── HTTP サーバー (Bare + Wisp) ─────────────────────────────
const server = createServer()

server.on('request', (req, res) => {
  if (bare.shouldRoute(req)) { bare.routeRequest(req, res); return }
  app(req, res)
})

server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/wisp/')) {
    wisp.routeRequest(req, socket, head)
  } else if (bare.shouldRoute(req)) {
    bare.routeUpgrade(req, socket, head)
  } else {
    socket.end()
  }
})

server.listen(PORT, HOST, () => {
  console.log(`\n🌐 Transparent Browser v2`)
  console.log(`   http://localhost:${PORT}`)
  console.log(`   エンジン: UV + ScramJet`)
  console.log(`   トランスポート: Bare HTTP + WISP\n`)
})
