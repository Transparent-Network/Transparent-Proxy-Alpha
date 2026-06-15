/**
 * Transparent Browser v2 — メインアプリ
 * UV + ScramJet デュアルエンジン、タブ付きブラウザ UI
 */
import { initBrowser } from '/js/register-sw.js';

// ══════════════════════════════════════════════════════════════
// 定数 / ユーティリティ
// ══════════════════════════════════════════════════════════════

const SEARCH_ENGINES = {
  google:  'https://www.google.com/search?q=',
  yahoo:   'https://search.yahoo.co.jp/search?p=',
  ddg:     'https://duckduckgo.com/?q=',
  bing:    'https://www.bing.com/search?q=',
};

function resolveInput(raw, engine = 'google') {
  const s = raw.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z]{2,})(\/.*)?$/.test(s)) return `https://${s}`;
  return (SEARCH_ENGINES[engine] ?? SEARCH_ENGINES.google) + encodeURIComponent(s);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

// localStorage ラッパー
const store = {
  get: (k, def = null) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ══════════════════════════════════════════════════════════════
// グローバル状態
// ══════════════════════════════════════════════════════════════

let scramjetController = null;
let activeEngine       = store.get('engine', 'scramjet'); // 'scramjet' | 'uv'
let searchEngine       = store.get('searchEngine', 'google');

const tabs    = new Map();   // id → Tab
let activeId  = null;
let tabSeq    = 0;

// ══════════════════════════════════════════════════════════════
// DOM refs
// ══════════════════════════════════════════════════════════════

const $tabList    = document.getElementById('tab-list');
const $newTab     = document.getElementById('btn-new-tab');
const $btnBack    = document.getElementById('btn-back');
const $btnFwd     = document.getElementById('btn-fwd');
const $btnReload  = document.getElementById('btn-reload');
const $btnHome    = document.getElementById('btn-home');
const $omni       = document.getElementById('omnibox');
const $lock       = document.getElementById('lock');
const $content    = document.getElementById('content');
const $home       = document.getElementById('home');
const $homeInput  = document.getElementById('home-input');
const $statusBar  = document.getElementById('status-bar');
const $engineBadge= document.getElementById('engine-badge');

// ══════════════════════════════════════════════════════════════
// Tab クラス
// ══════════════════════════════════════════════════════════════

class Tab {
  constructor(id) {
    this.id      = id;
    this.url     = '';       // 現在表示中の実URL
    this.title   = 'New Tab';
    this.favicon = '';
    this.loading = false;
    this.history = [];
    this.histIdx = -1;
    this.iframe  = this._createIframe();
    this.sjFrame = null;     // ScramjetFrame (ScramJet エンジン時)
    $content.appendChild(this.iframe);
  }

  _createIframe() {
    const f = document.createElement('iframe');
    f.className = 'tab-frame';
    f.setAttribute('sandbox', [
      'allow-forms','allow-modals','allow-orientation-lock',
      'allow-pointer-lock','allow-popups','allow-presentation',
      'allow-same-origin','allow-scripts','allow-downloads',
    ].join(' '));
    f.setAttribute('allow', 'autoplay; fullscreen; clipboard-write');
    f.setAttribute('aria-hidden', 'true');
    f.addEventListener('load', () => this._onLoad());
    return f;
  }

  _onLoad() {
    this.loading = false;
    // UV: タイトル取得を試みる
    try {
      const title = this.iframe.contentDocument?.title;
      if (title) this.title = title;
    } catch { /* cross-origin */ }
    renderTabBar();
    if (this.id === activeId) updateNavUI();
  }

  navigate(url) {
    if (!url) return;
    this.url     = url;
    this.loading = true;
    this.title   = '読み込み中...';
    this.history = this.history.slice(0, this.histIdx + 1);
    this.history.push(url);
    this.histIdx = this.history.length - 1;
    this._load(url);
    if (this.id === activeId) {
      $omni.value = url;
      $home.classList.remove('visible');
      updateLock(url);
      updateNavUI();
    }
    renderTabBar();
  }

  _load(url) {
    if (activeEngine === 'scramjet') {
      if (!scramjetController) {
        setStatus('ScramJet エンジンを初期化中です。しばらくお待ちください...', 5000);
        this.pendingUrl = url;
        return;
      }
      if (!this.sjFrame) {
        this.sjFrame = scramjetController.createFrame(this.iframe);
      }
      this.sjFrame.go(url);
    } else {
      // UV
      const encoded = __uv$config.encodeUrl(url);
      this.iframe.src = `/service/${encoded}`;
    }
  }

  back() {
    if (this.histIdx <= 0) return;
    this.histIdx--;
    const url = this.history[this.histIdx];
    this.url  = url;
    if (this.sjFrame && activeEngine === 'scramjet') {
      try { this.sjFrame.back(); } catch { this._load(url); }
    } else {
      try { this.iframe.contentWindow?.history.back(); } catch { this._load(url); }
    }
    if (this.id === activeId) { $omni.value = url; updateNavUI(); }
  }

  forward() {
    if (this.histIdx >= this.history.length - 1) return;
    this.histIdx++;
    const url = this.history[this.histIdx];
    this.url  = url;
    if (this.sjFrame && activeEngine === 'scramjet') {
      try { this.sjFrame.forward(); } catch { this._load(url); }
    } else {
      try { this.iframe.contentWindow?.history.forward(); } catch { this._load(url); }
    }
    if (this.id === activeId) { $omni.value = url; updateNavUI(); }
  }

  reload() {
    if (!this.url) return;
    this.loading = true;
    if (this.sjFrame && activeEngine === 'scramjet') {
      try { this.sjFrame.reload(); } catch { this._load(this.url); }
    } else {
      try { this.iframe.contentWindow?.location.reload(); } catch { this._load(this.url); }
    }
  }

  destroy() {
    this.iframe.remove();
    tabs.delete(this.id);
  }

  activate() {
    this.iframe.classList.add('active');
    this.iframe.removeAttribute('aria-hidden');
  }

  deactivate() {
    this.iframe.classList.remove('active');
    this.iframe.setAttribute('aria-hidden', 'true');
  }

  get canBack()    { return this.histIdx > 0; }
  get canForward() { return this.histIdx < this.history.length - 1; }
}

// ══════════════════════════════════════════════════════════════
// タブ管理
// ══════════════════════════════════════════════════════════════

function newTab(url = '') {
  const id  = ++tabSeq;
  const tab = new Tab(id);
  tabs.set(id, tab);
  activateTab(id);
  if (url) tab.navigate(url);
  renderTabBar();
  return tab;
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  tab.destroy();
  if (tabs.size === 0) { newTab(); return; }
  if (activeId === id) {
    const ids = [...tabs.keys()];
    activateTab(ids[ids.length - 1]);
  }
  renderTabBar();
}

function activateTab(id) {
  const prev = tabs.get(activeId);
  if (prev) prev.deactivate();
  activeId = id;
  const tab = tabs.get(id);
  if (!tab) return;
  tab.activate();
  $omni.value = tab.url;
  document.title = tab.title || 'New Tab';
  updateLock(tab.url);
  updateNavUI();
  if (!tab.url) $home.classList.add('visible');
  else          $home.classList.remove('visible');
  renderTabBar();
}

// ══════════════════════════════════════════════════════════════
// タブバーレンダリング
// ══════════════════════════════════════════════════════════════

function renderTabBar() {
  $tabList.innerHTML = '';
  tabs.forEach((tab, id) => {
    const el = document.createElement('div');
    el.className = `tab${id === activeId ? ' active' : ''}${tab.loading ? ' loading' : ''}`;
    el.dataset.id = id;

    const icon = tab.favicon
      ? `<img class="tab-favicon" src="${esc(tab.favicon)}" alt="" onerror="this.style.display='none'">`
      : `<span class="tab-icon">${esc(tab.title[0] || 'T')}</span>`;

    el.innerHTML = `
      ${icon}
      <span class="tab-title">${esc(tab.title)}</span>
      ${tab.loading ? '<span class="tab-spinner"></span>' : ''}
      <button class="tab-close" data-id="${id}" title="閉じる">
        <svg viewBox="0 0 10 10"><line x1="1" y1="1" x2="9" y2="9"/><line x1="9" y1="1" x2="1" y2="9"/></svg>
      </button>`;

    el.addEventListener('click', e => {
      if (e.target.closest('.tab-close')) return;
      activateTab(id);
    });
    $tabList.appendChild(el);
  });
}

// ══════════════════════════════════════════════════════════════
// アドレスバー / UI 更新
// ══════════════════════════════════════════════════════════════

function updateNavUI() {
  const tab = tabs.get(activeId);
  if (!tab) return;
  $btnBack.disabled   = !tab.canBack;
  $btnFwd.disabled    = !tab.canForward;
  document.title      = tab.title || 'New Tab';
}

function updateLock(url) {
  const secure = url.startsWith('https://');
  $lock.className = secure ? 'secure' : url ? 'insecure' : '';
  $lock.title     = secure ? 'セキュア接続' : url ? '非セキュア接続' : '';
}

function setStatus(msg, ms = 2500) {
  $statusBar.textContent = msg;
  if (ms > 0) setTimeout(() => { if ($statusBar.textContent === msg) $statusBar.textContent = ''; }, ms);
}

// ══════════════════════════════════════════════════════════════
// ナビゲーション
// ══════════════════════════════════════════════════════════════

function navigate(raw) {
  const url = resolveInput(raw, searchEngine);
  if (!url) return;
  const tab = tabs.get(activeId);
  if (tab) tab.navigate(url);
}

// ══════════════════════════════════════════════════════════════
// エンジン切り替え
// ══════════════════════════════════════════════════════════════

function switchEngine(engine) {
  activeEngine = engine;
  store.set('engine', engine);
  $engineBadge.textContent = engine === 'scramjet' ? 'ScramJet' : 'UV';
  $engineBadge.className   = `engine-badge ${engine}`;
  setStatus(`エンジン切り替え: ${engine.toUpperCase()}`);
  // 全タブのsjFrameをリセット (エンジン変更時は再ロードが必要)
  tabs.forEach(tab => { tab.sjFrame = null; });
}

// ══════════════════════════════════════════════════════════════
// ブックマーク
// ══════════════════════════════════════════════════════════════

function getBookmarks() { return store.get('bookmarks', []); }
function saveBookmarks(bms) { store.set('bookmarks', bms); }

function addBookmark() {
  const tab = tabs.get(activeId);
  if (!tab?.url) return;
  const bms = getBookmarks();
  if (bms.find(b => b.url === tab.url)) { setStatus('すでにブックマーク済みです'); return; }
  bms.push({ id: Date.now(), title: tab.title || tab.url, url: tab.url });
  saveBookmarks(bms);
  setStatus('ブックマーク追加 ★');
  renderBookmarkPanel();
}

function renderBookmarkPanel() {
  const list = document.getElementById('bookmark-list');
  const bms  = getBookmarks();
  if (!bms.length) {
    list.innerHTML = '<div class="empty">ブックマークはありません</div>';
    return;
  }
  list.innerHTML = bms.map(b => `
    <div class="bm-item" data-url="${esc(b.url)}">
      <div class="bm-icon">${esc((b.title[0] || 'B').toUpperCase())}</div>
      <div class="bm-info">
        <div class="bm-title">${esc(b.title)}</div>
        <div class="bm-url">${esc(b.url)}</div>
      </div>
      <button class="bm-remove" data-id="${b.id}">✕</button>
    </div>`).join('');

  list.querySelectorAll('.bm-item').forEach(el => {
    el.addEventListener('click', e => {
      if (e.target.closest('.bm-remove')) return;
      navigate(el.dataset.url);
      closePanel('bookmark-panel');
    });
  });
  list.querySelectorAll('.bm-remove').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const bms2 = getBookmarks().filter(b => String(b.id) !== btn.dataset.id);
      saveBookmarks(bms2);
      renderBookmarkPanel();
    });
  });
}

