// ============================================================
// Anon Messages di Cloud Firestore
// ------------------------------------------------------------
// Percakapan anonim dipisah dari Realtime Database supaya:
//  1. Aksi sosial tidak lagi menaikkan Data_Version global
//     (yang membuat semua perangkat mengunduh seluruh data).
//  2. Unduhan hanya sebesar pesan yang berubah, bukan seluruh node.
//
// Bila Firestore belum aktif / rules menolak, modul ini menonaktifkan
// diri dan aplikasi tetap memakai RTDB seperti sebelumnya.
// ============================================================
const FSAnon = {
  COL: 'anon_messages',
  SENDER_COL: 'anon_senders',
  SDK_URL: 'https://www.gstatic.com/firebasejs/8.10.1/firebase-firestore.js',

  COOLDOWN_CIE_MS: 5 * 60 * 1000,
  COOLDOWN_SUBMIT_MS: 60 * 1000,
  MIN_LENGTH: 50,
  MAX_LENGTH: 1000,
  POLL_MS: 30000,
  EDIT_POLL_EVERY: 2,
  INITIAL_LIMIT: 60,
  PAGE_SIZE: 60,
  READY_KEY: 'pat_fs_anon_ready',
  // Log kecil berisi ID pesan yang sudah dihapus fisik, supaya perangkat
  // lain yang sedang membuka tab Anon ikut menghapusnya dari layar.
  DELETE_LOG_ID: 'anon_delete_log_v1',
  DELETE_LOG_TTL_MS: 24 * 60 * 60 * 1000,

  db: null,
  active: false,
  hasOlder: false,
  onDisable: null,
  _clearSeen: 0,

  _initPromise: null,
  _scriptPromise: null,
  _pollTimer: null,
  _pollBusy: false,
  _loadingOlder: false,
  _visibilityBound: false,
  _loaded: false,
  _pollCount: 0,
  _oldestTs: 0,
  _sinceTs: 0,
  _sinceEdit: 0,
  _items: new Map(),
  _onUpdate: null,

  // -------- INIT --------
  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      try {
        if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return false;
        await this._loadSdk();
        if (typeof firebase.firestore !== 'function') return false;
        this.db = firebase.firestore();
        this.active = await this._probe();
        return this.active;
      } catch (e) {
        this.active = false;
        return false;
      }
    })();
    return this._initPromise;
  },

  _loadSdk() {
    if (typeof firebase !== 'undefined' && typeof firebase.firestore === 'function') return Promise.resolve();
    if (this._scriptPromise) return this._scriptPromise;
    this._scriptPromise = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = this.SDK_URL;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('Gagal memuat SDK Firestore'));
      document.head.appendChild(el);
    });
    return this._scriptPromise;
  },

  // Pastikan Firestore benar-benar bisa dibaca. Hasil positif diingat
  // per tab supaya tidak ada percobaan berulang di setiap buka tab.
  async _probe() {
    try {
      if (sessionStorage.getItem(this.READY_KEY) === '1') return true;
    } catch (e) { /* diabaikan */ }
    try {
      await this.db.collection(this.COL).limit(1).get();
      try { sessionStorage.setItem(this.READY_KEY, '1'); } catch (e) { /* diabaikan */ }
      return true;
    } catch (e) {
      console.info('[FSAnon] Firestore belum bisa dipakai:', e && e.message);
      return false;
    }
  },

  // -------- MAPPING --------
  _mapDoc(doc) {
    const d = doc.data() || {};
    if (d.deleted === true) return null;
    return {
      id: doc.id,
      key: '',
      timestamp: parseInt(d.timestamp || 0, 10) || 0,
      target: d.target || '',
      message: d.message || '',
      bandColor: d.bandColor || '',
      cieCount: parseInt(d.cieCount || 0, 10) || 0,
      hidden: d.hidden === true
    };
  },

  _emit() {
    if (!this._onUpdate) return;
    const list = [...this._items.values()].sort((a, b) => b.timestamp - a.timestamp);
    this._onUpdate(list);
  },

  _applyDoc(doc) {
    const d = doc.data() || {};
    if (d.deleted === true) {
      this._items.delete(doc.id);
    } else {
      const item = this._mapDoc(doc);
      if (!item) return false;
      this._items.set(item.id, item);
      this._sinceTs = Math.max(this._sinceTs, item.timestamp);
    }
    const edited = parseInt(d.editedAt || 0, 10) || 0;
    if (edited > this._sinceEdit) this._sinceEdit = edited;
    return true;
  },

  _refreshOldest() {
    let oldest = 0;
    this._items.forEach(item => {
      if (!oldest || item.timestamp < oldest) oldest = item.timestamp;
    });
    this._oldestTs = oldest;
  },

  _isFatal(e) {
    const code = (e && e.code ? e.code : '') + '';
    return code === 'resource-exhausted' || code === 'permission-denied';
  },

  // Kuota habis / rules menolak: kembalikan aplikasi ke RTDB supaya
  // pengguna tidak terblokir di tengah acara.
  _disable(e) {
    if (!this.active) return;
    this.active = false;
    this._loaded = false;
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    try { sessionStorage.removeItem(this.READY_KEY); } catch (err) { /* diabaikan */ }
    console.warn('[FSAnon] dinonaktifkan, kembali ke RTDB:', e && e.message);
    if (typeof this.onDisable === 'function') {
      try { this.onDisable(e); } catch (err) { /* diabaikan */ }
    }
  },

  // -------- SINKRONISASI --------
  // Hanya pesan terbaru yang diunduh. Sisanya lewat tombol "muat lebih lama".
  async _reloadLatest() {
    const snap = await this.db.collection(this.COL)
      .orderBy('timestamp', 'desc')
      .limit(this.INITIAL_LIMIT)
      .get();
    this._items = new Map();
    this._pollCount = 0;
    this._sinceTs = 0;
    this._sinceEdit = Date.now();
    this._oldestTs = 0;
    this.hasOlder = snap.size >= this.INITIAL_LIMIT;
    snap.forEach(doc => this._applyDoc(doc));
    this._loaded = true;
    this._refreshOldest();
    this._emit();
  },

  async _readDeleteLogBaseline() {
    try {
      const snap = await this.db.collection(this.SENDER_COL).doc(this.DELETE_LOG_ID).get();
      if (!snap.exists) return;
      const clearAt = parseInt((snap.data() || {}).clearAt || 0, 10) || 0;
      if (clearAt > this._clearSeen) this._clearSeen = clearAt;
    } catch (e) { /* log hanya untuk sinkron penghapusan; abaikan */ }
  },

  // Baca log hapus: buang ID yang sudah dihapus dari daftar lokal; kalau
  // admin menekan "hapus semua", muat ulang daftar terbaru.
  async _syncDeleteLog() {
    try {
      const snap = await this.db.collection(this.SENDER_COL).doc(this.DELETE_LOG_ID).get();
      if (!snap.exists) return false;
      const data = snap.data() || {};
      const clearAt = parseInt(data.clearAt || 0, 10) || 0;
      if (clearAt > this._clearSeen) {
        this._clearSeen = clearAt;
        await this._reloadLatest();
        return false;
      }
      const ids = data.ids && typeof data.ids === 'object' ? data.ids : {};
      let changed = false;
      for (const id of Object.keys(ids)) {
        if (this._items.delete(id)) changed = true;
      }
      if (changed) this._refreshOldest();
      return changed;
    } catch (e) {
      if (this._isFatal(e)) this._disable(e);
      return false;
    }
  },

  async startSync(onUpdate) {
    this._onUpdate = onUpdate;
    const ok = await this.init();
    if (!ok) return false;
    if (!this._loaded) {
      try {
        // Baseline log hapus & daftar terbaru tidak saling bergantung: paralel.
        await Promise.all([this._readDeleteLogBaseline(), this._reloadLatest()]);
      } catch (e) {
        console.warn('[FSAnon] gagal memuat pesan:', e && e.message);
        if (this._isFatal(e)) { this._disable(e); return false; }
      }
    } else {
      // Daftar sudah ada di memori (baru pindah tab): kirim isi sekarang,
      // lalu ambil selisihnya di latar.
      this._emit();
      await this._poll(true);
    }
    // Selalu kirim keadaan terkini ke callback terbaru: emit pertama bisa
    // tertelan stopSync() saat pindah tab di tengah prefetch, dan _poll
    // tidak emit bila tidak ada perubahan.
    this._emit();
    this._startPolling();
    return true;
  },

  // Muat satu halaman pesan yang lebih lama.
  async loadOlder() {
    if (!this.active || !this.hasOlder || this._loadingOlder) return 0;
    this._loadingOlder = true;
    try {
      const base = this.db.collection(this.COL).orderBy('timestamp', 'desc');
      const query = this._oldestTs ? base.startAfter(this._oldestTs).limit(this.PAGE_SIZE) : base.limit(this.PAGE_SIZE);
      const snap = await query.get();
      let added = 0;
      snap.forEach(doc => { if (this._applyDoc(doc)) added++; });
      this.hasOlder = snap.size >= this.PAGE_SIZE;
      this._refreshOldest();
      if (added) this._emit();
      return added;
    } catch (e) {
      if (this._isFatal(e)) this._disable(e);
      return 0;
    } finally {
      this._loadingOlder = false;
    }
  },

  stopSync() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    this._onUpdate = null;
  },

  _startPolling() {
    if (this._pollTimer) return;
    this._pollTimer = setInterval(() => this._poll(), this.POLL_MS);
    if (!this._visibilityBound && typeof document !== 'undefined') {
      this._visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this._poll(true);
      });
    }
  },

  async _poll(force = false) {
    if (!this.active) return;
    if (!force && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this._pollBusy) return;
    this._pollBusy = true;
    let changed = false;
    try {
      // Pesan baru. Kalau tertinggal banyak (mis. baru buka tab), ulangi
      // beberapa putaran supaya cepat menyusul.
      for (let round = 0; round < 4; round++) {
        const fresh = await this.db.collection(this.COL)
          .where('timestamp', '>', this._sinceTs)
          .limit(100)
          .get();
        fresh.forEach(doc => { if (this._applyDoc(doc)) changed = true; });
        if (fresh.size < 100) break;
      }

      // Pesan lama yang diubah (disembunyikan, diedit, auw berubah) dan
      // pesan yang sudah dihapus fisik. Tidak perlu sesering pesan baru:
      // cukup tiap dua putaran.
      this._pollCount += 1;
      if (force || this._pollCount % this.EDIT_POLL_EVERY === 0) {
        const edited = await this.db.collection(this.COL)
          .where('editedAt', '>', this._sinceEdit)
          .limit(100)
          .get();
        edited.forEach(doc => { if (this._applyDoc(doc)) changed = true; });
        if (await this._syncDeleteLog()) changed = true;
      }
    } catch (e) {
      if (this._isFatal(e)) this._disable(e);
    } finally {
      this._pollBusy = false;
    }
    if (changed) this._emit();
  },

  async refreshNow() {
    await this._poll(true);
  },

  // -------- KIRIM PESAN --------
  async submitAnonMessage(anonData) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      const target = anonData && anonData.target ? anonData.target.toString().trim() : '';
      const message = anonData && anonData.message ? anonData.message.toString().trim() : '';
      const clientId = anonData && anonData.clientId ? anonData.clientId.toString() : '';
      const rawBandColor = anonData && anonData.bandColor ? anonData.bandColor.toString().trim() : '';
      const bandColor = /^pink$/i.test(rawBandColor) ? 'Pink' : (/^biru$/i.test(rawBandColor) ? 'Biru' : '');

      if (!target) return { status: 'error', message: 'Tujuan wajib diisi.' };
      if (!clientId) return { status: 'error', message: 'Client ID kosong. Muat ulang halaman.' };
      if (message.length < this.MIN_LENGTH) return { status: 'error', message: 'Pesan wajib minimal 50 karakter.' };
      if (message.length > this.MAX_LENGTH) return { status: 'error', message: 'Pesan terlalu panjang (maksimal 1000 karakter).' };

      const now = Date.now();
      const senderRef = this.db.collection(this.SENDER_COL).doc(clientId);
      const msgRef = this.db.collection(this.COL).doc('ANON-' + now + '-' + Math.floor(Math.random() * 100000));

      const result = await this.db.runTransaction(async (tx) => {
        const senderSnap = await tx.get(senderRef);
        const lastAt = senderSnap.exists ? (parseInt(senderSnap.data().lastAt || 0, 10) || 0) : 0;
        if (lastAt && now - lastAt < this.COOLDOWN_SUBMIT_MS) {
          const err = new Error('Perangkat ini baru saja mengirim pesan. Tunggu 1 menit.');
          err.cooldownUntil = lastAt + this.COOLDOWN_SUBMIT_MS;
          throw err;
        }
        tx.set(msgRef, {
          timestamp: now,
          target: target,
          message: message,
          clientId: clientId,
          bandColor: bandColor,
          hidden: false,
          deleted: false,
          cieCount: 0,
          editedAt: 0
        });
        tx.set(senderRef, { lastAt: now }, { merge: true });
        return { id: msgRef.id, timestamp: now };
      });

      const item = {
        id: result.id,
        key: '',
        timestamp: now,
        target: target,
        message: message,
        bandColor: bandColor,
        cieCount: 0,
        hidden: false
      };
      this._items.set(item.id, item);
      this._sinceTs = Math.max(this._sinceTs, now);
      this._emit();

      return {
        status: 'success',
        message: 'Pesan anonim berhasil dikirim!',
        item: item,
        cooldownUntil: now + this.COOLDOWN_SUBMIT_MS
      };
    } catch (error) {
      if (this._isFatal(error)) this._disable(error);
      return {
        status: 'error',
        message: error.message || 'Gagal mengirim pesan.',
        cooldownUntil: error.cooldownUntil || 0
      };
    }
  },

  // -------- AUW (CIE) --------
  async anonCieIncrement(messageId, clientId) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!messageId) return { status: 'error', message: 'ID pesan kosong.' };
      if (!clientId) return { status: 'error', message: 'Client ID kosong. Muat ulang halaman.' };

      const now = Date.now();
      const msgRef = this.db.collection(this.COL).doc(messageId);
      const reactRef = msgRef.collection('reactions').doc(clientId);

      const next = await this.db.runTransaction(async (tx) => {
        const msgSnap = await tx.get(msgRef);
        if (!msgSnap.exists) throw new Error('Pesan tidak ditemukan.');
        const data = msgSnap.data() || {};
        if (data.deleted === true || data.hidden === true) throw new Error('Pesan sudah tidak tersedia.');

        const reactSnap = await tx.get(reactRef);
        const until = reactSnap.exists ? (parseInt(reactSnap.data().until || 0, 10) || 0) : 0;
        if (until > now) {
          const err = new Error('Perangkat ini sudah memberi AUW. Tunggu 5 menit.');
          err.cooldownUntil = until;
          throw err;
        }

        const count = (parseInt(data.cieCount || 0, 10) || 0) + 1;
        tx.update(msgRef, { cieCount: count, editedAt: now });
        tx.set(reactRef, { until: now + this.COOLDOWN_CIE_MS, at: now });
        return count;
      });

      const item = this._items.get(messageId);
      if (item) {
        item.cieCount = next;
        this._emit();
      }
      this._sinceEdit = Math.max(this._sinceEdit, now);

      return {
        status: 'success',
        message: 'Auw berhasil ditambahkan!',
        currentCount: next,
        cooldownUntil: now + this.COOLDOWN_CIE_MS
      };
    } catch (error) {
      if (this._isFatal(error)) this._disable(error);
      return {
        status: 'error',
        message: error.message || 'Gagal menambahkan auw.',
        cooldownUntil: error.cooldownUntil || 0
      };
    }
  },

  // -------- MODERASI ADMIN --------
  async _requireAdmin(email, password) {
    if (typeof DB === 'undefined' || !DB._verifyCredentials) return null;
    const user = await DB._verifyCredentials(email, password);
    if (!user || String(user.Role || '').toLowerCase() !== 'admin') return null;
    return user;
  },

  async _patch(messageId, patch) {
    const now = Date.now();
    const ref = this.db.collection(this.COL).doc(messageId);
    await ref.set(Object.assign({ editedAt: now }, patch), { merge: true });

    const item = this._items.get(messageId);
    if (item) {
      if (patch.deleted === true) this._items.delete(messageId);
      else Object.assign(item, patch);
      this._emit();
    }
    this._sinceEdit = Math.max(this._sinceEdit, now);
  },

  // Catat ID yang dihapus fisik ke log kecil (best-effort) agar perangkat
  // lain ikut menghapusnya dari daftar tanpa menyimpan isi pesan.
  async _recordDeletion(messageIds, clearAll) {
    try {
      const now = Date.now();
      const logRef = this.db.collection(this.SENDER_COL).doc(this.DELETE_LOG_ID);
      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(logRef);
        const data = snap.exists ? (snap.data() || {}) : {};
        if (clearAll) {
          tx.set(logRef, { clearAt: now, ids: {}, updatedAt: now });
          return;
        }
        const prev = data.ids && typeof data.ids === 'object' ? data.ids : {};
        const cutoff = now - this.DELETE_LOG_TTL_MS;
        const ids = {};
        for (const id of Object.keys(prev)) {
          const at = parseInt(prev[id], 10) || 0;
          if (at >= cutoff) ids[id] = at;
        }
        for (const id of messageIds || []) {
          if (id) ids[id] = now;
        }
        tx.set(logRef, {
          clearAt: parseInt(data.clearAt || 0, 10) || 0,
          ids: ids,
          updatedAt: now
        });
      });
    } catch (e) {
      // Pesan sudah terhapus; gagal mencatat log tidak membatalkan hapus.
      console.info('[FSAnon] gagal mencatat log hapus:', e && e.message);
    }
  },

  async hideAnonMessage(messageId, email, password) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!(await this._requireAdmin(email, password))) return { status: 'error', message: 'Unauthorized' };
      if (!messageId) return { status: 'error', message: 'ID pesan kosong.' };
      await this._patch(messageId, { hidden: true });
      return { status: 'success', message: 'Pesan berhasil disembunyikan.' };
    } catch (e) {
      return { status: 'error', message: e.message || 'Gagal menyembunyikan pesan.' };
    }
  },

  async unhideAnonMessage(messageId, email, password) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!(await this._requireAdmin(email, password))) return { status: 'error', message: 'Unauthorized' };
      if (!messageId) return { status: 'error', message: 'ID pesan kosong.' };
      await this._patch(messageId, { hidden: false });
      return { status: 'success', message: 'Pesan berhasil ditampilkan kembali.' };
    } catch (e) {
      return { status: 'error', message: e.message || 'Gagal menampilkan pesan.' };
    }
  },

  async updateAnonMessage(messageId, data, email, password) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!(await this._requireAdmin(email, password))) return { status: 'error', message: 'Unauthorized' };
      if (!messageId) return { status: 'error', message: 'ID pesan kosong.' };
      const patch = {};
      if (data && data.target !== undefined) patch.target = data.target;
      if (data && data.message !== undefined) patch.message = data.message;
      if (!Object.keys(patch).length) return { status: 'success', message: 'Tidak ada perubahan.' };
      await this._patch(messageId, patch);
      return { status: 'success', message: 'Pesan berhasil diperbarui.' };
    } catch (e) {
      return { status: 'error', message: e.message || 'Gagal memperbarui pesan.' };
    }
  },

  async deleteAnonMessage(messageId, email, password) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!(await this._requireAdmin(email, password))) return { status: 'error', message: 'Unauthorized' };
      if (!messageId) return { status: 'error', message: 'ID pesan kosong.' };
      // Hapus fisik dokumen pesan dari Firestore.
      await this.db.collection(this.COL).doc(messageId).delete();
      await this._recordDeletion([messageId], false);
      if (this._items.delete(messageId)) {
        this._refreshOldest();
        this._emit();
      }
      return { status: 'success', message: 'Pesan berhasil dihapus.' };
    } catch (e) {
      if (this._isFatal(e)) this._disable(e);
      return { status: 'error', message: e.message || 'Gagal menghapus pesan.' };
    }
  },

  async clearAllAnonMessages(email, password) {
    try {
      if (!this.active) return { status: 'error', message: 'Firestore belum aktif.' };
      if (!(await this._requireAdmin(email, password))) return { status: 'error', message: 'Unauthorized' };

      // Hapus fisik semua dokumen pesan, bukan sekadar ditandai terhapus.
      let total = 0;
      for (let round = 0; round < 25; round++) {
        const snap = await this.db.collection(this.COL).limit(400).get();
        if (snap.empty) break;
        const batch = this.db.batch();
        let touched = 0;
        snap.forEach(doc => {
          batch.delete(doc.ref);
          touched++;
        });
        if (!touched) break;
        await batch.commit();
        total += touched;
      }
      await this._recordDeletion([], true);
      this._items.clear();
      this._sinceTs = 0;
      this._oldestTs = 0;
      this.hasOlder = false;
      this._sinceEdit = Date.now();
      this._emit();
      return { status: 'success', message: 'Semua pesan anon berhasil dihapus! (' + total + ' pesan)' };
    } catch (e) {
      if (this._isFatal(e)) this._disable(e);
      return { status: 'error', message: e.message || 'Gagal menghapus semua pesan.' };
    }
  },

  // -------- MIGRASI DARI RTDB (sekali saja) --------
  // Hanya dijalankan admin saat koleksi Firestore masih kosong, supaya
  // pesan lama (sebelum pindah) tidak hilang.
  async migrateFromRTDB(DBLayer) {
    try {
      if (!this.active || !DBLayer || !DBLayer._once) return { migrated: 0 };
      const existing = await this.db.collection(this.COL).limit(1).get();
      if (!existing.empty) return { migrated: 0 };

      const raw = await DBLayer._once('Anon_Message');
      if (!raw) return { migrated: 0 };
      const rows = Object.keys(raw).map(k => Object.assign({ _key: k }, raw[k]));
      if (!rows.length) return { migrated: 0 };

      const batch = this.db.batch();
      rows.forEach(row => {
        const ts = Date.parse(row.Timestamp) || Date.now();
        const id = row.Message_Id ? String(row.Message_Id) : ('ANON-' + ts + '-' + Math.floor(Math.random() * 100000));
        batch.set(this.db.collection(this.COL).doc(id), {
          timestamp: ts,
          target: row.Target || '',
          message: row.Message || '',
          clientId: row.Client_Id || '',
          bandColor: row.Band_Color || '',
          hidden: row.Hidden === true,
          deleted: false,
          // Rules hanya mengizinkan pesan baru mulai dari 0 auw; jumlah auw
          // lama ditambahkan satu per satu di bawah (aturan +1 per update).
          cieCount: 0,
          editedAt: 0
        });
      });
      await batch.commit();

      let toppedUp = 0;
      for (const row of rows) {
        const target = Math.min(parseInt(row.Cie_Count || 0, 10) || 0, 500);
        if (!target) continue;
        const ts = Date.parse(row.Timestamp) || Date.now();
        const id = row.Message_Id ? String(row.Message_Id) : '';
        if (!id) continue;
        const ref = this.db.collection(this.COL).doc(id);
        for (let i = 1; i <= target; i++) {
          await ref.update({ cieCount: i, editedAt: Date.now() });
          toppedUp++;
        }
      }

      return { migrated: rows.length, cieToppedUp: toppedUp };
    } catch (e) {
      return { migrated: 0, error: e.message };
    }
  }
};

if (typeof window !== 'undefined') window.FSAnon = FSAnon;
