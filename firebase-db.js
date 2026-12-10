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

  // -------- HELPERS --------
  _ref(path) {
    return database.ref(path);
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
      const snapshot = await database.ref().once('value');
      const all = snapshot.val() || {};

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

      const snapshot = await database.ref().once('value');
      const all = snapshot.val() || {};

      return {
        status: "success",
        data: this._buildAppData(all, true)
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  _buildAppData(all, includeHidden) {
    // Convert all Firebase data (object or array) to arrays
    const hasilAcak = this._toArray(all.Hasil_Acak);
    const configArr = this._toArray(all.Config);
    const rundownArr = this._toArray(all.Rundown);
    const ovtSoalArr = this._toArray(all.Ovt_Soal);
    const ovtSubmitArr = this._toArray(all.Ovt_Submit);
    const ovtReviewLogArr = this._toArray(all.Ovt_Review_Log);
    const anonMsgArr = this._toArray(all.Anon_Message);
    const anonCieLogArr = this._toArray(all.Anon_Cie_Log);
    const kesanMsgArr = this._toArray(all.Kesan_Message);
    const kriteriaArr = this._toArray(all.Kriteria_Juri);
    const skorArr = this._toArray(all.Skor_Juri);

    // 1. Participants (Hasil_Acak)
    const participants = this._parseParticipants(hasilAcak);

    // 2. Config
    const config = this._parseConfig(configArr);

    // 3. Rundown
    const rundown = this._parseRundown(rundownArr);

    // 4. Ovt Soal (bank soal Overthink)
    const ovtSoalList = this._parseOvtSoal(ovtSoalArr);

    // 5. Ovt Submit (jawaban kelompok)
    const ovtSubmitList = this._parseOvtSubmit(ovtSubmitArr);

    // 6. Ovt Review Map (MANTEP count)
    const ovtReviewMap = this._getOvtReviewMap(ovtReviewLogArr);

    // 7. Anon Messages
    const anonMessages = this._parseAnonMessages(anonMsgArr, anonCieLogArr, includeHidden);

    // 8. Kesan Messages (hanya untuk admin, pake includeHidden sebagai flag)
    const kesanMessages = includeHidden ? this._parseKesanMessages(kesanMsgArr) : [];

    // 9. Kriteria Juri
    const kriteriaJuri = this._parseKriteriaJuri(kriteriaArr);

    // 10. Skor Grup (kalkulasi)
    const { skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail } = this._calculateSkorGrup(skorArr, kriteriaJuri);

    return { participants, config, rundown, ovtSoalList, ovtSubmitList, ovtReviewMap, anonMessages, kesanMessages, kriteriaJuri, skorGrup, skorGrupDetail, skorGrupJuriMap, skorGrupJuriDetail };
  },

  // -------- DATA PARSERS --------
  _parseParticipants(data) {
    if (!Array.isArray(data)) return [];
    return data.map(item => ({
      id: (item.Warna || '') + (item.No_Gelang || ''),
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
      excludeBlue: "", excludePink: "", includeBlue: "", includePink: "",
      dataVersion: 0, showRundown: true, showOverthink: false, showKesan: true, showJuri: false, showGrup: true,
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
        dataVersion: c.Data_Version ? parseInt(c.Data_Version) : 0,
        showRundown: c.Show_Rundown !== false && c.Show_Rundown !== "false",
        showOverthink: c.Show_Overthink === true || c.Show_Overthink === "true",
        shuffleMode: c.Shuffle_Mode || "BY_MEMBER_COUNT",
        targetGroupCount: c.Target_Group_Count ? parseInt(c.Target_Group_Count, 10) : 0,
        showKesan: c.Show_Kesan !== false && c.Show_Kesan !== "false",
        showJuri: c.Show_Juri === true || c.Show_Juri === "true",
        showGrup: c.Show_Grup !== false && c.Show_Grup !== "false",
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
      timestamp: item.Timestamp || "",
      groupName: item.Grup_ID || "",
      membersString: item.Daftar_Anggota || "",
      storyId: item.ID_Cerita ? item.ID_Cerita.toString() : "",
      story: item.Isi_Cerita || "",
      a1: item.Tanggapan_Q1 || "",
      a2: item.Tanggapan_Q2 || "",
      a3: item.Tanggapan_Q3 || ""
    }));
  },

  _getOvtReviewMap(logData) {
    const map = {};
    if (logData && logData.length > 0) {
      logData.forEach(item => {
        const groupName = item.Group_Name || "";
        if (groupName) {
          map[groupName] = (map[groupName] || 0) + 1;
        }
      });
    }
    return map;
  },

  _parseAnonMessages(data, cieLogData, includeHidden) {
    if (!Array.isArray(data)) return [];
    const cieMap = this._getAnonCieMap(cieLogData);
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

      messages.push({
        id: id,
        timestamp: isNaN(timestamp) ? 0 : timestamp,
        target: target,
        message: message,
        cieCount: cieMap[id] || 0,
        hidden: hidden
      });
    });

    return messages;
  },

  _getAnonCieMap(cieLogData) {
    const map = {};
    if (cieLogData && cieLogData.length > 0) {
      cieLogData.forEach(item => {
        const messageId = item.Message_Id ? item.Message_Id.toString() : "";
        if (messageId) {
          map[messageId] = (map[messageId] || 0) + 1;
        }
      });
    }
    return map;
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
    const users = await this._once('Akun_Pengguna');
    if (!users) return null;

    const emailStr = email.toString().trim().toLowerCase();
    const passStr = password.toString();

    const userArr = Object.keys(users).map(k => users[k]);
    for (let user of userArr) {
      if (user.Email && user.Email.toString().trim().toLowerCase() === emailStr && 
          user.Password && user.Password.toString() === passStr) {
        return user;
      }
    }
    return null;
  },

  async login(email, password) {
    try {
      // Also try Firebase Auth for actual authentication
      let firebaseUser = null;
      try {
        const result = await auth.signInWithEmailAndPassword(email, password);
        firebaseUser = result.user;
      } catch (e) {
        // Fallback to database credentials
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

      // Check if group has submission
      const ovtSubmit = await this._once('Ovt_Submit');
      const hasSubmission = this._ovtSubmissionGroupExists(ovtSubmit, groupName);
      if (!hasSubmission) {
        return { status: "error", message: "Grup belum punya jawaban untuk diberi MANTEP." };
      }

      // Check cooldown
      const logData = await this._once('Ovt_Review_Log') || {};
      const now = Date.now();
      const cooldownUntil = this._getRecentCooldown(logData, 'Client_Id', null, clientId, this.MANTEP_COOLDOWN_MS, now);
      if (cooldownUntil > now) {
        return { status: "error", message: "Perangkat ini sudah memberi MANTEP. Tunggu 5 menit.", cooldownUntil: cooldownUntil };
      }

      const entry = {
        Timestamp: this._timestamp(),
        Group_Name: groupName,
        Client_Id: clientId,
        Action: "MANTEP"
      };

      await this._push('Ovt_Review_Log', entry);
      this._updateDataVersion();

      return {
        status: "success",
        message: "Apresiasi Mantep berhasil ditambahkan!",
        cooldownUntil: now + this.MANTEP_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  _ovtSubmissionGroupExists(ovtSubmit, groupName) {
    if (!ovtSubmit) return false;
    const arr = Object.keys(ovtSubmit).map(k => ovtSubmit[k]);
    return arr.some(item => item.Grup_ID === groupName);
  },

  // -------- ANON MESSAGES --------
  async submitAnonMessage(anonData) {
    try {
      const target = anonData && anonData.target ? anonData.target.toString().trim() : "";
      const message = anonData && anonData.message ? anonData.message.toString().trim() : "";
      const clientId = anonData && anonData.clientId ? anonData.clientId.toString() : "";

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

      await this._push('Anon_Message', entry);
      this._updateDataVersion();

      return {
        status: "success",
        message: "Pesan anonim berhasil dikirim!",
        item: {
          id: messageId,
          timestamp: now,
          target: target,
          message: message,
          cieCount: 0
        },
        cooldownUntil: now + this.SUBMIT_MESSAGE_COOLDOWN_MS
      };
    } catch (error) {
      return { status: "error", message: error.toString() };
    }
  },

  async anonCieIncrement(messageId, clientId) {
    try {
      if (!messageId) return { status: "error", message: "ID pesan kosong." };
      if (!clientId) return { status: "error", message: "Client ID kosong. Muat ulang halaman." };

      const anonMessages = await this._once('Anon_Message') || {};
      const messageExists = this._anonMessageExists(anonMessages, messageId);
      if (!messageExists) return { status: "error", message: "Pesan tidak ditemukan." };

      const now = Date.now();
      const cieLog = await this._once('Anon_Cie_Log') || {};
      
      // Check recent cie from client for this message
      const recentUntil = this._getRecentAnonCieCooldown(cieLog, messageId, clientId, now);
      if (recentUntil > now) {
        return { status: "error", message: "Perangkat ini sudah memberi AUW. Tunggu 5 menit.", cooldownUntil: recentUntil };
      }

      const cieMap = this._getCieMapFromLog(cieLog);
      const currentCount = (cieMap[messageId] || 0) + 1;

      const entry = {
        Timestamp: this._timestamp(),
        Message_Id: messageId,
        Client_Id: clientId,
        Action: "AUW"
      };

      await this._push('Anon_Cie_Log', entry);
      this._updateDataVersion();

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

  async deleteAnonMessage(messageId, email, password) {
    try {
      const user = await this._verifyCredentials(email, password);
      if (!user || user.Role !== "admin") {
        return { status: "error", message: "Unauthorized" };
      }
      if (!messageId) return { status: "error", message: "ID pesan kosong." };

      const snapshot = await database.ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await database.ref(`Anon_Message/${foundKey}`).remove();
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
      await database.ref('Anon_Message').remove();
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
      const snapshot = await database.ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }

      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await database.ref(`Anon_Message/${foundKey}/Hidden`).set(true);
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
      const snapshot = await database.ref('Anon_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }

      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await database.ref(`Anon_Message/${foundKey}/Hidden`).set(false);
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

      const snapshot = await database.ref('Anon_Message').once('value');
      const all = snapshot.val() || {};
      let foundKey = null;
      for (let key in all) {
        if (all[key].Message_Id === messageId) { foundKey = key; break; }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      const updates = {};
      if (data.target !== undefined) updates['Target'] = data.target;
      if (data.message !== undefined) updates['Message'] = data.message;
      await database.ref(`Anon_Message/${foundKey}`).update(updates);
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

  _getCieMapFromLog(cieLog) {
    const map = {};
    const arr = Object.keys(cieLog).map(k => cieLog[k]);
    arr.forEach(item => {
      const mid = item.Message_Id || "";
      if (mid) map[mid] = (map[mid] || 0) + 1;
    });
    return map;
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
      this._updateDataVersion();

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

      const snapshot = await database.ref('Kesan_Message').once('value');
      const data = snapshot.val() || {};
      let foundKey = null;
      for (let key in data) {
        if (data[key].Message_Id === messageId) {
          foundKey = key;
          break;
        }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await database.ref(`Kesan_Message/${foundKey}`).remove();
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
      await database.ref('Kesan_Message').remove();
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

      const snapshot = await database.ref('Kesan_Message').once('value');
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
      await database.ref(`Kesan_Message/${foundKey}/Favorite`).set(isFavorite);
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

      const snapshot = await database.ref('Kesan_Message').once('value');
      const all = snapshot.val() || {};
      let foundKey = null;
      for (let key in all) {
        if (all[key].Message_Id === messageId) { foundKey = key; break; }
      }
      if (!foundKey) return { status: "error", message: "Pesan tidak ditemukan." };

      await database.ref(`Kesan_Message/${foundKey}/Message`).set(message);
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        await database.ref(`Config/${configKey}/Judul_Event`).set(title || "Acak Grup Event");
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        await database.ref(`Config/${configKey}/Sub_Judul`).set(subtitle || "");
      }

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Subjudul berhasil diperbarui!", dataVersion: newVer };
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        await database.ref(`Config/${configKey}`).update({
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        const updates = {
          Show_Rundown: config.showRundown,
          Show_Overthink: config.showOverthink,
          Show_Kesan: config.showKesan,
          Show_Juri: config.showJuri,
          Show_Grup: config.showGrup
        };
        await database.ref(`Config/${configKey}`).update(updates);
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        const updates = {
          Judul_Anon: config.judulAnon,
          Deskripsi_Anon: config.deskripsiAnon
        };
        await database.ref(`Config/${configKey}`).update(updates);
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

      const snapshot = await database.ref('Config').once('value');
      const data = snapshot.val() || {};
      let configKey = Object.keys(data)[0];

      if (configKey) {
        const updates = {
          Judul_Kesan: config.judulKesan,
          Deskripsi_Kesan: config.deskripsiKesan
        };
        await database.ref(`Config/${configKey}`).update(updates);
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
          const snapshot = await database.ref('Kriteria_Juri').once('value');
          const data = snapshot.val() || {};
          let foundKey = null;
          for (let key in data) {
            if (data[key].ID === kriteriaData.id) {
              foundKey = key;
              break;
            }
          }
          if (foundKey) {
            await database.ref(`Kriteria_Juri/${foundKey}`).update({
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
        const snapshot = await database.ref('Kriteria_Juri').once('value');
        const data = snapshot.val() || {};
        let foundKey = null;
        for (let key in data) {
          if (data[key].ID === kriteriaData.id) {
            foundKey = key;
            break;
          }
        }
        if (foundKey) {
          await database.ref(`Kriteria_Juri/${foundKey}`).remove();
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

      // Jika juri sudah menilai grup ini, hapus nilai lama dulu (allow update)
      if (user.Role === "juri") {
        const checkSnapshot = await database.ref('Skor_Juri').once('value');
        const checkData = checkSnapshot.val() || {};
        const deletePromises = [];
        for (let key in checkData) {
          if (checkData[key].Grub === groupName && checkData[key]["Email Juri"] === juriEmail) {
            deletePromises.push(database.ref(`Skor_Juri/${key}`).remove());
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

      const snapshot = await database.ref('Skor_Juri').once('value');
      const data = snapshot.val() || {};
      const deletePromises = [];
      for (let key in data) {
        if (data[key].Grub === groupName) {
          deletePromises.push(database.ref(`Skor_Juri/${key}`).remove());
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
      await database.ref('Rundown').remove();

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

      const snapshot = await database.ref('Rundown').once('value');
      const data = snapshot.val() || {};
      const keys = Object.keys(data);
      
      if (threadIndex < 0 || threadIndex >= keys.length) {
        return { status: "error", message: "Indeks utas tidak valid." };
      }

      const keyToDelete = keys[threadIndex];
      await database.ref(`Rundown/${keyToDelete}`).remove();
      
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
      await database.ref('Rundown').remove();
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
          const snapshot = await database.ref('Ovt_Soal').once('value');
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
              await database.ref(`Ovt_Soal/${foundKey}`).update(updates);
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
        const snapshot = await database.ref('Ovt_Soal').once('value');
        const data = snapshot.val() || {};
        let foundKey = null;
        for (let key in data) {
          if (data[key].ID_Cerita === soalData.id) {
            foundKey = key;
            break;
          }
        }
        if (foundKey) {
          await database.ref(`Ovt_Soal/${foundKey}`).remove();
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

      let participantsBlue = [];
      let participantsPink = [];
      let panitiaList = [];

      for (let i = 1; i <= totalBlue; i++) {
        let numStr = i.toString().padStart(2, '0');
        if (exclBlue.includes(numStr)) {
          panitiaList.push({ No_Gelang: parseInt(numStr, 10), Warna: "Biru", Gender: "Putra", Grup_ID: "PANITIA", Status: "Panitia" });
        } else {
          participantsBlue.push({ num: numStr, type: "Biru", gender: "Putra" });
        }
      }
      inclBlue.forEach(numStr => {
        if (numStr && !participantsBlue.some(p => p.num === numStr) && !exclBlue.includes(numStr)) {
          participantsBlue.push({ num: numStr, type: "Biru", gender: "Putra" });
        }
      });

      for (let i = 1; i <= totalPink; i++) {
        let numStr = i.toString().padStart(2, '0');
        if (exclPink.includes(numStr)) {
          panitiaList.push({ No_Gelang: parseInt(numStr, 10), Warna: "Pink", Gender: "Putri", Grup_ID: "PANITIA", Status: "Panitia" });
        } else {
          participantsPink.push({ num: numStr, type: "Pink", gender: "Putri" });
        }
      }
      inclPink.forEach(numStr => {
        if (numStr && !participantsPink.some(p => p.num === numStr) && !exclPink.includes(numStr)) {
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

      // Build final Hasil_Acak array
      const finalRows = [];
      panitiaList.forEach(row => finalRows.push(row));
      groups.forEach(g => {
        g.members.forEach(p => finalRows.push({
          No_Gelang: parseInt(p.num, 10),
          Warna: p.type,
          Gender: p.gender,
          Grup_ID: g.name,
          Status: "Peserta"
        }));
      });

      // Save to Firebase
      await database.ref('Hasil_Acak').remove();
      const pushPromises = finalRows.map(row => this._push('Hasil_Acak', row));
      await Promise.all(pushPromises);

      // Update config
      const snapshot = await database.ref('Config').once('value');
      const configData = snapshot.val() || {};
      let configKey = Object.keys(configData)[0];

      const newVer = Date.now();
      if (configKey) {
        await database.ref(`Config/${configKey}`).update({
          Total_Biru: totalBlue,
          Total_Pink: totalPink,
          Rule_Grup: targetPerGroup,
          Kecuali_Biru: config.excludeBlue || "",
          Kecuali_Pink: config.excludePink || "",
          Judul_Event: title,
          Tambah_Biru: config.includeBlue || "",
          Tambah_Pink: config.includePink || "",
          Data_Version: newVer,
          Show_Rundown: config.showRundown !== false,
          Show_Overthink: config.showOverthink === true,
          Shuffle_Mode: shuffleMode,
          Target_Group_Count: targetGroupCount,
          Show_Kesan: config.showKesan !== false,
          Show_Juri: config.showJuri === true,
          Show_Grup: config.showGrup !== false
        });
      }

      return { status: "success", message: "Berhasil mengacak kelompok!", dataVersion: newVer };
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

      const snapshot = await database.ref('Hasil_Acak').once('value');
      const data = snapshot.val() || {};
      let p1Key = null, p2Key = null;

      for (let key in data) {
        if (data[key].Warna === swapData.p1_type && data[key].No_Gelang.toString() === swapData.p1_num.toString()) p1Key = key;
        if (data[key].Warna === swapData.p2_type && data[key].No_Gelang.toString() === swapData.p2_num.toString()) p2Key = key;
      }

      if (!p1Key || !p2Key) return { status: "error", message: "Data tidak ditemukan" };

      const p1Group = data[p1Key].Grup_ID;
      const p2Group = data[p2Key].Grup_ID;
      
      await database.ref(`Hasil_Acak/${p1Key}/Grup_ID`).set(p2Group);
      await database.ref(`Hasil_Acak/${p2Key}/Grup_ID`).set(p1Group);

      const newVer = await this._updateDataVersionAndReturn();
      return { status: "success", message: "Swap berhasil!", dataVersion: newVer };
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

  _getRecentAnonCieCooldown(cieLog, messageId, clientId, now) {
    if (!cieLog || !clientId) return 0;
    const arr = Object.keys(cieLog).map(k => cieLog[k]);
    
    for (let i = arr.length - 1; i >= 0; i--) {
      const item = arr[i];
      const rowMessageId = item.Message_Id ? item.Message_Id.toString() : "";
      const rowClientId = item.Client_Id ? item.Client_Id.toString() : "";
      if (rowClientId !== clientId || rowMessageId !== messageId) continue;

      const rowTime = item.Timestamp ? new Date(item.Timestamp).getTime() : 0;
      if (!rowTime) continue;

      if (now - rowTime < this.ANON_CIE_COOLDOWN_MS) {
        return rowTime + this.ANON_CIE_COOLDOWN_MS;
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

  // Baca versi data saja (hanya ±600 byte), bukan seluruh database
  async getDataVersion() {
    try {
      const val = await this._once('Config');
      return this._readConfigVersion(val);
    } catch (e) {
      return 0;
    }
  },

  // Pantau perubahan Config (termasuk Data_Version) secara realtime lewat WebSocket.
  // Mengembalikan fungsi untuk menghentikan listener.
  watchDataVersion(onVersion) {
    try {
      const ref = this._ref('Config');
      const handler = (snapshot) => {
        const v = this._readConfigVersion(snapshot.val());
        if (v > 0) onVersion(v);
      };
      ref.on('value', handler, () => {});
      return () => ref.off('value', handler);
    } catch (e) {
      return null;
    }
  },

  // -------- UTILITY --------
  async _updateDataVersionAndReturn() {
    const ver = Date.now();
    const snapshot = await database.ref('Config').once('value');
    const data = snapshot.val() || {};
    let configKey = Object.keys(data)[0];
    if (configKey) {
      await database.ref(`Config/${configKey}/Data_Version`).set(ver);
    }
    return ver;
  },

  _updateDataVersion() {
    this._updateDataVersionAndReturn().catch(() => {});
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