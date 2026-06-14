import { connectSW, encodeUrl } from '/js/register-sw.js';

/* ============================================================
 * Transparent Browser - front-end controller
 * ============================================================ */

const SEARCH_ENGINE = 'https://www.google.com/search?q=%s';

const SHORTCUTS = [
  { name: 'Google', url: 'https://www.google.com', color: '#4285F4' },
  { name: 'YouTube', url: 'https://www.youtube.com', color: '#FF0000' },
  { name: 'Wikipedia', url: 'https://www.wikipedia.org', color: '#000' },
  { name: 'Reddit', url: 'https://www.reddit.com', color: '#FF4500' },
  { name: 'GitHub', url: 'https://github.com', color: '#24292e' },
  { name: 'X', url: 'https://x.com', color: '#000' },
];

/* ---------- DOM refs ---------- */
const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs');
const viewportEl = $('viewport');
const addressEl = $('address');
const omniboxForm = $('omnibox');
const omniIcon = $('omnibox-icon');
const clearAddrBtn = $('clear-addr');
const backBtn = $('back');
const fwdBtn = $('forward');
const reloadBtn = $('reload');
const homeBtn = $('home');
const bookmarkBtn = $('bookmark');
const fullscreenBtn = $('fullscreen');
const newTabBtn = $('newTab');
const progressBar = $('progress-bar');
const progressWrap = $('progress');
const newtabTpl = $('newtab-template');

/* ---------- State ---------- */
let swReady = false;
let swError = null;
const tabs = new Map(); // id -> tab
let activeId = null;
let tabSeq = 0;

const bookmarks = loadBookmarks();

/* ============================================================
 * Service-worker bootstrap
 * ============================================================ */
connectSW()
  .then(() => {
    swReady = true;
    setAllStatus('準備完了 — URLを入力してください');
    // If the active tab had a pending navigation, run it.
    const t = activeTab();
    if (t && t.pending) {
      const url = t.pending;
      t.pending = null;
      navigate(url);
    }
  })
  .catch((err) => {
    swError = err;
    console.error(err);
    setAllStatus('エンジンの初期化に失敗しました: ' + err.message);
  });

/* ============================================================
 * Tab model
 * ============================================================ */
function createTab(initialUrl = null) {
  const id = 'tab-' + ++tabSeq;

  // Tab button
  const tabBtn = document.createElement('div');
  tabBtn.className = 'tab';
  tabBtn.dataset.id = id;
  tabBtn.setAttribute('role', 'tab');
  tabBtn.innerHTML = `
    <span class="tab-favicon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg></span>
    <span class="tab-title">新しいタブ</span>
    <button class="tab-close" title="閉じる" aria-label="タブを閉じる">
      <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>
    </button>`;
  tabsEl.appendChild(tabBtn);

  // Frame container
  const frameWrap = document.createElement('div');
  frameWrap.className = 'frame-wrap';
  frameWrap.dataset.id = id;

  const iframe = document.createElement('iframe');
  iframe.className = 'frame';
  iframe.setAttribute('allow', 'fullscreen; clipboard-read; clipboard-write');
  frameWrap.appendChild(iframe);

  // New-tab/home content
  const newtab = newtabTpl.content.firstElementChild.cloneNode(true);
  frameWrap.appendChild(newtab);
  wireNewtab(newtab, id);

  viewportEl.appendChild(frameWrap);

  const tab = {
    id,
    tabBtn,
    frameWrap,
    iframe,
    newtab,
    title: '新しいタブ',
    url: null,
    history: [],
    histIndex: -1,
    loading: false,
    pending: null,
    showingHome: true,
  };
  tabs.set(id, tab);

  tabBtn.addEventListener('click', (e) => {
    if (e.target.closest('.tab-close')) return;
    activateTab(id);
  });
  tabBtn.querySelector('.tab-close').addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(id);
  });

  iframe.addEventListener('load', () => onFrameLoad(tab));

  activateTab(id);

  if (initialUrl) {
    if (swReady) navigate(initialUrl);
    else tab.pending = initialUrl;
  }
  return tab;
}

function wireNewtab(newtab, id) {
  const form = newtab.querySelector('.newtab-search');
  const input = newtab.querySelector('.newtab-input');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (v) {
      activateTab(id);
      navigate(v);
    }
  });
  const sc = newtab.querySelector('[data-shortcuts]');
  SHORTCUTS.forEach((s) => {
    const a = document.createElement('button');
    a.className = 'shortcut';
    a.innerHTML = `
      <span class="shortcut-icon" style="--c:${s.color}">${s.name[0]}</span>
      <span class="shortcut-name">${s.name}</span>`;
    a.addEventListener('click', () => {
      activateTab(id);
      navigate(s.url);
    });
    sc.appendChild(a);
  });
}

