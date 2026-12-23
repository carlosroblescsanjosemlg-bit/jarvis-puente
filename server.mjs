// Puente entre el PC y el iPhone. Reenvía mensajes que no puede leer: van cifrados de extremo a extremo.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const TIPOS = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json",
};
const TOPE_MENSAJE = 1024 * 1024;
const TOPE_SIN_ENTRAR = 40;
const TOPE_IPHONES = 8;
export const CODIGOS = { noEntra: 4401, sinPc: 4404, otroPc: 4409 };

const huella = (texto) => createHash("sha256").update(texto).digest();

function leerPublico(carpeta) {
  const archivos = new Map();
  for (const e of readdirSync(carpeta, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const ruta = join(e.parentPath, e.name);
    archivos.set("/" + relative(carpeta, ruta).split(sep).join("/"), { cuerpo: readFileSync(ruta), tipo: TIPOS[extname(e.name)] ?? "application/octet-stream" });
  }
  archivos.set("/", archivos.get("/index.html"));
  return archivos;
}

export function crearPuente({ huellaPc, dominio, publico, origen = `https://${dominio}`, espera = 5000, pulso = 25000 }) {
  const esperada = Buffer.from(huellaPc ?? "", "hex");
  if (esperada.length !== 32) throw new Error("Falta HUELLA_PC, o no es una huella SHA-256.");
  const archivos = leerPublico(publico);
  const cabeceras = {
    "X-Jarvis": "1",  // Distingue esta web de la página de espera de Render.
    "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self' wss://${dominio}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Robots-Tag": "noindex, nofollow",
  };

  let pc = null;
  let permitidos = new Set();
  let cuenta = 0;
  let sinEntrar = 0;
  const iphones = new Map();
  const mandar = (ws, m) => ws?.readyState === 1 && ws.send(typeof m === "string" ? m : JSON.stringify(m));

  const servidor = createServer((peticion, respuesta) => {
    const ruta = (peticion.url ?? "/").split("?")[0];
    const archivo = archivos.get(ruta);
    if (!archivo || !["GET", "HEAD"].includes(peticion.method)) {
      respuesta.writeHead(archivo ? 405 : 404, cabeceras).end();
      return;
    }
    const cache = ruta.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    respuesta.writeHead(200, { ...cabeceras, "Content-Type": archivo.tipo, "Content-Length": archivo.cuerpo.length, "Cache-Control": cache });
    respuesta.end(peticion.method === "HEAD" ? undefined : archivo.cuerpo);
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: TOPE_MENSAJE });

  servidor.on("upgrade", (peticion, enchufe, cabeza) => {
    const suyo = peticion.headers.origin;  // El PC no manda origen; un navegador, siempre.
    if (peticion.url !== "/puente" || sinEntrar >= TOPE_SIN_ENTRAR || (suyo && suyo !== origen)) {
      enchufe.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(peticion, enchufe, cabeza, (ws) => recibir(ws, Boolean(suyo)));
  });

  function recibir(ws, navegador) {
    ws.vivo = true;
    ws.on("pong", () => (ws.vivo = true));
    ws.on("error", () => ws.terminate());
    sinEntrar++;
    let dentro = false;
    const reloj = setTimeout(() => ws.close(CODIGOS.noEntra), espera);
    const contado = () => { if (!dentro) { dentro = true; sinEntrar--; clearTimeout(reloj); } };
    ws.once("close", contado);
    ws.once("message", (dato) => {
      contado();
      let rol, acceso;
      try { if (dato.length < 500) ({ rol, acceso } = JSON.parse(dato)); } catch { /* No es del protocolo. */ }
      if (typeof acceso !== "string") return ws.close(CODIGOS.noEntra);
      const suya = huella(acceso);
      if (rol === "pc" && !navegador && timingSafeEqual(suya, esperada)) return entraPc(ws);
      if (rol !== "iphone") return ws.close(CODIGOS.noEntra);
      if (!pc) return ws.close(CODIGOS.sinPc);
      const clave = suya.toString("hex");
      if (!permitidos.has(clave) || iphones.size >= TOPE_IPHONES) return ws.close(CODIGOS.noEntra);
      entraIphone(ws, clave);
    });
  }

  function entraPc(ws) {
    pc?.close(CODIGOS.otroPc);
    sacarIphones();
    pc = ws;
    permitidos = new Set();
    mandar(ws, { puente: "dentro" });
    ws.on("message", (dato) => {
      if (ws !== pc) return;
      let m;
      try { m = JSON.parse(dato); } catch { return; }
      if (Array.isArray(m?.permitidos)) {
        permitidos = new Set(m.permitidos);
        for (const i of iphones.values()) if (!permitidos.has(i.clave)) i.ws.close(CODIGOS.noEntra);
        return;
      }
      const iphone = iphones.get(m?.m);
      if (!iphone) return;
      if (typeof m.d === "string") mandar(iphone.ws, m.d);
      if (m.fuera) iphone.ws.close(CODIGOS.noEntra);
    });
    ws.on("close", () => {
      if (ws !== pc) return;
      pc = null;
      permitidos = new Set();
      sacarIphones();
    });
  }

  function entraIphone(ws, clave) {
    const m = ++cuenta;
    iphones.set(m, { ws, clave });
    mandar(pc, { m, llega: clave });
    ws.on("message", (dato, binario) => { if (!binario && iphones.has(m)) mandar(pc, { m, d: dato.toString() }); });
    ws.on("close", () => { if (iphones.delete(m)) mandar(pc, { m, va: true }); });
  }

  function sacarIphones() {
    for (const { ws } of iphones.values()) ws.close(CODIGOS.sinPc);
    iphones.clear();
  }

  const latido = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.vivo) { ws.terminate(); continue; }
      ws.vivo = false;
      ws.ping();
    }
  }, pulso);
  servidor.on("close", () => clearInterval(latido));
  return { servidor, cerrar: () => { for (const ws of wss.clients) ws.terminate(); servidor.close(); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { servidor, cerrar } = crearPuente({
    huellaPc: process.env.HUELLA_PC,
    dominio: process.env.RENDER_EXTERNAL_HOSTNAME ?? "localhost",
    publico: fileURLToPath(new URL("./publico", import.meta.url)),
  });
  servidor.listen(process.env.PORT ?? 10000, "0.0.0.0");
  process.on("SIGTERM", () => { cerrar(); setTimeout(() => process.exit(0), 500); });
}
