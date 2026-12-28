// Service worker của /ui: chỉ đệm TỆP TĨNH để mở nhanh khi mạng chập chờn.
// KHÔNG bao giờ đệm /api/ và /files/ (dữ liệu nghiệp vụ, phiên đăng nhập): chỉ đụng tới đường dẫn dưới /ui/.
const VERSION = 'ui-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ui-shell-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function fromNetwork(request, key) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic' && !/no-store/i.test(res.headers.get('Cache-Control') || '')) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}

async function fromCache(request) {
  const cache = await caches.open(VERSION);
  return (await cache.match(request)) || fromNetwork(request, request);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/ui/')) return;
  if (req.mode === 'navigate') event.respondWith(fromNetwork(req, '/ui/'));
  // Tệp build có mã băm trong tên nên đệm trước là an toàn.
  else if (/^\/ui\/(assets|fonts)\//.test(url.pathname)) event.respondWith(fromCache(req));
});
