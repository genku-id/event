/**
 * PAT 2026 · Denah Lokasi & Zonasi (web component)
 *
 * Dipakai sebagai <denah-peta></denah-peta>. Semua gaya dan skrip
 * diisolasi di shadow DOM supaya tidak bentrok dengan aplikasi utama.
 * Tema gelap, mengikuti kartu-kartu app.
 */
(function () {
  "use strict";

  var ZONES = {
    "pendopo": {
      title: "Pendopo Utama",
      kicker: "AREA INTI ACARA",
      category: "Area Utama",
      color: "#F2C97E",
      bg: "rgba(196,138,44,.16)",
      tags: ["utama"],
      desc: "Aula utama pelaksanaan kegiatan. Terletak di pusat denah dengan Panggung di sisi utara dan pintu masuk utama dari arah Teras Registrasi di sisi selatan.",
      specs: [
        { label: "Posisi", val: "Tengah Kompleks" },
        { label: "Sisi Utara", val: "Panggung, Ruang VIP & R. Tidur P" },
        { label: "Sisi Selatan", val: "Teras (Tempat Registrasi)" },
        { label: "Barat / Timur", val: "Jalan Akses / Parkir Perempuan" }
      ]
    },
    "panggung": {
      title: "Panggung Utama",
      kicker: "TITIK FOKUS UTARA",
      category: "Area Utama",
      color: "#F2C97E",
      bg: "rgba(196,138,44,.16)",
      tags: ["utama"],
      desc: "Area panggung yang menempel tepat di sisi utara Pendopo, membelakangi Ruang VIP dan Ruang Tidur Perempuan.",
      specs: [
        { label: "Posisi", val: "Sisi Utara Pendopo" },
        { label: "Belakang Panggung", val: "Ruang VIP & Ruang Tidur Perempuan" }
      ]
    },
    "teras": {
      title: "Teras (Tempat Registrasi)",
      kicker: "ALUR KEDATANGAN",
      category: "Area Utama",
      color: "#A9F0D6",
      bg: "rgba(16,185,129,.16)",
      tags: ["utama"],
      desc: "Area penyambutan dan meja registrasi tamu yang berada tepat di depan (sisi selatan) Pendopo sebelum memasuki area utama.",
      specs: [
        { label: "Posisi", val: "Sisi Selatan Pendopo" },
        { label: "Fungsi", val: "Meja Registrasi & Alur Masuk" }
      ]
    },
    "ruang-vip": {
      title: "Ruang VIP",
      kicker: "RUANG KHUSUS",
      category: "VIP",
      color: "#D6C2FF",
      bg: "rgba(124,58,237,.18)",
      tags: ["vip", "utama"],
      desc: "Ruangan khusus tamu VIP atau transit pengisi acara yang terletak di sudut barat laut kompleks, tepat di belakang panggung sisi barat.",
      specs: [
        { label: "Posisi", val: "Barat Laut (Belakang Panggung)" },
        { label: "Toilet Terdekat", val: "KM Perempuan (Sisi Utara VIP)" }
      ]
    },
    "ruang-tidur-p": {
      title: "Ruang Tidur Perempuan",
      kicker: "ZONA ISTIRAHAT PEREMPUAN",
      category: "Khusus Perempuan",
      color: "#FF7AB8",
      bg: "rgba(219,39,119,.16)",
      tags: ["perempuan"],
      desc: "Area istirahat/menginap khusus perempuan di bagian utara-timur laut, tepat di belakang panggung dengan pintu di sudut tenggara.",
      specs: [
        { label: "Posisi", val: "Timur Laut (Belakang Panggung)" },
        { label: "Fasilitas Dalam", val: "KM Perempuan (Pojok Timur Laut)" }
      ]
    },
    "parkir-laki": {
      title: "Tempat Parkir Laki-Laki",
      kicker: "ZONA PARKIR BARAT",
      category: "Khusus Laki-Laki",
      color: "#7EA6FF",
      bg: "rgba(37,99,235,.16)",
      tags: ["laki", "parkir"],
      desc: "Area parkir kendaraan tamu/peserta laki-laki di sisi barat, dipisahkan oleh jalan akses dari bangunan Pendopo.",
      specs: [
        { label: "Posisi", val: "Sisi Barat (Seberang Jalan)" },
        { label: "Parkir Cadangan", val: "Lapangan Voli (Sisi Selatan)" }
      ]
    },
    "lapangan-voli": {
      title: "Lapangan Voli (Opsi Parkir)",
      kicker: "PARKIR CADANGAN",
      category: "Opsi Parkir",
      color: "#7EA6FF",
      bg: "rgba(37,99,235,.16)",
      tags: ["laki", "parkir"],
      desc: "Area lapangan voli di sudut barat daya yang difungsikan sebagai opsi tempat parkir tambahan apabila area parkir utama penuh.",
      specs: [
        { label: "Posisi", val: "Sudut Barat Daya (Selatan Parkir L)" },
        { label: "Status", val: "Opsi / Cadangan Tempat Parkir" }
      ]
    },
    "parkir-perempuan": {
      title: "Tempat Parkir Perempuan",
      kicker: "ZONA PARKIR TIMUR",
      category: "Khusus Perempuan",
      color: "#FF7AB8",
      bg: "rgba(219,39,119,.16)",
      tags: ["perempuan", "parkir"],
      desc: "Jalur area parkir memanjang khusus kendaraan perempuan di sisi timur (kanan) bangunan Pendopo.",
      specs: [
        { label: "Posisi", val: "Sisi Timur (Menempel Dinding Timur)" },
        { label: "Akses Terdekat", val: "Teras Registrasi & KM Perempuan Luar" }
      ]
    },
    "jalan": {
      title: "Jalan Akses Utama",
      kicker: "SIRKULASI KENDARAAN",
      category: "Akses & Jalan",
      color: "#D8D5CD",
      bg: "rgba(255,255,255,.08)",
      tags: ["parkir", "utama"],
      desc: "Jalan penghubung membujur utara-selatan di sisi barat Pendopo yang memisahkan area Parkir Laki-laki dengan kompleks Pendopo.",
      specs: [
        { label: "Orientasi", val: "Membujur Utara - Selatan" },
        { label: "Posisi", val: "Antara Parkir Laki-laki & Pendopo" }
      ]
    },
    "km-p-selatan": {
      title: "Kamar Mandi Perempuan (Utama)",
      kicker: "SANITASI PEREMPUAN",
      category: "Khusus Perempuan",
      color: "#FF7AB8",
      bg: "rgba(219,39,119,.16)",
      tags: ["perempuan"],
      desc: "Unit kamar mandi khusus perempuan di area luar bagian tenggara, berdekatan dengan Teras Registrasi dan Parkir Perempuan.",
      specs: [
        { label: "Posisi", val: "Tenggara (Selatan Parkir Perempuan)" },
        { label: "Peruntukan", val: "Khusus Tamu / Peserta Perempuan" }
      ]
    },
    "km-p-barat": {
      title: "KM Perempuan (Sisi VIP)",
      kicker: "SANITASI PEREMPUAN",
      category: "Khusus Perempuan",
      color: "#FF7AB8",
      bg: "rgba(219,39,119,.16)",
      tags: ["perempuan"],
      desc: "Kamar mandi khusus perempuan di ujung paling barat laut, tepat di sebelah utara Ruang VIP.",
      specs: [
        { label: "Posisi", val: "Pojok Barat Laut (Utara Ruang VIP)" },
        { label: "Peruntukan", val: "Khusus Perempuan / VIP" }
      ]
    },
    "km-p-timur": {
      title: "KM Perempuan (Dalam R. Tidur)",
      kicker: "SANITASI PEREMPUAN",
      category: "Khusus Perempuan",
      color: "#FF7AB8",
      bg: "rgba(219,39,119,.16)",
      tags: ["perempuan"],
      desc: "Kamar mandi khusus perempuan di sudut timur laut yang terintegrasi dengan area Ruang Tidur Perempuan.",
      specs: [
        { label: "Posisi", val: "Pojok Timur Laut (Utara R. Tidur P)" },
        { label: "Peruntukan", val: "Khusus Perempuan" }
      ]
    },
    "km-laki-note": {
      title: "Kamar Mandi Laki-Laki",
      kicker: "KETENTUAN SANITASI LAKI-LAKI",
      category: "Khusus Laki-Laki",
      color: "#7EA6FF",
      bg: "rgba(37,99,235,.16)",
      tags: ["laki"],
      desc: "Sesuai catatan pada denah: seluruh sisa kamar mandi lain yang tersedia di lokasi (di luar 3 kamar mandi khusus perempuan) dialokasikan untuk kamar mandi laki-laki.",
      specs: [
        { label: "Aturan Denah", val: "Sisa kamar mandi yang bisa digunakan" },
        { label: "Pengecualian", val: "Bukan KM bertanda Khusus Perempuan" }
      ]
    }
  };

  var CSS = `
    :host {
      display: block;
      --bg: #141313;
      --card: #1b1a19;
      --card-2: #201f1d;
      --ink: #f4f4f2;
      --ink-2: #b9b7b2;
      --ink-3: #8f8d87;
      --line: rgba(255,255,255,.12);
      --line-strong: rgba(255,255,255,.2);
      --accent: #2563eb;
      --accent-soft: rgba(37,99,235,.16);

      --z-pendopo-bg: rgba(196,138,44,.14);
      --z-pendopo-bd: #C48A2C;
      --z-pendopo-tx: #F2C97E;
      --z-male-bg: rgba(37,99,235,.16);
      --z-male-bd: #2563eb;
      --z-male-tx: #7EA6FF;
      --z-female-bg: rgba(219,39,119,.16);
      --z-female-bd: #db2777;
      --z-female-tx: #FF7AB8;
      --z-vip-bg: rgba(124,58,237,.18);
      --z-vip-bd: #A578FF;
      --z-vip-tx: #D6C2FF;
      --z-public-bg: rgba(16,185,129,.16);
      --z-public-bd: #34C79A;
      --z-public-tx: #A9F0D6;
      --z-road-bd: #5a5751;

      font-family: "Raleway", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: var(--ink);
      line-height: 1.4;
      -webkit-font-smoothing: antialiased;
    }

    *, *::before, *::after { box-sizing: border-box; }
    button { font-family: inherit; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    .dhead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
    }

    .tag {
      display: inline-block;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: .14em;
      text-transform: uppercase;
      color: var(--ink-3);
    }

    .dtitle {
      margin: 2px 0 0;
      font-size: 19px;
      font-weight: 900;
      letter-spacing: -.01em;
      color: #fff;
      line-height: 1.15;
    }

    .dactions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }

    .dbtn {
      min-height: 32px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--line-strong);
      background: var(--card-2);
      color: #e8e6e1;
      font-size: 15px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      transition: background .15s ease, border-color .15s ease;
    }
    .dbtn:hover { background: #2a2927; }
    .dbtn:active { transform: scale(.97); }
    .dbtn-text { display: none; }
    @media (min-width: 420px) { .dbtn-text { display: inline; } }

    .filters {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding: 10px 2px 2px;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
    }
    .filters::-webkit-scrollbar { display: none; }

    .chip {
      flex: 0 0 auto;
      min-height: 32px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--card-2);
      color: var(--ink-2);
      font-size: 15px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
      transition: background .16s ease, border-color .16s ease, color .16s ease;
    }
    .chip .dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
    .chip.active {
      background: var(--accent);
      border-color: var(--accent);
      color: #fff;
      box-shadow: 0 3px 12px rgba(37,99,235,.35);
    }

    .workspace {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      margin-top: 10px;
      align-items: start;
    }
    @media (min-width: 960px) {
      .workspace { grid-template-columns: minmax(0, 1.45fr) minmax(260px, .85fr); }
    }

    .frame {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 10px;
      min-width: 0;
      box-shadow: 0 8px 24px rgba(0,0,0,.25);
    }
    @media (min-width: 640px) { .frame { padding: 14px; } }

    .meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
      padding-bottom: 8px;
      border-bottom: 1px dashed var(--line);
    }

    .meta-hint {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 13.5px;
      color: var(--ink-3);
      line-height: 1.3;
    }
    .meta-hint svg { flex-shrink: 0; }

    .compass {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
      padding: 2px 6px;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
      background: var(--card-2);
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      color: #e8e6e1;
    }

    .site-plan {
      width: 100%;
      display: grid;
      grid-template-columns: minmax(0, 26%) 28px minmax(0, 1fr) 44px;
      grid-template-rows: auto auto minmax(175px, auto) auto auto;
      gap: 6px;
    }
    @media (min-width: 640px) {
      .site-plan {
        grid-template-columns: 150px 40px minmax(0, 1fr) 68px;
        grid-template-rows: auto auto minmax(225px, auto) auto auto;
        gap: 9px;
      }
    }

    .zone {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      text-align: center;
      min-height: 44px;
      padding: 6px 4px;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
      background: var(--card-2);
      color: var(--ink);
      font-family: inherit;
      cursor: pointer;
      user-select: none;
      transition: transform .15s ease, box-shadow .15s ease, opacity .2s ease;
    }
    .zone:active { transform: scale(.97); }
    .zone.is-selected {
      box-shadow: 0 0 0 2px #fff, 0 6px 18px rgba(0,0,0,.4);
      z-index: 5;
    }
    .zone.is-dimmed { opacity: .24; filter: grayscale(80%); }

    @media (min-width: 640px) {
      .zone { border-width: 1.5px; padding: 9px 8px; }
    }

    .zone-badge {
      display: inline-block;
      margin-bottom: 3px;
      padding: 1px 5px;
      border-radius: 3px;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: .05em;
      text-transform: uppercase;
      line-height: 1.15;
    }
    @media (min-width: 640px) {
      .zone-badge { font-size: 13px; padding: 2px 6px; margin-bottom: 4px; }
    }

    .zone-title {
      font-size: 14.5px;
      font-weight: 800;
      line-height: 1.15;
      letter-spacing: .01em;
      text-transform: uppercase;
      word-break: break-word;
    }
    @media (min-width: 640px) { .zone-title { font-size: 16.5px; } }

    .zone-sub {
      margin-top: 2px;
      font-size: 12.5px;
      font-weight: 500;
      line-height: 1.2;
      opacity: .9;
    }
    @media (min-width: 640px) { .zone-sub { font-size: 14.5px; } }

    .zone--pendopo {
      background: var(--z-pendopo-bg);
      border-color: var(--z-pendopo-bd);
      color: var(--z-pendopo-tx);
    }
    .zone--pendopo .zone-badge { background: var(--z-pendopo-bd); color: #1a1205; }

    .zone--male {
      background: var(--z-male-bg);
      border-color: var(--z-male-bd);
      color: var(--z-male-tx);
    }
    .zone--male .zone-badge { background: var(--z-male-bd); color: #0b0b0b; }

    .zone--female {
      background: var(--z-female-bg);
      border-color: var(--z-female-bd);
      color: var(--z-female-tx);
    }
    .zone--female .zone-badge { background: var(--z-female-bd); color: #0b0b0b; }

    .zone--vip {
      background: var(--z-vip-bg);
      border-color: var(--z-vip-bd);
      color: var(--z-vip-tx);
    }
    .zone--vip .zone-badge { background: var(--z-vip-bd); color: #170a2e; }

    .zone--public {
      background: var(--z-public-bg);
      border-color: var(--z-public-bd);
      color: var(--z-public-tx);
    }
    .zone--public .zone-badge { background: var(--z-public-bd); color: #04231a; }

    .zone--road {
      background: repeating-linear-gradient(
        0deg,
        #242322,
        #242322 10px,
        #2b2a27 10px,
        #2b2a27 20px
      );
      border: 1px dashed var(--z-road-bd);
      color: #d8d5cd;
    }

    .north-indicator {
      grid-column: 1 / 3;
      grid-row: 1 / 3;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 4px;
      border: 1px dashed var(--line);
      border-radius: 6px;
      background: rgba(255,255,255,.03);
    }
    .north-indicator svg { stroke: #b9b7b2; }
    .north-indicator text { fill: #b9b7b2; }
    .north-label {
      margin-top: 2px;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12px;
      color: var(--ink-3);
    }

    .north-complex {
      grid-column: 3 / 4;
      grid-row: 1 / 3;
      display: grid;
      grid-template-columns: .88fr 1.12fr;
      grid-template-rows: auto auto auto;
      gap: 5px;
      padding: 5px;
      background: #191817;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
    }
    @media (min-width: 640px) { .north-complex { gap: 7px; padding: 8px; } }

    .pos-km-p1 { grid-column: 1 / 2; grid-row: 1 / 2; padding: 6px 4px; }
    .pos-km-p2 { grid-column: 2 / 3; grid-row: 1 / 2; justify-self: end; width: 78%; padding: 6px 4px; }
    .pos-vip { grid-column: 1 / 2; grid-row: 2 / 3; min-height: 58px; }
    .pos-tidur-p { grid-column: 2 / 3; grid-row: 2 / 3; min-height: 58px; position: relative; }

    .door-notch {
      position: absolute;
      right: 3px;
      bottom: 3px;
      width: 11px;
      height: 11px;
      border-top: 1.5px solid var(--z-female-bd);
      border-left: 1.5px solid var(--z-female-bd);
      border-top-left-radius: 100%;
      opacity: .85;
    }

    .pos-panggung {
      grid-column: 1 / 3;
      grid-row: 3 / 4;
      flex-direction: row;
      gap: 6px;
      padding: 7px 8px;
    }

    .pos-parkir-l { grid-column: 1 / 2; grid-row: 3 / 4; align-self: start; min-height: 112px; margin-top: 6px; }
    @media (min-width: 640px) { .pos-parkir-l { min-height: 140px; margin-top: 12px; } }

    .pos-voli { grid-column: 1 / 2; grid-row: 4 / 6; min-height: 104px; border-style: dashed; }

    .pos-jalan {
      grid-column: 2 / 3;
      grid-row: 3 / 4;
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      padding: 4px 2px;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: .14em;
    }
    @media (min-width: 640px) { .pos-jalan { font-size: 14px; letter-spacing: .2em; } }
    .pos-jalan:active { transform: rotate(180deg) scale(.97); }

    .pos-pendopo { grid-column: 3 / 4; grid-row: 3 / 4; min-height: 180px; }
    .pos-pendopo .zone-title {
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: clamp(22px, 6vw, 32px);
      font-weight: 400;
      letter-spacing: .04em;
    }

    .pos-parkir-p { grid-column: 4 / 5; grid-row: 3 / 4; padding: 6px 3px; }

    .vertical-text {
      writing-mode: vertical-rl;
      text-orientation: mixed;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: .04em;
      text-transform: uppercase;
      line-height: 1.1;
    }
    @media (min-width: 640px) { .vertical-text { font-size: 15px; letter-spacing: .06em; } }

    .pos-teras { grid-column: 2 / 5; grid-row: 4 / 5; min-height: 58px; border-top: 2px solid var(--z-public-bd); }
    .pos-km-p3 { grid-column: 3 / 5; grid-row: 5 / 6; justify-self: end; width: 82%; min-height: 56px; }

    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin-top: 10px;
      padding: 9px 11px;
      border: 1px solid #2563eb;
      border-left: 4px solid #2563eb;
      border-radius: 9px;
      background: rgba(37,99,235,.11);
      cursor: pointer;
    }

    .note-icon {
      flex-shrink: 0;
      width: 20px;
      height: 20px;
      margin-top: 1px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: #2563eb;
      color: #fff;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 16px;
      font-weight: 700;
    }

    .note strong {
      display: block;
      margin-bottom: 1px;
      font-size: 14.5px;
      color: #7EA6FF;
    }
    .note p { font-size: 14px; color: #7EA6FF; line-height: 1.4; }

    .side { display: flex; flex-direction: column; gap: 10px; min-width: 0; }

    .inspector {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 40;
      max-height: 72vh;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 2px 14px calc(12px + env(safe-area-inset-bottom, 0px));
      background: var(--card);
      border: 1px solid var(--line-strong);
      border-bottom: 0;
      border-radius: 16px 16px 0 0;
      box-shadow: 0 -14px 40px rgba(0, 0, 0, .55);
      min-width: 0;
    }

    .sheet-handle {
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 0 0 8px;
      cursor: pointer;
    }
    .sheet-pill {
      width: 38px;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, .3);
    }

    .sheet-spacer { height: 150px; }

    .insp-head-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .btn-sheet {
      width: 28px;
      height: 28px;
      flex-shrink: 0;
      display: grid;
      place-items: center;
      border-radius: 50%;
      border: 1px solid var(--line-strong);
      background: var(--card-2);
      color: #e8e6e1;
      cursor: pointer;
    }
    .btn-sheet svg { transition: transform .2s ease; }

    .inspector.is-collapsed .insp-body { display: none; }
    .inspector.is-collapsed .btn-sheet svg { transform: rotate(180deg); }

    @media (min-width: 960px) {
      .inspector {
        position: sticky;
        top: 76px;
        bottom: auto;
        left: auto;
        right: auto;
        max-height: none;
        overflow: visible;
        padding: 12px;
        border: 1px solid var(--line);
        border-radius: 14px;
        box-shadow: none;
      }
      .sheet-handle,
      .btn-sheet,
      .sheet-spacer { display: none; }
      .inspector.is-collapsed .insp-body { display: block; }
    }

    .insp-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }

    .insp-kicker {
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
      color: #7EA6FF;
    }

    .insp-title {
      margin: 2px 0 0;
      font-size: 21px;
      font-weight: 900;
      line-height: 1.15;
      color: #fff;
      letter-spacing: -.01em;
    }

    .insp-pill {
      flex-shrink: 0;
      padding: 3px 8px;
      border: 1px solid currentColor;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
    }

    .insp-desc {
      margin: 9px 0 0;
      padding-top: 9px;
      border-top: 1px solid var(--line);
      font-size: 14.5px;
      line-height: 1.5;
      color: var(--ink-2);
    }

    .insp-specs {
      list-style: none;
      margin: 9px 0 0;
      padding: 9px 0 0;
      border-top: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .insp-specs li {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      font-size: 14px;
    }
    .spec-label { color: var(--ink-3); font-weight: 600; }
    .spec-val { color: var(--ink); font-weight: 700; text-align: right; }

    .directory {
      padding: 12px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 14px;
      min-width: 0;
    }

    .dir-title {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
      color: var(--ink-3);
    }

    .search {
      width: 100%;
      margin-bottom: 8px;
      padding: 8px 10px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--card-2);
      color: var(--ink);
      font-family: inherit;
      font-size: 15px;
    }
    .search::placeholder { color: var(--ink-3); }
    .search:focus { outline: none; border-color: var(--accent); }

    .dir-list { display: grid; grid-template-columns: 1fr; gap: 5px; }
    @media (min-width: 560px) and (max-width: 959px) { .dir-list { grid-template-columns: 1fr 1fr; } }

    .dir-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      width: 100%;
      min-width: 0;
      overflow: hidden;
      min-height: 36px;
      padding: 7px 9px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--card-2);
      color: var(--ink);
      text-align: left;
      cursor: pointer;
    }
    .dir-item.active { border-color: #fff; background: #262523; }

    .dir-left { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
    .dir-dot { width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
    .dir-name { font-size: 14.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dir-loc {
      flex: 0 1 auto;
      max-width: 50%;
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: "Raleway", ui-sans-serif, system-ui, sans-serif;
      font-size: 12px;
      color: var(--ink-3);
      white-space: nowrap;
    }

    .empty {
      display: none;
      padding: 14px 8px;
      text-align: center;
      font-size: 14.5px;
      color: var(--ink-3);
    }

    @media (prefers-reduced-motion: reduce) {
      * { transition: none !important; }
    }
  `;

  var HTML = `
    <div class="dhead">
      <div>
        <span class="tag">Denah Lokasi</span>
        <h2 class="dtitle">Tata Ruang &amp; Zonasi</h2>
      </div>
      <div class="dactions">
        <button type="button" class="dbtn" id="btnReset" title="Reset pilihan dan filter">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          <span class="dbtn-text">Reset</span>
        </button>
        <button type="button" class="dbtn" id="btnPrint" title="Cetak denah">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
          <span class="dbtn-text">Cetak</span>
        </button>
      </div>
    </div>

    <nav class="filters" aria-label="Filter Zonasi">
      <button type="button" class="chip active" data-filter="all" role="tab" aria-selected="true">Semua Area</button>
      <button type="button" class="chip" data-filter="utama" role="tab" aria-selected="false"><span class="dot" style="background: var(--z-pendopo-bd);"></span>Area Utama</button>
      <button type="button" class="chip" data-filter="perempuan" role="tab" aria-selected="false"><span class="dot" style="background: var(--z-female-bd);"></span>Perempuan</button>
      <button type="button" class="chip" data-filter="laki" role="tab" aria-selected="false"><span class="dot" style="background: var(--z-male-bd);"></span>Laki-Laki</button>
      <button type="button" class="chip" data-filter="parkir" role="tab" aria-selected="false"><span class="dot" style="background: #d8d5cd;"></span>Parkir &amp; Jalan</button>
      <button type="button" class="chip" data-filter="vip" role="tab" aria-selected="false"><span class="dot" style="background: var(--z-vip-bd);"></span>VIP</button>
    </nav>

    <div class="workspace">
      <section class="frame" aria-label="Peta denah interaktif">
        <div class="meta">
          <span class="meta-hint">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
            Ketuk area pada peta untuk info lokasi
          </span>
          <div class="compass" aria-label="Arah mata angin: utara ke atas">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>
            <span>UTARA</span>
          </div>
        </div>

        <div class="site-plan">
          <div class="north-indicator" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 48 48" fill="none">
              <line x1="24" y1="42" x2="24" y2="8" stroke-width="2.2"/>
              <line x1="10" y1="24" x2="38" y2="24" stroke-width="1.6"/>
              <polyline points="19,14 24,7 29,14" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
              <text x="24" y="5" text-anchor="middle" font-family="Raleway, sans-serif" font-size="11" font-weight="700">U</text>
            </svg>
            <span class="north-label">UTARA</span>
          </div>

          <div class="north-complex">
            <button type="button" class="zone zone--female pos-km-p1" data-zone="km-p-barat" data-tags="perempuan">
              <span class="zone-badge">KM 1</span>
              <span class="zone-title">KM Perempuan</span>
            </button>
            <button type="button" class="zone zone--female pos-km-p2" data-zone="km-p-timur" data-tags="perempuan">
              <span class="zone-badge">KM 2</span>
              <span class="zone-title">KM Perempuan</span>
            </button>
            <button type="button" class="zone zone--vip pos-vip" data-zone="ruang-vip" data-tags="vip utama">
              <span class="zone-badge">VIP</span>
              <span class="zone-title">Ruang VIP</span>
            </button>
            <button type="button" class="zone zone--female pos-tidur-p" data-zone="ruang-tidur-p" data-tags="perempuan">
              <span class="zone-badge">ISTIRAHAT</span>
              <span class="zone-title">Ruang Tidur Perempuan</span>
              <span class="door-notch" aria-hidden="true"></span>
            </button>
            <button type="button" class="zone zone--pendopo pos-panggung" data-zone="panggung" data-tags="utama">
              <span class="zone-badge" style="margin-bottom:0;">UTARA</span>
              <span class="zone-title">Panggung</span>
            </button>
          </div>

          <button type="button" class="zone zone--male pos-parkir-l" data-zone="parkir-laki" data-tags="laki parkir">
            <span class="zone-badge">PARKIR L</span>
            <span class="zone-title">Tempat Parkir Laki-Laki</span>
          </button>

          <button type="button" class="zone zone--road pos-jalan" data-zone="jalan" data-tags="parkir utama">JALAN</button>

          <button type="button" class="zone zone--pendopo pos-pendopo is-selected" data-zone="pendopo" data-tags="utama">
            <span class="zone-badge">AREA INTI</span>
            <span class="zone-title">PENDOPO</span>
            <span class="zone-sub">Aula Utama Acara</span>
          </button>

          <button type="button" class="zone zone--female pos-parkir-p" data-zone="parkir-perempuan" data-tags="perempuan parkir">
            <span class="vertical-text">Tempat Parkir Perempuan</span>
          </button>

          <button type="button" class="zone zone--male pos-voli" data-zone="lapangan-voli" data-tags="laki parkir">
            <span class="zone-badge">CADANGAN</span>
            <span class="zone-title">Lapangan Voli</span>
            <span class="zone-sub">(Opsi Tempat Parkir)</span>
          </button>

          <button type="button" class="zone zone--public pos-teras" data-zone="teras" data-tags="utama">
            <span class="zone-badge">PINTU MASUK SELATAN</span>
            <span class="zone-title">Teras (Tempat Registrasi)</span>
          </button>

          <button type="button" class="zone zone--female pos-km-p3" data-zone="km-p-selatan" data-tags="perempuan">
            <span class="zone-badge">KM 3 • LUAR</span>
            <span class="zone-title">Kamar Mandi Perempuan</span>
          </button>
        </div>

        <div class="note" id="noteCallout" role="button" tabindex="0" aria-label="Lihat ketentuan kamar mandi laki-laki">
          <div class="note-icon">!</div>
          <div>
            <strong>Ketentuan Kamar Mandi Laki-Laki</strong>
            <p>"Sisa kamar mandi yang bisa digunakan adalah untuk kamar mandi laki-laki" (selain 3 titik KM khusus Perempuan).</p>
          </div>
        </div>
      </section>

      <aside class="side" aria-label="Detail informasi area">
        <div class="inspector" id="inspectorCard" aria-live="polite">
          <div class="sheet-handle" id="sheetHandle" role="button" tabindex="0" aria-label="Buka atau tutup detail lokasi" title="Ketuk untuk buka/tutup detail">
            <span class="sheet-pill" aria-hidden="true"></span>
          </div>
          <div class="insp-head">
            <div>
              <div class="insp-kicker" id="inspKicker">AREA INTI ACARA</div>
              <h3 class="insp-title" id="inspTitle">Pendopo Utama</h3>
            </div>
            <div class="insp-head-right">
              <span class="insp-pill" id="inspPill">Area Utama</span>
              <button type="button" class="btn-sheet" id="btnToggleSheet" aria-label="Buka atau tutup detail lokasi" aria-expanded="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>
          </div>
          <div class="insp-body">
            <p class="insp-desc" id="inspDesc"></p>
            <ul class="insp-specs" id="inspSpecs"></ul>
          </div>
        </div>

        <div class="directory">
          <div class="dir-title">
            <span>Daftar Titik Lokasi</span>
            <span id="dirCount">13/13</span>
          </div>
          <input type="search" class="search" id="searchInput" placeholder="Cari lokasi (mis. parkir, vip, km, voli)" aria-label="Cari nama area">
          <div class="dir-list" id="directoryList"></div>
          <div class="empty" id="emptyState">Tidak ada area yang cocok dengan pencarian Anda.</div>
        </div>
      </aside>
    </div>
    <div class="sheet-spacer" id="sheetSpacer" aria-hidden="true"></div>
  `;

  function DenahPeta() {
    return Reflect.construct(HTMLElement, [], DenahPeta);
  }
  DenahPeta.prototype = Object.create(HTMLElement.prototype);
  DenahPeta.prototype.constructor = DenahPeta;
  Object.setPrototypeOf(DenahPeta, HTMLElement);

  DenahPeta.prototype.connectedCallback = function () {
    if (this._built) return;
    this._built = true;

    var root = this.attachShadow({ mode: "open" });
    root.innerHTML = "<style>" + CSS + "</style>" + HTML;

    var $ = function (id) { return root.getElementById(id); };
    var zoneButtons = root.querySelectorAll(".zone");
    var filterChips = root.querySelectorAll(".chip");
    var directoryList = $("directoryList");
    var searchInput = $("searchInput");
    var emptyState = $("emptyState");
    var dirCount = $("dirCount");
    var inspectorCard = $("inspectorCard");
    var sheetHandle = $("sheetHandle");
    var sheetToggle = $("btnToggleSheet");
    var sheetSpacer = $("sheetSpacer");
    var activeZoneId = "pendopo";
    var isSheetCollapsed = false;

    // Di layar sempit (kontainer < 900px) detail menjadi bottom sheet;
    // di desktop menjadi panel sticky. Samakan dengan file desain asli.
    function isWideLayout() {
      return window.matchMedia("(min-width: 960px)").matches;
    }

    function syncSheetSpacer() {
      if (!sheetSpacer) return;
      if (isWideLayout()) { sheetSpacer.style.height = "0px"; return; }
      sheetSpacer.style.height = (inspectorCard.offsetHeight + 16) + "px";
    }

    function setSheetCollapsed(collapsed) {
      isSheetCollapsed = collapsed;
      inspectorCard.classList.toggle("is-collapsed", collapsed);
      sheetToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      syncSheetSpacer();
    }

    function renderInspector(zoneId, expandSheet) {
      var data = ZONES[zoneId];
      if (!data) return;
      activeZoneId = zoneId;

      // Saat pertama dibuka, sheet sengaja tetap tertutup agar denah tidak
      // tertutup. Peserta membukanya lewat tombol ^ (atau ketuk zona).
      if (expandSheet !== false && isSheetCollapsed) setSheetCollapsed(false);

      $("inspKicker").textContent = data.kicker;
      $("inspTitle").textContent = data.title;

      var pill = $("inspPill");
      pill.textContent = data.category;
      pill.style.color = data.color;
      pill.style.background = data.bg;

      $("inspDesc").textContent = data.desc;

      $("inspSpecs").innerHTML = data.specs.map(function (s) {
        return '<li><span class="spec-label"></span><span class="spec-val"></span></li>';
      }).join("");

      // Isi teks lewat textContent supaya tidak ada HTML injection.
      var items = $("inspSpecs").children;
      data.specs.forEach(function (s, index) {
        if (!items[index]) return;
        items[index].children[0].textContent = s.label;
        items[index].children[1].textContent = s.val;
      });

      zoneButtons.forEach(function (btn) {
        btn.classList.toggle("is-selected", btn.dataset.zone === zoneId);
      });

      root.querySelectorAll(".dir-item").forEach(function (item) {
        item.classList.toggle("active", item.dataset.zone === zoneId);
      });

      syncSheetSpacer();
    }

    function applyFilter(filterKey) {
      filterChips.forEach(function (chip) {
        var isSelected = chip.dataset.filter === filterKey;
        chip.classList.toggle("active", isSelected);
        chip.setAttribute("aria-selected", isSelected ? "true" : "false");
      });

      zoneButtons.forEach(function (btn) {
        if (filterKey === "all") {
          btn.classList.remove("is-dimmed");
        } else {
          var tags = (btn.dataset.tags || "").split(" ");
          btn.classList.toggle("is-dimmed", tags.indexOf(filterKey) === -1);
        }
      });
    }

    function renderDirectory(query) {
      var q = String(query || "").trim().toLowerCase();
      var entries = Object.keys(ZONES).filter(function (id) {
        var item = ZONES[id];
        if (!q) return true;
        return item.title.toLowerCase().indexOf(q) !== -1 ||
          item.category.toLowerCase().indexOf(q) !== -1 ||
          item.desc.toLowerCase().indexOf(q) !== -1;
      });

      dirCount.textContent = entries.length + "/" + Object.keys(ZONES).length;

      if (entries.length === 0) {
        directoryList.innerHTML = "";
        emptyState.style.display = "block";
        return;
      }

      emptyState.style.display = "none";

      directoryList.innerHTML = entries.map(function (id) {
        var item = ZONES[id];
        return '<button type="button" class="dir-item' + (id === activeZoneId ? " active" : "") + '" data-zone="' + id + '">' +
          '<span class="dir-left"><span class="dir-dot" style="background:' + item.color + ';"></span>' +
          '<span class="dir-name"></span></span>' +
          '<span class="dir-loc"></span></button>';
      }).join("");

      var buttons = directoryList.querySelectorAll(".dir-item");
      entries.forEach(function (id, index) {
        if (!buttons[index]) return;
        buttons[index].querySelector(".dir-name").textContent = ZONES[id].title;
        buttons[index].querySelector(".dir-loc").textContent = ZONES[id].category;
      });

      buttons.forEach(function (btn) {
        btn.addEventListener("click", function () {
          renderInspector(btn.dataset.zone);
          var plan = root.querySelector(".site-plan");
          if (!isWideLayout() && plan) {
            plan.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        });
      });
    }

    zoneButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        renderInspector(btn.dataset.zone);
      });
    });

    filterChips.forEach(function (chip) {
      chip.addEventListener("click", function () {
        applyFilter(chip.dataset.filter);
      });
    });

    sheetHandle.addEventListener("click", function () {
      setSheetCollapsed(!isSheetCollapsed);
    });
    sheetHandle.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setSheetCollapsed(!isSheetCollapsed);
      }
    });
    sheetToggle.addEventListener("click", function (event) {
      event.stopPropagation();
      setSheetCollapsed(!isSheetCollapsed);
    });

    window.addEventListener("resize", syncSheetSpacer);
    if (window.ResizeObserver) {
      new ResizeObserver(syncSheetSpacer).observe(inspectorCard);
    }

    var note = $("noteCallout");
    note.addEventListener("click", function () { renderInspector("km-laki-note"); });
    note.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        renderInspector("km-laki-note");
      }
    });

    searchInput.addEventListener("input", function (event) {
      renderDirectory(event.target.value);
    });

    $("btnReset").addEventListener("click", function () {
      searchInput.value = "";
      applyFilter("all");
      renderDirectory("");
      renderInspector("pendopo");
    });

    $("btnPrint").addEventListener("click", function () {
      // Cetak lewat jendela terpisah supaya hanya denah yang tercetak,
      // bukan seluruh halaman aplikasi.
      var win = window.open("", "_blank");
      if (!win) { window.print(); return; }
      try {
        // Konten shadow tidak punya host di jendela cetak, jadi :host
        // diganti kelas pembungkus agar variabel & container query tetap jalan.
        var printCSS = CSS.replace(/:host/g, ".denah-print-root");
        var content = root.innerHTML.replace(/^\s*<style>[\s\S]*?<\/style>\s*/, "");
        win.document.open();
        win.document.write(
          '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
          "<title>Denah Lokasi - Tata Ruang & Zonasi</title>" +
          '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
          '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Raleway:wght@400;500;600;700;800;900&display=swap">' +
          "<style>" + printCSS + "</style>" +
          "<style>@page{size:A4;margin:8mm}html,body{background:#141313;" +
          "-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
          "body{margin:0;padding:10px}" +
          ".inspector{position:static !important;bottom:auto !important;left:auto !important;" +
          "right:auto !important;max-height:none !important;overflow:visible !important;" +
          "box-shadow:none !important;border:1px solid #3a3a3a !important;" +
          "border-radius:12px !important;padding:12px !important;margin-top:10px}" +
          ".sheet-handle,.btn-sheet,.sheet-spacer{display:none !important}" +
          ".inspector .insp-body{display:block !important}</style>" +
          '</head><body><div class="denah-print-root">' + content + "</div></body></html>"
        );
        win.document.close();
        win.focus();
        setTimeout(function () { win.print(); }, 400);
      } catch (e) {
        try { win.close(); } catch (ignored) { /* abaikan */ }
        window.print();
      }
    });

    renderDirectory("");
    renderInspector("pendopo", false);
    // Mulai dalam keadaan tertutup di layar kecil supaya seluruh denah
    // langsung terlihat; panel dibuka lewat tombol ^ / handle.
    if (!isWideLayout()) setSheetCollapsed(true);
  };

  if (!customElements.get("denah-peta")) {
    customElements.define("denah-peta", DenahPeta);
  }
})();
