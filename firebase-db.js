// ============================================================
// Firebase Database Service Layer
// Menggantikan backend Google Apps Script (Code.gs)
// ============================================================

const DB = {
  // -------- CONSTANTS --------
  MANTEP_COOLDOWN_MS: 5 * 60 * 1000,
  ANON_MESSAGE_MIN_LENGTH: 50,
  KESAN_MESSAGE_MIN_LENGTH: 50,
  ANON_CIE_COOLDOWN_MS: 5 * 60 * 1000,
  SUBMIT_MESSAGE_COOLDOWN_MS: 60 * 1000,
  AUTH_CACHE_MS: 10 * 60 * 1000,

  // Cache hasil verifikasi akun selama beberapa menit, supaya refresh
  // admin/juri tidak membaca ulang Akun_Pengguna setiap kali.
  _authCache: new Map(),
  _configKeyCache: null,

  // Node yang diunduh halaman publik. Sengaja tidak mengambil seluruh root:
  // Anon_Cie_Log dan Anon_Cie_Cooldown hanyalah log internal yang terus
  // tumbuh dan tidak pernah ditampilkan, jadi tidak perlu ikut ke tiap perangkat.
  PUBLIC_NODES: ['Hasil_Acak', 'Config', 'Rundown', 'Ovt_Soal', 'Ovt_Submit', 'Anon_Message', 'Kriteria_Juri', 'Skor_Juri'],

  // Kanal versi ringan (±20 byte). Dipakai untuk cek & listener perubahan,
  // supaya seluruh Config (termasuk logo) tidak ikut terbaca/terkirim.
  VERSION_NODE: 'Meta/Version',

  ADMIN_EXTRA_NODES: ['Kesan_Message'],

  // Node penyimpanan pembagian menu. Saat dibuka lewat localhost / IP LAN,
  // memakai node DEV supaya uji coba tidak mengubah data produksi.
  get MASAK_NODE() {
    return this._isLocalHost() ? 'Masak_DEV' : 'Masak';
  },

  // Papan pengumuman admin. Node DEV dipakai saat uji lokal, supaya
  // pengumuman produksi tidak tertimpa.
  get INFO_NODE() {
    return this._isLocalHost() ? 'Info_DEV' : 'Info';
  },

  _isLocalHost() {
    try {
      const h = ((typeof window !== 'undefined' && window.location && window.location.hostname) || '').toLowerCase();
      return !h || h === 'localhost' || h === '127.0.0.1' || h === '::1' ||
        /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
    } catch (e) {
      return false;
    }
  },

  // -------- LAPISAN REST (tanpa WebSocket) --------
  // Semua baca/tulis memakai REST Realtime Database. REST tidak dihitung
  // sebagai "koneksi simultan", jadi batas Spark 100 koneksi tidak berlaku
  // walau 300 peserta membuka aplikasi bersamaan.
  REQUEST_TIMEOUT_MS: 15000,
  _pushState: { lastTime: 0, lastRand: null },
  _versionBumpAt: 0,
  _liveHeartbeat: null,

  _databaseURL() {
    try {
      return (typeof firebaseConfig !== 'undefined' && firebaseConfig.databaseURL) || '';
    } catch (e) {
      return '';
    }
  },

  _url(path) {
    const base = this._databaseURL().replace(/\/+$/, '');
    const clean = String(path === undefined || path === null ? '' : path)
      .replace(/^\/+|\/+$/g, '');
    const encoded = clean ? clean.split('/').map(encodeURIComponent).join('/') : '';
    return base + '/' + (encoded ? encoded + '.json' : '.json');
  },

  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  },

  // fetch dengan batas waktu, supaya perangkat yang sinyalnya jelek tidak
  // menggantung selamanya tanpa pesan.
  async _request(url, init) {
    const opts = Object.assign({ cache: 'no-store' }, init || {});
    let timer = null;
    try {
      if (typeof AbortController !== 'undefined') {
        const ctrl = new AbortController();
        opts.signal = ctrl.signal;
        timer = setTimeout(() => { try { ctrl.abort(); } catch (e) { /* diabaikan */ } }, this.REQUEST_TIMEOUT_MS);
      }
      return await fetch(url, opts);
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async _send(method, path, body, extraHeaders) {
    const url = this._url(path) + '?print=silent';
    const headers = Object.assign({}, extraHeaders || {});
    const init = { method: method, headers: headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await this._request(url, init);
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text() || '').slice(0, 200); } catch (e) { /* diabaikan */ }
      const err = new Error('HTTP ' + res.status + (detail ? ': ' + detail : ''));
      err.status = res.status;
      throw err;
    }
    return true;
  },

  async _get(path) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this._request(this._url(path));
        if (!res.ok) {
          let detail = '';
          try { detail = (await res.text() || '').slice(0, 200); } catch (e) { /* diabaikan */ }
          const err = new Error('HTTP ' + res.status + (detail ? ': ' + detail : ''));
          err.status = res.status;
          // 4xx = permintaan salah, tidak perlu diulang.
          if (res.status >= 400 && res.status < 500) throw err;
          lastError = err;
          await this._sleep(250 * (attempt + 1));
          continue;
        }
        const text = await res.text();
        if (!text) return null;
        try { return JSON.parse(text); } catch (e) { return null; }
      } catch (e) {
        if (e && e.status >= 400 && e.status < 500) throw e;
        lastError = e;
        await this._sleep(250 * (attempt + 1));
      }
    }
    throw lastError || new Error('Gagal membaca data.');
  },

  // Baca satu node sekaligus membawa ETag-nya untuk transaksi.
  // Firebase hanya mengirim ETag bila diminta lewat X-Firebase-ETag.
  async _getWithEtag(path) {
    const res = await this._request(this._url(path), {
      headers: { 'X-Firebase-ETag': 'true' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const etag = res.headers.get('ETag');
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
    return { data: data, etag: etag };
  },

  // Pengganti SDK: objek dengan API mirip Reference, tapi di atas REST.
  // Sengaja dibuat supaya seluruh logika bisnis tidak perlu diubah.
  _ref(path) {
    const self = this;
    const clean = String(path || '').replace(/^\/+|\/+$/g, '');
    return {
      path: clean,
      key: clean ? clean.split('/').pop() : null,
      once() {
        return self._get(clean).then(data => ({ val: () => (data === undefined ? null : data) }));
      },
      set(value) {
        return self._send('PUT', clean, value === undefined ? null : value).then(() => value);
      },
      update(values) {
        return self._send('PATCH', clean, values).then(() => values);
      },
      remove() {
        return self._send('DELETE', clean);
      },
      push(data) {
        const key = self._pushId();
        const child = self._ref(clean ? clean + '/' + key : key);
        if (data === undefined) return child;
        return child.set(data).then(() => child);
      },
      transaction(compute) {
        return self._transaction(clean, compute);
      },
      // Listener realtime tidak dipakai lagi (lihat watch* di bawah).
      on() { return () => {}; },
      off() {},
      // onDisconnect butuh WebSocket. Diganti heartbeat di setMasakLive.
      onDisconnect() {
        const noop = () => Promise.resolve();
        return { set: noop, remove: noop, cancel: noop };
      }
    };
  },

  // Key push yang urutannya sama dengan SDK Firebase (8 karakter waktu +
  // 12 karakter acak), supaya urutan ronde/menu tidak berubah.
  _pushId() {
    const CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
    const st = this._pushState;
    let now = Date.now();
    const duplicateTime = now === st.lastTime;
    st.lastTime = now;

    const timeChars = new Array(8);
    for (let i = 7; i >= 0; i--) {
      timeChars[i] = CHARS.charAt(now % 64);
      now = Math.floor(now / 64);
    }

    let rand;
    if (!duplicateTime || !st.lastRand) {
      rand = new Array(12);
      for (let i = 0; i < 12; i++) rand[i] = Math.floor(Math.random() * 64);
    } else {
      rand = st.lastRand.slice();
      let i = 11;
      while (i >= 0 && rand[i] === 63) { rand[i] = 0; i--; }
      if (i >= 0) rand[i]++;
    }
    st.lastRand = rand;

    let id = timeChars.join('');
    for (let i = 0; i < 12; i++) id += CHARS.charAt(rand[i]);
    return id;
  },

  // Transaksi optimistic-concurrency: baca + ETag, tulis dengan if-match.
  // Bila perangkat lain menulis lebih dulu, server menolak (412) dan kita
  // ulangi dengan nilai terbaru. Ini yang menjaga hitungan tidak hilang.
  async _transaction(path, compute) {
    const url = this._url(path);
    // 40 percobaan: tahan terhadap puluhan perangkat yang menekan tombol
    // yang sama hampir bersamaan. Jeda makin panjang agar tidak saling
    // menabrak terus (thundering herd).
    for (let attempt = 0; attempt < 40; attempt++) {
      const meta = await this._getWithEtag(path);
      const next = compute(meta.data);
      if (next === undefined) {
        return { committed: false, snapshot: { val: () => meta.data } };
      }
      const headers = { 'Content-Type': 'application/json' };
      if (meta.etag) headers['if-match'] = meta.etag;
      // Catatan: 'print=silent' tidak boleh digabung dengan if-match.
      const res = await this._request(url, {
        method: 'PUT',
        headers: headers,
        body: JSON.stringify(next === undefined ? null : next)
      });
      if (res.status === 412 || res.status === 409) {
        await this._sleep(20 + attempt * 10 + Math.floor(Math.random() * 90));
        continue;
      }
      if (!res.ok) {
        let detail = '';
        try { detail = (await res.text() || '').slice(0, 200); } catch (e) { /* diabaikan */ }
        throw new Error('HTTP ' + res.status + (detail ? ': ' + detail : ''));
      }
      return { committed: true, snapshot: { val: () => next } };
    }
    throw new Error('Data sedang diubah perangkat lain. Coba lagi.');
  },

  // Pengganti listener realtime: polling ringan yang berhenti saat tab
  // disembunyikan, dan langsung cek ulang ketika tab kembali aktif.
  _watchPoll(intervalMs, onTick) {
    let stopped = false;
    const run = async () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try { await onTick(); } catch (e) { /* diabaikan */ }
    };
    run();
    const timer = setInterval(run, intervalMs);
    const wake = () => { if (!stopped) run(); };
    try {
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);
      if (typeof window !== 'undefined') {
        window.addEventListener('online', wake);
        window.addEventListener('focus', wake);
      }
    } catch (e) { /* diabaikan */ }
    return () => {
      stopped = true;
      clearInterval(timer);
      try {
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', wake);
          window.removeEventListener('focus', wake);
        }
      } catch (e) { /* diabaikan */ }
    };
  },

  _push(path, data) {
    return this._ref(path).push(data);
  },

  _once(path) {
    return this._ref(path).once('value').then(s => s.val());
  },

  _set(path, data) {
    return this._ref(path).set(data);
  },

  _update(path, data) {
    return this._ref(path).update(data);
  },

  _remove(path) {
    return this._ref(path).remove();
  },

  // Convert Firebase object (key-value pairs) to array
  _toArray(data) {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    if (typeof data === 'object') return Object.keys(data).map(k => data[k]);
    return [];
  },

  // Sama seperti _toArray, tapi menyertakan key Firebase (._key) supaya
  // UI bisa menulis balik ke node yang tepat tanpa mengunduh seluruh daftar.
  _entries(data) {
    if (!data) return [];
    if (typeof data !== 'object') return [];
    return Object.keys(data).map(k => {
      const value = data[k];
      if (!value || typeof value !== 'object') return { _key: k };
      return Object.assign({ _key: k }, value);
    });
  },

  _generateId(prefix) {
    return prefix + '-' + Date.now() + '-' + Math.floor(Math.random() * 100000);
  },

  _timestamp() {
    return new Date().toISOString();
  },

  _timestampMs() {
    return Date.now();
  },

  // -------- GET ALL APP DATA (PUBLIC) --------
  async getPublicData() {
    try {
      const all = await this._loadNodes(this.PUBLIC_NODES.concat([this.VERSION_NODE]));

      return {
        status: "success",
        data: this._buildAppData(all, false)
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- GET ALL APP DATA (ADMIN - includes hidden) --------
  async getAdminData(email, password) {
    try {
      // Verify credentials first
      const user = await this._verifyCredentials(email, password);
      if (!user) {
        return { status: "error", message: "Unauthorized: Email atau Password Salah" };
      }

      const all = await this._loadNodes(this.PUBLIC_NODES.concat(this.ADMIN_EXTRA_NODES, [this.VERSION_NODE]));

      return {
        status: "success",
        data: this._buildAppData(all, true)
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // Unduh node yang memang dipakai saja, paralel. Menggantikan this._ref()
  // yang selalu menarik SEMUA node (termasuk log klik yang terus membesar).
  async _loadNodes(paths) {
    const all = {};
    const list = (paths || []).concat([this.MASAK_NODE]);
    await Promise.all(list.map(async (path) => {
      try {
        all[path] = await this._once(path);
      } catch (e) {
        all[path] = null;
      }
    }));
    return all;
  },

  _buildAppData(all, includeHidden) {
    // Convert all Firebase data (object or array) to arrays
    const hasilAcak = this._entries(all.Hasil_Acak);
    const configArr = this._toArray(all.Config);
    const rundownArr = this._toArray(all.Rundown);
    const ovtSoalArr = this._toArray(all.Ovt_Soal);
    const ovtSubmitEntries = this._entries(all.Ovt_Submit);
    const anonMsgEntries = this._entries(all.Anon_Message);
    const kesanMsgArr = this._toArray(all.Kesan_Message);
    const kriteriaArr = this._toArray(all.Kriteria_Juri);
    const skorArr = this._toArray(all.Skor_Juri);

    // 1. Participants (Hasil_Acak)
    const participants = this._parseParticipants(hasilAcak);

    // 2. Config
    const config = this._parseConfig(configArr);

    // Versi data diambil dari node ringan Meta/Version; Config hanya cadangan
    // untuk data lama yang belum punya node tersebut.
    const versionNode = parseInt(all[this.VERSION_NODE], 10);
    if (versionNode > 0) config.dataVersion = versionNode;

    // 3. Rundown
    const rundown = this._parseRundown(rundownArr);

    // 4. Ovt Soal (bank soal Overthink)
    const ovtSoalList = this._parseOvtSoal(ovtSoalArr);

    // 5. Ovt Submit (jawaban kelompok)
    const ovtSubmitList = this._parseOvtSubmit(ovtSubmitEntries);

    // 6. Ovt Review Map (MANTEP count) — dibaca dari counter di tiap jawaban,
    //    bukan dihitung ulang dari log klik yang terus membesar.
    const ovtReviewMap = this._getOvtReviewMap(ovtSubmitEntries);

    // 7. Anon Messages
    const anonMessages = this._parseAnonMessages(anonMsgEntries, includeHidden);

    // 8. Kesan Messages (hanya untuk admin, pake includeHidden sebagai flag)
    const kesanMessages = includeHidden ? this._parseKesanMessages(kesanMsgArr) : [];

    // 9. Kriteria Juri
    const kriteriaJuri = this._parseKriteriaJuri(kriteriaArr);

    // 10. Skor Grup (kalkulasi)
    const { skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail } = this._calculateSkorGrup(skorArr, kriteriaJuri);

    // 11. Pembagian menu masak
    const masak = this._parseMasak(all[this.MASAK_NODE]);

    return { participants, config, rundown, ovtSoalList, ovtSubmitList, ovtReviewMap, anonMessages, kesanMessages, kriteriaJuri, skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail, masak };
  },

  // -------- DATA PARSERS --------
  _parseParticipants(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      id: (item.Warna || '') + (item.No_Gelang || ''),
      key: item._key || '',
      type: item.Warna || '',
      num: item.No_Gelang ? item.No_Gelang.toString() : '',
      group: item.Grup_ID || '',
      status: item.Status || ''
    }));
  },

  _parseConfig(data) {
    const defaultConfig = {
      title: "Acak Grup Event", subtitle: "Live System", totalBlue: 0, totalPink: 0, rule: 6,
      heroKicker: "GENERUS KULON PROGO", heroTitle: "GenAwards", heroDesc: "Pengajian Akhir Tahun 2026",
      excludeBlue: "", excludePink: "", includeBlue: "", includePink: "", removeBlue: "", removePink: "",
      dataVersion: 0, showRundown: true, showOverthink: false, showKesan: true, showJuri: false, showGrup: true,
      bukaGelang: false, logoHeader: "",
      shuffleMode: "BY_MEMBER_COUNT", targetGroupCount: 0
    };

    if (Array.isArray(data) && data.length > 0) {
      const c = data[0];
      return {
        totalBlue: c.Total_Biru || 0,
        totalPink: c.Total_Pink || 0,
        rule: c.Rule_Grup || 6,
        excludeBlue: c.Kecuali_Biru || "",
        excludePink: c.Kecuali_Pink || "",
        title: c.Judul_Event || "Acak Grup Event",
        subtitle: c.Sub_Judul !== undefined && c.Sub_Judul !== null ? c.Sub_Judul : "Live System",
        heroKicker: c.Hero_Kicker !== undefined && c.Hero_Kicker !== null ? c.Hero_Kicker : "GENERUS KULON PROGO",
        heroTitle: c.Hero_Judul !== undefined && c.Hero_Judul !== null ? c.Hero_Judul : "GenAwards",
        heroDesc: c.Hero_Desc !== undefined && c.Hero_Desc !== null ? c.Hero_Desc : "Pengajian Akhir Tahun 2026",
        includeBlue: c.Tambah_Biru || "",
        includePink: c.Tambah_Pink || "",
        removeBlue: c.Kurangi_Biru || "",
        removePink: c.Kurangi_Pink || "",
        dataVersion: c.Data_Version ? parseInt(c.Data_Version) : 0,
        showRundown: c.Show_Rundown !== false && c.Show_Rundown !== "false",
        showOverthink: c.Show_Overthink === true || c.Show_Overthink === "true",
        shuffleMode: c.Shuffle_Mode || "BY_MEMBER_COUNT",
        targetGroupCount: c.Target_Group_Count ? parseInt(c.Target_Group_Count, 10) : 0,
        showKesan: c.Show_Kesan !== false && c.Show_Kesan !== "false",
        showJuri: c.Show_Juri === true || c.Show_Juri === "true",
        showGrup: c.Show_Grup !== false && c.Show_Grup !== "false",
        bukaGelang: c.Buka_Gelang === true || c.Buka_Gelang === "true",
        logoHeader: c.Logo_Header || "",
        judulAnon: c.Judul_Anon || "Anonymous For You",
        deskripsiAnon: c.Deskripsi_Anon || "Tulis pesan anonim buat siapapun, pastikan isi untuk siapa dan kelompok mana",
        judulKesan: c.Judul_Kesan || "Kesan Pesan Anonim",
        deskripsiKesan: c.Deskripsi_Kesan || "Tulis pesan anonim rahasia berupa kesan saran kritik tanggapan solusi terkait acara Skena ini, diharap berupa saran atau solusi membangun untuk evaluasi kegiatan selanjutnya. Alhamdulillah jaza kumullahukhoiro udah ikut udah dateng dan mensukseskan acara ini, ditunggu kegiatan seruu selanjutnya.."
      };
    }
    return defaultConfig;
  },

  _parseRundown(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      day: item.Hari || "",
      time: item.Waktu || "",
      activity: item.Aktivitas || "",
      done: item.Done === true || item.Done === "true"
    }));
  },

  _parseOvtSoal(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      id: item.ID_Cerita ? item.ID_Cerita.toString() : "",
      story: item.Isi_Cerita || "",
      q1: item.Soal_1 || "",
      q2: item.Soal_2 || "",
      q3: item.Soal_3 || ""
    }));
  },

  _parseOvtSubmit(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      key: item._key || "",
      timestamp: item.Timestamp || "",
      groupName: item.Grup_ID || "",
      membersString: item.Daftar_Anggota || "",
      storyId: item.ID_Cerita ? item.ID_Cerita.toString() : "",
      story: item.Isi_Cerita || "",
      a1: item.Tanggapan_Q1 || "",
      a2: item.Tanggapan_Q2 || "",
      a3: item.Tanggapan_Q3 || "",
      mantepCount: parseInt(item.Mantep_Count || 0, 10) || 0
    }));
  },

  _getOvtReviewMap(entries) {
    const map = {};
    if (Array.isArray(entries)) {
      entries.forEach(item => {
        const groupName = item.Grup_ID || "";
        if (!groupName) return;
        map[groupName] = (map[groupName] || 0) + (parseInt(item.Mantep_Count || 0, 10) || 0);
      });
    }
    return map;
  },

  _parseAnonMessages(data, includeHidden) {
    if (!Array.isArray(data)) return [];
    const messages = [];

    data.forEach(item => {
      const id = item.Message_Id ? item.Message_Id.toString() : "";
      const target = item.Target || "";
      const message = item.Message || "";
      const hidden = item.Hidden === true || item.Hidden === "true" || item.Hidden === true;

      if (!id || !target || !message) return;
      if (hidden && !includeHidden) return;

      const rawTs = item.Timestamp;
      const timestamp = rawTs ? new Date(rawTs).getTime() : 0;
      const bandColor = item.Band_Color ? item.Band_Color.toString() : "";

      // Cie_Count disimpan langsung di pesan (angka hasil hitung),
      // bukan dihitung ulang dari log klik yang terus membesar.
      messages.push({
        id: id,
        key: item._key || "",
        timestamp: isNaN(timestamp) ? 0 : timestamp,
        target: target,
        message: message,
        bandColor: bandColor,
        cieCount: parseInt(item.Cie_Count || 0, 10) || 0,
        hidden: hidden
      });
    });

    return messages;
  },

  _parseKesanMessages(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => {
      const id = item.Message_Id ? item.Message_Id.toString() : "";
      const message = item.Message || "";
      if (!id || !message) return null;
      const rawTs = item.Timestamp;
      const timestamp = rawTs ? new Date(rawTs).getTime() : 0;
      return {
        id: id,
        timestamp: isNaN(timestamp) ? 0 : timestamp,
        message: message,
        favorite: item.Favorite === true || item.Favorite === "true"
      };
    }).filter(Boolean);
  },

  _parseKriteriaJuri(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      id: item.ID ? item.ID.toString() : "",
      name: item["Nama Kriteria"] || item.Nama_Kriteria || "",
      weight: parseFloat(item["Bobot (%)"] || item.Bobot_Persen || 0) || 0
    }));
  },

  _calculateSkorGrup(skorData, kriteriaJuri) {
    const skorGrup = {};
    const skorGrupDetail = {};
    const skorGrupJuriMap = {};
    const skorGrupJuriDetail = {};
    if (!skorData || !skorData.length || kriteriaJuri.length === 0) return { skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail };

    const juriScores = {};
    const kritScores = {};
    skorData.forEach(item => {
      const grup = item.Grub ? item.Grub.toString() : "";
      const juri = item["Email Juri"] ? item["Email Juri"].toString() : "";
      const juriNama = item["Nama Juri"] ? item["Nama Juri"].toString() : juri;
      const kritId = item["ID Kriteria"] ? item["ID Kriteria"].toString() : "";
      const nilai = parseFloat(item.Nilai) || 0;

      if (!juriScores[grup]) juriScores[grup] = {};
      if (!juriScores[grup][juri]) juriScores[grup][juri] = 0;

      if (!kritScores[grup]) kritScores[grup] = {};
      if (!kritScores[grup][kritId]) kritScores[grup][kritId] = { total: 0, count: 0 };

      if (!skorGrupJuriMap[grup]) skorGrupJuriMap[grup] = [];
      if (!skorGrupJuriMap[grup].includes(juri)) skorGrupJuriMap[grup].push(juri);

      if (!skorGrupJuriDetail[grup]) skorGrupJuriDetail[grup] = {};
      if (!skorGrupJuriDetail[grup][juri]) skorGrupJuriDetail[grup][juri] = { nama: juriNama, krit: {}, total: 0 };

      const krit = kriteriaJuri.find(k => k.id === kritId);
      if (krit) {
        juriScores[grup][juri] += (nilai * krit.weight / 100);
        kritScores[grup][kritId].total += nilai;
        kritScores[grup][kritId].count++;
        skorGrupJuriDetail[grup][juri].krit[kritId] = nilai;
        skorGrupJuriDetail[grup][juri].total += (nilai * krit.weight / 100);
      }
    });

    for (let grup in juriScores) {
      let total = 0;
      let juriCount = 0;
      for (let juri in juriScores[grup]) {
        total += juriScores[grup][juri];
        juriCount++;
      }
      skorGrup[grup] = juriCount > 0 ? parseFloat((total / juriCount).toFixed(2)) : 0;

      if (kritScores[grup]) {
        skorGrupDetail[grup] = {};
        for (let kritId in kritScores[grup]) {
          const k = kritScores[grup][kritId];
          const krit = kriteriaJuri.find(kk => kk.id === kritId);
          skorGrupDetail[grup][kritId] = {
            avg: k.count > 0 ? parseFloat((k.total / k.count).toFixed(2)) : 0,
            name: krit ? krit.name : "",
            weight: krit ? krit.weight : 0
          };
        }
      }

      if (skorGrupJuriDetail[grup]) {
        for (let juri in skorGrupJuriDetail[grup]) {
          skorGrupJuriDetail[grup][juri].total = parseFloat(skorGrupJuriDetail[grup][juri].total.toFixed(2));
        }
      }
    }

    return { skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail };
  },

  // -------- AUTHENTICATION --------
  async _verifyCredentials(email, password) {
    const emailStr = email.toString().trim().toLowerCase();
    const passStr = password.toString();
    const cacheKey = emailStr + '\u0000' + passStr;

    // Cache singkat: password/role jarang berubah, sedangkan refresh
    // admin/juri sering. Tidak disimpan ke disk, hanya di memori tab ini.
    try {
      const cached = this._authCache.get(cacheKey);
      if (cached && (Date.now() - cached.at) < this.AUTH_CACHE_MS) return cached.user;
    } catch (e) { /* diabaikan */ }

    const users = await this._once('Akun_Pengguna');
    if (!users) return null;

    const userArr = Object.keys(users).map(k => users[k]);
    for (let user of userArr) {
      if (user.Email && user.Email.toString().trim().toLowerCase() === emailStr && 
          user.Password && user.Password.toString() === passStr) {
        try { this._authCache.set(cacheKey, { user: user, at: Date.now() }); } catch (e) { /* diabaikan */ }
        return user;
      }
    }
    return null;
  },

  async login(email, password) {
    try {
      // Firebase Auth hanya dicoba untuk alamat email yang benar-benar valid.
      // Akun PAT memakai username biasa (tanpa "@"), jadi memanggil Firebase
      // Auth akan selalu gagal dan memunculkan error di konsol.
      let firebaseUser = null;
      const emailStr = String(email || "").trim();
      const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailStr);
      if (looksLikeEmail) {
        try {
          const result = await auth.signInWithEmailAndPassword(emailStr, password);
          firebaseUser = result.user;
        } catch (e) {
          // Fallback ke kredensial database.
        }
      }

      const user = await this._verifyCredentials(email, password);
      if (!user) {
        return { status: "error", message: "Username atau Password Salah" };
      }

      const role = user.Role ? user.Role.toString().toLowerCase() : "";

      return {
        status: "success",
        message: "Login Berhasil",
        role: role,
        email: email
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async checkPassword(email, password) {
    return this.login(email, password);
  },

  async updateAkun(index, data) {
    await this._set(`Akun_Pengguna/${index}`, data);
    try { this._authCache.clear(); } catch (e) { /* diabaikan */ }
    return { status: "success" };
  },

  async updateAkunNama(email, nama) {
    const users = await this._once('Akun_Pengguna');
    if (!users) return { status: "error", message: "Akun tidak ditemukan" };
    const key = Object.keys(users).find(k => users[k].Email && users[k].Email.toString().trim().toLowerCase() === email.toString().trim().toLowerCase());
    if (!key) return { status: "error", message: "Akun tidak ditemukan" };
    await this._update(`Akun_Pengguna/${key}`, { Nama: nama });
    return { status: "success" };
  },

  // -------- OVT (OVERMIND) --------
  async submitOvtJawaban(submitData) {
    try {
      if (!submitData || !submitData.groupName || !Array.isArray(submitData.members) || !Array.isArray(submitData.answers) || submitData.answers.length === 0) {
        return { status: "error", message: "Data jawaban tidak lengkap." };
      }

      const groupName = submitData.groupName.toString();
      const participants = await this._once('Hasil_Acak');
      const groupExists = this._checkGroupExists(participants, groupName);
      if (!groupExists) {
        return { status: "error", message: "Nama grup tidak valid." };
      }

      const timestamp = this._timestamp();
      const anggotaString = submitData.members
        .filter(m => m && m.name)
        .map(m => `${m.name} (${m.kelompok || m.gender || "-"})`)
        .join(", ");

      const invalidMember = submitData.members.some(m => {
        if (!m) return false;
        const name = m.name ? m.name.toString().trim() : "";
        return name && !m.kelompok && !m.gender;
      });
      if (invalidMember) {
        return { status: "error", message: "Pilih kelompok untuk setiap nama yang diisi." };
      }

      const invalidAnswer = submitData.answers.some(ans => {
        if (!ans || !ans.id || !ans.story) return true;
        return [ans.a1, ans.a2, ans.a3].some(value => !value || value.toString().trim().length < 150);
      });
      if (invalidAnswer) {
        return { status: "error", message: "Semua jawaban wajib diisi minimal 150 karakter." };
      }

      // Get story from soal
      const ovtSoal = await this._once('Ovt_Soal');
      const storyItem = this._findById(ovtSoal, 'ID_Cerita', submitData.answers[0].id);

      const newEntry = {
        Timestamp: timestamp,
        Grup_ID: groupName,
        Daftar_Anggota: anggotaString,
        ID_Cerita: submitData.answers[0].id,
        Isi_Cerita: storyItem ? (storyItem.Isi_Cerita || "") : (submitData.answers[0].story || ""),
        Tanggapan_Q1: submitData.answers[0].a1,
        Tanggapan_Q2: submitData.answers[0].a2,
        Tanggapan_Q3: submitData.answers[0].a3
      };

      await this._push('Ovt_Submit', newEntry);
      this._updateDataVersion();

      return { status: "success", message: "Jawaban Overthink Kelompok berhasil dikirim!" };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  _checkGroupExists(participants, groupName) {
    if (!participants) return false;
    const arr = Object.keys(participants).map(k => participants[k]);
    return arr.some(p => p.Grup_ID === groupName && p.Status !== "Panitia");
  },

  _findById(data, idField, id) {
    if (!data) return null;
    const arr = Object.keys(data).map(k => data[k]);
    return arr.find(item => item[idField] && item[idField].toString() === id.toString()) || null;
  },

  // -------- MANTEP --------
  async incrementMantep(groupName, clientId) {
    try {
      if (!groupName) return { status: "error", message: "Nama grup kosong" };
      if (!clientId) return { status: "error", message: "Client ID kosong. Muat ulang halaman." };

      // Cari jawaban kelompok yang dituju (hanya node Ovt_Submit, ±2 KB).
      const ovtSubmit = await this._once('Ovt_Submit');
      const submitKey = this._findOvtSubmitKey(ovtSubmit, groupName);
      if (!submitKey) {
        return { status: "error", message: "Grup belum punya jawaban untuk diberi MANTEP." };
      }

      const now = Date.now();
      const cooldownPath = 'Ovt_Mantep_Cooldown/' + this._safeKey(clientId);
      const cooldownUntil = parseInt(await this._once(cooldownPath), 10) || 0;
      if (cooldownUntil > now) {
        return { status: "error", message: "Perangkat ini sudah memberi MANTEP. Tunggu 5 menit.", cooldownUntil: cooldownUntil };
      }

      const countRef = this._ref('Ovt_Submit/' + submitKey + '/Mantep_Count');
      const tx = await countRef.transaction(cur => (parseInt(cur, 10) || 0) + 1);
      const currentCount = (tx && tx.snapshot && (parseInt(tx.snapshot.val(), 10) || 0)) || 0;

      await this._set(cooldownPath, now + this.MANTEP_COOLDOWN_MS);
      this._updateDataVersionThrottled();

      return {
        status: "success",
        message: "Apresiasi Mantep berhasil ditambahkan!",
        currentCount: currentCount,
        cooldownUntil: now + this.MANTEP_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  _findOvtSubmitKey(ovtSubmit, groupName) {
    if (!ovtSubmit) return null;
    return Object.keys(ovtSubmit).find(k => ovtSubmit[k] && ovtSubmit[k].Grup_ID === groupName) || null;
  },

  // -------- ANON MESSAGES --------
  async submitAnonMessage(anonData) {
    try {
      const target = anonData && anonData.target ? anonData.target.toString().trim() : "";
      const message = anonData && anonData.message ? anonData.message.toString().trim() : "";
      const clientId = anonData && anonData.clientId ? anonData.clientId.toString() : "";
      const rawBandColor = anonData && anonData.bandColor ? anonData.bandColor.toString().trim() : "";
      const bandColor = /^pink$/i.test(rawBandColor) ? "Pink" : (/^biru$/i.test(rawBandColor) ? "Biru" : "");

      if (!target) return { status: "error", message: "Tujuan wajib diisi." };
      if (!clientId) return { status: "error", message: "Client ID kosong. Muat ulang halaman." };
      if (message.length < this.ANON_MESSAGE_MIN_LENGTH) return { status: "error", message: "Pesan wajib minimal 50 karakter." };

      const now = Date.now();
      const anonMessages = await this._once('Anon_Message') || {};
      const cooldownUntil = this._getRecentCooldown(anonMessages, 'Client_Id', null, clientId, this.SUBMIT_MESSAGE_COOLDOWN_MS, now);
      if (cooldownUntil > now) {
        return { status: "error", message: "Perangkat ini baru saja mengirim pesan. Tunggu 1 menit.", cooldownUntil: cooldownUntil };
      }

      const messageId = this._generateId("ANON");
      const entry = {
        Timestamp: this._timestamp(),
        Message_Id: messageId,
        Target: target,
        Message: message,
        Client_Id: clientId,
        Hidden: false
      };
      if (bandColor) entry.Band_Color = bandColor;

      await this._push('Anon_Message', entry);
      this._updateDataVersionThrottled();

      return {
        status: "success",
        message: "Pesan anonim berhasil dikirim!",
        item: {
          id: messageId,
          timestamp: now,
          target: target,
          message: message,
          bandColor: bandColor,
          cieCount: 0
        },
        cooldownUntil: now + this.SUBMIT_MESSAGE_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async anonCieIncrement(messageId, clientId, messageKey) {
    try {
      if (!messageId) return { status: "error", message: "ID pesan kosong." };
      if (!clientId) return { status: "error", message: "Client ID kosong. Muat ulang halaman." };

      // Cari node pesan. Kalau UI sudah mengirim key, cukup baca satu pesan
      // (ratusan byte), bukan seluruh daftar + log klik.
      const resolved = await this._resolveAnonMessage(messageId, messageKey);
      if (!resolved) return { status: "error", message: "Pesan tidak ditemukan." };

      const now = Date.now();
      const cooldownPath = 'Anon_Cie_Cooldown/' + this._safeKey(messageId) + '/' + this._safeKey(clientId);
      const cooldownUntil = parseInt(await this._once(cooldownPath), 10) || 0;
      if (cooldownUntil > now) {
        return { status: "error", message: "Perangkat ini sudah memberi AUW. Tunggu 5 menit.", cooldownUntil: cooldownUntil };
      }

      // Tambah counter langsung di pesan, atomik (aman saat banyak orang klik bersamaan).
      const countRef = this._ref('Anon_Message/' + resolved.key + '/Cie_Count');
      const tx = await countRef.transaction(cur => (parseInt(cur, 10) || 0) + 1);
      const currentCount = (tx && tx.snapshot && (parseInt(tx.snapshot.val(), 10) || 0)) || 0;

      await this._set(cooldownPath, now + this.ANON_CIE_COOLDOWN_MS);
      this._updateDataVersionThrottled();

      return {
        status: "success",
        message: "Auw berhasil ditambahkan!",
        currentCount: currentCount,
        cooldownUntil: now + this.ANON_CIE_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // Cari node pesan anonim berdasarkan Message_Id.
  async _resolveAnonMessage(messageId, messageKey) {
    if (messageKey) {
      const node = await this._once('Anon_Message/' + messageKey);
      if (node && String(node.Message_Id) === String(messageId) && !node.Hidden) {
        return { key: messageKey, node: node };
      }
    }
    const all = await this._once('Anon_Message') || {};
    const key = Object.keys(all).find(k => all[k] && String(all[k].Message_Id) === String(messageId) && !all[k].Hidden);
    return key ? { key: key, node: all[key] } : null;
  },

  // RTDB tidak mengizinkan karakter . # $ [ ] / di nama key.
  _safeKey(value) {
    return String(value || '').replace(/[.#$\[\]\/\u0000-\u001F\u007F]/g, '_');
  },

  async deleteAnonMessage(messageId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await this._ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await this._ref(`Anon_Message/${foundKey}`).remove();
      this._updateDataVersion();
      return { status: "success", message: "Pesan berhasil dihapus." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async clearAllAnonMessages(email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      await this._ref('Anon_Message').remove();
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Semua pesan anon berhasil dihapus!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async hideAnonMessage(messageId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      // Find and update the message
      const snapshot = await this._ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }

      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await this._ref(`Anon_Message/${foundKey}/Hidden`).set(true);
      this._updateDataVersion();

      return { status: "success", message: "Pesan berhasil disembunyikan." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async unhideAnonMessage(messageId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      // Find and update the message
      const snapshot = await this._ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }

      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await this._ref(`Anon_Message/${foundKey}/Hidden`).set(false);
      this._updateDataVersion();

      return { status: "success", message: "Pesan berhasil ditampilkan kembali." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async updateAnonMessage(messageId, data, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") return { status: "error", message: "Unauthorized" };
      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await this._ref('Anon_Message').once('value');
      const all = snapshot.val() || {};
      let foundKey = null;
      for (let key in all) {
        if (all[key].Message_Id === messageId) { foundKey = key; break; }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      const updates = {};
      if (data.target !== undefined) updates['Target'] = data.target;
      if (data.message !== undefined) updates['Message'] = data.message;
      await this._ref(`Anon_Message/${foundKey}`).update(updates);
      this._updateDataVersion();
      return { status: "success", message: "Pesan berhasil diperbarui." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  _anonMessageExists(anonMessages, messageId) {
    const arr = Object.keys(anonMessages).map(k => anonMessages[k]);
    return arr.some(item => item.Message_Id === messageId && !item.Hidden);
  },
  // -------- KESAN MESSAGES --------
  async submitKesanMessage(kesanData) {
    try {
      const message = kesanData && kesanData.message ? kesanData.message.toString().trim() : "";
      const clientId = kesanData && kesanData.clientId ? kesanData.clientId.toString() : "";

      if (!clientId) return { status: "error", message: "Client ID kosong. Muat ulang halaman." };
      if (message.length < this.KESAN_MESSAGE_MIN_LENGTH) return { status: "error", message: "Pesan wajib minimal 50 karakter." };

      const now = Date.now();
      const kesanMessages = await this._once('Kesan_Message') || {};
      const cooldownUntil = this._getRecentCooldown(kesanMessages, 'Client_Id', null, clientId, this.SUBMIT_MESSAGE_COOLDOWN_MS, now);
      if (cooldownUntil > now) {
        return { status: "error", message: "Perangkat ini baru saja mengirim kesan. Tunggu 1 menit.", cooldownUntil: cooldownUntil };
      }

      const messageId = this._generateId("KESAN");
      const entry = {
        Timestamp: this._timestamp(),
        Message_Id: messageId,
        Message: message,
        Client_Id: clientId,
        Favorite: false
      };

      await this._push('Kesan_Message', entry);
      this._updateDataVersionThrottled();

      return {
        status: "success",
        message: "Kesan pesan berhasil dikirim!",
        cooldownUntil: now + this.SUBMIT_MESSAGE_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async deleteKesanMessage(messageId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await this._ref('Kesan_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await this._ref(`Kesan_Message/${foundKey}`).remove();
      this._updateDataVersion();
      return { status: "success", message: "Kesan berhasil dihapus." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async clearAllKesanMessages(email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      await this._ref('Kesan_Message').remove();
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Semua pesan kesan berhasil dihapus!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async favoriteKesanMessage(messageId, favorite, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await this._ref('Kesan_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }

      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      const isFavorite = favorite === true || favorite === "true";
      await this._ref(`Kesan_Message/${foundKey}/Favorite`).set(isFavorite);
      this._updateDataVersion();

      return { status: "success", message: "Favorite kesan berhasil diperbarui.", favorite: isFavorite };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async updateKesanMessage(messageId, message, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") return { status: "error", message: "Unauthorized" };
      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await this._ref('Kesan_Message').once('value');
      const all = snapshot.val() || {};
      let foundKey = null;
      for (let key in all) {
        if (all[key].Message_Id === messageId) { foundKey = key; break; }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await this._ref(`Kesan_Message/${foundKey}/Message`).set(message);
      this._updateDataVersion();
      return { status: "success", message: "Kesan berhasil diperbarui." };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- CONFIG --------
  async saveTitleOnly(title, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        await this._ref(`Config/${configKey}/Judul_Event`).set(title || "Acak Grup Event");
      }
      
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Judul Event berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async saveSubtitleOnly(subtitle, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        await this._ref(`Config/${configKey}/Sub_Judul`).set(subtitle || "");
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Subjudul berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // Simpan / hapus logo header (data URL). Dibatasi agar node Config tidak membengkak.
  async saveLogoOnly(logoDataUrl, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const value = typeof logoDataUrl === "string" ? logoDataUrl : "";
      if (value.length > 900000) {
        return { status: "error", message: "Logo terlalu besar. Gunakan SVG atau gambar yang lebih kecil." };
      }

      const configKey = await this._configKey();

      if (configKey) {
        if (value) await this._ref(`Config/${configKey}/Logo_Header`).set(value);
        else await this._ref(`Config/${configKey}/Logo_Header`).remove();
      }

      const newVer = await this._updateDataVersionAndReturn();
      return {
        status: "success",
        message: value ? "Logo header berhasil diperbarui!" : "Logo header dihapus.",
        dataVersion: newVer
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async saveHeroOnly(kicker, title, desc, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        await this._ref(`Config/${configKey}`).update({
          Hero_Kicker: kicker || "",
          Hero_Judul: title || "",
          Hero_Desc: desc || ""
        });
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Kartu utama berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async saveVisibility(config, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        const updates = {
          Show_Rundown: config.showRundown,
          Show_Overthink: config.showOverthink,
          Show_Kesan: config.showKesan,
          Show_Juri: config.showJuri,
          Show_Grup: config.showGrup,
          Buka_Gelang: config.bukaGelang === true
        };
        await this._ref(`Config/${configKey}`).update(updates);
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Visibilitas tab berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async saveAnonBanner(config, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        const updates = {
          Judul_Anon: config.judulAnon,
          Deskripsi_Anon: config.deskripsiAnon
        };
        await this._ref(`Config/${configKey}`).update(updates);
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Banner Anon berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async saveKesanBanner(config, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const configKey = await this._configKey();

      if (configKey) {
        const updates = {
          Judul_Kesan: config.judulKesan,
          Deskripsi_Kesan: config.deskripsiKesan
        };
        await this._ref(`Config/${configKey}`).update(updates);
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Banner Kesan berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- KRITERIA JURI --------
  async crudKriteriaJuri(subAction, kriteriaData, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      if (subAction === "SAVE") {
        if (kriteriaData.id) {
          // Update
          const snapshot = await this._ref('Kriteria_Juri').once('value');
          const data = snapshot.val() || {};
          let foundKey = null;
          for (let key in data) {
            if (data[key].ID === kriteriaData.id) {
              foundKey = key;
              break;
            }
          }
          if (foundKey) {
            await this._ref(`Kriteria_Juri/${foundKey}`).update({
              "Nama Kriteria": kriteriaData.name,
              "Bobot (%)": parseFloat(kriteriaData.weight) || 0
            });
          }
        } else {
          // Create
          const newId = "KRIT-" + Date.now();
          await this._push('Kriteria_Juri', {
            ID: newId,
            "Nama Kriteria": kriteriaData.name,
            "Bobot (%)": parseFloat(kriteriaData.weight) || 0
          });
        }
      } else if (subAction === "DELETE") {
        const snapshot = await this._ref('Kriteria_Juri').once('value');
        const data = snapshot.val() || {};
        let foundKey = null;
        for (let key in data) {
          if (data[key].ID === kriteriaData.id) {
            foundKey = key;
            break;
          }
        }
        if (foundKey) {
          await this._ref(`Kriteria_Juri/${foundKey}`).remove();
        }
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Kriteria Juri berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- SKOR JURI --------
  async submitSkorJuri(skorData, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || (user.Role !== "juri" && user.Role !== "admin")) {
        return { status: "error", message: "Unauthorized: Akses ditolak" };
      }

      const groupName = skorData.groupName.toString();
      const juriEmail = email.toString();
      const now = this._timestamp();

      // Pengaman juri per menu: bila pemetaan sudah diisi, juri hanya boleh
      // menilai grup yang menunya dipegangnya. Admin tetap boleh (cadangan).
      let masakParsed = null;
      try {
        const masakSnap = await this._ref(this.MASAK_NODE).once('value');
        masakParsed = this._parseMasak(masakSnap.val());
      } catch (e) { masakParsed = null; }
      if (masakParsed && masakParsed.juri.length && user.Role === 'juri') {
        const groupMenuId = this._masakMenuIdForGroup(masakParsed, groupName);
        const mine = masakParsed.juri.find(j =>
          j.email.toString().trim().toLowerCase() === juriEmail.trim().toLowerCase());
        if (!mine) {
          return { status: 'error', message: 'Anda belum ditugaskan ke menu mana pun.' };
        }
        if (!groupMenuId || mine.menuId !== groupMenuId) {
          return { status: 'error', message: 'Grup ini bukan bagian dari menu yang Anda nilai.' };
        }
      }

      // Ambil nama juri dari Akun_Pengguna
      let juriNama = juriEmail;
      try {
        const users = await this._once('Akun_Pengguna');
        if (users) {
          const userArr = Object.keys(users).map(k => users[k]);
          const found = userArr.find(u => u.Email && u.Email.toString().trim().toLowerCase() === juriEmail.trim().toLowerCase());
          if (found && found.Nama) juriNama = found.Nama.toString();
        }
      } catch (e) {}

      // Ganti nilai lama pengirim untuk grup ini (berlaku juga untuk admin)
      // supaya tidak ada nilai ganda saat admin mengisi sebagai cadangan.
      {
        const checkSnapshot = await this._ref('Skor_Juri').once('value');
        const checkData = checkSnapshot.val() || {};
        const deletePromises = [];
        for (let key in checkData) {
          if (checkData[key].Grub === groupName &&
              (checkData[key]["Email Juri"] || '').toString().trim().toLowerCase() === juriEmail.trim().toLowerCase()) {
            deletePromises.push(this._ref(`Skor_Juri/${key}`).remove());
          }
        }
        if (deletePromises.length) await Promise.all(deletePromises);
      }

      // Insert new scores
      const pushPromises = [];
      for (let kritId in skorData.scores) {
        const nilai = parseFloat(skorData.scores[kritId]) || 0;
        const entry = {
          Timestamp: now,
          Grub: groupName,
          "Email Juri": juriEmail,
          "Nama Juri": juriNama,
          "ID Kriteria": kritId,
          Nilai: nilai
        };
        pushPromises.push(this._push('Skor_Juri', entry));
      }
      await Promise.all(pushPromises);

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Skor berhasil disimpan!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async deleteGroupScores(groupName, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const snapshot = await this._ref('Skor_Juri').once('value');
      const data = snapshot.val() || {};
      const deletePromises = [];
      for (let key in data) {
        if (data[key].Grub === groupName) {
          deletePromises.push(this._ref(`Skor_Juri/${key}`).remove());
        }
      }
      await Promise.all(deletePromises);

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Skor grup berhasil dihapus!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- RUNDOWN --------
  async saveRundown(rundownArray, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      // Delete all existing rundown
      await this._ref('Rundown').remove();

      const promises = rundownArray.map(item => {
        return this._push('Rundown', {
          Hari: item.day || "",
          Waktu: item.time || "",
          Aktivitas: item.activity || "",
          Done: item.done === true || item.done === "true"
        });
      });
      await Promise.all(promises);

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Rundown berhasil disimpan!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async addRundownThread(email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const newThread = {
        Hari: "",
        Waktu: "",
        Aktivitas: "",
        Done: false
      };

      await this._push('Rundown', newThread);
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Utas rundown berhasil ditambahkan!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async deleteRundownThread(threadIndex, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const snapshot = await this._ref('Rundown').once('value');
      const data = snapshot.val() || {};
      const keys = Object.keys(data);
      
      if (threadIndex < 0 || threadIndex >= keys.length) {
        return { status: "error", message: "Indeks utas tidak valid." };
      }

      const keyToDelete = keys[threadIndex];
      await this._ref(`Rundown/${keyToDelete}`).remove();
      
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Utas rundown berhasil dihapus!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async clearAllRundown(email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      await this._ref('Rundown').remove();
      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Semua utas rundown berhasil dihapus!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- OVT SOAL (CRUD) --------
  async crudOvtSoal(subAction, soalData, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      if (subAction === "SAVE") {
        if (soalData.id) {
          // Update existing
          const snapshot = await this._ref('Ovt_Soal').once('value');
          const data = snapshot.val() || {};
          let foundKey = null;
          for (let key in data) {
            if (data[key].ID_Cerita === soalData.id) {
              foundKey = key;
              break;
            }
          }
          if (foundKey) {
            const updates = {
              Isi_Cerita: soalData.story || "",
              Soal_1: soalData.q1 || "",
              Soal_2: soalData.q2 || "",
              Soal_3: soalData.q3 || ""
            };
            // Also check if ID field exists
            if (data[foundKey]["ID_Cerita"] !== undefined) {
              await this._ref(`Ovt_Soal/${foundKey}`).update(updates);
            }
          }
        } else {
          // Create new
          const newId = "OVT-" + Date.now();
          await this._push('Ovt_Soal', {
            ID_Cerita: newId,
            Isi_Cerita: soalData.story || "",
            Soal_1: soalData.q1 || "",
            Soal_2: soalData.q2 || "",
            Soal_3: soalData.q3 || ""
          });
        }
      } else if (subAction === "DELETE") {
        const snapshot = await this._ref('Ovt_Soal').once('value');
        const data = snapshot.val() || {};
        let foundKey = null;
        for (let key in data) {
          if (data[key].ID_Cerita === soalData.id) {
            foundKey = key;
            break;
          }
        }
        if (foundKey) {
          await this._ref(`Ovt_Soal/${foundKey}`).remove();
        }
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Bank Soal Overthink berhasil diperbarui!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- GENERATE (SHUFFLE) --------
  async generateGroups(config, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      // Akun layanan panitia umum hanya untuk operasi terbatas (baca kesan,
      // sesi admin Instan); mengacak & menyimpan grup baru khusus admin.
      if (String(user.Email || "").trim().toLowerCase() === "panitia") {
        return { status: "error", message: "Hanya admin yang bisa mengacak kelompok." };
      }

      const totalBlue = this._toNonNegativeInt(config.totalBlue, 0);
      const totalPink = this._toNonNegativeInt(config.totalPink, 0);
      const targetPerGroup = this._toPositiveInt(config.rule, 6);
      const shuffleMode = config.shuffleMode || "BY_MEMBER_COUNT";
      const targetGroupCount = this._toPositiveInt(config.targetGroupCount, 1);
      const title = config.title || "Acak Grup Event";

      const exclBlue = this._parseNumberList(config.excludeBlue);
      const exclPink = this._parseNumberList(config.excludePink);
      const inclBlue = this._parseNumberList(config.includeBlue);
      const inclPink = this._parseNumberList(config.includePink);
      const remBlue = this._parseNumberList(config.removeBlue);
      const remPink = this._parseNumberList(config.removePink);

      let participantsBlue = [];
      let participantsPink = [];
      let panitiaList = [];

      for (let i = 1; i <= totalBlue; i++) {
        let numStr = i.toString().padStart(2, '0');
        if (remBlue.includes(numStr)) {
          continue;
        } else if (exclBlue.includes(numStr)) {
          panitiaList.push({ No_Gelang: parseInt(numStr, 10), Warna: "Biru", Gender: "Putra", Grup_ID: "PANITIA", Status: "Panitia" });
        } else {
          participantsBlue.push({ num: numStr, type: "Biru", gender: "Putra" });
        }
      }
      inclBlue.forEach(numStr => {
        if (numStr && !participantsBlue.some(p => p.num === numStr) && !exclBlue.includes(numStr) && !remBlue.includes(numStr)) {
          participantsBlue.push({ num: numStr, type: "Biru", gender: "Putra" });
        }
      });

      for (let i = 1; i <= totalPink; i++) {
        let numStr = i.toString().padStart(2, '0');
        if (remPink.includes(numStr)) {
          continue;
        } else if (exclPink.includes(numStr)) {
          panitiaList.push({ No_Gelang: parseInt(numStr, 10), Warna: "Pink", Gender: "Putri", Grup_ID: "PANITIA", Status: "Panitia" });
        } else {
          participantsPink.push({ num: numStr, type: "Pink", gender: "Putri" });
        }
      }
      inclPink.forEach(numStr => {
        if (numStr && !participantsPink.some(p => p.num === numStr) && !exclPink.includes(numStr) && !remPink.includes(numStr)) {
          participantsPink.push({ num: numStr, type: "Pink", gender: "Putri" });
        }
      });

      this._shuffleArray(participantsBlue);
      this._shuffleArray(participantsPink);

      const totalPesertaMurni = participantsBlue.length + participantsPink.length;
      if (totalPesertaMurni === 0) return { status: "error", message: "Tidak ada peserta" };

      let baseGroupCount = shuffleMode === "BY_GROUP_COUNT"
        ? Math.min(totalPesertaMurni, targetGroupCount)
        : Math.max(1, Math.floor(totalPesertaMurni / targetPerGroup));
      let sisaPeserta = totalPesertaMurni % baseGroupCount;
      const baseCapacity = Math.floor(totalPesertaMurni / baseGroupCount);

      const groups = [];
      for (let i = 1; i <= baseGroupCount; i++) {
        let capacity = shuffleMode === "BY_GROUP_COUNT"
          ? baseCapacity + (i <= sisaPeserta ? 1 : 0)
          : targetPerGroup + (i <= sisaPeserta ? 1 : 0);
        groups.push({ name: "Grup " + i, maxCapacity: capacity, members: [] });
      }

      let currentGroupIdx = 0;
      while (participantsBlue.length > 0) {
        let person = participantsBlue.pop();
        groups[currentGroupIdx].members.push(person);
        currentGroupIdx = (currentGroupIdx + 1) % groups.length;
      }

      for (let i = 0; i < groups.length; i++) {
        let remSpace = groups[i].maxCapacity - groups[i].members.length;
        for (let j = 0; j < remSpace; j++) {
          if (participantsPink.length > 0) groups[i].members.push(participantsPink.pop());
        }
      }

      while (participantsPink.length > 0) {
        let person = participantsPink.pop();
        groups.sort((a, b) => a.members.length - b.members.length);
        groups[0].members.push(person);
      }

      // Build final Hasil_Acak sebagai objek ber-key gelang (B-05, P-13).
      // Dengan key tetap ini, peserta cukup membaca satu baris (Hasil_Acak/B-05)
      // untuk tahu grupnya, tanpa mengunduh seluruh daftar dan tanpa node salinan.
      const finalRows = {};
      panitiaList.forEach(row => {
        finalRows[this._bandKey(row.Warna, row.No_Gelang)] = row;
      });
      groups.forEach(g => {
        g.members.forEach(p => {
          finalRows[this._bandKey(p.type, p.num)] = {
            No_Gelang: parseInt(p.num, 10),
            Warna: p.type,
            Gender: p.gender,
            Grup_ID: g.name,
            Status: "Peserta"
          };
        });
      });

      // Key Config dipakai untuk menyimpan hasil acak + setelan dalam satu
      // tulisan atomik. Tidak ada jeda "Hasil_Acak kosong" dan peserta tidak
      // sempat melihat data setengah jadi.
      const configKey = await this._configKey();

      const newVer = Date.now();
      const updates = { Hasil_Acak: finalRows };
      updates[this.VERSION_NODE] = newVer;
      if (configKey) {
        // Ditulis per field (bukan mengganti seluruh node Config) supaya logo,
        // judul Anon/Kesan, dan setelan lain tidak ikut terhapus.
        const configFields = {
          Total_Biru: totalBlue,
          Total_Pink: totalPink,
          Rule_Grup: targetPerGroup,
          Kecuali_Biru: config.excludeBlue || "",
          Kecuali_Pink: config.excludePink || "",
          Judul_Event: title,
          Tambah_Biru: config.includeBlue || "",
          Tambah_Pink: config.includePink || "",
          Kurangi_Biru: config.removeBlue || "",
          Kurangi_Pink: config.removePink || "",
          Data_Version: newVer,
          Show_Rundown: config.showRundown !== false,
          Show_Overthink: config.showOverthink === true,
          Shuffle_Mode: shuffleMode,
          Target_Group_Count: targetGroupCount,
          Show_Kesan: config.showKesan !== false,
          Show_Juri: config.showJuri === true,
          Show_Grup: config.showGrup !== false,
          Buka_Gelang: config.bukaGelang === true
        };
        Object.keys(configFields).forEach(field => {
          updates[`Config/${configKey}/${field}`] = configFields[field];
        });
      }
      await this._ref().update(updates);

      return { status: "success", message: "Berhasil mengacak kelompok!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- TAMBAH/KURANG GELANG MANUAL (SAAT ACARA BERLANGSUNG) --------
  // Admin memasukkan nomor gelang yang datang terlambat (tambah) atau pulang
  // duluan (kurang) tanpa mengacak ulang kelompok. Tambahan masuk ke grup
  // dengan warna itu paling sedikit (seri -> total anggota paling sedikit ->
  // nomor grup terkecil); anggota lain tidak berpindah. Config ikut
  // diselaraskan (Total/Tambah/Kurangi) supaya acak ulang berikutnya memakai
  // daftar ini: tambah ya tambah, kurang ya kurang.

  _manualBandInfo(colorInput, numInput) {
    const w = String(colorInput || '').trim();
    if (!/^(biru|pink|blue)$/i.test(w)) return { error: "Pilih warna gelang Biru atau Pink." };
    const color = w.toLowerCase() === 'pink' ? 'Pink' : 'Biru';
    const n = parseInt(String(numInput === undefined || numInput === null ? '' : numInput).replace(/\D/g, ''), 10);
    if (!n || n < 1 || n > 9999) return { error: "Nomor gelang belum diisi dengan benar." };
    return { color: color, num: n, numStr: this._bandKey(color, n).slice(2) };
  },

  _manualBandListText(list) {
    const uniq = [...new Set((list || []).filter(x => /^\d+$/.test(String(x))))];
    uniq.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    return uniq.join(",");
  },

  async addBandManual(colorInput, numInput, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") return { status: "error", message: "Unauthorized" };
      if (String(user.Email || "").trim().toLowerCase() === "panitia") {
        return { status: "error", message: "Hanya admin yang bisa menambah gelang." };
      }
      const info = this._manualBandInfo(colorInput, numInput);
      if (info.error) return { status: "error", message: info.error };
      const color = info.color, num = info.num, numStr = info.numStr;

      const rows = this._entries(await this._once('Hasil_Acak'));
      const existing = rows.find(r => String(r.Warna || '').toLowerCase() === color.toLowerCase() && parseInt(r.No_Gelang, 10) === num);
      if (existing) {
        const g = String(existing.Grup_ID || '').trim();
        if (g === 'PANITIA' || String(existing.Status || '').toLowerCase() === 'panitia') {
          return { status: "error", message: "Gelang " + color + " " + numStr + " sudah dipakai panitia." };
        }
        return { status: "error", message: "Gelang " + color + " " + numStr + " sudah ada di " + (g || 'grupnya') + "." };
      }

      const stats = {};
      rows.forEach(r => {
        const g = String(r.Grup_ID || '').trim();
        if (!g || g === 'PANITIA' || String(r.Status || '').toLowerCase() === 'panitia') return;
        if (!stats[g]) stats[g] = { name: g, Biru: 0, Pink: 0, total: 0 };
        const w = String(r.Warna || '').trim();
        if (w === 'Biru') stats[g].Biru++;
        else if (w === 'Pink') stats[g].Pink++;
        stats[g].total++;
      });
      const groupList = Object.values(stats);
      if (!groupList.length) return { status: "error", message: "Belum ada kelompok peserta. Acak kelompok dulu sebelum menambah gelang." };
      const groupIndex = (name) => {
        const m = String(name).match(/(\d+)\s*$/);
        return m ? parseInt(m[1], 10) : 9999;
      };
      groupList.sort((a, b) =>
        (a[color] - b[color]) ||
        (a.total - b.total) ||
        (groupIndex(a.name) - groupIndex(b.name)) ||
        a.name.localeCompare(b.name)
      );
      const chosen = groupList[0].name;

      const configArr = this._toArray(await this._once('Config'));
      const c = configArr[0] || {};
      const isBiru = color === 'Biru';
      const totalField = isBiru ? 'Total_Biru' : 'Total_Pink';
      const tambahField = isBiru ? 'Tambah_Biru' : 'Tambah_Pink';
      const kurangiField = isBiru ? 'Kurangi_Biru' : 'Kurangi_Pink';
      const total = this._toNonNegativeInt(c[totalField], 0);
      let newTotal = total;
      let tambahList = this._parseNumberList(c[tambahField]).filter(x => x !== numStr);
      if (num === total + 1) {
        newTotal = num;
      } else if (num > total) {
        tambahList.push(numStr);
      }
      const kurangiList = this._parseNumberList(c[kurangiField]).filter(x => x !== numStr);

      const newVer = Date.now();
      const key = this._bandKey(color, num);
      const updates = {};
      updates[`Hasil_Acak/${key}`] = {
        No_Gelang: num,
        Warna: color,
        Gender: color === 'Biru' ? 'Putra' : 'Putri',
        Grup_ID: chosen,
        Status: "Peserta"
      };
      updates[this.VERSION_NODE] = newVer;
      const configKey = await this._configKey();
      if (configKey) {
        updates[`Config/${configKey}/${totalField}`] = newTotal;
        updates[`Config/${configKey}/${tambahField}`] = this._manualBandListText(tambahList);
        updates[`Config/${configKey}/${kurangiField}`] = this._manualBandListText(kurangiList);
        updates[`Config/${configKey}/Data_Version`] = newVer;
      }
      await this._ref().update(updates);
      return { status: "success", message: "Gelang " + color + " " + numStr + " masuk " + chosen + ".", dataVersion: newVer, data: { color: color, num: String(num), key: key, group: chosen } };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async removeBandManual(colorInput, numInput, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") return { status: "error", message: "Unauthorized" };
      if (String(user.Email || "").trim().toLowerCase() === "panitia") {
        return { status: "error", message: "Hanya admin yang bisa mengurangi gelang." };
      }
      const info = this._manualBandInfo(colorInput, numInput);
      if (info.error) return { status: "error", message: info.error };
      const color = info.color, num = info.num, numStr = info.numStr;

      const rows = this._entries(await this._once('Hasil_Acak'));
      const existing = rows.find(r => String(r.Warna || '').toLowerCase() === color.toLowerCase() && parseInt(r.No_Gelang, 10) === num);
      if (!existing) return { status: "error", message: "Gelang " + color + " " + numStr + " tidak ditemukan." };
      const groupName = String(existing.Grup_ID || '').trim();
      if (groupName === 'PANITIA' || String(existing.Status || '').toLowerCase() === 'panitia') {
        return { status: "error", message: "Gelang " + color + " " + numStr + " adalah gelang panitia dan tidak bisa dihapus di sini." };
      }

      const configArr = this._toArray(await this._once('Config'));
      const c = configArr[0] || {};
      const isBiru = color === 'Biru';
      const tambahField = isBiru ? 'Tambah_Biru' : 'Tambah_Pink';
      const kurangiField = isBiru ? 'Kurangi_Biru' : 'Kurangi_Pink';
      const tambahList = this._parseNumberList(c[tambahField]).filter(x => x !== numStr);
      const kurangiList = this._parseNumberList(c[kurangiField]);
      kurangiList.push(numStr);

      const newVer = Date.now();
      const updates = {};
      updates[`Hasil_Acak/${existing._key}`] = null;
      updates[this.VERSION_NODE] = newVer;
      const configKey = await this._configKey();
      if (configKey) {
        updates[`Config/${configKey}/${tambahField}`] = this._manualBandListText(tambahList);
        updates[`Config/${configKey}/${kurangiField}`] = this._manualBandListText(kurangiList);
        updates[`Config/${configKey}/Data_Version`] = newVer;
      }
      await this._ref().update(updates);
      return { status: "success", message: "Gelang " + color + " " + numStr + " dihapus dari " + (groupName || 'grupnya') + ".", dataVersion: newVer, data: { color: color, num: String(num), group: groupName } };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- SWAP --------
  async swap(swapData, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const snapshot = await this._ref('Hasil_Acak').once('value');
      const data = snapshot.val() || {};
      let p1Key = null, p2Key = null;

      for (let key in data) {
        if (data[key].Warna === swapData.p1_type && data[key].No_Gelang.toString() === swapData.p1_num.toString()) p1Key = key;
        if (data[key].Warna === swapData.p2_type && data[key].No_Gelang.toString() === swapData.p2_num.toString()) p2Key = key;
      }

      if (!p1Key || !p2Key) return { status: "error", message: "Data tidak ditemukan" };

      const p1Group = data[p1Key].Grup_ID;
      const p2Group = data[p2Key].Grup_ID;
      
      // Satu tulisan atomik: dua baris peserta + versi data. Listener peserta
      // (Hasil_Acak/<key>) langsung menerima grup barunya tanpa data perantara.
      const newVer = Date.now();
      const updates = {};
      updates[`Hasil_Acak/${p1Key}/Grup_ID`] = p2Group;
      updates[`Hasil_Acak/${p2Key}/Grup_ID`] = p1Group;
      updates[this.VERSION_NODE] = newVer;
      const ckey = await this._configKey();
      if (ckey) updates[`Config/${ckey}/Data_Version`] = newVer;
      await this._ref().update(updates);

      return { status: "success", message: "Swap berhasil!", dataVersion: newVer };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- GELANG (IDENTITAS PESERTA) --------
  // Key tetap per gelang: "B-05" / "P-13". Dipakai sebagai key di Hasil_Acak
  // supaya satu peserta cukup membaca satu baris, dan grupnya tetap segar
  // walau pembagian diubah berkali-kali (tidak ada salinan yang bisa basi).
  _bandKey(warna, num) {
    const n = parseInt(num, 10);
    const nomor = isNaN(n) ? String(num || '').trim() : (n < 100 ? String(n).padStart(2, '0') : String(n));
    const w = String(warna || '').trim().toLowerCase();
    if (w === 'pink') return 'P-' + nomor;
    if (w === 'biru' || w === 'blue') return 'B-' + nomor;
    return '';
  },

  // Cari grup dari warna + nomor gelang. Jalur cepat: baca satu baris saja.
  // Data lama (key push) masih didukung lewat satu kali pindai penuh.
  async getBand(warna, num) {
    try {
      const n = parseInt(String(num === undefined || num === null ? '' : num).replace(/\D/g, ''), 10);
      if (!n || n < 1) return { status: "error", message: "Nomor gelang belum diisi dengan benar." };
      const w = String(warna || '').trim();
      if (!/^(biru|pink|blue)$/i.test(w)) return { status: "error", message: "Pilih warna gelang Biru atau Pink." };
      const color = w.toLowerCase() === 'pink' ? 'Pink' : 'Biru';
      const label = this._bandKey(color, n);

      let key = label;
      let row = await this._once('Hasil_Acak/' + key);
      if (!row) {
        const all = await this._once('Hasil_Acak');
        const found = Object.keys(all || {}).find(k => {
          const it = all[k] || {};
          return String(it.Warna || '').toLowerCase() === color.toLowerCase() &&
            parseInt(it.No_Gelang, 10) === n;
        });
        if (!found) {
          return { status: "error", message: `Gelang ${color} ${label.slice(2)} tidak ditemukan. Periksa warna dan nomornya.` };
        }
        key = found;
        row = all[found];
      }

      if (!row || !row.Grup_ID) {
        return { status: "error", message: "Gelang ini belum punya grup. Coba lagi setelah pengundian." };
      }

      return {
        status: "success",
        data: {
          color: color,
          num: String(n),
          key: key,
          group: row.Grup_ID,
          panitia: String(row.Status || '').toLowerCase() === 'panitia'
        }
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // Ikuti satu baris peserta saja. Dipakai agar peserta langsung tahu bila
  // grupnya ditukar, tanpa mengunduh ulang seluruh daftar.
  watchBand(key, onChange) {
    if (!key) return () => {};
    let lastJson = '';
    return this._watchPoll(10000, async () => {
      const row = await this._once('Hasil_Acak/' + key);
      let json = '';
      try { json = JSON.stringify(row); } catch (e) { json = ''; }
      if (json === lastJson) return;
      lastJson = json;
      onChange(row);
    });
  },

  // Rapikan key Hasil_Acak menjadi key gelang (B-05 / P-13) tanpa mengubah
  // pembagian grup. Cukup sekali; setelah itu lookup gelang hanya membaca
  // satu baris (±100 byte), bukan seluruh daftar peserta.
  async migrateBandKeys(email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }

      const rows = this._entries(await this._once('Hasil_Acak'));
      if (!rows.length) return { status: "error", message: "Data peserta masih kosong." };

      const keyed = {};
      const duplicates = [];
      rows.forEach(row => {
        const key = this._bandKey(row.Warna, row.No_Gelang);
        if (!key) return;
        if (keyed[key]) { duplicates.push(key); return; }
        const copy = Object.assign({}, row);
        delete copy._key;
        keyed[key] = copy;
      });

      const total = Object.keys(keyed).length;
      if (!total) return { status: "error", message: "Warna/nomor gelang tidak lengkap." };

      const newVer = Date.now();
      const updates = { Hasil_Acak: keyed };
      updates[this.VERSION_NODE] = newVer;
      const ckey = await this._configKey();
      if (ckey) updates[`Config/${ckey}/Data_Version`] = newVer;
      await this._ref().update(updates);

      return {
        status: "success",
        message: "Data gelang dirapikan (" + total + " baris). Pembagian grup tidak berubah.",
        duplicates: duplicates,
        dataVersion: newVer
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  // -------- COOLDOWN HELPERS --------
  _getRecentCooldown(data, clientIdField, extraField, clientId, cooldownMs, now) {
    if (!data || !clientId) return 0;
    const arr = Object.keys(data).map(k => data[k]);
    
    for (let i = arr.length - 1; i >= 0; i--) {
      const item = arr[i];
      const rowClientId = item[clientIdField] ? item[clientIdField].toString() : "";
      if (rowClientId !== clientId) continue;
      
      const rowTime = item.Timestamp ? new Date(item.Timestamp).getTime() : 0;
      if (!rowTime) continue;
      
      if (now - rowTime < cooldownMs) {
        return rowTime + cooldownMs;
      }
    }
    return 0;
  },

  // -------- REALTIME: VERSI DATA --------
  _readConfigVersion(val) {
    if (!val) return 0;
    const conf = Array.isArray(val) ? val[0] : val[Object.keys(val)[0]];
    const v = parseInt((conf && conf.Data_Version) || 0, 10);
    return isNaN(v) ? 0 : v;
  },

  // Baca versi data saja (hanya ±20 byte), bukan seluruh database
  async getDataVersion() {
    try {
      const direct = parseInt(await this._once(this.VERSION_NODE), 10);
      if (direct > 0) return direct;
      // Cadangan: data lama yang belum menulis Meta/Version.
      const val = await this._once('Config');
      return this._readConfigVersion(val);
    } catch (e) {
      return 0;
    }
  },

  // Pantau perubahan versi dengan polling ringan (satu node ±13 byte).
  // Mengembalikan fungsi untuk menghentikan polling.
  watchDataVersion(onVersion) {
    let last = 0;
    let primed = false;
    return this._watchPoll(20000, async () => {
      const v = await this.getDataVersion();
      if (!v) return;
      if (!primed) {
        // Pembacaan pertama hanya dijadikan patokan supaya pemuatan awal
        // tidak terulang (fetchData sudah mengambil data terbaru).
        primed = true;
        last = v;
        return;
      }
      if (v === last) return;
      last = v;
      onVersion(v);
    });
  },

  // -------- INFO / PAPAN PENGUMUMAN --------
  // Hanya satu teks kecil. Peserta menyimpan salinannya di localStorage dan
  // mengunduh ulang HANYA saat Versi berubah, supaya kuota Spark tetap hemat.
  _parseInfo(val) {
    if (!val || typeof val !== 'object') {
      return { teks: '', versi: 0, diperbarui: '', oleh: '' };
    }
    return {
      teks: typeof val.Teks === 'string' ? val.Teks : '',
      versi: parseInt(val.Versi, 10) || 0,
      diperbarui: typeof val.Diperbarui === 'string' ? val.Diperbarui : '',
      oleh: typeof val.Oleh === 'string' ? val.Oleh : ''
    };
  },

  async getInfo() {
    try {
      const val = await this._once(this.INFO_NODE);
      return { status: 'success', info: this._parseInfo(val) };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Cek versi saja: node ±10 byte. Tidak ada timer; dipanggil hanya saat
  // app dibuka, kembali aktif, atau tab Info dibuka.
  async getInfoVersion() {
    try {
      return parseInt(await this._once(this.INFO_NODE + '/Versi'), 10) || 0;
    } catch (e) {
      return 0;
    }
  },

  async saveInfoOnly(text, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }
      const teks = String(text == null ? '' : text).slice(0, 4000).trim();
      const info = {
        teks: teks,
        versi: Date.now(),
        diperbarui: this._timestamp(),
        oleh: String(user.Nama || user.Email || 'Panitia')
      };
      await this._set(this.INFO_NODE, {
        Teks: info.teks,
        Versi: info.versi,
        Diperbarui: info.diperbarui,
        Oleh: info.oleh
      });
      return { status: 'success', info: info };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Tanpa timer: tidak ada permintaan berkala saat peserta diam di layar Info.
  // Cek versi hanya saat app dibuka, kembali terlihat/fokus, online lagi, atau
  // saat tab Info dibuka (lewat check()). Bila versi sama dengan cache lokal,
  // teks lengkap tidak diunduh sama sekali.
  watchInfo(knownVersion, onChange) {
    const readKnown = typeof knownVersion === 'function'
      ? knownVersion
      : () => parseInt(knownVersion, 10) || 0;
    let stopped = false;
    let busy = false;

    const check = async () => {
      if (stopped || busy) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const known = parseInt(readKnown(), 10) || 0;
        const versi = await this.getInfoVersion();
        if (versi === known) return;
        const result = await this.getInfo();
        if (result.status !== 'success') return;
        onChange(result.info);
      } catch (e) {
        /* jaringan sedang buruk: pakai cache lokal */
      } finally {
        busy = false;
      }
    };

    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') check();
    };
    const onWake = () => check();

    check();
    try {
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', onWake);
        window.addEventListener('pageshow', onWake);
        window.addEventListener('online', onWake);
      }
    } catch (e) { /* diabaikan */ }

    return {
      check,
      stop() {
        stopped = true;
        try {
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
          if (typeof window !== 'undefined') {
            window.removeEventListener('focus', onWake);
            window.removeEventListener('pageshow', onWake);
            window.removeEventListener('online', onWake);
          }
        } catch (e) { /* diabaikan */ }
      }
    };
  },

  // -------- MASAK: PEMBAGIAN MENU --------
  _groupNumber(name) {
    const m = String(name || '').match(/\d+/g);
    return m && m.length ? parseInt(m[m.length - 1], 10) : 0;
  },

  _parseMasak(val) {
    const empty = {
      config: { aktif: false, judul: 'Pembagian Menu Masak', diperbarui: 0 },
      menus: [], pemenang: [], undian: [], juri: [],
      live: { grup: '', status: '', menuId: '', menuNama: '', urutan: 0, mulai: 0, pembuka: '', diperbarui: 0 }
    };
    if (!val || typeof val !== 'object') return empty;

    const cfgRaw = val.Config;
    const cfg = Array.isArray(cfgRaw) ? (cfgRaw[0] || {}) : (cfgRaw || {});
    const config = {
      aktif: cfg.Aktif === true || cfg.Aktif === 'true',
      judul: cfg.Judul || 'Pembagian Menu Masak',
      diperbarui: parseInt(cfg.Diperbarui || 0, 10) || 0
    };

    const menuRaw = val.Menu || {};
    const menus = Object.keys(menuRaw).map(k => {
      const m = menuRaw[k] || {};
      return {
        key: k,
        id: m.ID || k,
        nama: m.Nama || 'Menu',
        kuota: this._toPositiveInt(m.Kuota, 1),
        urutan: this._toNonNegativeInt(m.Urutan, 0)
      };
    }).sort((a, b) => (a.urutan - b.urutan) || this._groupNumber(a.nama) - this._groupNumber(b.nama) || a.nama.localeCompare(b.nama, undefined, { numeric: true }));

    const pRaw = val.Pemenang || {};
    const pemenang = Object.keys(pRaw).map(k => {
      const p = pRaw[k] || {};
      return { grup: p.Grup_ID || k, menuId: p.Menu_ID || '' };
    }).sort((a, b) => this._groupNumber(a.grup) - this._groupNumber(b.grup));

    const uRaw = val.Undian || {};
    const undian = Object.keys(uRaw).map(k => {
      const u = uRaw[k] || {};
      return {
        grup: u.Grup_ID || k,
        menuId: u.Menu_ID || '',
        urutan: parseInt(u.Urutan || 0, 10) || 0,
        waktu: parseInt(u.Waktu || 0, 10) || 0
      };
    }).sort((a, b) => (a.urutan - b.urutan) || this._groupNumber(a.grup) - this._groupNumber(b.grup));

    // Status spinner live: dibagikan ke semua perangkat lewat node yang sama.
    const live = this._parseMasakLive(val.Live);

    // Juri per menu: satu menu hanya dipegang satu juri.
    const jRaw = val.Juri || {};
    const juri = Object.keys(jRaw).map(menuId => {
      const j = jRaw[menuId] || {};
      return {
        menuId,
        email: (j.Email || '').toString(),
        nama: (j.Nama || j.Email || '').toString()
      };
    }).filter(j => !!j.email).sort((a, b) =>
      menus.findIndex(m => m.id === a.menuId) - menus.findIndex(m => m.id === b.menuId));

    return { config, menus, pemenang, undian, juri, live };
  },

  // Menu yang didapat satu grup (dari pemenang atau hasil undian).
  _masakMenuIdForGroup(parsed, groupName) {
    const p = (parsed.pemenang || []).find(x => x.grup === groupName && x.menuId);
    if (p) return p.menuId;
    const u = (parsed.undian || []).find(x => x.grup === groupName && x.menuId);
    return u ? u.menuId : '';
  },

  _parseMasakLive(raw) {
    const lRaw = raw || {};
    const diperbarui = parseInt(lRaw.Diperbarui || 0, 10) || 0;
    // Pengganti onDisconnect: bila perangkat admin hilang tanpa menutup
    // spinner, status dianggap kedaluwarsa setelah 3 menit tanpa heartbeat.
    // Selama admin masih membuka spinner, heartbeat tiap 15 detik menjaga
    // status tetap hidup; TTL ini hanya jaring pengaman bila tab crash.
    if (diperbarui && (Date.now() - diperbarui) > 180000) {
      return {
        grup: '', status: '', menuId: '', menuNama: '',
        urutan: 0, mulai: 0, pembuka: '', diperbarui: diperbarui, kedaluwarsa: true
      };
    }
    return {
      grup: lRaw.Grup || '',
      status: lRaw.Status || '',
      menuId: lRaw.Menu_ID || '',
      menuNama: lRaw.Menu_Nama || '',
      urutan: parseInt(lRaw.Urutan || 0, 10) || 0,
      mulai: parseInt(lRaw.Mulai || 0, 10) || 0,
      pembuka: lRaw.Pembuka || '',
      diperbarui: diperbarui
    };
  },

  // Jumlah slot terpakai untuk satu menu (pemenang + hasil undian).
  _masakUsed(parsed, menuId) {
    if (!parsed || !menuId) return 0;
    let n = 0;
    parsed.pemenang.forEach(p => { if (p.menuId === menuId) n++; });
    parsed.undian.forEach(u => { if (u.menuId === menuId) n++; });
    return n;
  },

  _masakPhase(parsed) {
    if (!parsed || !parsed.menus.length) return 'setup';
    if (parsed.pemenang.some(p => !p.menuId)) return 'pemenang';
    return 'undian';
  },

  // Daftar grup peserta (tanpa PANITIA) dari Hasil_Acak.
  async _masakGroupList() {
    const raw = await this._once('Hasil_Acak');
    const participants = this._parseParticipants(this._toArray(raw));
    return [...new Set(participants.filter(p => p.group && p.group !== 'PANITIA').map(p => p.group))]
      .sort((a, b) => this._groupNumber(a) - this._groupNumber(b));
  },

  _resolveMasakPemenang(input, groups) {
    const tokens = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
    const byNum = new Map();
    groups.forEach(g => byNum.set(this._groupNumber(g), g));
    const picked = [];
    const invalid = [];
    for (const raw of tokens) {
      const t = String(raw || '').trim();
      if (!t || /^(grup|group)$/i.test(t)) continue;
      let name = groups.includes(t) ? t : null;
      if (!name) {
        const nums = t.match(/\d+/g);
        if (nums && nums.length) {
          const n = parseInt(nums[nums.length - 1], 10);
          name = byNum.get(n) || null;
        }
      }
      if (!name) { invalid.push(t); continue; }
      if (!picked.includes(name)) picked.push(name);
    }
    picked.sort((a, b) => this._groupNumber(a) - this._groupNumber(b));
    return { picked, invalid };
  },

  // Polling khusus node Masak (tanpa mengunduh seluruh database).
  watchMasak(onChange) {
    let lastJson = '';
    return this._watchPoll(15000, async () => {
      const val = await this._once(this.MASAK_NODE);
      const parsed = this._parseMasak(val);
      let json = '';
      try { json = JSON.stringify(parsed); } catch (e) { json = ''; }
      if (json === lastJson) return;
      lastJson = json;
      onChange(parsed);
    });
  },

  // Polling khusus status spinner live. Node ini sangat kecil (±250 byte),
  // jadi diperiksa lebih sering agar overlay spinner tidak terlambat.
  watchMasakLive(onChange) {
    let lastJson = '';
    return this._watchPoll(5000, async () => {
      const val = await this._once(this.MASAK_NODE + '/Live');
      const parsed = this._parseMasakLive(val);
      let json = '';
      try { json = JSON.stringify(parsed); } catch (e) { json = ''; }
      if (json === lastJson) return;
      lastJson = json;
      onChange(parsed);
    });
  },

  // Baca status Live sekali (dipakai polling cadangan di UI).
  async getMasakLive() {
    try {
      return this._parseMasakLive(await this._once(this.MASAK_NODE + '/Live'));
    } catch (e) {
      return null;
    }
  },

  // Baca status Live lewat REST. Dipakai saat koneksi realtime SDK bermasalah,
  // supaya papan tetap menerima spinner.
  async getMasakLiveHttp() {
    try {
      const base = (typeof firebaseConfig !== 'undefined' && firebaseConfig.databaseURL) || '';
      if (!base) return null;
      const url = base.replace(/\/+$/, '') + '/' + this.MASAK_NODE + '/Live.json?ts=' + Date.now();
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return null;
      return this._parseMasakLive(await res.json());
    } catch (e) {
      return null;
    }
  },

  // Heartbeat status Live: pengganti onDisconnect().remove() dari SDK.
  // Selama halaman admin terbuka, Diperbarui disegarkan tiap 15 detik.
  _startLiveHeartbeat(pembuka) {
    this._stopLiveHeartbeat();
    const mine = String(pembuka || '');
    this._liveHeartbeat = setInterval(async () => {
      try {
        const cur = await this._once(this.MASAK_NODE + '/Live');
        if (!cur) return;
        if (mine && cur.Pembuka && String(cur.Pembuka) !== mine) {
          this._stopLiveHeartbeat();
          return;
        }
        await this._ref(this.MASAK_NODE + '/Live/Diperbarui').set(Date.now());
      } catch (e) { /* diabaikan */ }
    }, 15000);
  },

  _stopLiveHeartbeat() {
    if (this._liveHeartbeat) {
      clearInterval(this._liveHeartbeat);
      this._liveHeartbeat = null;
    }
  },

  // Siarkan status spinner live ke seluruh perangkat (khusus admin).
  // Node kecil ini yang membuat papan proyektor dan HP peserta ikut menampilkan spinner.
  async setMasakLive(payload, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }
      const p = payload || {};
      await this._ref(this.MASAK_NODE + '/Live').set({
        Grup: (p.grup || '').toString(),
        Status: (p.status || 'open').toString(),
        Menu_ID: (p.menuId || '').toString(),
        Menu_Nama: (p.menuNama || '').toString(),
        Urutan: this._toNonNegativeInt(p.urutan, 0),
        Mulai: this._toNonNegativeInt(p.mulai, 0),
        Pembuka: (p.pembuka || '').toString(),
        Diperbarui: Date.now()
      });
      // Kalau perangkat ini terputus/tertutup, status live ikut dibersihkan
      // supaya papan tidak tertahan di spinner. Tanpa WebSocket ini dilakukan
      // lewat heartbeat: Diperbarui disegarkan selama halaman masih terbuka.
      this._startLiveHeartbeat(p.pembuka);
      return { status: 'success' };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Hapus status live. Bila pembuka diisi, hanya event milik perangkat itu yang dihapus.
  async clearMasakLive(email, password, pembuka) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }
      const ref = this._ref(this.MASAK_NODE + '/Live');
      if (pembuka) {
        await ref.transaction((cur) => {
          if (cur && cur.Pembuka && cur.Pembuka !== pembuka) return; // milik perangkat lain
          return null;
        });
      } else {
        await ref.remove();
      }
      try { ref.onDisconnect().cancel(); } catch (e) { /* abaikan */ }
      this._stopLiveHeartbeat();
      return { status: 'success' };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Saat tab admin ditutup/ditinggalkan: hapus status Live seketika lewat
  // fetch keepalive, supaya peserta & layar tidak tertahan di spinner.
  clearMasakLiveOnUnload() {
    try {
      this._stopLiveHeartbeat();
      const url = this._url(this.MASAK_NODE + '/Live') + '?print=silent';
      if (typeof fetch === 'function') {
        const p = fetch(url, { method: 'DELETE', keepalive: true, cache: 'no-store' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) { /* diabaikan */ }
  },

  // Simpan pengaturan menu + daftar pemenang.
  async saveMasakSetup(payload, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }

      const node = this.MASAK_NODE;
      const snapshot = await this._ref(node).once('value');
      const current = this._parseMasak(snapshot.val());
      const groups = await this._masakGroupList();
      const groupsSet = new Set(groups);

      const incoming = Array.isArray(payload.menus) ? payload.menus : [];
      if (!incoming.length) return { status: 'error', message: 'Minimal satu menu harus diisi.' };

      const keptKeys = new Set();
      const menuUpdates = {};
      const menuIdByKey = {};
      for (let i = 0; i < incoming.length; i++) {
        const row = incoming[i] || {};
        const nama = (row.nama || '').toString().trim();
        if (!nama) return { status: 'error', message: 'Nama menu ke-' + (i + 1) + ' masih kosong.' };
        const kuota = this._toPositiveInt(row.kuota, 1);
        const existing = current.menus.find(m => m.key === row.key);
        const key = existing ? existing.key : this._ref(node + '/Menu').push().key;
        const id = existing ? existing.id : this._generateId('MENU');
        const used = this._masakUsed(current, id);
        if (kuota < used) {
          return { status: 'error', message: 'Kuota "' + nama + '" (' + kuota + ') lebih kecil dari jumlah yang sudah terisi (' + used + ').' };
        }
        keptKeys.add(key);
        menuIdByKey[key] = id;
        menuUpdates[key] = { ID: id, Nama: nama, Kuota: kuota, Urutan: i + 1 };
      }

      const removed = current.menus.filter(m => !keptKeys.has(m.key));
      for (const m of removed) {
        if (this._masakUsed(current, m.id) > 0) {
          return { status: 'error', message: 'Menu "' + m.nama + '" masih terisi. Reset pembagian dulu sebelum menghapusnya.' };
        }
      }

      const resolved = this._resolveMasakPemenang(payload.pemenang, groups);
      if (resolved.invalid.length) {
        return { status: 'error', message: 'Nomor grup tidak ditemukan: ' + resolved.invalid.join(', ') };
      }
      if (resolved.picked.length > groups.length) {
        return { status: 'error', message: 'Jumlah pemenang melebihi jumlah grup (' + groups.length + ').' };
      }

      const currentNames = current.pemenang.map(p => p.grup).slice().sort();
      const nextNames = resolved.picked.slice().sort();
      const sameWinners = currentNames.length === nextNames.length && currentNames.every((n, i) => n === nextNames[i]);
      const hasAssignments = current.undian.length > 0 || current.pemenang.some(p => !!p.menuId);
      if (hasAssignments && !sameWinners) {
        return { status: 'error', message: 'Pembagian menu sudah berjalan. Klik "Reset Pembagian" dulu untuk mengubah daftar pemenang.' };
      }

      const pemenangUpdates = {};
      for (const name of resolved.picked) {
        if (!groupsSet.has(name)) continue;
        const old = current.pemenang.find(p => p.grup === name);
        let menuId = old ? old.menuId : '';
        if (menuId && !Object.values(menuIdByKey).includes(menuId)) menuId = '';
        pemenangUpdates[name] = { Grup_ID: name, Menu_ID: menuId };
      }

      const totalCapacity = Object.values(menuUpdates).reduce((sum, m) => sum + m.Kuota, 0);
      const aktif = payload.aktif === true || payload.aktif === 'true';
      if (aktif && groups.length > totalCapacity) {
        return { status: 'error', message: 'Total kuota menu (' + totalCapacity + ') lebih kecil dari jumlah grup (' + groups.length + '). Tambah kuota sebelum mengaktifkan.' };
      }

      const updates = {};
      updates[node + '/Config'] = {
        Aktif: aktif,
        Judul: (payload.judul || '').toString().trim() || 'Pembagian Menu Masak',
        Diperbarui: Date.now()
      };
      updates[node + '/Menu'] = menuUpdates;
      updates[node + '/Pemenang'] = resolved.picked.length ? pemenangUpdates : null;
      // Menu yang dihapus juga melepas pemetaan jurinya.
      for (const m of removed) updates[node + '/Juri/' + m.id] = null;
      await this._ref().update(updates);

      const after = await this._ref(node).once('value');
      return { status: 'success', message: 'Pengaturan pembagian menu disimpan.', data: this._parseMasak(after.val()) };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Simpan pemetaan juri per menu (satu menu satu juri).
  async saveMasakJuri(mapping, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }

      const node = this.MASAK_NODE;
      const snapshot = await this._ref(node).once('value');
      const current = this._parseMasak(snapshot.val());

      const users = (await this._once('Akun_Pengguna')) || {};
      const userArr = Object.keys(users).map(k => users[k]);

      const incoming = mapping && typeof mapping === 'object' ? mapping : {};
      const byMenu = {};
      const usedEmails = new Set();
      for (const menu of current.menus) {
        const wanted = (incoming[menu.id] || '').toString().trim();
        if (!wanted) continue;
        const found = userArr.find(u => u.Email && u.Email.toString().trim().toLowerCase() === wanted.toLowerCase());
        if (!found || (found.Role !== 'juri' && found.Role !== 'admin')) {
          return { status: 'error', message: 'Akun "' + wanted + '" bukan juri yang valid.' };
        }
        const emailKey = found.Email.toString().trim().toLowerCase();
        if (usedEmails.has(emailKey)) {
          return { status: 'error', message: 'Akun "' + (found.Nama || found.Email) + '" sudah dipakai menu lain.' };
        }
        usedEmails.add(emailKey);
        byMenu[menu.id] = { Email: found.Email.toString().trim(), Nama: (found.Nama || found.Email).toString() };
      }

      const updates = {};
      updates[node + '/Juri'] = Object.keys(byMenu).length ? byMenu : null;
      updates[node + '/Config/Diperbarui'] = Date.now();
      await this._ref().update(updates);

      const after = await this._ref(node).once('value');
      return { status: 'success', message: 'Pemetaan juri per menu disimpan.', data: this._parseMasak(after.val()) };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Inti pemilihan menu pemenang (final, tidak bisa diganti). Satu pilihan
  // mengikat seluruh grup. Dipakai admin dan anggota grup pemenang (gelang).
  async _assignMasakPemenangCore(groupName, menuId) {
    try {
      const node = this.MASAK_NODE;
      // Panaskan cache dulu supaya transaksi pertama tidak melihat data kosong.
      await this._ref(node).once('value');
      let outcome = { status: 'error', message: 'Gagal menyimpan pilihan menu.' };
      const tx = await this._ref(node).transaction((cur) => {
        const parsed = this._parseMasak(cur);
        if (!parsed.config.aktif) {
          outcome = { status: 'error', message: 'Fitur pembagian menu belum diaktifkan admin.' };
          return;
        }
        const pemenang = parsed.pemenang.find(p => p.grup === groupName);
        if (!pemenang) { outcome = { status: 'error', message: 'Grup ini bukan pemenang.' }; return; }
        if (pemenang.menuId) { outcome = { status: 'error', message: 'Grup ini sudah memilih menu (final).' }; return; }
        const menu = parsed.menus.find(m => m.id === menuId);
        if (!menu) { outcome = { status: 'error', message: 'Menu tidak ditemukan.' }; return; }
        if (this._masakUsed(parsed, menuId) >= menu.kuota) {
          outcome = { status: 'error', message: 'Menu "' + menu.nama + '" sudah penuh.' };
          return;
        }
        if (!cur.Pemenang) cur.Pemenang = {};
        const key = Object.keys(cur.Pemenang).find(k => ((cur.Pemenang[k] || {}).Grup_ID || k) === groupName) || groupName;
        if (!cur.Pemenang[key]) cur.Pemenang[key] = { Grup_ID: groupName };
        cur.Pemenang[key].Menu_ID = menuId;
        outcome = { status: 'success', message: groupName + ' masuk ke ' + menu.nama + '.', menuId, menuNama: menu.nama };
        return cur;
      });

      if (!tx.committed) return outcome.status === 'error' ? outcome : { status: 'error', message: 'Gagal menyimpan pilihan menu.' };
      return outcome;
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Pemenang memilih menu (final, tidak bisa diganti).
  async assignMasakPemenang(groupName, menuId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }
      return await this._assignMasakPemenangCore(groupName, menuId);
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Anggota grup pemenang memilih menu lewat gelangnya masing-masing. Pilihan
  // tetap satu per grup: anggota pertama yang memilih mengunci pilihan untuk
  // seluruh grup, walaupun ia bukan yang ikut kuis.
  async assignMasakPemenangByBand(groupName, menuId, warna, num) {
    try {
      const band = await this.getBand(warna, num);
      if (band.status !== 'success') {
        return { status: 'error', message: band.message || 'Gelang tidak ditemukan.' };
      }
      if (band.data.panitia) {
        return { status: 'error', message: 'Gelang panitia tidak bisa memilih menu.' };
      }
      const target = String(groupName || '').trim();
      if (!target || String(band.data.group || '') !== target) {
        return { status: 'error', message: 'Gelang ini bukan anggota grup tersebut.' };
      }
      return await this._assignMasakPemenangCore(target, menuId);
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Undian spinner untuk grup non-pemenang. Menu dipilih acak dari yang masih bersisa,
  // lalu ditulis dalam satu transaksi agar kuota tidak bisa terlampaui.
  async spinMasak(groupName, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }

      const node = this.MASAK_NODE;
      // Panaskan cache dulu supaya transaksi pertama tidak melihat data kosong.
      await this._ref(node).once('value');
      let outcome = { status: 'error', message: 'Gagal mengundi menu.' };
      const tx = await this._ref(node).transaction((cur) => {
        const parsed = this._parseMasak(cur);
        if (parsed.pemenang.some(p => p.grup === groupName)) {
          outcome = { status: 'error', message: 'Grup pemenang memilih menu lewat daftar pemenang, bukan spinner.' };
          return;
        }
        if (parsed.undian.some(u => u.grup === groupName)) {
          outcome = { status: 'error', message: 'Grup ini sudah mendapat menu.' };
          return;
        }
        if (!parsed.config.aktif) {
          outcome = { status: 'error', message: 'Fitur pembagian menu belum diaktifkan admin.' };
          return;
        }
        if (!parsed.menus.length) {
          outcome = { status: 'error', message: 'Menu belum diatur admin.' };
          return;
        }
        if (parsed.pemenang.some(p => !p.menuId)) {
          outcome = { status: 'error', message: 'Masih ada pemenang yang belum memilih menu.' };
          return;
        }
        const available = parsed.menus.filter(m => this._masakUsed(parsed, m.id) < m.kuota);
        if (!available.length) {
          outcome = { status: 'error', message: 'Semua menu sudah penuh.' };
          return;
        }
        const menu = available[Math.floor(Math.random() * available.length)];
        const maxUrutan = parsed.undian.reduce((m, u) => Math.max(m, u.urutan || 0), 0);
        const urutan = maxUrutan + 1;
        if (!cur.Undian) cur.Undian = {};
        cur.Undian[groupName] = {
          Grup_ID: groupName,
          Menu_ID: menu.id,
          Urutan: urutan,
          Waktu: Date.now()
        };
        outcome = { status: 'success', message: groupName + ' mendapat ' + menu.nama + '.', menuId: menu.id, menuNama: menu.nama, urutan };
        return cur;
      });

      if (!tx.committed) return outcome.status === 'error' ? outcome : { status: 'error', message: 'Gagal menyimpan hasil undian.' };
      return outcome;
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Batalkan hasil undian satu grup (khusus admin).
  async undoMasakUndian(groupName, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }
      await this._ref(this.MASAK_NODE + '/Undian/' + groupName).remove();
      return { status: 'success', message: 'Hasil undian ' + groupName + ' dibatalkan.' };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // Reset pembagian menu. mode "assign" mengosongkan pilihan pemenang + undian,
  // mode "all" juga menghapus daftar pemenang.
  async resetMasak(mode, email, password, clearScores) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== 'admin') {
        return { status: 'error', message: 'Unauthorized' };
      }

      const node = this.MASAK_NODE;
      const snapshot = await this._ref(node).once('value');
      const parsed = this._parseMasak(snapshot.val());
      const updates = {};

      if (mode === 'all') {
        updates[node + '/Pemenang'] = null;
        updates[node + '/Undian'] = null;
      } else {
        parsed.pemenang.forEach(p => {
          updates[node + '/Pemenang/' + p.grup + '/Menu_ID'] = '';
        });
        updates[node + '/Undian'] = null;
      }
      updates[node + '/Config/Diperbarui'] = Date.now();
      updates[node + '/Live'] = null;
      // Nilai juri ikut dihapus agar tidak salah alamat setelah grup pindah menu.
      if (clearScores) updates['Skor_Juri'] = null;

      if (Object.keys(updates).length) await this._ref().update(updates);

      const base = mode === 'all' ? 'Daftar pemenang dan pembagian menu direset.' : 'Pilihan menu dan hasil undian direset.';
      return { status: 'success', message: clearScores ? base + ' Nilai juri juga dihapus.' : base };
    } catch (error) {
      return { status: 'error', message: error.toString() };
    }
  },

  // -------- UTILITY --------
  // Key node Config (biasanya "0"). Dibaca sekali lalu diingat, supaya
  // penulisan versi tidak perlu mengunduh seluruh Config setiap kali.
  async _configKey(force = false) {
    if (!force && this._configKeyCache) return this._configKeyCache;
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem('pat_config_key');
        if (saved && !force) { this._configKeyCache = saved; return saved; }
      }
    } catch (e) { /* diabaikan */ }
    try {
      const snapshot = await this._ref('Config').once('value');
      const key = Object.keys(snapshot.val() || {})[0] || null;
      this._configKeyCache = key;
      try { if (key) localStorage.setItem('pat_config_key', key); } catch (e) { /* diabaikan */ }
      return key;
    } catch (e) {
      return null;
    }
  },

  async _updateDataVersionAndReturn() {
    const ver = Date.now();
    // Kanal utama: node kecil, tanpa membaca Config sama sekali.
    const updates = { [this.VERSION_NODE]: ver };
    const configKey = await this._configKey();
    if (configKey) updates[`Config/${configKey}/Data_Version`] = ver; // cadangan klien lama
    try {
      await this._ref().update(updates);
    } catch (e) {
      // Cadangan gagal (key Config berubah / tidak boleh ditulis):
      // versi utama tetap harus tersimpan.
      this._configKeyCache = null;
      try { localStorage.removeItem('pat_config_key'); } catch (e2) { /* diabaikan */ }
      await this._ref(this.VERSION_NODE).set(ver);
    }
    return ver;
  },

  _updateDataVersion() {
    this._updateDataVersionAndReturn().catch(() => {});
  },

  // Aksi sosial berfrekuensi tinggi (anon/kesan/auw/mantep) dibatasi maksimal
  // sekali per 15 detik. Tanpa ini, tiap klik dari 300 perangkat memicu
  // seluruh perangkat mengunduh ulang data (kuota unduhan bisa habis).
  _updateDataVersionThrottled() {
    const now = Date.now();
    if (now - this._versionBumpAt < 15000) return;
    this._versionBumpAt = now;
    this._updateDataVersion();
  },

  _toNonNegativeInt(value, fallback) {
    const parsed = parseInt(value, 10);
    return isNaN(parsed) || parsed < 0 ? fallback : parsed;
  },

  _toPositiveInt(value, fallback) {
    const parsed = parseInt(value, 10);
    return isNaN(parsed) || parsed < 1 ? fallback : parsed;
  },

  _parseNumberList(value) {
    if (!value) return [];
    return value.toString()
      .split(",")
      .map(n => n.trim())
      .filter(n => /^\d+$/.test(n))
      .map(n => n.padStart(2, '0'));
  },

  _shuffleArray(array) {
    let currentIndex = array.length, temporaryValue, randomIndex;
    while (0 !== currentIndex) {
      randomIndex = Math.floor(Math.random() * currentIndex);
      currentIndex -= 1;
      temporaryValue = array[currentIndex];
      array[currentIndex] = array[randomIndex];
      array[randomIndex] = temporaryValue;
    }
    return array;
  }
};