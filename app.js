import { COLORS } from "./colors.js";

const app = document.querySelector("#app");
const feed = document.querySelector("#feed");
const startScreen = document.querySelector("#startScreen");

const HISTORY_BEHIND = 40;
const FUTURE_BUFFER = 15;
const PRELOAD_AHEAD = 5;
const TRIM_IDLE_DELAY = 700;
const MANIFEST_URL = "assets/sounds/sounds.json";
const MUTE_KEY = "scrolling:muted";
const AUDIO_EXTENSIONS = /\.(mp3|wav|m4a|ogg)$/i;

const icons = {
  heart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6c-1.8-1.7-4.7-1.6-6.4.2L12 7.3 9.6 4.8C7.9 3 5 2.9 3.2 4.6 1.2 6.5 1.3 9.7 3.4 11.9L12 20.4l8.6-8.5c2.1-2.2 2.2-5.4.2-7.3Z"/></svg>`,
  volume: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6.8 8.5H3.5v7h3.3L11 19V5Z"/><path d="M15.5 8.2a5 5 0 0 1 0 7.6"/><path d="M18.3 5.4a9 9 0 0 1 0 13.2"/></svg>`,
  muted: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6.8 8.5H3.5v7h3.3L11 19V5Z"/><path d="m17 9 4 4"/><path d="m21 9-4 4"/></svg>`,
  replay: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v6h6"/></svg>`,
  more: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/><path d="M19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/><path d="M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/></svg>`
};

let sounds = [];
let reels = [];
let activeReelId = null;
let muted = localStorage.getItem(MUTE_KEY) === "true";
let currentAudio = null;
let currentAudioKey = null;
let audioContext = null;
let audioCache = new Map();
let warnedAudio = new Set();
let scrollTicking = false;
let started = false;
let removedReelCount = 0;
let topSpacer = null;
let trimIdleTimer = 0;

console.info(`[Scrolling] Initial mute state: ${muted ? "muted" : "unmuted"}; localStorage ${MUTE_KEY}=${localStorage.getItem(MUTE_KEY) ?? "null"}`);

const soundsReady = loadSoundManifest();

startScreen.addEventListener("click", startApp, { once: true });
startScreen.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    startApp();
  }
});

feed.addEventListener("scroll", () => {
  if (!started || scrollTicking) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    scrollTicking = false;
    syncActiveReelFromScroll();
  });
}, { passive: true });

window.addEventListener("resize", () => {
  if (!started || activeReelId === null) return;
  updateTopSpacerHeight();
  const index = reels.findIndex((reel) => reel.id === activeReelId);
  if (index >= 0) {
    feed.scrollTop = getTopSpacerHeight() + index * getReelHeight();
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("service-worker.js").catch((error) => {
      console.warn("[Scrolling] Service worker registration failed.", error);
    });
  });
}

async function startApp() {
  if (started) return;
  started = true;
  app.classList.add("started");
  await unlockAudio();
  await soundsReady;
  buildInitialFeed();
  feed.focus({ preventScroll: true });
  setActiveReel(reels[0]?.id);
}

async function loadSoundManifest() {
  try {
    const response = await fetch(MANIFEST_URL, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const manifest = await response.json();
    const entries = Array.isArray(manifest) ? manifest : manifest.sounds;
    sounds = normalizeSoundManifest(entries);
    console.info(`[Scrolling] Loaded sound manifest count: ${sounds.length}`, sounds.map((sound) => sound.file));
    if (!sounds.length) {
      console.warn("[Scrolling] sounds.json loaded, but it did not contain playable sound filenames. The app will run visually with no audio.");
    }
  } catch (error) {
    sounds = [];
    console.warn("[Scrolling] Could not load assets/sounds/sounds.json. The app will run visually with no audio.", error);
  }
}

function normalizeSoundManifest(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => {
      const file = typeof entry === "string" ? entry : entry?.file || entry?.filename || entry?.path;
      if (!file || !AUDIO_EXTENSIONS.test(file)) return null;
      return {
        file,
        name: typeof entry === "object" && entry.name ? entry.name : cleanSoundName(file)
      };
    })
    .filter(Boolean);
}

async function unlockAudio() {
  try {
    ensurePlaybackAudio();
    console.info("[Scrolling] Shared playback audio element created during first tap unlock.");
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audioContext = audioContext || new AudioContext();
    const buffer = audioContext.createBuffer(1, 1, 22050);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.start(0);
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }
    console.info(`[Scrolling] Audio unlock complete. AudioContext state: ${audioContext.state}`);
  } catch (error) {
    console.warn("[Scrolling] Audio unlock attempt failed. Audio may still work after another user gesture.", error);
  }
}

function buildInitialFeed() {
  feed.textContent = "";
  reels = [];
  removedReelCount = 0;
  topSpacer = document.createElement("div");
  topSpacer.className = "feed-spacer";
  topSpacer.setAttribute("aria-hidden", "true");
  updateTopSpacerHeight();
  feed.appendChild(topSpacer);
  while (reels.length < FUTURE_BUFFER + 1) {
    appendReel();
  }
  feed.scrollTop = 0;
}

function appendReel() {
  const reel = createReel();
  reels.push(reel);
  feed.appendChild(renderReel(reel));
  return reel;
}

function createReel() {
  const previous = reels.slice(-3);
  const color = pickWithoutRecent(COLORS, previous.map((reel) => reel.color.hex), (color) => color.hex);
  const sound = pickWithoutRecent(sounds, previous.map((reel) => reel.sound?.file).filter(Boolean), (sound) => sound.file);
  return {
    id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    color,
    sound,
    liked: false,
    likes: randomLikeCount()
  };
}

function pickWithoutRecent(items, recentKeys, getKey) {
  if (!items.length) return null;
  const candidates = items.filter((item) => !recentKeys.includes(getKey(item)));
  const pool = candidates.length ? candidates : items;
  return pool[Math.floor(Math.random() * pool.length)];
}

function renderReel(reel) {
  const element = document.createElement("article");
  element.className = `reel${reel.color.luminance > 0.72 ? " light" : ""}`;
  element.dataset.reelId = reel.id;
  element.style.setProperty("--reel-color", reel.color.hex);
  element.style.setProperty("--ui-color", reel.color.luminance > 0.72 ? "#111111" : "#ffffff");
  element.style.setProperty("--fade-strength", reel.color.luminance > 0.72 ? "0.1" : "0.26");
  element.innerHTML = `
    <div class="reel-content">
      <div class="reel-caption">
        <p class="color-line">${escapeHtml(reel.color.rgb)}</p>
        <p class="color-line">${escapeHtml(reel.color.hex)}</p>
        <p class="name-line">${escapeHtml(reel.color.name)}</p>
        <p class="sound-line">sound: ${escapeHtml(reel.sound?.name || "visual mode")}</p>
      </div>
      <aside class="actions" aria-label="Reel actions">
        <div class="action-cluster">
          <button class="action-button like-button" type="button" aria-label="Like reel" title="Like">${icons.heart}</button>
          <span class="action-label like-count">${formatLikeCount(reel.likes)}</span>
        </div>
        <div class="action-cluster">
          <button class="action-button mute-button" type="button" aria-label="${muted ? "Unmute" : "Mute"}" title="${muted ? "Unmute" : "Mute"}">${muted ? icons.muted : icons.volume}</button>
        </div>
        <div class="action-cluster">
          <button class="action-button replay-button" type="button" aria-label="Replay sound" title="Replay">${icons.replay}</button>
        </div>
        <div class="action-cluster">
          <button class="action-button more-button" type="button" aria-label="More options" title="More">${icons.more}</button>
        </div>
      </aside>
    </div>
  `;

  const likeButton = element.querySelector(".like-button");
  const likeCount = element.querySelector(".like-count");
  const muteButton = element.querySelector(".mute-button");
  const replayButton = element.querySelector(".replay-button");
  const moreButton = element.querySelector(".more-button");

  likeButton.addEventListener("click", () => {
    reel.liked = !reel.liked;
    reel.likes += reel.liked ? 1 : -1;
    likeButton.classList.toggle("liked", reel.liked);
    likeButton.setAttribute("aria-pressed", String(reel.liked));
    likeCount.textContent = formatLikeCount(reel.likes);
  });

  muteButton.addEventListener("click", () => {
    setMuted(!muted);
  });

  replayButton.addEventListener("click", () => {
    if (reel.id === activeReelId) {
      playActiveSound({ restart: true, reason: "replay" });
    }
  });

  moreButton.addEventListener("click", () => {
    console.info("[Scrolling] More options will be very serious someday.");
  });

  updateLikeUi(element, reel);
  return element;
}

function syncActiveReelFromScroll() {
  const index = clamp(Math.round((feed.scrollTop - getTopSpacerHeight()) / getReelHeight()), 0, reels.length - 1);
  const next = reels[index];
  if (next) {
    setActiveReel(next.id);
  }
}

function setActiveReel(id) {
  if (!id || id === activeReelId) return;
  const previousReel = reels.find((reel) => reel.id === activeReelId);
  const nextReel = reels.find((reel) => reel.id === id);
  console.info(`[Scrolling] Active reel changed from ${describeReel(previousReel)} to ${describeReel(nextReel)}`);
  activeReelId = id;
  ensureFutureReels();
  scheduleOldReelTrim();
  updateAllMuteButtons();
  playActiveSound({ reason: "active reel change" });
  preloadUpcomingSounds();
}

function ensureFutureReels() {
  const activeIndex = reels.findIndex((reel) => reel.id === activeReelId);
  if (activeIndex < 0) return;
  while (reels.length - activeIndex - 1 < FUTURE_BUFFER) {
    appendReel();
  }
}

function scheduleOldReelTrim() {
  window.clearTimeout(trimIdleTimer);
  trimIdleTimer = window.setTimeout(() => {
    trimOldReels();
    syncActiveReelFromScroll();
  }, TRIM_IDLE_DELAY);
}

function trimOldReels() {
  let activeIndex = reels.findIndex((reel) => reel.id === activeReelId);
  let removed = 0;
  if (activeIndex <= HISTORY_BEHIND) return;

  while (activeIndex > HISTORY_BEHIND) {
    const [oldReel] = reels.splice(0, 1);
    feed.querySelector(`[data-reel-id="${cssEscape(oldReel.id)}"]`)?.remove();
    removedReelCount += 1;
    activeIndex -= 1;
    removed += 1;
  }
  if (removed) {
    updateTopSpacerHeight();
    console.info(`[Scrolling] Trimmed ${removed} old reel${removed === 1 ? "" : "s"}; preserved scroll position with ${removedReelCount} spacer reel${removedReelCount === 1 ? "" : "s"}.`);
  }
  purgeAudioCache();
}

function setMuted(value) {
  muted = value;
  localStorage.setItem(MUTE_KEY, String(muted));
  console.info(`[Scrolling] Mute state changed: ${muted ? "muted" : "unmuted"}`);
  updateAllMuteButtons();
  if (muted) {
    stopCurrentAudio();
  } else {
    playActiveSound({ restart: true, reason: "unmute" });
  }
}

function updateAllMuteButtons() {
  feed.querySelectorAll(".mute-button").forEach((button) => {
    button.innerHTML = muted ? icons.muted : icons.volume;
    button.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    button.title = muted ? "Unmute" : "Mute";
  });
}

function updateLikeUi(element, reel) {
  const button = element.querySelector(".like-button");
  button.classList.toggle("liked", reel.liked);
  button.setAttribute("aria-pressed", String(reel.liked));
}

function playActiveSound({ restart = false, reason = "manual" } = {}) {
  const reel = reels.find((item) => item.id === activeReelId);
  console.info(`[Scrolling] Active reel sound filename: ${reel?.sound?.file || "none"}`);

  if (!reel) {
    stopCurrentAudio();
    return;
  }

  if (muted) {
    console.info("[Scrolling] Audio autoplay skipped because the app is muted.");
    stopCurrentAudio();
    return;
  }

  if (!reel.sound) {
    console.warn("[Scrolling] Active reel has no sound. Visual mode continues.");
    stopCurrentAudio();
    return;
  }

  const audio = ensurePlaybackAudio();
  const nextUrl = soundUrl(reel.sound.file);
  const shouldSwapSource = currentAudioKey !== reel.sound.file;

  if (shouldSwapSource) {
    stopCurrentAudio();
    console.info(`[Scrolling] Creating audio URL for ${reel.sound.file}: ${nextUrl}`);
    audio.src = nextUrl;
    currentAudioKey = reel.sound.file;
  }

  audio.loop = true;
  audio.muted = false;
  audio.preload = "auto";

  if (restart || shouldSwapSource || audio.paused) {
    try {
      audio.currentTime = 0;
    } catch {
      // Some streaming formats may reject currentTime until metadata is ready.
    }
  }

  console.info(`[Scrolling] Attempting autoplay for new active reel: ${reel.sound.file}; reason=${reason}; muted=${muted ? "true" : "false"}`);
  audio.play().then(() => {
    console.info(`[Scrolling] Autoplay success: ${reel.sound.file}`);
  }).catch((error) => {
    console.error(`[Scrolling] Autoplay failure: ${reel.sound.file}`, error);
    warnAudioOnce(reel.sound.file, "play", error);
  });
}

function stopCurrentAudio() {
  if (!currentAudio) return;
  if (currentAudioKey || !currentAudio.paused) {
    console.info(`[Scrolling] Stopping previous sound: ${currentAudioKey || currentAudio.currentSrc || "unknown"}`);
  }
  currentAudio.pause();
  try {
    currentAudio.currentTime = 0;
  } catch {
    // Ignore media that cannot seek yet.
  }
  currentAudioKey = null;
}

function ensurePlaybackAudio() {
  if (currentAudio) return currentAudio;
  currentAudio = new Audio();
  currentAudio.preload = "auto";
  currentAudio.loop = true;
  currentAudio.playsInline = true;
  currentAudio.addEventListener("error", () => {
    warnAudioOnce(currentAudioKey || currentAudio.currentSrc || "unknown", "load", currentAudio.error || new Error("Unknown audio load error"));
  });
  return currentAudio;
}

function getAudio(sound) {
  if (!sound?.file) return null;
  if (audioCache.has(sound.file)) return audioCache.get(sound.file);
  const url = soundUrl(sound.file);
  console.info(`[Scrolling] Creating audio URL for ${sound.file}: ${url}`);
  const audio = new Audio(url);
  audio.preload = "auto";
  audio.loop = true;
  audio.addEventListener("error", () => {
    warnAudioOnce(sound.file, "load", audio.error || new Error("Unknown audio load error"));
  });
  audioCache.set(sound.file, audio);
  return audio;
}

function preloadUpcomingSounds() {
  const activeIndex = reels.findIndex((reel) => reel.id === activeReelId);
  if (activeIndex < 0) return;
  reels.slice(activeIndex, activeIndex + PRELOAD_AHEAD + 1).forEach((reel) => {
    if (!reel.sound) return;
    const audio = getAudio(reel.sound);
    if (audio && audio.preload !== "auto") {
      audio.preload = "auto";
    }
    audio?.load();
  });
}

function purgeAudioCache() {
  const keep = new Set();
  const activeIndex = reels.findIndex((reel) => reel.id === activeReelId);
  reels.slice(Math.max(0, activeIndex - 1), activeIndex + PRELOAD_AHEAD + 1).forEach((reel) => {
    if (reel.sound?.file) keep.add(reel.sound.file);
  });
  if (currentAudioKey) keep.add(currentAudioKey);
  for (const [file, audio] of audioCache) {
    if (keep.has(file)) continue;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audioCache.delete(file);
  }
}

function soundUrl(file) {
  return `assets/sounds/${file.split("/").map(encodeURIComponent).join("/")}`;
}

function cleanSoundName(file) {
  return file
    .split("/")
    .pop()
    .replace(AUDIO_EXTENSIONS, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase() || "mystery noise";
}

function warnAudioOnce(file, phase, error) {
  const key = `${phase}:${file}`;
  if (warnedAudio.has(key)) return;
  warnedAudio.add(key);
  console.warn(`[Scrolling] Could not ${phase} sound "${file}". The reel will keep working visually.`, error);
}

function randomLikeCount() {
  const base = Math.floor(800 + Math.random() * 220000);
  return base;
}

function formatLikeCount(value) {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`;
  if (value >= 10000) return `${(value / 1000).toFixed(1)}K`;
  if (value >= 1000) return `${Math.round(value / 100) / 10}K`;
  return String(value);
}

function getReelHeight() {
  return Math.max(1, feed.clientHeight || window.innerHeight);
}

function getTopSpacerHeight() {
  return removedReelCount * getReelHeight();
}

function updateTopSpacerHeight() {
  if (!topSpacer) return;
  topSpacer.style.height = `${getTopSpacerHeight()}px`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function cssEscape(value) {
  return window.CSS?.escape ? CSS.escape(value) : String(value).replace(/"/g, '\\"');
}

function describeReel(reel) {
  if (!reel) return "none";
  return `${reel.id.slice(0, 8)} (${reel.sound?.file || "no sound"})`;
}
