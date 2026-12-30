// Combined Web Push + offline app-shell service worker. A single SW is used
// (rather than two) because two service workers cannot both control scope "/"
// at once without one evicting the other's registration.

// Changer le nom purge l'ancien cache à l'activation.
const CACHE_NAME = "tradevault-shell-v6";
// Chaque déploiement apporte de nouveaux fichiers à empreinte. Sans plafond,
// l'appareil gardait ceux de toutes les versions depuis l'installation.
const MAX_ENTRIES = 160;
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function store(request, response) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response);
  const keys = await cache.keys();
  // `keys()` rend l'ordre d'insertion : les plus anciens d'abord.
  const shell = new Set(APP_SHELL);
  const extra = keys.filter((k) => !shell.has(new URL(k.url).pathname));
  await Promise.all(
    extra.slice(0, Math.max(0, extra.length - MAX_ENTRIES)).map((k) => cache.delete(k)),
  );
}

async function navigation(event) {
  const { request } = event;
  try {
    const response = await fetch(request);
    // La coquille hors ligne suit la dernière version vue : gardée depuis
    // l'installation, elle réclamait des fichiers retirés du serveur.
    if (response.ok && new URL(request.url).pathname === "/") {
      event.waitUntil(store("/", response.clone()).catch(() => {}));
    }
    return response;
  } catch {
    return (await caches.match("/")) || Response.error();
  }
}

// Les fichiers à empreinte ne changent jamais : le cache d'abord, sans réseau.
async function hashedAsset(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) event.waitUntil(store(event.request, response.clone()).catch(() => {}));
  return response;
}

// Les autres fichiers statiques : la copie tout de suite, la mise à jour derrière.
async function staticFile(event) {
  const cached = await caches.match(event.request);
  const network = fetch(event.request).then((response) => {
    if (response.ok) event.waitUntil(store(event.request, response.clone()).catch(() => {}));
    return response;
  });
  if (!cached) return network;
  event.waitUntil(network.catch(() => {}));
  return cached;
}

// Cross-origin requests (Supabase API, fonts, etc.) are left alone.
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") event.respondWith(navigation(event));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(hashedAsset(event));
  else if (/\.(?:js|css|png|jpg|jpeg|svg|webp|woff2?)$/.test(url.pathname)) {
    event.respondWith(staticFile(event));
  }
});

self.addEventListener("push", (event) => {
  let data = {
    title: "TradeVault",
    body: "You have a new notification",
    icon: "/icon-512.png",
    badge: "/icon-512.png",
    url: "/",
  };
  try {
    if (event.data) {
      const payload = event.data.json();
      data = { ...data, ...payload };
    }
  } catch (_) {
    try {
      if (event.data) data.body = event.data.text();
    } catch (_) {}
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon,
      badge: data.badge,
      // Une notification remplace la précédente du MÊME sujet, pas les autres :
      // un rapport mensuel effaçait un rappel d'objectif encore non lu.
      tag: `tradevault:${data.url}`,
      renotify: true,
      requireInteraction: false,
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || "/",
    self.location.origin,
  );
  const urlToOpen = target.origin === self.location.origin ? target.href : "/";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of all) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          try {
            await client.navigate(urlToOpen);
          } catch (_) {}
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(urlToOpen);
    })(),
  );
});