function activateTab(id) {
  if (activeId === id) return;
  if (activeId && tabs.has(activeId)) {
    const prev = tabs.get(activeId);
    prev.tabBtn.classList.remove('active');
    prev.frameWrap.classList.remove('active');
  }
  activeId = id;
  const t = tabs.get(id);
  t.tabBtn.classList.add('active');
  t.frameWrap.classList.add('active');
  syncToolbar();
}

function closeTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  t.tabBtn.remove();
  t.frameWrap.remove();
  tabs.delete(id);

  if (activeId === id) {
    activeId = null;
    const remaining = [...tabs.keys()];
    if (remaining.length) activateTab(remaining[remaining.length - 1]);
    else createTab();
  }
}

function activeTab() {
  return activeId ? tabs.get(activeId) : null;
}

/* ============================================================
 * Navigation
 * ============================================================ */
function normalizeInput(raw) {
  let v = raw.trim();
  if (!v) return null;

  // Looks like a URL?
  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(v);
  if (hasScheme) return v;

  // domain-like (contains a dot, no spaces) -> treat as URL
  const looksDomain = /^[^\s]+\.[^\s]{2,}([/?#].*)?$/.test(v) && !v.includes(' ');
  if (looksDomain) return 'https://' + v;

  // otherwise search
  return SEARCH_ENGINE.replace('%s', encodeURIComponent(v));
}

function navigate(raw) {
  const t = activeTab();
  if (!t) return;

  const url = normalizeInput(raw);
  if (!url) return;

  if (!swReady) {
    t.pending = url;
    setStatus(t, swError ? 'エラー: ' + swError.message : 'エンジン初期化を待機中…');
    return;
  }

  // record history (truncate forward entries)
  t.history = t.history.slice(0, t.histIndex + 1);
  t.history.push(url);
  t.histIndex = t.history.length - 1;
  t.url = url;

  loadIntoFrame(t, url);
  addressEl.value = url;
}

function loadIntoFrame(t, url) {
  startLoading(t);
  t.showingHome = false;
  t.frameWrap.classList.add('has-frame');
  t.iframe.src = encodeUrl(url);
}

function reloadCurrent() {
  const t = activeTab();
  if (!t || !t.url) return;
  loadIntoFrame(t, t.url);
}

function goBack() {
  const t = activeTab();
  if (!t || t.histIndex <= 0) return;
  t.histIndex--;
  t.url = t.history[t.histIndex];
  loadIntoFrame(t, t.url);
  addressEl.value = t.url;
  syncToolbar();
}

function goForward() {
  const t = activeTab();
  if (!t || t.histIndex >= t.history.length - 1) return;
  t.histIndex++;
  t.url = t.history[t.histIndex];
  loadIntoFrame(t, t.url);
  addressEl.value = t.url;
  syncToolbar();
}

function goHome() {
  const t = activeTab();
  if (!t) return;
  t.showingHome = true;
  t.url = null;
  t.frameWrap.classList.remove('has-frame');
  t.iframe.removeAttribute('src');
  setTabTitle(t, '新しいタブ');
  addressEl.value = '';
  syncToolbar();
}

/* ============================================================
 * Frame load handling
 * ============================================================ */
function onFrameLoad(t) {
  stopLoading(t);
  if (t.showingHome) return;

  // Try to read the proxied page's real title/url (same-origin via SW)
  try {
    const doc = t.iframe.contentDocument;
    const win = t.iframe.contentWindow;
    if (doc && doc.title) setTabTitle(t, doc.title);

    if (win && win.__uv$location) {
      const real = win.__uv$location.href;
      if (real) {
        t.url = real;
        if (activeId === t.id) addressEl.value = real;
        // keep history's current entry in sync
        if (t.histIndex >= 0) t.history[t.histIndex] = real;
      }
    }
    // watch for in-frame title changes
    if (doc) {
      const titleEl = doc.querySelector('title');
      if (titleEl && t._titleObserver !== titleEl) {
        t._titleObserver = titleEl;
        const obs = new win.MutationObserver(() => {
          if (doc.title) setTabTitle(t, doc.title);
        });
        obs.observe(titleEl, { childList: true });
      }
    }
  } catch {
    /* cross-origin guard; ignore */
  }
  syncToolbar();
}

/* ============================================================
 * Toolbar / UI sync
 * ============================================================ */
function syncToolbar() {
  const t = activeTab();
  if (!t) return;
  backBtn.disabled = t.histIndex <= 0;
  fwdBtn.disabled = t.histIndex >= t.history.length - 1;
  addressEl.value = t.showingHome ? '' : t.url || '';
  clearAddrBtn.hidden = !addressEl.value;
  updateBookmarkState(t);
  setOmniIcon(t.loading ? 'loading' : 'search');
}

function setTabTitle(t, title) {
  t.title = title;
  t.tabBtn.querySelector('.tab-title').textContent = title;
  t.tabBtn.title = title;
  if (activeId === t.id) document.title = title + ' — Transparent Browser';
}

function setOmniIcon(state) {
  omniIcon.classList.toggle('spin', state === 'loading');
}

function startLoading(t) {
  t.loading = true;
  t.tabBtn.classList.add('loading');
  if (activeId === t.id) {
    progressWrap.classList.add('active');
    progressBar.style.width = '15%';
    setTimeout(() => {
      if (t.loading) progressBar.style.width = '70%';
    }, 250);
    setOmniIcon('loading');
  }
}

function stopLoading(t) {
  t.loading = false;
  t.tabBtn.classList.remove('loading');
  if (activeId === t.id) {
    progressBar.style.width = '100%';
    setTimeout(() => {
      progressWrap.classList.remove('active');
      progressBar.style.width = '0%';
    }, 250);
    setOmniIcon('search');
  }
}

function setStatus(t, msg) {
  const el = t.newtab.querySelector('[data-status]');
  if (el) el.textContent = msg;
}
function setAllStatus(msg) {
  tabs.forEach((t) => setStatus(t, msg));
}

/* ============================================================
 * Bookmarks
 * ============================================================ */
function loadBookmarks() {
  try {
    return JSON.parse(localStorage.getItem('tb:bookmarks') || '[]');
  } catch {
    return [];
  }
}
function saveBookmarks() {
  localStorage.setItem('tb:bookmarks', JSON.stringify(bookmarks));
}
function isBookmarked(url) {
  return bookmarks.some((b) => b.url === url);
}
function updateBookmarkState(t) {
  const on = t.url && isBookmarked(t.url);
  bookmarkBtn.classList.toggle('active', !!on);
}
function toggleBookmark() {
  const t = activeTab();
  if (!t || !t.url) return;
  const idx = bookmarks.findIndex((b) => b.url === t.url);
  if (idx >= 0) bookmarks.splice(idx, 1);
  else bookmarks.push({ url: t.url, title: t.title });
  saveBookmarks();
  updateBookmarkState(t);
}

/* ============================================================
 * Events
 * ============================================================ */
omniboxForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const v = addressEl.value.trim();
  if (v) navigate(v);
  addressEl.blur();
});
addressEl.addEventListener('input', () => {
  clearAddrBtn.hidden = !addressEl.value;
});
addressEl.addEventListener('focus', () => addressEl.select());
clearAddrBtn.addEventListener('click', () => {
  addressEl.value = '';
  clearAddrBtn.hidden = true;
  addressEl.focus();
});

backBtn.addEventListener('click', goBack);
fwdBtn.addEventListener('click', goForward);
reloadBtn.addEventListener('click', reloadCurrent);
homeBtn.addEventListener('click', goHome);
bookmarkBtn.addEventListener('click', toggleBookmark);
newTabBtn.addEventListener('click', () => createTab());

fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
});

/* Keyboard shortcuts */
document.addEventListener('keydown', (e) => {
  const meta = e.ctrlKey || e.metaKey;
  if (meta && e.key.toLowerCase() === 't') {
    e.preventDefault();
    createTab();
  } else if (meta && e.key.toLowerCase() === 'w') {
    e.preventDefault();
    if (activeId) closeTab(activeId);
  } else if (meta && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    reloadCurrent();
  } else if (meta && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    addressEl.focus();
  } else if (e.altKey && e.key === 'ArrowLeft') {
    e.preventDefault();
    goBack();
  } else if (e.altKey && e.key === 'ArrowRight') {
    e.preventDefault();
    goForward();
  }
});

/* ============================================================
 * Init
 * ============================================================ */
createTab();
