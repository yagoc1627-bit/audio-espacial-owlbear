import OBR from "@owlbear-rodeo/sdk";
import { METADATA_KEY, isCharacterToken, sanitizeSources, volumeAtDistance } from "./model.js";

const CHANNEL = "com.yago.audio-espacial/background-v1";
const audioPlayers = new Map();
let sources = [];
let tokens = [];
let observerId = "";
let isPlaying = false;
let unsubscribeMessages = null;
let unsubscribeItems = null;
let unsubscribeMetadata = null;
let sceneGeneration = 0;

function report(status, detail = {}) {
  void OBR.broadcast.sendMessage(CHANNEL, {
    version: 1, sender: "background", type: "STATUS", status, detail,
  }, { destination: "LOCAL" }).catch(() => {});
}

function tokenPosition(id) {
  return tokens.find((token) => token.id === id)?.position ?? null;
}

function stopPlayers(reportStopped = true) {
  isPlaying = false;
  for (const player of audioPlayers.values()) {
    player.pause();
    player.removeAttribute("src");
    player.load();
  }
  audioPlayers.clear();
  if (reportStopped) report("stopped");
}

function updateVolumes() {
  const observerPosition = tokenPosition(observerId);
  for (const source of sources) {
    const player = audioPlayers.get(source.id);
    if (!player) continue;
    const anchorPosition = tokenPosition(source.tokenId);
    const distance = anchorPosition && observerPosition
      ? Math.hypot(anchorPosition.x - observerPosition.x, anchorPosition.y - observerPosition.y)
      : Infinity;
    player.volume = volumeAtDistance(distance, source.radius, source.volume);
  }
}

function applySync(data) {
  const nextSources = sanitizeSources(data.sources);
  const nextTokens = Array.isArray(data.tokens)
    ? data.tokens.filter((token) => token && typeof token.id === "string" &&
        token.position && Number.isFinite(token.position.x) && Number.isFinite(token.position.y))
        .map(({ id, position }) => ({ id, position: { x: position.x, y: position.y } }))
    : [];
  const nextObserverId = typeof data.observerId === "string" ? data.observerId : "";
  const changed = JSON.stringify(nextSources) !== JSON.stringify(sources);
  if (changed && isPlaying) stopPlayers();
  sources = nextSources;
  tokens = nextTokens;
  observerId = nextObserverId;
  if (isPlaying) {
    if (!tokenPosition(observerId)) stopPlayers();
    else updateVolumes();
  }
}

function sceneTokens(items) {
  return Array.isArray(items) ? items.filter(isCharacterToken)
    .map(({ id, position }) => ({ id, position: { x: position.x, y: position.y } })) : [];
}

function onSceneItems(items) {
  tokens = sceneTokens(items);
  if (isPlaying) {
    if (!tokenPosition(observerId)) stopPlayers();
    else updateVolumes();
  }
}

function clearSceneSubscriptions() {
  unsubscribeItems?.(); unsubscribeItems = null;
  unsubscribeMetadata?.(); unsubscribeMetadata = null;
}

async function attachScene() {
  const generation = ++sceneGeneration;
  clearSceneSubscriptions();
  try {
    const ready = await OBR.scene.isReady();
    if (!ready || generation !== sceneGeneration) {
      stopPlayers();
      sources = [];
      tokens = [];
      return;
    }
    const [metadata, items] = await Promise.all([OBR.scene.getMetadata(), OBR.scene.items.getItems()]);
    if (generation !== sceneGeneration) return;
    sources = sanitizeSources(metadata?.[METADATA_KEY]);
    onSceneItems(items);
    unsubscribeItems = OBR.scene.items.onChange(onSceneItems);
    unsubscribeMetadata = OBR.scene.onMetadataChange((updatedMetadata) => {
      const next = sanitizeSources(updatedMetadata?.[METADATA_KEY]);
      if (JSON.stringify(next) !== JSON.stringify(sources) && isPlaying) stopPlayers();
      sources = next;
    });
  } catch {
    stopPlayers();
    sources = [];
    tokens = [];
    report("error", { message: "Página de fundo não conseguiu acompanhar esta cena." });
  }
}

