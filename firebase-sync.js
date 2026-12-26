/* firebase-sync.js
 * Menyinkronkan seluruh localStorage halaman ke Firestore (dokumen sim/shared)
 * agar admin dan semua pemain melihat data yang sama di HP mana pun.
 * Dimuat paling awal (di <head>) sebelum skrip aplikasi.
 */
(function () {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyCWPUPglCJ6W-iNkk1Ji1zbv5WXoz2JvkU",
    authDomain: "reza-71dc6.firebaseapp.com",
    projectId: "reza-71dc6",
    storageBucket: "reza-71dc6.firebasestorage.app",
    messagingSenderId: "658047978220",
    appId: "1:658047978220:web:3214a107942ec0452833c9",
    measurementId: "G-NH9HSEG9NW"
  };
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const LS = window.localStorage;
  const proto = Storage.prototype;
  const origSet = proto.setItem, origRemove = proto.removeItem, origClear = proto.clear;

  let ready = false, timer = null, docRef = null, fs = null, applying = false;

  function snapshot() {
    const o = {};
    for (let i = 0; i < LS.length; i++) { const k = LS.key(i); o[k] = LS.getItem(k); }
    return o;
  }
  function sameKv(a, b) {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    if (ka.length !== kb.length) return false;
    return ka.every((k, i) => k === kb[i] && a[k] === b[k]);
  }
  function pushNow() {
    if (!docRef || !fs) return;
    fs.setDoc(docRef, { kv: snapshot(), updated: fs.serverTimestamp() }, { merge: true })
      .catch(err => console.warn('[sync] gagal simpan:', err));
  }
  function scheduleSave() {
    if (!ready || applying) return;
    clearTimeout(timer);
    timer = setTimeout(pushNow, 700);
  }

  // Bungkus penulisan localStorage agar setiap perubahan ikut disimpan ke Firestore
  proto.setItem = function (k, v) { const r = origSet.call(this, k, v); if (this === LS) scheduleSave(); return r; };
  proto.removeItem = function (k) { const r = origRemove.call(this, k); if (this === LS) scheduleSave(); return r; };
  proto.clear = function () { const r = origClear.call(this); if (this === LS) scheduleSave(); return r; };

  // Terapkan data dari server ke localStorage. Return true jika ada perubahan.
  function applyRemote(remote) {
    const local = snapshot();
    if (sameKv(remote, local)) return false;
    applying = true;
    Object.keys(local).forEach(k => { if (!(k in remote)) origRemove.call(LS, k); });
    Object.keys(remote).forEach(k => { if (LS.getItem(k) !== remote[k]) origSet.call(LS, k, remote[k]); });
    applying = false;
    return true;
  }

  async function pull(allowReload) {
    const snap = await fs.getDoc(docRef);
    if (!snap.exists() || !snap.data().kv) { pushNow(); return; }
    const changed = applyRemote(snap.data().kv);
    if (changed && allowReload && sessionStorage.getItem('fbReloaded') !== '1') {
      sessionStorage.setItem('fbReloaded', '1');
      location.reload();
    }
  }

  async function start() {
    try {
      const appMod = await import(SDK + 'firebase-app.js');
      const authMod = await import(SDK + 'firebase-auth.js');
      fs = await import(SDK + 'firebase-firestore.js');
      const app = appMod.initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      await authMod.signInAnonymously(auth);
      const db = fs.getFirestore(app);
      docRef = fs.doc(db, 'sim', 'shared');
      await pull(true);
      ready = true;
      sessionStorage.removeItem('fbReloaded');
      // Saat kembali ke tab, ambil data terbaru dari server (jika tidak ada perubahan yang belum terkirim)
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && ready && !timer) pull(true).catch(() => {});
      });
      window.addEventListener('focus', () => { if (ready && !timer) pull(true).catch(() => {}); });
      console.info('[sync] Firebase tersambung');
    } catch (err) {
      console.error('[sync] gagal terhubung ke Firebase:', err);
    }
  }
  start();
})();
