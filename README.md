# PAT 2026 — Event Dashboard

Aplikasi dashboard acara (mobile-first) untuk PAT 2026.

## Status

Source code ini **direkonstruksi dari deployment produksi** di
<https://pat2026.vercel.app> pada 9 Desember 2026. Aplikasi ini adalah situs
statis tanpa proses build — file yang disajikan Vercel sama persis dengan file
sumbernya, sehingga hasil rekonstruksi ini lengkap dan identik dengan aslinya.

## Struktur

```
index.html          # Seluruh UI + logika Alpine.js (inline)
firebase-config.js  # Konfigurasi Firebase (Realtime Database + Auth)
firebase-db.js      # Service layer database (menggantikan backend Apps Script)
```

Tidak ada dependency lokal. Library dimuat dari CDN:

- Tailwind CSS (Play CDN)
- Alpine.js 3.x
- Firebase JS SDK 8.10.1 (app, database, auth)
- Google Fonts (Raleway)

## Menjalankan lokal

Karena memakai modul/file relatif, buka lewat web server (bukan `file://`):

```powershell
cd pat2026-site
python -m http.server 8080
```

Lalu buka <http://localhost:8080>.

## Deploy

Situs statis murni. Dari folder ini:

```powershell
vercel            # deploy preview
vercel --prod     # deploy ke produksi
```

Saat ditanya "Link to existing project?", pilih project `pat2026` agar domain
`pat2026.vercel.app` tetap dipakai. Tidak perlu build command; output directory
adalah root (`.`).

## Firebase

- Project: `pat2026-83715` (region database: `asia-southeast1`)
- Config ada di `firebase-config.js`.
- API key Firebase untuk web bersifat publik (aman ada di client); keamanan
  data diatur lewat **Firebase Realtime Database Rules**. Pastikan rules di
  Firebase Console tetap sesuai sebelum mengubah skema data.

## Catatan

- Source asli tidak tersimpan di laptop; file di sini diambil langsung dari
  deployment sehingga tidak ada riwayat Git lama. Riwayat baru dimulai dari commit
  pertama di repo ini.
- Jangan menghapus project Vercel `pat2026` sebelum source ini aman tersimpan
  (mis. di-push ke GitHub).

## App Instan (foto acara)

Tombol **Instan** di atas bottom nav membuka app terpisah lewat overlay iframe:

- URL diatur di `instant-config.js` (`window.PAT_INSTANT_URL`).
- Deploy & database app instan ada di folder `../instan-app` (Cloudflare
  Workers + R2 + D1) — lihat `../instan-app/README.md`.
- Tombol X di app instan mengirim `postMessage` sehingga overlay tertutup tanpa
  reload; pat2026 tetap di tab dan posisi terakhir.
- Untuk dev lokal: buka `http://localhost:8080/?instan=http://127.0.0.1:8787`
  setelah `npm run dev` di folder `instan-app`.

## App Kuis (Quizzly)

Item **Kuis** (item ke-7 di bottom nav) membuka app Quizzly lewat overlay iframe:

- URL diatur di `quiz-config.js` (`window.PAT_QUIZ_URL`). Kosongkan (`""`) kalau
  tombol Kuis mau disembunyikan.
- Source app ada di folder `../Quizz` (React/Vite + server Socket.IO). Build
  client dengan `npm run build` di `../Quizz/client`; server menyajikan
  `client/dist` pada port 3001.
- Tombol X di header Kuis mengirim `postMessage` `pat-quiz:close` sehingga
  overlay tertutup tanpa reload.
- Saat iframe belum selesai dimuat (Render free tier bisa cold start), overlay
  menampilkan layar tunggu “Menyiapkan Kuis…” sampai event `load` iframe.
- Untuk dev lokal, jalankan server Quizz
  (`$env:PORT=3001; node server/src/server.js` di folder `../Quizz`), lalu buka
  `http://localhost:8080/?kuis=http://localhost:3001`. Alternatif: `npm run dev`
  di `../Quizz/client` lalu buka `http://localhost:8080/?kuis=http://localhost:5173`.

