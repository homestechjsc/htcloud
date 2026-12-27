// Ưu tiên lấy bản mới từ mạng, mất mạng mới dùng bản đã lưu
const CACHE = "htcloud-v1";
const HOSTS = [self.location.host, "www.gstatic.com", "cdn.tailwindcss.com", "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  // Không lưu dữ liệu Firebase, API khóa cửa hay các lệnh ghi
  if (request.method !== "GET" || !HOSTS.includes(new URL(request.url).host)) return;
  e.respondWith(fetch(request).then((response) => {
    if (response.ok || response.type === "opaque") {
      const copy = response.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(request)) || Response.error()));
});
