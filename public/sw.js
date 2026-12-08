// Service worker (PWA) của Hệ thống Quản trị – Điều hành: chỉ lưu đệm TỆP TĨNH của giao diện để mở nhanh,
// mở được khung giao diện khi mạng chập chờn. Không bao giờ lưu đệm dữ liệu nghiệp vụ.
//  - Trang chính (điều hướng): mạng trước, mất mạng mới dùng bản đệm của trang chính.
//  - /js/, /css/, manifest: mạng trước (luôn lấy bản mới nhất), mất mạng thì dùng bản đệm.
//  - /fonts/, /img/, favicon: đệm trước (ít thay đổi).
//  - KHÔNG lưu đệm /api/ (dữ liệu, phiên đăng nhập, ảnh đại diện, biểu trưng), /files/, /vendor/,
//    yêu cầu không phải GET hoặc khác nguồn.
const VERSION = 'qtdh-shell-v1';
const PRECACHE = [
  '/', '/css/app.css', '/fonts/fonts.css', '/js/app.js',
  '/js/core/api.js', '/js/core/store.js', '/js/core/ui.js', '/js/core/components.js', '/js/core/pages.js', '/js/core/security.js',
  '/img/logo-ban-80.webp', '/img/logo-ban-320.webp', '/img/icon-192.png', '/manifest.webmanifest', '/favicon.ico',
];
const NEVER = /^\/(api|files|vendor)(\/|$)/;
const NETWORK_FIRST = /^\/(js|css)\//;
const CACHE_FIRST = /^\/(fonts|img)\//;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.all(PRECACHE.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('qtdh-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (res) => res && res.ok && res.type === 'basic' && !/no-store/i.test(res.headers.get('Cache-Control') || '');

async function networkFirst(request, key) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    // Trang chính: chỉ lưu khi đúng là HTML (tránh ghi đè bằng ảnh/tệp mở trực tiếp)
    if (cacheable(res) && (!key || /text\/html/i.test(res.headers.get('Content-Type') || ''))) {
      cache.put(key || request, res.clone());
    }
    return res;
  } catch (err) {
    const hit = await cache.match(key || request);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (NEVER.test(p) || p === '/sw.js') return; // để trình duyệt tự xử lý, không đụng tới bộ đệm
  if (req.mode === 'navigate') { event.respondWith(networkFirst(req, '/')); return; }
  if (CACHE_FIRST.test(p) || p === '/favicon.ico') { event.respondWith(cacheFirst(req)); return; }
  if (NETWORK_FIRST.test(p) || p === '/manifest.webmanifest') { event.respondWith(networkFirst(req)); }
});
