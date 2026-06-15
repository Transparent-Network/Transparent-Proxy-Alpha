/**
 * Transparent Browser v2 — SW 登録 + トランスポート設定
 *
 * 起動順:
 *  1. UV SW を /service/ スコープで登録
 *  2. ScramJet SW を /sj/ スコープで登録
 *  3. bare-mux で epoxy (WISP) トランスポートを設定
 *     → 失敗時は bare-as-module3 (HTTP) にフォールバック
 *  4. ScramjetController を初期化して export
 */

// ── 定数 ──────────────────────────────────────────────────────
const WISP_URL = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/wisp/`;
const BARE_URL = '/bare/';

// ── SW 登録ヘルパー ────────────────────────────────────────────
async function waitForSW(reg) {
  const sw = reg.installing ?? reg.waiting ?? reg.active;
  if (!sw || sw.state === 'activated') return;
  await new Promise(resolve => {
    sw.addEventListener('statechange', function handler() {
      if (sw.state === 'activated') { sw.removeEventListener('statechange', handler); resolve(); }
    });
  });
}

// ── bare-mux トランスポート設定 ────────────────────────────────
async function setupTransport() {
  const { BareMuxConnection } = await import('/baremux/index.mjs');
  const conn = new BareMuxConnection('/baremux/worker.js');

  // epoxy (WISP/WebSocket) を先に試みる
  try {
    await conn.setTransport('/js/epoxy-wrapper.mjs', [{ wisp: WISP_URL }]);
    console.log('[Transport] epoxy (WISP) OK');
    return 'wisp';
  } catch (e) {
    console.warn('[Transport] epoxy 失敗、bare HTTP にフォールバック:', e.message);
  }

  // bare HTTP フォールバック
  try {
    await conn.setTransport('/baresm/index.mjs', [BARE_URL]);
    console.log('[Transport] bare HTTP OK');
    return 'http';
  } catch (e) {
    console.error('[Transport] bare HTTP も失敗:', e.message);
    return null;
  }
}

// ── ScramJet コントローラー初期化 ─────────────────────────────
async function initScramjet() {
  // bundle をロード (globalThis.$scramjetLoadController を設定)
  await loadScript('/scramjet/scramjet.bundle.js');

  const { ScramjetController } = globalThis.$scramjetLoadController();

  const controller = new ScramjetController({
    prefix: '/sj/',
    files: {
      wasm:  '/scramjet/scramjet.wasm.wasm',
      all:   '/scramjet/scramjet.all.js',
      sync:  '/scramjet/scramjet.sync.js',
    },
    codec: {
      encode: url => encodeURIComponent(url),
      decode: url => decodeURIComponent(url),
    },
    flags: {
      rewriteUrl: true,
      scramitize: true,
      serviceworkers: false,
    },
  });

  await controller.init();
  console.log('[ScramJet] controller 初期化完了');
  return controller;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload  = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

// ── メインエントリ ─────────────────────────────────────────────
export async function initBrowser() {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service Worker 非対応ブラウザです');
  }

  const [uvReg, sjReg] = await Promise.all([
    navigator.serviceWorker.register('/sw.js',           { scope: '/service/' }),
    navigator.serviceWorker.register('/scramjet-sw.js',  { scope: '/sj/'      }),
  ]);

  await Promise.all([waitForSW(uvReg), waitForSW(sjReg)]);
  console.log('[SW] UV + ScramJet 両方アクティブ');

  const [transport, controller] = await Promise.all([
    setupTransport(),
    initScramjet(),
  ]);

  return { transport, controller };
}
