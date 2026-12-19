import OBR from "@owlbear-rodeo/sdk";
import "./styles.css";
import { METADATA_KEY, appAssetUrl, catalogSoundUrl, escapeHtml, isCharacterToken, normalizeCatalog, safeAudioUrl, sanitizeSources, tokenLabel } from "./model.js";

const content = document.querySelector("#content");
const notice = document.querySelector("#notice");
const state = { ready: false, role: "PLAYER", items: [], sources: [], observerId: "", active: false, audioStatus: "stopped", errors: new Map(), catalog: [], catalogQuery: "", catalogError: "" };
let previewAudio = null;
const CHANNEL = "com.yago.audio-espacial/background-v1";
let unsubscribeItems = null;
let unsubscribeMetadata = null;
let sceneGeneration = 0;
const OBSERVER_STORAGE_KEY = "com.yago.audio-espacial/observer-v1";

function setNotice(message = "", kind = "") {
  notice.textContent = message;
  notice.className = `notice ${kind}`.trim();
}
function getTokens() { return state.items.filter(isCharacterToken); }
function findToken(id) { return getTokens().find((item) => item.id === id) ?? null; }
function tokenOptions(selectedId = "") {
  const tokens = getTokens();
  let html = `<option value="">Escolha um token…</option>`;
  if (selectedId && !tokens.some((item) => item.id === selectedId)) {
    html += `<option value="${escapeHtml(selectedId)}" selected>Token removido (escolha outro)</option>`;
  }
  return html + tokens.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selectedId ? "selected" : ""}>${escapeHtml(tokenLabel(item))}</option>`).join("");
}
function sourceCard(source) {
  const token = findToken(source.tokenId);
  const tokenName = token ? tokenLabel(token) : "marcador apagado ou indisponível";
  const failed = state.errors.get(source.id);
  return `<article class="source">
    <div class="source-head"><div class="source-title">${escapeHtml(source.name || tokenName)}</div><span class="badge">${token ? "ativa" : "sem marcador"}</span></div>
    <small>Âncora: ${escapeHtml(tokenName)} · raio ${source.radius} px · volume ${Math.round(source.volume * 100)}%</small>
    ${failed ? `<p class="muted" role="alert">Áudio indisponível: ${escapeHtml(failed)}</p>` : ""}
    <details><summary>Editar fonte</summary>
      <form data-action="edit" data-id="${escapeHtml(source.id)}">
        <label>Token marcador<select name="tokenId" required>${tokenOptions(source.tokenId)}</select></label>
        <label>Nome curto (opcional)<input name="name" maxlength="80" value="${escapeHtml(source.name)}" autocomplete="off"></label>
        <label>URL HTTPS direto do áudio<input name="url" type="url" inputmode="url" maxlength="2048" value="${escapeHtml(source.url)}" required autocomplete="url"></label>
        <div class="grid"><label>Raio (px)<input name="radius" type="number" min="1" max="100000" step="1" value="${source.radius}" required></label>
          <label>Volume máximo (%)<input name="volume" type="number" min="0" max="100" step="1" value="${Math.round(source.volume * 100)}" required></label></div>
        <div class="actions"><button type="submit">Salvar</button><button class="danger" type="button" data-action="remove" data-id="${escapeHtml(source.id)}">Remover</button></div>
      </form>
    </details>
  </article>`;
}
function catalogOptions() {
  const query = state.catalogQuery.trim().toLocaleLowerCase("pt-BR");
  const visible = state.catalog.filter((sound) => !query || `${sound.nome} ${sound.categoria}`.toLocaleLowerCase("pt-BR").includes(query));
  if (!visible.length) return `<option value="">${state.catalog.length ? "Nenhum som corresponde à busca" : "Catálogo indisponível"}</option>`;
  return `<option value="">Escolha um som…</option>` + visible.map((sound) =>
    `<option value="${escapeHtml(sound.arquivo)}">${escapeHtml(sound.nome)} — ${escapeHtml(sound.categoria)}</option>`).join("");
}
function renderMaster() {
  const tokens = getTokens();
  content.innerHTML = `<section class="card">
    <h2>Painel do mestre</h2><p>Configure sons presos a tokens na camada <strong>Personagem</strong>. Alterações são compartilhadas pela metadata da cena.</p>
    <p class="warning">Nomes, IDs, URLs, raio e volume ficam visíveis aos participantes. Use a biblioteca ou somente URL HTTPS público; não salve links privados nem segredos.</p>
    <form data-action="add">
      <label>Token marcador<select name="tokenId" required>${tokenOptions()}</select></label>
      <label>Som da biblioteca local
        <input id="catalog-search" type="search" value="${escapeHtml(state.catalogQuery)}" placeholder="Buscar por nome ou categoria" autocomplete="off" aria-label="Buscar sons por nome ou categoria">
        <select name="libraryFile" id="library-sound" aria-label="Escolher som">${catalogOptions()}</select>
      </label>
      <p class="muted">${state.catalog.length ? `${state.catalog.length} sons disponíveis. ` : ""}${escapeHtml(state.catalogError || "Toque em pré-escuta para ouvir antes de adicionar.")}</p>
      <div class="actions"><button type="button" class="secondary" id="preview-library" ${state.catalog.length ? "" : "disabled"}>Pré-escuta</button><button type="submit" ${tokens.length && state.catalog.length ? "" : "disabled"}>Adicionar fonte</button></div>
      <details><summary>Usar um URL HTTPS próprio (público)</summary>
        <label>URL direto do áudio<input name="url" id="external-url" type="url" inputmode="url" maxlength="2048" placeholder="https://servidor/ambiente.mp3" autocomplete="url" disabled></label>
        <p class="muted">Links externos ficam compartilhados com a cena; URLs privadas, autenticadas ou de rede local são rejeitadas quando identificáveis.</p>
      </details>
      <div class="grid"><label>Raio (px)<input name="radius" type="number" min="1" max="100000" value="500" required></label>
        <label>Volume máximo (%)<input name="volume" type="number" min="0" max="100" value="70" required></label></div>
      <label>Nome curto (opcional)<input name="name" maxlength="80" placeholder="Usa o nome do catálogo se vazio" autocomplete="off"></label>
    </form>
  </section>
  <section class="card"><h2>Fontes compartilhadas <span class="badge">${state.sources.length}</span></h2>
    ${state.sources.length ? state.sources.map(sourceCard).join("") : `<div class="empty">Nenhuma fonte configurada ainda.</div>`}
  </section>`;
  document.querySelector("#preview-library")?.addEventListener("click", previewSelectedSound);
}
async function loadCatalog() {
  const catalogUrl = appAssetUrl("sounds/catalogo.json", import.meta.env.BASE_URL, window.location.href);
  try {
    if (!catalogUrl) throw new Error("base de publicação inválida");
    const response = await fetch(catalogUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.catalog = normalizeCatalog(await response.json());
    if (!state.catalog.length) throw new Error("catálogo sem arquivos válidos");
    state.catalogError = "Efeitos curtos repetem em loop quando adicionados à cena.";
  } catch (error) {
    state.catalog = [];
    state.catalogError = `Não consegui carregar public/sounds/catalogo.json (${error.message || "erro de rede"}).`;
  }
  if (state.ready && state.role === "GM") render();
}
function previewSelectedSound() {
  const file = document.querySelector("#library-sound")?.value;
  const sound = state.catalog.find((entry) => entry.arquivo === file);
  if (!sound) { setNotice("Escolha um som da biblioteca para ouvir.", "error"); return; }
  const url = catalogSoundUrl(sound.arquivo, import.meta.env.BASE_URL, window.location.href);
  if (!url) { setNotice("Não consegui resolver o endereço deste som.", "error"); return; }
  previewAudio?.pause();
  previewAudio = new Audio(url);
  previewAudio.loop = false;
  previewAudio.volume = 1;
  previewAudio.play().catch(() => setNotice("A pré-escuta foi bloqueada ou o arquivo não pôde ser aberto.", "error"));
}
function setAddFormSourceMode(form, useExternal) {
  const url = form.querySelector("#external-url");
  const picker = form.querySelector("#library-sound");
  const search = form.querySelector("#catalog-search");
  const preview = form.querySelector("#preview-library");
  if (url) { url.disabled = !useExternal; url.required = useExternal; }
  if (picker) picker.disabled = useExternal;
  if (search) search.disabled = useExternal;
  if (preview) preview.disabled = useExternal || !state.catalog.length;
}
function renderPlayer() {
  const tokens = getTokens();
  const observer = findToken(state.observerId);
  const emptyTokens = tokens.length === 0;
  const hasSources = state.sources.length > 0;
  const sourceStatus = state.sources.map((source) => {
    const token = findToken(source.tokenId);
    return `<div class="source"><div class="source-title">${escapeHtml(source.name || (token ? tokenLabel(token) : "Fonte sem marcador"))}</div><small>${token ? "Fonte de áudio local" : "Marcador apagado: som mudo"}${state.errors.has(source.id) ? ` · ${escapeHtml(state.errors.get(source.id))}` : ""}</small></div>`;
  }).join("");
  const activationLabel = state.audioStatus === "starting" ? "Tentando iniciar…" : "Solicitar ativação";
  const statusMessage = state.audioStatus === "playing"
    ? "O navegador aceitou play() no fundo; isso não confirma que o áudio é audível."
    : state.audioStatus === "blocked"
      ? "Autoplay bloqueado no iframe de fundo. O toque neste popover não transfere ativação para ele; consulte os passos de teste no README."
      : state.audioStatus === "starting" ? "Pedido enviado ao fundo; aguardando a resposta do navegador."
        : "O som roda numa página de fundo persistente, separada deste popover. O navegador ainda pode bloquear autoplay nela.";
  content.innerHTML = `<section class="card">
    <h2>Seu ponto de escuta</h2><p>Escolha seu próprio token observador. Solicitar áudio não garante que o navegador permita autoplay no iframe de fundo.</p>
    <label>Token observador<select id="observer" ${emptyTokens ? "disabled" : ""}>${tokenOptions(state.observerId)}</select></label>
    ${!observer && state.observerId ? `<p class="muted">O token salvo foi apagado; escolha outro.</p>` : ""}
    <div class="actions"><button id="activate" ${!observer || !hasSources || state.active ? "disabled" : ""}>${activationLabel}</button><button class="secondary" id="stop" ${state.active ? "" : "disabled"}>Parar áudio</button></div>
    <p class="muted" role="status">${escapeHtml(statusMessage)}</p>
    ${emptyTokens ? `<div class="empty">Não encontrei tokens na camada Personagem.</div>` : ""}
  </section>
  <section class="card"><h2>Fontes na cena</h2>
    ${hasSources ? sourceStatus : `<div class="empty">O mestre ainda não configurou fontes.</div>`}
    <p class="muted">Cada jogador precisa abrir esta extensão e ativar no próprio dispositivo. A reprodução não é sincronizada.</p>
  </section>`;
  const selector = document.querySelector("#observer");
  selector?.addEventListener("change", () => {
    stopAudio();
    state.observerId = selector.value;
    persistObserver(state.observerId);
    syncBackground();
    render();
  });
  document.querySelector("#activate")?.addEventListener("click", startAudioFromGesture);
  document.querySelector("#stop")?.addEventListener("click", () => { stopAudio(); render(); });
}
function render() {
  if (!state.ready) {
    content.innerHTML = `<section class="card"><h2>Abra uma cena</h2><p>O áudio espacial precisa de uma cena aberta no Owlbear Rodeo.</p></section>`;
    return;
  }
  if (state.role === "GM") renderMaster();
  else renderPlayer();
}
function persistObserver(id) {
  try { if (id) localStorage.setItem(OBSERVER_STORAGE_KEY, id); else localStorage.removeItem(OBSERVER_STORAGE_KEY); } catch { /* storage opcional */ }
}
function restoreObserver() {
  try { return localStorage.getItem(OBSERVER_STORAGE_KEY) || ""; } catch { return ""; }
}
function syncPayload() {
  return {
    version: 1, sender: "ui", type: "SYNC", sources: state.sources,
    tokens: getTokens().map(({ id, position }) => ({ id, position })), observerId: state.observerId,
  };
}
function sendToBackground(type, payload = {}) {
  return OBR.broadcast.sendMessage(CHANNEL, {
    ...syncPayload(), ...payload, version: 1, sender: "ui", type,
  }, { destination: "LOCAL" });
}
function syncBackground() {
  if (state.ready) void sendToBackground("SYNC").catch(() => {});
}
function stopAudio() {
  state.active = false;
  state.audioStatus = "stopped";
  void sendToBackground("STOP").catch(() => {});
}
function startAudioFromGesture() {
  const observer = findToken(state.observerId);
  if (!observer) { setNotice("Escolha um token observador válido antes de solicitar áudio.", "error"); return; }
  if (!state.sources.length) { setNotice("Ainda não há fontes de áudio nesta cena.", "error"); return; }
  state.active = true;
  state.audioStatus = "starting";
  state.errors.clear();
  setNotice("Solicitação enviada ao áudio de fundo; o navegador ainda pode bloquear autoplay.");
  render();
  void sendToBackground("START").catch(() => {
    state.active = false;
    state.audioStatus = "error";
    setNotice("Não consegui falar com a página de áudio de fundo. Feche e reabra a extensão.", "error");
    render();
  });
}
function handleBackgroundMessage({ data }) {
  if (!data || data.version !== 1 || data.sender !== "background" || data.type !== "STATUS") return;
  const detail = data.detail ?? {};
  if (data.status === "ready") { syncBackground(); return; }
  if (data.status === "source-error" && detail.sourceId) {
    state.errors.set(detail.sourceId, detail.reason || "falha no áudio");
    render();
    return;
  }
  if (data.status === "starting") {
    state.active = true;
    state.audioStatus = "starting";
  } else if (data.status === "playing") {
    state.active = true;
    state.audioStatus = "playing";
    if (detail.sourceId) state.errors.delete(detail.sourceId);
  } else if (data.status === "blocked" || data.status === "error") {
    state.active = false;
    state.audioStatus = data.status;
    setNotice(detail.message || (data.status === "blocked"
      ? "Autoplay foi bloqueado no iframe de fundo pelo navegador."
      : "O áudio de fundo não conseguiu iniciar."), "error");
  } else if (data.status === "stopped") {
    state.active = false;
    state.audioStatus = "stopped";
  }
  render();
}
async function saveSources(nextSources) {
  if (state.role !== "GM") { setNotice("Somente o mestre pode editar as fontes.", "error"); return; }
  const safe = sanitizeSources(nextSources);
  try {
    await OBR.scene.setMetadata({ [METADATA_KEY]: safe });
    state.sources = safe;
    stopAudio();
    syncBackground();
    state.errors.clear();
    setNotice("Fontes salvas e compartilhadas nesta cena.", "success");
    render();
  } catch {
    setNotice("Não foi possível salvar na metadata da cena. Confira se ela ainda está aberta.", "error");
  }
}
function formValue(form, key) { return new FormData(form).get(key)?.toString().trim() ?? ""; }
content.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-action]");
  if (!form) return;
  event.preventDefault();
  const action = form.dataset.action;
  const tokenId = formValue(form, "tokenId");
  const useExternal = action === "edit" || Boolean(form.querySelector("#external-url") && !form.querySelector("#external-url").disabled);
  const librarySound = action === "add" && !useExternal
    ? state.catalog.find((entry) => entry.arquivo === formValue(form, "libraryFile"))
    : null;
  const candidateUrl = action === "add" && !useExternal && librarySound
    ? catalogSoundUrl(librarySound.arquivo, import.meta.env.BASE_URL, window.location.href)
    : formValue(form, "url");
  const url = safeAudioUrl(candidateUrl);
  const radius = Number(formValue(form, "radius"));
  const volumePercent = Number(formValue(form, "volume"));
  if (!findToken(tokenId)) { setNotice("Selecione um token válido da camada Personagem.", "error"); return; }
  if (action === "add" && !useExternal && !librarySound) { setNotice("Escolha um som da biblioteca local.", "error"); return; }
  if (!url) { setNotice("Use a biblioteca em uma publicação HTTPS ou informe um URL HTTPS público de áudio.", "error"); return; }
  if (!Number.isFinite(radius) || radius < 1 || radius > 100000 || !Number.isFinite(volumePercent) || volumePercent < 0 || volumePercent > 100) {
    setNotice("Raio deve ser 1–100.000 px e volume 0–100%.", "error"); return;
  }
  const source = { id: form.dataset.id || globalThis.crypto?.randomUUID?.() || `src-${Date.now()}-${Math.random().toString(16).slice(2)}`, tokenId, name: (formValue(form, "name") || librarySound?.nome || "").slice(0, 80), url, radius, volume: volumePercent / 100 };
  if (action === "edit") await saveSources(state.sources.map((entry) => entry.id === form.dataset.id ? source : entry));
  else if (action === "add") {
    if (state.sources.length >= 100) { setNotice("Limite de 100 fontes por cena atingido.", "error"); return; }
    await saveSources([...state.sources, source]);
  }
});
content.addEventListener("input", (event) => {
  if (event.target.matches("#catalog-search")) {
    state.catalogQuery = event.target.value;
    const picker = document.querySelector("#library-sound");
    if (picker) picker.innerHTML = catalogOptions();
  }
});
content.addEventListener("toggle", (event) => {
  if (event.target.matches("details") && event.target.querySelector("#external-url")) {
    const form = event.target.closest("form");
    if (form) setAddFormSourceMode(form, event.target.open);
  }
}, true);
content.addEventListener("click", async (event) => {
  const button = event.target.closest('button[data-action="remove"]');
  if (!button) return;
  await saveSources(state.sources.filter((source) => source.id !== button.dataset.id));
});
content.addEventListener("input", (event) => {
  if (event.target.matches("input[type=range]")) {
    const output = event.target.parentElement.querySelector("output");
    if (output) output.value = `${event.target.value}%`;
  }
});

function clearSceneSubscriptions() {
  unsubscribeItems?.(); unsubscribeItems = null;
  unsubscribeMetadata?.(); unsubscribeMetadata = null;
}
async function attachScene() {
  const generation = ++sceneGeneration;
  clearSceneSubscriptions();
  stopAudio();
  state.ready = await OBR.scene.isReady();
  if (!state.ready || generation !== sceneGeneration) { state.sources = []; state.items = []; render(); return; }
  try {
    const [metadata, items] = await Promise.all([OBR.scene.getMetadata(), OBR.scene.items.getItems()]);
    if (generation !== sceneGeneration) return;
    state.sources = sanitizeSources(metadata?.[METADATA_KEY]);
    state.items = items;
    if (state.observerId && !findToken(state.observerId)) state.observerId = "";
    unsubscribeItems = OBR.scene.items.onChange((updatedItems) => {
      state.items = updatedItems;
      if (state.observerId && !findToken(state.observerId)) {
        state.observerId = "";
        persistObserver("");
        stopAudio();
        setNotice("Seu token observador foi apagado. Escolha outro para continuar.", "error");
      }
      syncBackground();
      render();
    });
    unsubscribeMetadata = OBR.scene.onMetadataChange((updatedMetadata) => {
      const next = sanitizeSources(updatedMetadata?.[METADATA_KEY]);
      const changed = JSON.stringify(next) !== JSON.stringify(state.sources);
      if (changed) {
        stopAudio();
        state.errors.clear();
        setNotice("As fontes da cena mudaram; ative o áudio novamente.");
      }
      state.sources = next;
      syncBackground();
      render();
    });
    render();
  } catch {
    state.ready = false;
    state.sources = [];
    state.items = [];
    stopAudio();
    setNotice("Não consegui ler esta cena. Feche e reabra a extensão.", "error");
    render();
  }
}

function bindLifecycle() {
  OBR.scene.onReadyChange((ready) => {
    if (!ready) {
      sceneGeneration++;
      clearSceneSubscriptions();
      stopAudio();
      state.ready = false;
      state.items = [];
      state.sources = [];
      setNotice("Cena indisponível; áudio interrompido.");
      render();
    } else void attachScene();
  });
  OBR.player.onChange(async () => {
    try { state.role = await OBR.player.getRole(); render(); } catch { /* role pode mudar durante saída */ }
  });
  // Não parar quando o popover perde foco ou fecha: o áudio vive em background.html.
  // A página de fundo trata a mudança/saída real da cena e os comandos explícitos de parada.
}

OBR.onReady(async () => {
  void loadCatalog();
  state.role = await OBR.player.getRole();
  state.observerId = restoreObserver();
  unsubscribeBroadcast = OBR.broadcast.onMessage(CHANNEL, handleBackgroundMessage);
  bindLifecycle();
  if (await OBR.scene.isReady()) await attachScene();
  else { state.ready = false; render(); }
});
