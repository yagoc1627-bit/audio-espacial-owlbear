import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { appAssetUrl, catalogSoundUrl, distanceBetween, escapeHtml, isCharacterToken, normalizeCatalog, safeAudioUrl, sanitizeSources, volumeAtDistance } from "../src/model.js";

test("distância euclidiana usa coordenadas de cena", () => {
  assert.equal(distanceBetween({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(distanceBetween(null, { x: 0, y: 0 }), Infinity);
});

test("atenuação linear dá volume máximo na fonte e silêncio no limite", () => {
  assert.equal(volumeAtDistance(0, 100, 0.8), 0.8);
  assert.equal(volumeAtDistance(50, 100, 0.8), 0.4);
  assert.equal(volumeAtDistance(100, 100, 0.8), 0);
  assert.equal(volumeAtDistance(150, 100, 0.8), 0);
  assert.equal(volumeAtDistance(0, 100, 2), 1);
  assert.equal(volumeAtDistance(5, 0, 1), 0);
});

test("aceita apenas URLs HTTPS válidas sem credenciais", () => {
  assert.equal(safeAudioUrl("https://cdn.example/som.mp3"), "https://cdn.example/som.mp3");
  assert.equal(safeAudioUrl("http://cdn.example/som.mp3"), null);
  assert.equal(safeAudioUrl("javascript:alert(1)"), null);
  assert.equal(safeAudioUrl("https://user:pass@example.com/a.mp3"), null);
  assert.equal(safeAudioUrl("https://192.168.1.4/a.mp3"), null);
  assert.equal(safeAudioUrl("https://localhost/a.mp3"), null);
  assert.equal(safeAudioUrl("https://[::1]/a.mp3"), null);
  assert.equal(safeAudioUrl("not a url"), null);
});

test("catálogo aceita esquema real e descarta nomes de arquivo inseguros", async () => {
  const catalog = JSON.parse(await readFile(new URL("../public/sounds/catalogo.json", import.meta.url), "utf8"));
  const sounds = normalizeCatalog(catalog);
  assert.equal(sounds.length, catalog.arquivos.length);
  assert.ok(sounds.some((sound) => sound.nome === "Chuva contínua" && sound.categoria === "chuva"));
  assert.deepEqual(normalizeCatalog({ arquivos: [
    { nome: "válido", categoria: "água", arquivo: "rio.ogg" },
    { nome: "inválido", arquivo: "../privado.ogg" },
    { nome: "inválido", arquivo: "https://host/som.ogg" },
  ] }), [{ nome: "válido", categoria: "água", arquivo: "rio.ogg" }]);
});

test("URLs da biblioteca respeitam BASE_URL e subdiretório do GitHub Pages", () => {
  const page = "https://yago.github.io/audio-espacial/index.html";
  assert.equal(appAssetUrl("sounds/catalogo.json", "./", page), "https://yago.github.io/audio-espacial/sounds/catalogo.json");
  assert.equal(catalogSoundUrl("chuva.ogg", "./", page), "https://yago.github.io/audio-espacial/sounds/chuva.ogg");
  assert.equal(appAssetUrl("../outside.json", "./", page), null);
  assert.equal(catalogSoundUrl("../fora.ogg", "./", page), null);
});

test("sanitiza metadata, limita valores e descarta registros inválidos e IDs duplicados", () => {
  const records = sanitizeSources([
    { id: "a", tokenId: "tok", name: "<script>", url: "https://cdn.example/a.ogg", radius: 500, volume: 0.6 },
    { id: "a", tokenId: "tok2", url: "https://cdn.example/b.ogg", radius: 100, volume: 1 },
    { id: "b", tokenId: "tok", url: "http://bad.test/a", radius: 2, volume: 1 },
    { id: "c", tokenId: "tok", url: "https://cdn.example/c.ogg", radius: -1, volume: 1 },
  ]);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0], { id: "a", tokenId: "tok", name: "<script>", url: "https://cdn.example/a.ogg", radius: 500, volume: 0.6 });
});

test("escapamento cobre caracteres HTML e token elegível é de camada CHARACTER", () => {
  assert.equal(escapeHtml(`<img src="x" onerror='x'>`), "&lt;img src=&quot;x&quot; onerror=&#39;x&#39;&gt;");
  assert.equal(isCharacterToken({ id: "1", layer: "CHARACTER", position: { x: 1, y: 2 }, type: "IMAGE" }), true);
  assert.equal(isCharacterToken({ id: "2", layer: "MAP", position: { x: 1, y: 2 } }), false);
});
