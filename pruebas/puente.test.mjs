import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { CODIGOS, crearPuente } from "../server.mjs";

const huella = (t) => createHash("sha256").update(t).digest("hex");
const publico = mkdtempSync(join(tmpdir(), "puente-"));
writeFileSync(join(publico, "index.html"), "<title>JARVIS</title>");
let puente, puerto;
before(async () => {
  puente = crearPuente({ huellaPc: huella("clave-pc"), dominio: "x.onrender.com", publico, espera: 200 });
  await new Promise((r) => puente.servidor.listen(0, "127.0.0.1", r));
  puerto = puente.servidor.address().port;
});
after(() => puente.cerrar());

const origin = "https://x.onrender.com";
function abrir(presentacion, opciones = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}/puente`, opciones);
  const cola = [], esperan = [];
  ws.on("message", (d) => (esperan.length ? esperan.shift()(d.toString()) : cola.push(d.toString())));
  ws.on("open", () => presentacion && ws.send(JSON.stringify(presentacion)));
  ws.cerrado = new Promise((r) => ws.on("close", r));
  ws.fallo = new Promise((r) => ws.on("error", r));
  ws.lee = () => (cola.length ? Promise.resolve(cola.shift()) : new Promise((r) => esperan.push(r)));
  return ws;
}
const pcDentro = async (permitidos = []) => {
  const pc = abrir({ rol: "pc", acceso: "clave-pc" });
  assert.equal(await pc.lee(), '{"puente":"dentro"}');
  pc.send(JSON.stringify({ permitidos: permitidos.map(huella) }));
  return pc;
};
const pausa = () => new Promise((r) => setTimeout(r, 50));

test("web: solo sus archivos, con cabeceras", async () => {
  const r = await fetch(`http://127.0.0.1:${puerto}/`);
  assert.equal(r.headers.get("x-jarvis"), "1");
  assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
  for (const ruta of ["/server.mjs", "/..%2fserver.mjs", "/package.json"]) assert.equal((await fetch(`http://127.0.0.1:${puerto}${ruta}`)).status, 404);
});
test("sin PC o sin clave no se entra", async () => {
  assert.equal(await abrir({ rol: "iphone", acceso: "a" }, { origin }).cerrado, CODIGOS.sinPc);
  assert.equal(await abrir({ rol: "pc", acceso: "otra" }).cerrado, CODIGOS.noEntra);
  assert.equal(await abrir({ rol: "pc", acceso: "clave-pc" }, { origin }).cerrado, CODIGOS.noEntra);
  assert.equal(await abrir(null).cerrado, CODIGOS.noEntra);
  assert.match(String(await abrir({}, { origin: "https://malo.es" }).fallo), /403/);
  const pc = await pcDentro(["a"]);
  await pausa();
  assert.equal(await abrir({ rol: "iphone", acceso: "b" }, { origin }).cerrado, CODIGOS.noEntra);
  pc.close();
  await pc.cerrado;
});
test("reenvía, expulsa y no mezcla", async () => {
  const pc = await pcDentro(["a", "b"]);
  await pausa();
  const a = abrir({ rol: "iphone", acceso: "a" }, { origin });
  const { m, llega } = JSON.parse(await pc.lee());
  assert.equal(llega, huella("a"));
  a.send("hola");
  assert.deepEqual(JSON.parse(await pc.lee()), { m, d: "hola" });
  const b = abrir({ rol: "iphone", acceso: "b" }, { origin });
  const otro = JSON.parse(await pc.lee()).m;
  pc.send(JSON.stringify({ m: otro, d: "para b" }));
  assert.equal(await b.lee(), "para b");
  pc.send("basura");
  pc.send(JSON.stringify({ permitidos: [huella("a")] }));
  assert.equal(await b.cerrado, CODIGOS.noEntra);
  const pc2 = await pcDentro(["a"]);
  assert.equal(await pc.cerrado, CODIGOS.otroPc);
  assert.equal(await a.cerrado, CODIGOS.sinPc);
  pc2.close();
});
test("sin huella no arranca", () => assert.throws(() => crearPuente({ huellaPc: undefined, dominio: "x", publico })));