// ══════════════════════════════════════════════════════════════
// パネル
// ══════════════════════════════════════════════════════════════

function openPanel(id) {
  closeAllPanels();
  document.getElementById(id).classList.add('open');
  document.getElementById('overlay').classList.add('open');
  if (id === 'bookmark-panel') renderBookmarkPanel();
  if (id === 'settings-panel') syncSettings();
}

function closePanel(id) {
  document.getElementById(id).classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
}

function closeAllPanels() {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('open'));
  document.getElementById('overlay').classList.remove('open');
}

function syncSettings() {
  document.getElementById('sel-engine').value = activeEngine;
  document.getElementById('sel-search').value = searchEngine;
}

// ══════════════════════════════════════════════════════════════
// ホーム画面 クイックアクセス
// ══════════════════════════════════════════════════════════════

const QUICK_LINKS = [
  { label: 'Google',    url: 'https://www.google.com',           icon: 'G', color: '#4285f4' },
  { label: 'YouTube',   url: 'https://www.youtube.com',          icon: 'Y', color: '#ff0000' },
  { label: 'Wikipedia', url: 'https://ja.wikipedia.org',         icon: 'W', color: '#636466' },
  { label: 'GitHub',    url: 'https://github.com',               icon: '<>', color: '#333'   },
  { label: 'Reddit',    url: 'https://www.reddit.com',           icon: 'R', color: '#ff4500' },
  { label: 'Twitter/X', url: 'https://twitter.com',              icon: 'X', color: '#000'   },
  { label: 'Twitch',    url: 'https://www.twitch.tv',            icon: 'T', color: '#9146ff' },
  { label: 'Yahoo! JP', url: 'https://www.yahoo.co.jp',          icon: 'Y!', color: '#720e9e'},
];

