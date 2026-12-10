/* 站点 Service Worker（篮球记分牌 + DevKit + 墨境）
 * - 导航请求：network-first，离线回退到缓存的 index.html
 * - 静态资源：stale-while-revalidate
 * 更新策略：不自动 skipWaiting，由页面提示用户后 postMessage 切换。
 */

const VERSION = 'v6';
const CACHE = `agiwork-${VERSION}`;

const PRECACHE = [
  // 篮球记分牌（站点根）
  '/',
  '/index.html',
  '/scoreboard.css',
  '/scoreboard.js',
  '/manifest.webmanifest',
  '/icons/basketball-192.png',
  '/icons/basketball-512.png',
  '/icons/basketball-apple-180.png',
  '/icons/basketball-favicon-32.png',
  // DevKit 开发者工具箱
  '/devkit/',
  '/devkit/index.html',
  '/devkit/app.css',
  '/devkit/app.js',
  '/devkit/manifest.webmanifest',
  '/devkit/icons/icon-192.png',
  '/devkit/icons/icon-512.png',
  '/devkit/icons/apple-touch-icon-180.png',
  '/devkit/icons/favicon-32.png',
  // 墨境写作
  '/writer/index.html',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE))
      .catch(err => console.warn('[sw] precache 部分失败', err))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 导航请求：优先网络，失败回退缓存
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          // 回退到对应子应用的入口页，避免 /devkit/ 离线时被灌成篮球首页
          const fallback = url.pathname.startsWith('/devkit') ? '/devkit/index.html'
            : url.pathname.startsWith('/writer') ? '/writer/index.html'
            : '/index.html';
          return (await caches.match(fallback)) || Response.error();
        })
    );
    return;
  }

  // 静态资源：先缓存，后台更新
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(response => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached || Response.error());

      return cached || network;
    })
  );
});
