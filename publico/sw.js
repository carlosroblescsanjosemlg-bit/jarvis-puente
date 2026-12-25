// Guarda la web en el iPhone para que se abra aunque el puente esté dormido, y enseña los avisos.
const NOMBRE = "jarvis-cb3d79594e32";
const ARCHIVOS = ["/","/assets/index-CREym2gT.js","/assets/index-CH8yPw3n.css","/assets/saira-latin-wdth-normal-X2eA-qfZ.woff2","/grabadora.js","/icono-180.png","/icono-192.png","/icono-512.png","/manifest.webmanifest"];

addEventListener("install", (e) => e.waitUntil(caches.open(NOMBRE).then((c) => c.addAll(ARCHIVOS)).then(() => skipWaiting())));
addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n !== NOMBRE) await caches.delete(n);
  await clients.claim();
})()));

addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (e.request.mode === "navigate") e.respondWith(pagina());
  else e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request)));
});

/** La versión nueva si llega pronto; si no, la guardada. Render contesta con su propia página mientras despierta el puente. */
async function pagina() {
  try {
    const r = await fetch("/", { signal: AbortSignal.timeout(2500), cache: "no-cache" });
    if (r.ok && r.headers.get("X-Jarvis")) return r;
  } catch { /* Sin red o dormido. */ }
  return (await caches.match("/")) ?? fetch("/");
}

addEventListener("push", (e) => {
  // Desde iOS 18.4 el aviso lo enseña el sistema sin pasar por aquí.
  let n = {};
  try { n = e.data.json().notification; } catch { /* Se enseña igualmente: iOS retira el permiso si no. */ }
  e.waitUntil(registration.showNotification(n.title ?? "JARVIS", { body: n.body ?? "Tiene un mensaje.", icon: "/icono-192.png", lang: "es" }));
});
addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((v) => v[0]?.focus() ?? clients.openWindow("/")));
});