function renderQuickLinks() {
  const grid = document.getElementById('quick-grid');
  grid.innerHTML = QUICK_LINKS.map(l => `
    <button class="quick-item" data-url="${esc(l.url)}" title="${esc(l.label)}">
      <span class="quick-icon" style="--c:${l.color}">${esc(l.icon)}</span>
      <span class="quick-label">${esc(l.label)}</span>
    </button>`).join('');
  grid.querySelectorAll('.quick-item').forEach(el => {
    el.addEventListener('click', () => navigate(el.dataset.url));
  });
}

// ══════════════════════════════════════════════════════════════
// イベントバインド
// ══════════════════════════════════════════════════════════════

function bindEvents() {
  // タブ操作
  $newTab.addEventListener('click', () => newTab());
  $tabList.addEventListener('click', e => {
    const btn = e.target.closest('.tab-close');
    if (btn) { e.stopPropagation(); closeTab(Number(btn.dataset.id)); }
  });

  // ナビゲーション
  $btnBack.addEventListener('click',   () => tabs.get(activeId)?.back());
  $btnFwd.addEventListener('click',    () => tabs.get(activeId)?.forward());
  $btnReload.addEventListener('click', () => tabs.get(activeId)?.reload());
  $btnHome.addEventListener('click',   () => {
    const tab = tabs.get(activeId);
    if (tab) { tab.url = ''; $home.classList.add('visible'); $omni.value = ''; }
  });

  // アドレスバー
  $omni.addEventListener('focus', () => $omni.select());
  $omni.addEventListener('keydown', e => { if (e.key === 'Enter') { navigate($omni.value); $omni.blur(); } });
  document.getElementById('btn-go').addEventListener('click', () => navigate($omni.value));

  // ホーム検索
  $homeInput.addEventListener('keydown', e => { if (e.key === 'Enter') navigate($homeInput.value); });
  document.getElementById('btn-home-go').addEventListener('click', () => navigate($homeInput.value));

  // ツールバーボタン
  document.getElementById('btn-bookmark-add').addEventListener('click', addBookmark);
  document.getElementById('btn-bookmarks').addEventListener('click',    () => openPanel('bookmark-panel'));
  document.getElementById('btn-settings').addEventListener('click',     () => openPanel('settings-panel'));

  // パネル閉じ
  document.getElementById('overlay').addEventListener('click', closeAllPanels);
  document.querySelectorAll('.panel-close').forEach(btn =>
    btn.addEventListener('click', () => closeAllPanels()));

  // 設定
  document.getElementById('sel-engine').addEventListener('change', e => {
    switchEngine(e.target.value);
  });
  document.getElementById('sel-search').addEventListener('change', e => {
    searchEngine = e.target.value;
    store.set('searchEngine', searchEngine);
  });

  // キーボードショートカット
  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 't')     { e.preventDefault(); newTab(); }
    if (mod && e.key === 'w')     { e.preventDefault(); closeTab(activeId); }
    if (mod && e.key === 'l')     { e.preventDefault(); $omni.focus(); $omni.select(); }
    if (mod && e.key === 'r')     { e.preventDefault(); tabs.get(activeId)?.reload(); }
    if (e.altKey && e.key === 'ArrowLeft')  { tabs.get(activeId)?.back(); }
    if (e.altKey && e.key === 'ArrowRight') { tabs.get(activeId)?.forward(); }

    // Ctrl+1〜9 でタブ切り替え
    if (mod && e.key >= '1' && e.key <= '9') {
      const idx = Number(e.key) - 1;
      const ids = [...tabs.keys()];
      if (ids[idx] !== undefined) { e.preventDefault(); activateTab(ids[idx]); }
    }
  });

  // UV設定を window にロード (UV SW 用)
  loadUVConfig();
}

function loadUVConfig() {
  if (typeof __uv$config === 'undefined') {
    const s = document.createElement('script');
    s.src = '/uv/uv.config.js';
    document.head.appendChild(s);
  }
}

// ══════════════════════════════════════════════════════════════
// 起動
// ══════════════════════════════════════════════════════════════

async function main() {
  bindEvents();
  renderQuickLinks();
  switchEngine(activeEngine); // バッジ初期化

  setStatus('初期化中...', 0);

  try {
    const { transport, controller } = await initBrowser();
    scramjetController = controller;
    setStatus(`起動完了 — トランスポート: ${transport || '不明'}`, 3000);
    // 保留中のナビゲーションを再開
    tabs.forEach(tab => {
      if (tab.pendingUrl) {
        const url = tab.pendingUrl;
        tab.pendingUrl = null;
        tab.navigate(url);
      }
    });
  } catch (err) {
    console.error('[Boot] 初期化エラー:', err);
    setStatus('⚠ 初期化失敗 — 一部機能が制限されます', 6000);
  }

  // 最初のタブを作成
  newTab();
}

main().catch(console.error);
