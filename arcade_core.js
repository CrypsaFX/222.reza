/* arcade_core.js — penyimpanan & logika inti untuk admin.html
 * Dibuat ulang: menyediakan semua fungsi yang dipanggil admin.html.
 * Data disimpan di localStorage (key ARCADE_STORE_V1) dan ikut disinkron
 * ke Firebase lewat firebase-sync.js.
 */
(function () {
  'use strict';

  const STORE_KEY = 'ARCADE_STORE_V1';
  const UNLIMITED_BAL = 999999999999;
  const listeners = [];

  function hashSecret(str) {
    // Hash sederhana untuk prototipe (bukan kriptografi kuat)
    let h = 5381;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(16);
  }

  function makeDefaultStore() {
    const game = (title, file, bgm) => ({
      title, file, enabled: true, rtpOverride: null, bgmFile: bgm || '',
      maintenanceMsg: 'Sedang maintenance.', forceNext: null,
      stats: { spins: 0, totalBet: 0, totalWin: 0, freeSpinsWon: 0, biggestWin: 0 }
    });
    return {
      version: 1,
      brandName: 'SanPay Hub',
      marqueeText: 'Selamat datang di simulasi.',
      adminAuth: { requireLogin: true, user: 'admin', passHash: hashSecret('admin123') },
      audio: { bgmOn: true, sfxOn: true, bgmVol: 100, sfxVol: 100 },
      defaultStartBalance: 0,
      maxBetGlobal: 2500000,
      globalRtpBias: 100,
      activeUserId: 'rehan',
      users: [
        { id: 'rehan', name: 'Rehan Fanggia', role: 'player', balance: 0, unlimited: false, locked: false, createdAt: new Date().toISOString() }
      ],
      games: {
        mahjong: game('Mahjong Ways', 'mahjong.html', 'mj.mp3'),
        koboy: game('Koboy', 'koboy.html', ''),
        bandit: game('Bandit Liar', 'bandit.html', '')
      },
      logs: []
    };
  }

  function mergeDefaults(d) {
    const base = makeDefaultStore();
    const out = Object.assign(base, d || {});
    out.adminAuth = Object.assign(base.adminAuth, (d && d.adminAuth) || {});
    out.audio = Object.assign(base.audio, (d && d.audio) || {});
    out.games = Object.assign({}, base.games, (d && d.games) || {});
    Object.keys(base.games).forEach(id => {
      out.games[id] = Object.assign({}, base.games[id], out.games[id] || {});
      out.games[id].stats = Object.assign({ spins: 0, totalBet: 0, totalWin: 0, freeSpinsWon: 0, biggestWin: 0 }, out.games[id].stats || {});
    });
    if (!Array.isArray(out.users)) out.users = base.users;
    if (!Array.isArray(out.logs)) out.logs = [];
    return out;
  }

  const HUB_KEY = 'sanpay_hub_sim_v1';

  // Akun yang didaftarkan di index (hub) ikut masuk ke daftar admin.
  // Saldo hub dianggap sumber kebenaran untuk akun yang sudah ada.
  function importHubPlayers(out) {
    try {
      const raw = localStorage.getItem(HUB_KEY);
      if (!raw) return out;
      const hub = JSON.parse(raw);
      if (!hub || !Array.isArray(hub.players)) return out;
      hub.players.forEach(p => {
        let u = out.users.find(x => x.id === p.id);
        if (!u) {
          u = { id: p.id, name: p.name || p.username || p.id, role: 'player', balance: 0,
                unlimited: false, locked: false, createdAt: new Date().toISOString() };
          out.users.push(u);
        }
        u.name = p.name || u.name;
        u.balance = Math.max(0, Math.floor(Number(p.balance) || 0));
      });
      if (hub.activeUserId) out.activeUserId = hub.activeUserId;
    } catch (_) {}
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return importHubPlayers(mergeDefaults(raw ? JSON.parse(raw) : null));
    } catch (_) { return importHubPlayers(makeDefaultStore()); }
  }
  let state = load();

  function notify() { listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }

  function save(next) {
    if (next) state = mergeDefaults(next);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) {}
    notify();
  }

  function fmt(n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function fmtTimeShort(ts) {
    const d = new Date(ts || Date.now());
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function escHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function getActiveUser(d) {
    const s = d || state;
    return s.users.find(u => u.id === s.activeUserId) || s.users[0];
  }
  function getEffectiveBalance(d) {
    const u = getActiveUser(d);
    if (!u) return 0;
    return u.unlimited ? UNLIMITED_BAL : u.balance;
  }
  function getEffectiveRtp(gameId, d) {
    const s = d || state;
    const g = s.games[gameId];
    if (g && g.rtpOverride != null) return g.rtpOverride;
    return s.globalRtpBias;
  }

  function pushLog(d, entry) {
    const e = Object.assign({
      id: 'l_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      ts: Date.now(), user: '', game: 'system', type: 'INFO',
      bet: 0, win: 0, mult: 1, balAfter: null, note: '', good: false, warn: false
    }, entry);
    d.logs.unshift(e);
    if (d.logs.length > 500) d.logs.length = 500;
  }

  function update(fn) {
    fn(state);
    save();
  }

  function setForceNext(gameId, mode) {
    update(d => { if (d.games[gameId]) d.games[gameId].forceNext = mode || null; });
  }

  function subscribe(fn) {
    listeners.push(fn);
    try { fn(state); } catch (e) { console.error(e); }
  }

  function reloadFromDisk() {
    state = load();
    notify();
  }

  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function goLobby() { window.location.href = 'index.html'; }

  // Sinkron antar tab (dan dari firebase-sync.js)
  window.addEventListener('storage', e => {
    if (e.key === STORE_KEY || e.key === HUB_KEY) reloadFromDisk();
  });

  window.ArcadeCore = {
    UNLIMITED_BAL, STORE_KEY,
    getStore: () => state,
    update, save, subscribe, reloadFromDisk,
    makeDefaultStore, hashSecret,
    fmt, fmtTimeShort, escHtml,
    getActiveUser, getEffectiveBalance, getEffectiveRtp,
    pushLog, setForceNext, downloadFile, goLobby
  };
})();