function playbackFailure(sourceId, player, error) {
  if (audioPlayers.get(sourceId) !== player) return;
  player.pause();
  audioPlayers.delete(sourceId);
  const reason = error?.name === "NotAllowedError"
    ? "autoplay bloqueado nesta página de fundo pelo navegador"
    : "falha de URL, codec, rede ou carregamento";
  report("source-error", { sourceId, reason, errorName: error?.name || "Error" });
  if (audioPlayers.size === 0) {
    isPlaying = false;
    report(error?.name === "NotAllowedError" ? "blocked" : "error", {
      message: error?.name === "NotAllowedError"
        ? "O navegador recusou o áudio no iframe de fundo. O toque no popover não transfere ativação de usuário para este iframe."
        : "Nenhuma fonte conseguiu iniciar; confira URL, formato e rede.",
    });
  }
}

function startPlayers(data) {
  applySync(data);
  stopPlayers(false);
  const observerPosition = tokenPosition(observerId);
  if (!observerPosition) {
    report("error", { message: "Token observador não está disponível no fundo." });
    return;
  }
  if (!sources.length) {
    report("error", { message: "Não há fontes de áudio válidas." });
    return;
  }
  const eligibleSources = sources.filter((source) => tokenPosition(source.tokenId));
  const failedSources = sources.filter((source) => !tokenPosition(source.tokenId)).map((source) => source.id);
  for (const sourceId of failedSources) report("source-error", { sourceId, reason: "marcador ausente" });
  if (!eligibleSources.length) {
    isPlaying = false;
    report("error", { message: "Nenhuma fonte tem um token marcador disponível.", failedSources });
    return;
  }
  report("starting", { eligibleSources: eligibleSources.length, failedSources });
  for (const source of eligibleSources) {
    const anchorPosition = tokenPosition(source.tokenId);
    const distance = Math.hypot(anchorPosition.x - observerPosition.x, anchorPosition.y - observerPosition.y);
    const player = new Audio(source.url);
    player.loop = true;
    player.preload = "none";
    player.volume = volumeAtDistance(distance, source.radius, source.volume);
    audioPlayers.set(source.id, player);
    player.addEventListener("error", () => playbackFailure(source.id, player, new Error("audio element error")), { once: true });
    // O play() ocorre no background após mensagem LOCAL; o gesto não é transferido.
    try {
      const result = player.play();
      if (result?.then) {
        result.then(() => {
          if (audioPlayers.get(source.id) === player) {
            isPlaying = true;
            updateVolumes();
            report("playing", { sourceId: source.id, message: "O navegador aceitou play() para esta fonte." });
          }
        }).catch((error) => playbackFailure(source.id, player, error));
      }
    } catch (error) {
      playbackFailure(source.id, player, error);
    }
  }
}

OBR.onReady(async () => {
  unsubscribeMessages = OBR.broadcast.onMessage(CHANNEL, ({ data }) => {
    if (!data || data.version !== 1 || data.sender !== "ui") return;
    if (data.type === "SYNC") applySync(data);
    else if (data.type === "START") startPlayers(data);
    else if (data.type === "STOP") stopPlayers();
  });
  OBR.scene.onReadyChange((ready) => {
    if (ready) void attachScene();
    else {
      sceneGeneration++;
      clearSceneSubscriptions();
      stopPlayers();
      sources = [];
      tokens = [];
    }
  });
  if (await OBR.scene.isReady()) await attachScene();
  report("ready", { message: "Página de áudio de fundo pronta." });
});

window.addEventListener("pagehide", () => {
  unsubscribeMessages?.();
  clearSceneSubscriptions();
  stopPlayers(false);
}, { once: true });
