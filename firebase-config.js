// Firebase Configuration - PAT 2026
const firebaseConfig = {
  apiKey: "AIzaSyDjJBYoNHsQZddrtQ-L9Ne0om6Fe6kgPqg",
  authDomain: "pat2026-83715.firebaseapp.com",
  databaseURL: "https://pat2026-83715-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "pat2026-83715",
  storageBucket: "pat2026-83715.firebasestorage.app",
  messagingSenderId: "977478256105",
  appId: "1:977478256105:web:1fcf9d6b8ead66c1527778",
  measurementId: "G-RS78D7DH2X"
};

// Initialize Firebase
// Catatan: Firebase Database SDK sengaja TIDAK diinisialisasi. Semua akses
// Realtime Database lewat REST (firebase-db.js) supaya 300 peserta tidak
// memakai 300 koneksi WebSocket (batas Spark hanya 100 koneksi simultan).
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();