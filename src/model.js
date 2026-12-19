export const METADATA_KEY = "com.yago.audio-espacial/sources";
export const MAX_SOURCES = 100;

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

export function safeAudioUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase().replaceAll("[", "").replaceAll("]", "");
    if (url.protocol !== "https:" || !host || url.username || url.password ||
        host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".home.arpa") ||
        host === "::" || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb")) return null;
    // Refuse obvious private IP destinations; DNS names still need to be public and reachable by the players.
    const octets = host.split(".").map(Number);
    if (octets.length === 4 && octets.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      const [a, b] = octets;
      if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
          (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
          (a === 100 && b >= 64 && b <= 127)) return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function normalizeCatalog(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.arquivos)) return [];
  return input.arquivos.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || typeof entry.arquivo !== "string" ||
        !/^[a-zA-Z0-9._-]+[.](?:ogg|mp3|wav|m4a|aac|webm)$/i.test(entry.arquivo)) return [];
    const nome = typeof entry.nome === "string" ? entry.nome.trim().slice(0, 120) : "";
    const categoria = typeof entry.categoria === "string" ? entry.categoria.trim().slice(0, 60) : "outros";
    if (!nome) return [];
    return [{ arquivo: entry.arquivo, nome, categoria: categoria || "outros" }];
  });
}

/** Resolve files from the Vite base so relative GitHub Pages deployments stay in their subdirectory. */
export function appAssetUrl(path, baseUrl, pageUrl) {
  if (typeof path !== "string" || !path || path.startsWith("/") || path.includes("..")) return null;
  try {
    return new URL(path, new URL(baseUrl || "./", pageUrl)).href;
  } catch {
    return null;
  }
}

export function catalogSoundUrl(file, baseUrl, pageUrl) {
  if (typeof file !== "string" || !/^[a-zA-Z0-9._-]+[.](?:ogg|mp3|wav|m4a|aac|webm)$/i.test(file)) return null;
  return appAssetUrl(`sounds/${encodeURIComponent(file)}`, baseUrl, pageUrl);
}

function finiteInRange(value, min, max) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function sanitizeSources(input) {
  if (!Array.isArray(input)) return [];
  const clean = [];
  const ids = new Set();
  for (const entry of input.slice(0, MAX_SOURCES)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const id = typeof entry.id === "string" ? entry.id.trim().slice(0, 128) : "";
    const tokenId = typeof entry.tokenId === "string" ? entry.tokenId.trim().slice(0, 128) : "";
    const url = safeAudioUrl(entry.url);
    const radius = finiteInRange(entry.radius, 1, 100000);
    const volume = finiteInRange(entry.volume, 0, 1);
    if (!id || !tokenId || ids.has(id) || !url || radius === null || volume === null) continue;
    ids.add(id);
    const name = typeof entry.name === "string" ? entry.name.trim().slice(0, 80) : "";
    clean.push({ id, tokenId, name, url, radius, volume });
  }
  return clean;
}

export function distanceBetween(a, b) {
  if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return Infinity;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Linear falloff: full configured volume at the anchor, silence at/outside radius. */
export function volumeAtDistance(distance, radius, maxVolume) {
  if (!Number.isFinite(distance) || !Number.isFinite(radius) || radius <= 0 || !Number.isFinite(maxVolume)) return 0;
  const clampedVolume = Math.min(1, Math.max(0, maxVolume));
  return distance >= radius ? 0 : clampedVolume * Math.max(0, 1 - Math.max(0, distance) / radius);
}

export function isCharacterToken(item) {
  return Boolean(item && item.layer === "CHARACTER" && item.id && item.position &&
    Number.isFinite(item.position.x) && Number.isFinite(item.position.y) &&
    (item.type === undefined || item.type === "IMAGE"));
}

export function tokenLabel(item) {
  const name = typeof item?.name === "string" ? item.name.trim() : "";
  return name.slice(0, 80) || `Token ${String(item?.id ?? "").slice(0, 8)}`;
}
