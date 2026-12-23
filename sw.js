/* PAT 2026 — service worker
 *
 * Aturan:
 * - Navigasi (HTML): network-first, jatuh ke cache bila offline.
 * - Aset lokal (css/js/ikon): cache-first, diperbarui di latar belakang.
 * - Permintaan lintas asal (Firebase, Firestore, Quizzly, Instan) dibiarkan
 *   lewat apa adanya — data harus selalu segar.
 */

const CACHE = "pat2026-v80";
const SHELL = [
    "/",
    "/index.html",
    "/manifest.json",
    "/assets/icon-192.png",
    "/assets/icon-512.png",
    "/assets/icon-maskable-512.png",
    "/assets/bg-hands.avif",
    "/assets/bg-sculpture.webp",
    "/assets/timer-chef.webp",
    "/assets/timer-trophy.webp",
    "/assets/timer-chef-whisk.webp",
    "/assets/timer-logo.png",
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(CACHE)
            .then((cache) => cache.addAll(SHELL))
            .catch(() => undefined)
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;

    let url;
    try {
        url = new URL(request.url);
    } catch (error) {
        return;
    }
    // Data & app lain (Firebase, Quizzly, Instan) jangan disentuh.
    if (url.origin !== self.location.origin) return;

    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE).then((cache) => cache.put("/index.html", copy)).catch(() => undefined);
                    }
                    return response;
                })
                .catch(async () => {
                    const cached = await caches.match("/index.html");
                    if (cached) return cached;
                    return new Response("Offline", { status: 503, headers: { "content-type": "text/plain" } });
                })
        );
        return;
    }

    event.respondWith(
        caches.match(request).then((cached) => {
            const network = fetch(request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
                    }
                    return response;
                })
                .catch(() => cached);
            return cached || network;
        })
    );
});
