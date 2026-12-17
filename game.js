"use strict";

/**
 * Halcyon Heliostat — Core Modular Architecture
 *
 * Modules:
 *  1. Config & State
 *  2. Canvas & Rendering Context
 *  3. Input Management
 *  4. Level Management
 *  5. Update & Simulation
 *  6. Collision Detection
 *  7. Rendering
 *  8. Game Loop & Frame-Rate Management
 */

/* ============================================================================
 * 1. CONFIG & STATE
 * ========================================================================== */

const CONFIG = Object.freeze({
  WIDTH: 1280,
  HEIGHT: 720,
  TARGET_FPS: 60,
  MIN_FRAME_TIME: 1000 / 60,
  MAX_DT: 0.05, // Clamp delta time (seconds) to avoid spiral-of-death on tab switch
  GRID_SIZE: 40,
  SHOW_DEBUG_GRID: false,
  HUD_TOP_CLEARANCE: 50,
  PLAYER: {
    RADIUS: 16,
    MAX_SPEED: 290,
    ACCEL: 1950,
    FRICTION: 10,
    WATER_DRAG: 0.42,
    WATER_REPEL_SPEED: 260,
  },
  HELIOSTAT: {
    HIT_RADIUS: 28,
    PEDESTAL_RADIUS: 18,
    INTERACT_RADIUS: 82,
    ROTATE_SPEED: 1.85,
    FINE_ROTATE_SPEED: 0.55,
    MIN_MOUNT_HEIGHT: 18,
    MAX_MOUNT_HEIGHT: 38,
    MIN_NODE_SPACING: 56,
    DRAG_THRESHOLD: 8,
    MAX_BOUNCES: 4,
  },
  GAMEPLAY: {
    INITIAL_LIVES: 3,
    DEFAULT_PRESSURE_LIMIT: 100,
    DEFAULT_DAY_DURATION: 150,
  },
  COLORS: {
    skyTop: "#2c5f8a",
    skyMid: "#6ba4b8",
    skyHorizon: "#f2d6a2",
    sunCore: "#fff4d2",
    sunGlow: "rgba(255, 214, 130, 0.35)",
    oceanFar: "#2b6f84",
    oceanMid: "#225b70",
    cliffFar: "#384e5e",
    cliffMid: "#2c3f4d",
    rockDark: "#24313b",
    rockMid: "#394a56",
    rockLight: "#566a78",
    rockWarm: "#6c787c",
    waterDeep: "rgba(20, 108, 125, 0.78)",
    waterShallow: "rgba(58, 174, 182, 0.62)",
    waterHighlight: "rgba(218, 250, 248, 0.55)",
    foam: "rgba(240, 252, 255, 0.68)",
    accent: "#f6b94d",
    textPrimary: "#f4f7fb",
    textMuted: "#c5d6e6",
  },
});

const gameState = {
  // Lifecycle
  running: false,
  paused: false,
  mode: "boot", // "boot" | "playing" | "paused" | "level_complete" | "game_over"

  // Timing & Frame-Rate Management
  rafId: null,
  lastTimestamp: 0,
  accumulator: 0,
  dt: 0,
  elapsedTime: 0,
  fps: 0,
  frameCount: 0,
  fpsSampleTimer: 0,

  // Core Progression & Level Variables
  currentLevel: 1,
  currentLevelIndex: 0,
  currentLevelData: null,
  unlockedLevels: [1],
  completedLevels: [],
  bestScore: 0,
  levelSelectOpen: false,
  tutorialModalOpen: false,
  transitionAlpha: 0,
  failureReason: "",
  soundEnabled: true,
  score: 0,
  scoreAccumulator: 0,
  lives: 3,
  levelObjectives: {
    description: "Illuminate all tidepool collectors before dusk",
    collectorsRequired: 3,
    collectorsActivated: 0,
    minIllumination: 0.75,
    completed: false,
  },

  // Solar & Day Cycle Variables
  dayProgress: 0.15,
  dayDuration: 150,
  sunAngle: Math.PI * 0.5,
  sunDirection: { x: 0, y: 1 },
  illuminationLevel: 0,

  // Pressure & Hazard Systems
  pressureEnabled: true,
  pressureGauge: 0,
  pressureLimit: 100,
  pressureTelemetry: {
    zone: "calm", // "calm" | "safe" | "warning" | "critical"
    previousZone: "calm",
    netRate: 0,
    strainReasons: [],
    displayNeedle: 0,
    pulsePhase: 0,
    warningCooldown: 0,
  },
  tideEddies: [],
  tutorialProgress: {
    active: false,
    hasSelectedMirror: false,
    hasRotatedMirror: false,
    hasIlluminatedCollector: false,
  },

  // Interactive Nodes & Collectors
  mirrorNodes: [],
  nodeConnections: [],
  collectors: [],
  environmentalSprites: [],
  selectedMirrorId: null,
  hoveredMirrorId: null,
  nearbyMirrorId: null,
  carryingMirrorId: null,
  dragMountState: {
    mirrorId: null,
    startX: 0,
    startY: 0,
    active: false,
    preview: null,
  },
  carryPreview: null,

  // Environment & World State (single-screen 1280x720)
  environment: {
    sun: { x: 960, y: 128, radius: 42 },
    clouds: [],
    platforms: [],
    pools: [],
    channels: [],
    reflectiveSurfaces: [],
    vegetation: [],
    ambientMotes: [],
  },

  // Player & World Entities
  player: null,
  playerPosition: { x: 640, y: 344 },
  waterHazards: {
    pools: [],
    channels: [],
  },
  effects: {
    splashes: [],
    pulses: [],
    particles: [],
  },
  statusBanner: {
    text: "",
    timer: 0,
    tone: "info", // "info" | "warn" | "success"
  },
  entities: [],
  colliders: [],
};

// Expose canonical gameState on window for diagnostics/inspection
window.gameState = gameState;

/* ============================================================================
 * 2. CANVAS & RENDERING CONTEXT
 * ========================================================================== */

const Display = {
  canvas: null,
  ctx: null,
  dpr: 1,
};

function initCanvas(canvasId = "game-canvas") {
  const canvas = document.getElementById(canvasId);
  if (!canvas) {
    throw new Error(`Canvas element #${canvasId} not found.`);
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to initialize 2D rendering context.");
  }

  Display.canvas = canvas;
  Display.ctx = ctx;

  configureCanvasResolution();
  window.addEventListener("resize", configureCanvasResolution);
}

function configureCanvasResolution() {
  if (!Display.canvas || !Display.ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  Display.dpr = dpr;

  Display.canvas.width = CONFIG.WIDTH * dpr;
  Display.canvas.height = CONFIG.HEIGHT * dpr;

  // Scale context so all draw calls use logical CONFIG.WIDTH x CONFIG.HEIGHT units
  Display.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ============================================================================
 * 3. INPUT MANAGEMENT
 * ========================================================================== */

const Input = {
  keysDown: new Set(),
  keysPressed: new Set(),
  keysReleased: new Set(),
  pointer: {
    x: CONFIG.WIDTH / 2,
    y: CONFIG.HEIGHT / 2,
    isDown: false,
    justPressed: false,
    justReleased: false,
    inside: false,
  },
};

function initInput() {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", clearInputState);

  const canvas = Display.canvas;
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", () => {
    Input.pointer.inside = false;
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
}

const SoundEngine = {
  ctx: null,
  lastRotateCue: 0,
  lastBeamCue: 0,
  lastSplashCue: 0,
  lastHazardCue: 0,

  ensureContext() {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  },

  unlock() {
    this.ensureContext();
  },

  toggle() {
    gameState.soundEnabled = !gameState.soundEnabled;
    LevelManager.saveSessionProgress();
    if (gameState.soundEnabled) {
      this.ensureContext();
      this.playTone(580, 0.08, "triangle", 0.05, 760);
      setStatusBanner("Sound Enabled", "info", 1.4);
    } else {
      setStatusBanner("Sound Muted", "info", 1.4);
    }
  },

  playTone(freq, duration, type = "sine", volume = 0.05, endFreq = null, delay = 0) {
    if (!gameState.soundEnabled) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== "running") return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (_err) {
      // Ignore Web Audio restrictions cleanly
    }
  },

  playClick() {
    this.playTone(640, 0.055, "triangle", 0.04, 520);
  },

  playSelect() {
    this.playTone(520, 0.06, "sine", 0.045, 740);
  },

  playRotate() {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (now - this.lastRotateCue < 140) return;
    this.lastRotateCue = now;
    this.playTone(390, 0.035, "sine", 0.02, 430);
  },

  playCollectorActive() {
    this.playTone(523.25, 0.14, "triangle", 0.055, null, 0);
    this.playTone(783.99, 0.18, "triangle", 0.055, null, 0.07);
  },

  playBeamLocked() {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (now - this.lastBeamCue < 320) return;
    this.lastBeamCue = now;
    this.playTone(659.25, 0.1, "sine", 0.04, 880);
  },

  playReposition() {
    this.playTone(340, 0.07, "triangle", 0.045, 480, 0);
    this.playTone(520, 0.08, "triangle", 0.04, 620, 0.05);
  },

  playToggleMirror(engaged) {
    if (engaged) {
      this.playTone(460, 0.08, "triangle", 0.045, 680);
    } else {
      this.playTone(420, 0.08, "triangle", 0.035, 290);
    }
  },

  playSplash() {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (now - this.lastSplashCue < 340) return;
    this.lastSplashCue = now;
    this.playTone(320, 0.13, "sine", 0.045, 140);
  },

  playHazardBump() {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    if (now - this.lastHazardCue < 380) return;
    this.lastHazardCue = now;
    this.playTone(230, 0.14, "sawtooth", 0.032, 135);
  },

  playWarning() {
    this.playTone(440, 0.1, "sawtooth", 0.03, 360, 0);
    this.playTone(440, 0.1, "sawtooth", 0.03, 340, 0.12);
  },

  playVent() {
    this.playTone(620, 0.18, "sine", 0.045, 220);
  },

  playLevelComplete() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => this.playTone(n, 0.18, "triangle", 0.06, null, idx * 0.08));
  },

  playLifeLost() {
    this.playTone(310, 0.18, "sawtooth", 0.045, 190, 0);
    this.playTone(210, 0.24, "sawtooth", 0.045, 130, 0.14);
  },
};

function onKeyDown(event) {
  SoundEngine.unlock();
  const code = event.code;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(code)) {
    event.preventDefault();
  }
  if (!Input.keysDown.has(code)) {
    Input.keysPressed.add(code);
  }
  Input.keysDown.add(code);
}

function onKeyUp(event) {
  const code = event.code;
  Input.keysDown.delete(code);
  Input.keysReleased.add(code);
}

function updatePointerCoords(event) {
  const rect = Display.canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  const scaleX = CONFIG.WIDTH / rect.width;
  const scaleY = CONFIG.HEIGHT / rect.height;

  Input.pointer.x = Math.max(0, Math.min(CONFIG.WIDTH, (event.clientX - rect.left) * scaleX));
  Input.pointer.y = Math.max(0, Math.min(CONFIG.HEIGHT, (event.clientY - rect.top) * scaleY));
}

function onPointerMove(event) {
  Input.pointer.inside = true;
  updatePointerCoords(event);
}

function onPointerDown(event) {
  SoundEngine.unlock();
  Input.pointer.inside = true;
  updatePointerCoords(event);
  if (!Input.pointer.isDown) {
    Input.pointer.justPressed = true;
  }
  Input.pointer.isDown = true;
}

function onPointerUp(event) {
  updatePointerCoords(event);
  if (Input.pointer.isDown) {
    Input.pointer.justReleased = true;
  }
  Input.pointer.isDown = false;
}

function clearInputState() {
  Input.keysDown.clear();
  Input.keysPressed.clear();
  Input.keysReleased.clear();
  Input.pointer.isDown = false;
  Input.pointer.justPressed = false;
  Input.pointer.justReleased = false;
}

function resetFrameInput() {
  Input.keysPressed.clear();
  Input.keysReleased.clear();
  Input.pointer.justPressed = false;
  Input.pointer.justReleased = false;
}

function isKeyDown(code) {
  return Input.keysDown.has(code);
}

function wasKeyPressed(code) {
  return Input.keysPressed.has(code);
}

/* ============================================================================
 * 4. LEVEL MANAGEMENT
 * ========================================================================== */

function createShelteredCoveLevel(options = {}) {
  // All coordinates live cleanly inside the single-screen 1280x720 playfield.
  const platforms = [
    // Outer sheltered cove cliff walls & floor foundation
    {
      id: "left-headland-base",
      kind: "cliff",
      x: 0,
      y: 290,
      width: 145,
      height: 430,
      points: [
        { x: 0, y: 270 },
        { x: 112, y: 288 },
        { x: 148, y: 345 },
        { x: 158, y: 500 },
        { x: 185, y: 720 },
        { x: 0, y: 720 },
      ],
      topY: 286,
      wetEdge: true,
    },
    {
      id: "right-headland-base",
      kind: "cliff",
      x: 1125,
      y: 260,
      width: 155,
      height: 460,
      points: [
        { x: 1280, y: 245 },
        { x: 1162, y: 268 },
        { x: 1130, y: 332 },
        { x: 1110, y: 510 },
        { x: 1090, y: 720 },
        { x: 1280, y: 720 },
      ],
      topY: 268,
      wetEdge: true,
    },
    // Upper-left tidepool rim & rock shelf
    {
      id: "upper-left-shelf",
      kind: "platform",
      x: 120,
      y: 410,
      width: 245,
      height: 36,
      points: [
        { x: 110, y: 414 },
        { x: 205, y: 404 },
        { x: 348, y: 410 },
        { x: 368, y: 436 },
        { x: 340, y: 452 },
        { x: 125, y: 448 },
      ],
      topY: 408,
      wetEdge: true,
    },
    // Mid-left stepping stone & pool divider
    {
      id: "west-outcrop",
      kind: "platform",
      x: 340,
      y: 515,
      width: 170,
      height: 42,
      points: [
        { x: 336, y: 522 },
        { x: 392, y: 510 },
        { x: 472, y: 514 },
        { x: 512, y: 536 },
        { x: 495, y: 562 },
        { x: 350, y: 558 },
      ],
      topY: 514,
      wetEdge: true,
    },
    // Central elevated sun-warmed rock bridge / platform
    {
      id: "central-arch-rock",
      kind: "platform",
      x: 520,
      y: 445,
      width: 230,
      height: 42,
      points: [
        { x: 516, y: 454 },
        { x: 575, y: 440 },
        { x: 694, y: 442 },
        { x: 752, y: 456 },
        { x: 738, y: 486 },
        { x: 532, y: 484 },
      ],
      topY: 444,
      wetEdge: false,
    },
    // Mid-right tiered rock ledge
    {
      id: "east-terrace",
      kind: "platform",
      x: 785,
      y: 495,
      width: 185,
      height: 40,
      points: [
        { x: 780, y: 502 },
        { x: 842, y: 490 },
        { x: 938, y: 494 },
        { x: 974, y: 518 },
        { x: 954, y: 540 },
        { x: 792, y: 538 },
      ],
      topY: 494,
      wetEdge: true,
    },
    // Upper-right tidepool ledge
    {
      id: "upper-right-shelf",
      kind: "platform",
      x: 935,
      y: 382,
      width: 220,
      height: 36,
      points: [
        { x: 930, y: 392 },
        { x: 992, y: 378 },
        { x: 1124, y: 380 },
        { x: 1156, y: 402 },
        { x: 1132, y: 424 },
        { x: 944, y: 420 },
      ],
      topY: 382,
      wetEdge: true,
    },
    // Lower cove rocky seabed ridge separating the central and east lower pools
    {
      id: "cove-floor-ridge",
      kind: "seabed",
      x: 0,
      y: 642,
      width: 1280,
      height: 78,
      points: [
        { x: 0, y: 650 },
        { x: 195, y: 644 },
        { x: 310, y: 668 },
        { x: 470, y: 676 },
        { x: 640, y: 648 },
        { x: 795, y: 672 },
        { x: 980, y: 666 },
        { x: 1110, y: 640 },
        { x: 1280, y: 648 },
        { x: 1280, y: 720 },
        { x: 0, y: 720 },
      ],
      topY: 648,
      wetEdge: true,
    },
  ];

  // Tighten every platform AABB from its exact polygon vertices for reliable broadphase culling
  for (const p of platforms) {
    if (!p.points || p.points.length === 0) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of p.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    p.x = minX;
    p.y = minY;
    p.width = maxX - minX;
    p.height = maxY - minY;
  }

  // Interconnected tidepool basins (rendered with depth, caustics, and water reflections)
  const pools = [
    {
      id: "upper-west-pool",
      name: "West Rim Tidepool",
      x: 155,
      y: 392,
      width: 165,
      height: 34,
      waterY: 396,
      depth: 26,
      rippleSpeed: 1.5,
      phase: 0.4,
    },
    {
      id: "central-lagoon-pool",
      name: "Central Sheltered Pool",
      x: 245,
      y: 598,
      width: 390,
      height: 76,
      waterY: 604,
      depth: 66,
      rippleSpeed: 1.15,
      phase: 1.2,
    },
    {
      id: "upper-east-pool",
      name: "East Terrace Tidepool",
      x: 965,
      y: 364,
      width: 150,
      height: 34,
      waterY: 368,
      depth: 25,
      rippleSpeed: 1.7,
      phase: 2.1,
    },
    {
      id: "lower-east-pool",
      name: "East Cove Basin",
      x: 720,
      y: 602,
      width: 375,
      height: 72,
      waterY: 608,
      depth: 62,
      rippleSpeed: 1.25,
      phase: 2.9,
    },
  ];

  // Spillways & shallow water channels visually connecting the pools
  const channels = [
    {
      id: "west-spillway",
      points: [
        { x: 312, y: 404 },
        { x: 356, y: 422 },
        { x: 366, y: 514 },
        { x: 318, y: 546 },
        { x: 304, y: 604 },
      ],
      width: 12,
      flowSpeed: 1.8,
    },
    {
      id: "central-seep-channel",
      points: [
        { x: 615, y: 618 },
        { x: 642, y: 632 },
        { x: 678, y: 632 },
        { x: 735, y: 618 },
      ],
      width: 14,
      flowSpeed: 1.1,
    },
    {
      id: "east-cascade-channel",
      points: [
        { x: 970, y: 376 },
        { x: 938, y: 400 },
        { x: 930, y: 492 },
        { x: 966, y: 525 },
        { x: 984, y: 608 },
      ],
      width: 11,
      flowSpeed: 2.0,
    },
  ];

  // Smooth wet slate, sea-glass, and mineral veins that reflect sunlight and sky
  const reflectiveSurfaces = [
    {
      id: "west-mineral-ledge",
      x: 116,
      y: 406,
      width: 48,
      height: 8,
      tilt: -0.05,
      tint: "#bfe9f0",
      glintPhase: 0.2,
    },
    {
      id: "central-quartz-mirror",
      x: 586,
      y: 438,
      width: 108,
      height: 10,
      tilt: 0.01,
      tint: "#fff1c7",
      glintPhase: 1.4,
    },
    {
      id: "east-wet-slate",
      x: 822,
      y: 488,
      width: 92,
      height: 9,
      tilt: 0.03,
      tint: "#c5eef2",
      glintPhase: 2.7,
    },
    {
      id: "cove-tide-flat",
      x: 374,
      y: 509,
      width: 58,
      height: 8,
      tilt: -0.02,
      tint: "#d9f6f8",
      glintPhase: 3.5,
    },
  ];

  // Coastal vegetation: swaying kelp/sea-grass, sea anemones, cliff tufts & moss
  const vegetation = [
    // Cliffside coastal grass tufts
    { kind: "tuft", x: 38, y: 274, scale: 1.15, blades: 7, color: "#4d8c57", tipColor: "#8ec47a", phase: 0.1 },
    { kind: "tuft", x: 112, y: 290, scale: 0.9, blades: 6, color: "#3f7a4d", tipColor: "#7bb56b", phase: 1.1 },
    { kind: "tuft", x: 1166, y: 268, scale: 1.05, blades: 7, color: "#4d8c57", tipColor: "#92c97d", phase: 0.6 },
    { kind: "tuft", x: 1254, y: 250, scale: 1.2, blades: 8, color: "#3b7349", tipColor: "#79b36b", phase: 1.9 },
    { kind: "tuft", x: 545, y: 448, scale: 0.78, blades: 5, color: "#4e8d5a", tipColor: "#92c77b", phase: 2.3 },
    { kind: "tuft", x: 722, y: 449, scale: 0.72, blades: 5, color: "#458152", tipColor: "#83ba70", phase: 0.9 },

    // Submerged swaying sea-grass & kelp fronds inside tidepools
    { kind: "kelp", x: 286, y: 664, height: 52, fronds: 4, color: "#2e8b72", tipColor: "#6cd3a6", phase: 0.3 },
    { kind: "kelp", x: 332, y: 668, height: 46, fronds: 3, color: "#247663", tipColor: "#57bd96", phase: 1.4 },
    { kind: "kelp", x: 548, y: 660, height: 48, fronds: 4, color: "#2f8e75", tipColor: "#74d8ad", phase: 2.2 },
    { kind: "kelp", x: 778, y: 666, height: 50, fronds: 4, color: "#29836c", tipColor: "#68cca2", phase: 0.8 },
    { kind: "kelp", x: 912, y: 668, height: 54, fronds: 4, color: "#267a66", tipColor: "#5fc49b", phase: 1.9 },
    { kind: "kelp", x: 1038, y: 658, height: 42, fronds: 3, color: "#32947a", tipColor: "#78deb2", phase: 2.8 },

    // Tidepool anemones & coral polyps
    { kind: "anemone", x: 215, y: 417, radius: 11, color: "#e86f7c", glow: "#ffb3ba", phase: 0.5 },
    { kind: "anemone", x: 426, y: 666, radius: 14, color: "#f08667", glow: "#ffd1b3", phase: 1.7 },
    { kind: "anemone", x: 846, y: 666, radius: 13, color: "#d677b8", glow: "#f7c2e6", phase: 2.5 },
    { kind: "anemone", x: 1054, y: 390, radius: 10, color: "#e87886", glow: "#ffc2cb", phase: 0.9 },

    // Hanging coastal vines on upper cliffs
    { kind: "vine", x: 96, y: 292, length: 68, color: "#3b754b", phase: 0.4 },
    { kind: "vine", x: 1158, y: 274, length: 76, color: "#3b754b", phase: 1.6 },
  ];

  const clouds = [
    { x: 180, y: 88, scale: 1.1, speed: 6, alpha: 0.42 },
    { x: 520, y: 66, scale: 0.85, speed: 4.5, alpha: 0.34 },
    { x: 840, y: 102, scale: 1.25, speed: 5.2, alpha: 0.38 },
    { x: 1120, y: 74, scale: 0.9, speed: 3.8, alpha: 0.3 },
  ];

  const ambientMotes = Array.from({ length: 24 }, (_, idx) => ({
    x: (idx * 57 + 31) % CONFIG.WIDTH,
    y: 260 + ((idx * 43) % 380),
    radius: 1.2 + (idx % 3) * 0.65,
    speedX: 4 + (idx % 4) * 2.2,
    bobAmp: 4 + (idx % 3) * 3,
    phase: idx * 0.7,
    alpha: 0.25 + (idx % 4) * 0.1,
  }));

  // Adjustable sun-mirror heliostat nodes (2-node in tutorial, expandable to 3+ nodes)
  const mirrorNodes = options.mirrorNodes || [
    {
      id: "mirror-alpha",
      label: "Node A",
      name: "Alpha Sun Mount",
      x: options.alphaX ?? 640,
      y: options.alphaY ?? 441,
      platformId: options.alphaPlatformId ?? "central-arch-rock",
      mountHeight: options.alphaMountHeight ?? 26,
      angle: options.alphaAngle ?? -Math.PI * 0.34,
      engaged: true,
      connectedToId: "mirror-beta",
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
    {
      id: "mirror-beta",
      label: "Node B",
      name: "Beta Relay Mount",
      x: options.betaX ?? 868,
      y: options.betaY ?? 492,
      platformId: options.betaPlatformId ?? "east-terrace",
      mountHeight: options.betaMountHeight ?? 26,
      angle: options.betaAngle ?? Math.PI * 0.22,
      engaged: true,
      connectedToId: "mirror-alpha",
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
  ];

  const nodeConnections = options.nodeConnections || [
    {
      id: "conn-alpha-beta",
      fromId: "mirror-alpha",
      toId: "mirror-beta",
      enabled: true,
      lineOfSight: true,
      relayActive: false,
      relayBonusAwarded: false,
      distance: 0,
    },
  ];

  const collectors = options.collectors || [
    {
      id: "collector-west-rim",
      name: "West Rim Collector",
      pattern: "horizontal_glide",
      anchorX: 245,
      anchorY: 368,
      ampX: 62,
      ampY: 5,
      speed: 0.52,
      phase: 0.2,
      radius: 21,
      activeThreshold: 0.55,
      requiredIllumination: 1,
    },
    {
      id: "collector-central-lagoon",
      name: "Central Lagoon Collector",
      pattern: "figure8",
      anchorX: 432,
      anchorY: 584,
      ampX: 82,
      ampY: 11,
      speed: 0.45,
      phase: 1.0,
      radius: 22,
      activeThreshold: 0.55,
      requiredIllumination: 1,
    },
    {
      id: "collector-east-basin",
      name: "East Basin Collector",
      pattern: "orbit",
      anchorX: 904,
      anchorY: 580,
      ampX: 74,
      ampY: 14,
      speed: 0.5,
      phase: 2.2,
      radius: 22,
      activeThreshold: 0.55,
      requiredIllumination: 1,
    },
  ];

  const tideEddies = options.tideEddies || [
    {
      id: "eddy-west-rim",
      baseX: 238,
      baseY: 409,
      radius: 30,
      strength: 95,
      spinSpeed: 2.2,
      driftAmp: 24,
      driftSpeed: 0.7,
      phase: 0.3,
    },
    {
      id: "eddy-central-lagoon",
      baseX: 435,
      baseY: 632,
      radius: 52,
      strength: 135,
      spinSpeed: -1.8,
      driftAmp: 62,
      driftSpeed: 0.55,
      phase: 1.5,
    },
    {
      id: "eddy-east-basin",
      baseX: 905,
      baseY: 634,
      radius: 48,
      strength: 130,
      spinSpeed: 1.95,
      driftAmp: 58,
      driftSpeed: 0.62,
      phase: 2.6,
    },
  ];

  // Moving environmental sprites (coastal shore-crabs, cove gulls, and lagoon fish)
  const environmentalSprites = options.environmentalSprites || [
    {
      id: "sprite-crab-west",
      kind: "crab",
      x: 565,
      y: 418,
      vx: 42,
      vy: 0,
      radius: 11,
      minX: 528,
      maxX: 736,
      minY: 390,
      maxY: 435,
      color: "#e6735a",
      phase: 0.2,
    },
    {
      id: "sprite-crab-east",
      kind: "crab",
      x: 828,
      y: 468,
      vx: -38,
      vy: 0,
      radius: 11,
      minX: 794,
      maxX: 954,
      minY: 446,
      maxY: 486,
      color: "#df6852",
      phase: 1.7,
    },
    {
      id: "sprite-fish-west",
      kind: "fish",
      x: 340,
      y: 634,
      vx: 46,
      vy: 14,
      radius: 9,
      minX: 262,
      maxX: 616,
      minY: 614,
      maxY: 656,
      color: "#7ae6d8",
      phase: 0.8,
    },
    {
      id: "sprite-fish-east",
      kind: "fish",
      x: 890,
      y: 636,
      vx: -48,
      vy: -12,
      radius: 9,
      minX: 738,
      maxX: 1072,
      minY: 618,
      maxY: 658,
      color: "#f5c26b",
      phase: 2.1,
    },
    {
      id: "sprite-gull-1",
      kind: "gull",
      x: 280,
      y: 162,
      vx: 64,
      vy: 12,
      radius: 12,
      minX: 70,
      maxX: 1210,
      minY: 96,
      maxY: 224,
      color: "#f6f8fb",
      phase: 0.4,
    },
    {
      id: "sprite-gull-2",
      kind: "gull",
      x: 920,
      y: 136,
      vx: -58,
      vy: -10,
      radius: 12,
      minX: 70,
      maxX: 1210,
      minY: 96,
      maxY: 224,
      color: "#edf3f8",
      phase: 1.9,
    },
  ];

  const playerSpawn = { x: 640, y: 344 };

  return {
    id: options.id || 1,
    name: options.name || "Sheltered Cove Tidepools",
    isTutorial: Boolean(options.isTutorial),
    pressureEnabled: options.pressureEnabled ?? true,
    pressureSensitivity: options.pressureSensitivity ?? 1.0,
    requireAllActive: Boolean(options.requireAllActive),
    minSustainedRatio: options.minSustainedRatio ?? 0.45,
    sunRefractionAmp: options.sunRefractionAmp ?? 0,
    sunRefractionFreq: options.sunRefractionFreq ?? 1.0,
    collectorDecayRate: options.collectorDecayRate ?? 0.065,
    safePressureRatio: options.safePressureRatio ?? 0.75,
    waterHazardSurge: options.waterHazardSurge ?? 18,
    startDayProgress: options.startDayProgress ?? 0.14,
    dayDuration: options.dayDuration ?? 150,
    pressureLimit: options.pressureLimit ?? 100,
    objectives: {
      description: options.objectiveText || "Illuminate all tidepool collectors before dusk",
      collectorsRequired: collectors.length,
      minIllumination: options.minIllumination ?? 0.75,
    },
    sun: { x: 940, y: 132, radius: 44 },
    clouds,
    platforms,
    pools,
    channels,
    reflectiveSurfaces,
    vegetation,
    ambientMotes,
    mirrorNodes,
    nodeConnections,
    collectors,
    tideEddies,
    environmentalSprites,
    playerSpawn,
    entities: [],
  };
}

const LEVELS = [
  // Level 1: Tutorial — 2 mirrors, 2 slow collectors, calm tidepools, no active pressure
  createShelteredCoveLevel({
    id: 1,
    name: "Sheltered Cove Tidepools",
    isTutorial: true,
    pressureEnabled: false,
    pressureSensitivity: 0,
    requireAllActive: false,
    minSustainedRatio: 0.4,
    collectorDecayRate: 0.055,
    safePressureRatio: 1.0,
    waterHazardSurge: 0,
    startDayProgress: 0.14,
    dayDuration: 68,
    pressureLimit: 100,
    minIllumination: 0.5,
    alphaAngle: -Math.PI * 0.25,
    betaAngle: Math.PI * 0.12,
    objectiveText: "Keep both moving collectors illuminated (50%+) until dusk",
    collectors: [
      {
        id: "collector-central-lagoon",
        name: "Central Lagoon Collector",
        pattern: "horizontal_glide",
        anchorX: 465,
        anchorY: 586,
        ampX: 52,
        ampY: 5,
        speed: 0.34,
        phase: 0.4,
        radius: 24,
        activeThreshold: 0.5,
        requiredIllumination: 1,
      },
      {
        id: "collector-upper-east",
        name: "Upper East Collector",
        pattern: "orbit",
        anchorX: 1020,
        anchorY: 344,
        ampX: 42,
        ampY: 10,
        speed: 0.32,
        phase: 1.8,
        radius: 24,
        activeThreshold: 0.5,
        requiredIllumination: 1,
      },
    ],
    tideEddies: [],
  }),

  // Level 2: Tri-Node Relay — 3 mirrors, 3 collectors, gentle pressure, 1 localized basin eddy
  createShelteredCoveLevel({
    id: 2,
    name: "Tri-Node Tidal Relay",
    isTutorial: false,
    pressureEnabled: true,
    pressureSensitivity: 0.9,
    requireAllActive: false,
    minSustainedRatio: 0.45,
    collectorDecayRate: 0.075,
    safePressureRatio: 0.8,
    waterHazardSurge: 14,
    startDayProgress: 0.14,
    dayDuration: 58,
    pressureLimit: 100,
    minIllumination: 0.62,
    objectiveText: "Maintain 62%+ illumination & keep pressure below 80/100",
    mirrorNodes: [
      {
        id: "mirror-alpha",
        label: "Node A",
        name: "Alpha Central Mount",
        x: 640,
        y: 441,
        platformId: "central-arch-rock",
        mountHeight: 26,
        angle: -Math.PI * 0.34,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
      {
        id: "mirror-beta",
        label: "Node B",
        name: "Beta East Mount",
        x: 844,
        y: 490,
        platformId: "east-terrace",
        mountHeight: 30,
        angle: Math.PI * 0.22,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
      {
        id: "mirror-gamma",
        label: "Node C",
        name: "Gamma West Mount",
        x: 472,
        y: 514,
        platformId: "west-outcrop",
        mountHeight: 32,
        angle: -Math.PI * 0.42,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
    ],
    nodeConnections: [
      { id: "conn-alpha-beta", fromId: "mirror-alpha", toId: "mirror-beta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-gamma", fromId: "mirror-alpha", toId: "mirror-gamma", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-gamma-beta", fromId: "mirror-gamma", toId: "mirror-beta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
    ],
    collectors: [
      {
        id: "collector-west-rim",
        name: "West Rim Collector",
        pattern: "horizontal_glide",
        anchorX: 245,
        anchorY: 344,
        ampX: 58,
        ampY: 5,
        speed: 0.42,
        phase: 0.3,
        radius: 21,
        activeThreshold: 0.6,
        requiredIllumination: 1,
      },
      {
        id: "collector-central-lagoon",
        name: "Central Lagoon Collector",
        pattern: "figure8",
        anchorX: 455,
        anchorY: 584,
        ampX: 80,
        ampY: 11,
        speed: 0.52,
        phase: 1.6,
        radius: 22,
        activeThreshold: 0.6,
        requiredIllumination: 1,
      },
      {
        id: "collector-east-basin",
        name: "East Basin Collector",
        pattern: "orbit",
        anchorX: 904,
        anchorY: 582,
        ampX: 72,
        ampY: 12,
        speed: 0.58,
        phase: 2.5,
        radius: 22,
        activeThreshold: 0.6,
        requiredIllumination: 1,
      },
    ],
    tideEddies: [
      {
        id: "eddy-central-lagoon",
        routeName: "Central Lagoon",
        baseX: 435,
        baseY: 632,
        surgeX: 435,
        surgeY: 610,
        radius: 28,
        strength: 105,
        spinSpeed: -1.7,
        cycleDuration: 22,
        warningTime: 3.2,
        holdTime: 4.5,
        phase: 0.25,
      },
    ],
  }),

  // Level 3: Intermediate-to-Advanced — 4 mirrors, 4 collectors, faster day, lower pressure limit
  createShelteredCoveLevel({
    id: 3,
    name: "Quad-Node Solar Relay",
    isTutorial: false,
    pressureEnabled: true,
    pressureSensitivity: 1.15,
    requireAllActive: false,
    minSustainedRatio: 0.5,
    collectorDecayRate: 0.095,
    safePressureRatio: 0.75,
    waterHazardSurge: 18,
    startDayProgress: 0.14,
    dayDuration: 52,
    pressureLimit: 92,
    minIllumination: 0.7,
    objectiveText: "Maintain 70%+ illumination & keep pressure under 69/92",
    mirrorNodes: [
      {
        id: "mirror-alpha",
        label: "Node A",
        name: "Alpha Central Mount",
        x: 640,
        y: 441,
        platformId: "central-arch-rock",
        mountHeight: 26,
        angle: -Math.PI * 0.34,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
      {
        id: "mirror-beta",
        label: "Node B",
        name: "Beta East Mount",
        x: 844,
        y: 490,
        platformId: "east-terrace",
        mountHeight: 30,
        angle: Math.PI * 0.22,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
      {
        id: "mirror-gamma",
        label: "Node C",
        name: "Gamma West Mount",
        x: 472,
        y: 514,
        platformId: "west-outcrop",
        mountHeight: 32,
        angle: -Math.PI * 0.42,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
      {
        id: "mirror-delta",
        label: "Node D",
        name: "Delta Rim Mount",
        x: 992,
        y: 378,
        platformId: "upper-right-shelf",
        mountHeight: 26,
        angle: Math.PI * 0.32,
        engaged: true,
        minAngle: -Math.PI * 0.92,
        maxAngle: Math.PI * 0.92,
      },
    ],
    nodeConnections: [
      { id: "conn-alpha-beta", fromId: "mirror-alpha", toId: "mirror-beta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-gamma", fromId: "mirror-alpha", toId: "mirror-gamma", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-beta-delta", fromId: "mirror-beta", toId: "mirror-delta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
    ],
    collectors: [
      { id: "collector-west-rim", name: "West Rim Collector", pattern: "horizontal_glide", anchorX: 245, anchorY: 340, ampX: 64, ampY: 6, speed: 0.48, phase: 0.3, radius: 20, activeThreshold: 0.68, requiredIllumination: 1 },
      { id: "collector-upper-east", name: "Upper East Collector", pattern: "orbit", anchorX: 1038, anchorY: 306, ampX: 48, ampY: 11, speed: 0.76, phase: 1.2, radius: 20, activeThreshold: 0.68, requiredIllumination: 1 },
      { id: "collector-central-lagoon", name: "Central Lagoon Collector", pattern: "figure8", anchorX: 455, anchorY: 584, ampX: 88, ampY: 12, speed: 0.64, phase: 2.0, radius: 21, activeThreshold: 0.68, requiredIllumination: 1 },
      { id: "collector-east-basin", name: "East Basin Collector", pattern: "horizontal_glide", anchorX: 904, anchorY: 582, ampX: 82, ampY: 9, speed: 0.88, phase: 2.9, radius: 21, activeThreshold: 0.68, requiredIllumination: 1 },
    ],
    tideEddies: [
      { id: "eddy-west-causeway", routeName: "West Causeway", baseX: 435, baseY: 618, surgeX: 492, surgeY: 416, radius: 34, strength: 145, spinSpeed: -2.2, cycleDuration: 18, warningTime: 3.0, holdTime: 5.0, phase: 0.1 },
      { id: "eddy-east-approach", routeName: "East Terrace Route", baseX: 895, baseY: 618, surgeX: 786, surgeY: 438, radius: 34, strength: 145, spinSpeed: 2.3, cycleDuration: 18, warningTime: 3.0, holdTime: 5.0, phase: 0.52 },
    ],
  }),

  // Level 4: Multi-Node Moon-Tide Vortex — 5 mirrors, 5 collectors, active route-blocking eddies
  createShelteredCoveLevel({
    id: 4,
    name: "Moon-Tide Vortex",
    isTutorial: false,
    pressureEnabled: true,
    pressureSensitivity: 1.45,
    requireAllActive: true,
    minSustainedRatio: 0.52,
    collectorDecayRate: 0.1,
    safePressureRatio: 0.72,
    waterHazardSurge: 20,
    startDayProgress: 0.14,
    dayDuration: 52,
    pressureLimit: 85,
    minIllumination: 0.74,
    objectiveText: "Activate all 5 collectors while adapting mounts to moon-tide surges",
    mirrorNodes: [
      { id: "mirror-alpha", label: "Node A", name: "Alpha Central Mount", x: 640, y: 441, platformId: "central-arch-rock", mountHeight: 26, angle: -Math.PI * 0.34, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-beta", label: "Node B", name: "Beta East Mount", x: 844, y: 490, platformId: "east-terrace", mountHeight: 30, angle: Math.PI * 0.22, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-gamma", label: "Node C", name: "Gamma West Mount", x: 472, y: 514, platformId: "west-outcrop", mountHeight: 32, angle: -Math.PI * 0.42, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-delta", label: "Node D", name: "Delta East Rim", x: 988, y: 378, platformId: "upper-right-shelf", mountHeight: 28, angle: Math.PI * 0.3, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-epsilon", label: "Node E", name: "Epsilon West Rim", x: 248, y: 406, platformId: "upper-left-shelf", mountHeight: 28, angle: -Math.PI * 0.28, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
    ],
    nodeConnections: [
      { id: "conn-alpha-beta", fromId: "mirror-alpha", toId: "mirror-beta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-gamma", fromId: "mirror-alpha", toId: "mirror-gamma", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-beta-delta", fromId: "mirror-beta", toId: "mirror-delta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-gamma-epsilon", fromId: "mirror-gamma", toId: "mirror-epsilon", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-epsilon", fromId: "mirror-alpha", toId: "mirror-epsilon", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
    ],
    collectors: [
      { id: "collector-west-rim", name: "West Rim Collector", pattern: "horizontal_glide", anchorX: 245, anchorY: 336, ampX: 68, ampY: 6, speed: 0.62, phase: 0.3, radius: 20, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-upper-east", name: "Upper East Collector", pattern: "orbit", anchorX: 1038, anchorY: 306, ampX: 52, ampY: 12, speed: 0.84, phase: 1.2, radius: 20, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-central-lagoon", name: "Central Lagoon Collector", pattern: "figure8", anchorX: 455, anchorY: 584, ampX: 92, ampY: 12, speed: 0.76, phase: 2.0, radius: 21, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-east-basin", name: "East Basin Collector", pattern: "horizontal_glide", anchorX: 904, anchorY: 582, ampX: 86, ampY: 9, speed: 0.96, phase: 2.9, radius: 21, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-cove-crest", name: "Cove Crest Collector", pattern: "orbit", anchorX: 640, anchorY: 356, ampX: 74, ampY: 8, speed: 0.7, phase: 0.8, radius: 19, activeThreshold: 0.7, requiredIllumination: 1 },
    ],
    tideEddies: [
      { id: "eddy-west-causeway", routeName: "West Causeway", baseX: 435, baseY: 618, surgeX: 492, surgeY: 416, radius: 42, strength: 185, spinSpeed: -2.8, cycleDuration: 14, warningTime: 2.8, holdTime: 5.5, phase: 0.05 },
      { id: "eddy-east-approach", routeName: "East Terrace Route", baseX: 895, baseY: 618, surgeX: 786, surgeY: 438, radius: 42, strength: 185, spinSpeed: 2.9, cycleDuration: 14, warningTime: 2.8, holdTime: 5.5, phase: 0.42 },
      { id: "eddy-central-saddle", routeName: "Upper Arch Pass", baseX: 640, baseY: 604, surgeX: 640, surgeY: 374, radius: 38, strength: 175, spinSpeed: -2.6, cycleDuration: 15, warningTime: 3.0, holdTime: 5.0, phase: 0.72 },
      { id: "eddy-west-rim", routeName: "West Rim Ledge", baseX: 238, baseY: 409, surgeX: 332, surgeY: 392, radius: 34, strength: 165, spinSpeed: 2.4, cycleDuration: 15, warningTime: 3.0, holdTime: 4.8, phase: 0.24 },
    ],
  }),

  // Level 5: Expert Solstice Finale — 6 mirrors, 5 fast collectors, solar refraction, strict pressure limit
  createShelteredCoveLevel({
    id: 5,
    name: "Halcyon Solstice Finale",
    isTutorial: false,
    pressureEnabled: true,
    pressureSensitivity: 1.55,
    requireAllActive: true,
    minSustainedRatio: 0.55,
    sunRefractionAmp: 0.075,
    sunRefractionFreq: 1.8,
    collectorDecayRate: 0.095,
    safePressureRatio: 0.72,
    waterHazardSurge: 22,
    startDayProgress: 0.14,
    dayDuration: 46,
    pressureLimit: 80,
    minIllumination: 0.72,
    objectiveText: "Sustain all 5 collectors (72%+), avoid redline & survive solstice",
    mirrorNodes: [
      { id: "mirror-alpha", label: "Node A", name: "Alpha Crest Mount", x: 640, y: 441, platformId: "central-arch-rock", mountHeight: 28, angle: -Math.PI * 0.34, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-beta", label: "Node B", name: "Beta East Mount", x: 844, y: 490, platformId: "east-terrace", mountHeight: 30, angle: Math.PI * 0.22, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-gamma", label: "Node C", name: "Gamma West Mount", x: 472, y: 514, platformId: "west-outcrop", mountHeight: 34, angle: -Math.PI * 0.42, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-delta", label: "Node D", name: "Delta East Rim", x: 988, y: 378, platformId: "upper-right-shelf", mountHeight: 28, angle: Math.PI * 0.3, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-epsilon", label: "Node E", name: "Epsilon West Rim", x: 308, y: 408, platformId: "upper-left-shelf", mountHeight: 30, angle: -Math.PI * 0.28, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
      { id: "mirror-zeta", label: "Node F", name: "Zeta Headland Relay", x: 1182, y: 268, platformId: "right-headland-base", mountHeight: 28, angle: Math.PI * 0.36, engaged: true, minAngle: -Math.PI * 0.92, maxAngle: Math.PI * 0.92 },
    ],
    nodeConnections: [
      { id: "conn-alpha-beta", fromId: "mirror-alpha", toId: "mirror-beta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-gamma", fromId: "mirror-alpha", toId: "mirror-gamma", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-beta-delta", fromId: "mirror-beta", toId: "mirror-delta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-gamma-epsilon", fromId: "mirror-gamma", toId: "mirror-epsilon", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-delta-zeta", fromId: "mirror-delta", toId: "mirror-zeta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
      { id: "conn-alpha-zeta", fromId: "mirror-alpha", toId: "mirror-zeta", enabled: true, lineOfSight: true, relayActive: false, relayBonusAwarded: false, distance: 0 },
    ],
    collectors: [
      { id: "collector-west-rim", name: "West Rim Collector", pattern: "horizontal_glide", anchorX: 245, anchorY: 336, ampX: 68, ampY: 7, speed: 0.68, phase: 0.2, radius: 20, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-upper-east", name: "Upper East Collector", pattern: "orbit", anchorX: 1038, anchorY: 306, ampX: 54, ampY: 13, speed: 0.92, phase: 1.1, radius: 20, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-central-lagoon", name: "Central Lagoon Collector", pattern: "figure8", anchorX: 455, anchorY: 584, ampX: 94, ampY: 13, speed: 0.84, phase: 1.9, radius: 21, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-east-basin", name: "East Basin Collector", pattern: "horizontal_glide", anchorX: 904, anchorY: 582, ampX: 88, ampY: 10, speed: 1.04, phase: 2.8, radius: 21, activeThreshold: 0.7, requiredIllumination: 1 },
      { id: "collector-cove-crest", name: "Cove Crest Collector", pattern: "orbit", anchorX: 640, anchorY: 356, ampX: 78, ampY: 10, speed: 0.78, phase: 0.7, radius: 19, activeThreshold: 0.7, requiredIllumination: 1 },
    ],
    tideEddies: [
      { id: "eddy-west-causeway", routeName: "West Causeway", baseX: 435, baseY: 618, surgeX: 492, surgeY: 416, radius: 42, strength: 190, spinSpeed: -3.0, cycleDuration: 13, warningTime: 2.6, holdTime: 5.0, phase: 0.05 },
      { id: "eddy-east-approach", routeName: "East Terrace Route", baseX: 895, baseY: 618, surgeX: 786, surgeY: 438, radius: 42, strength: 190, spinSpeed: 3.1, cycleDuration: 13, warningTime: 2.6, holdTime: 5.0, phase: 0.38 },
      { id: "eddy-central-saddle", routeName: "Upper Arch Pass", baseX: 640, baseY: 604, surgeX: 640, surgeY: 374, radius: 38, strength: 185, spinSpeed: -2.8, cycleDuration: 14, warningTime: 2.8, holdTime: 4.8, phase: 0.68 },
      { id: "eddy-west-rim", routeName: "West Rim Ledge", baseX: 238, baseY: 409, surgeX: 332, surgeY: 392, radius: 34, strength: 175, spinSpeed: 2.6, cycleDuration: 14, warningTime: 2.8, holdTime: 4.6, phase: 0.22 },
      { id: "eddy-east-rim", routeName: "East Rim Shelf", baseX: 1038, baseY: 382, surgeX: 954, surgeY: 396, radius: 34, strength: 175, spinSpeed: -2.6, cycleDuration: 14, warningTime: 2.8, holdTime: 4.6, phase: 0.84 },
    ],
  }),
];

const SESSION_STORAGE_KEY = "halcyon_heliostat_session_v1";

const LevelManager = {
  getTotalLevels() {
    return LEVELS.length;
  },

  isLevelUnlocked(levelId) {
    return gameState.unlockedLevels.includes(levelId);
  },

  saveSessionProgress() {
    try {
      if (typeof window === "undefined" || !window.sessionStorage) return;
      const payload = {
        unlockedLevels: Array.from(new Set([1, ...gameState.unlockedLevels])).sort((a, b) => a - b),
        completedLevels: Array.from(new Set(gameState.completedLevels)).sort((a, b) => a - b),
        bestScore: Math.max(gameState.bestScore || 0, gameState.score || 0),
        lastLevelIndex: gameState.currentLevelIndex,
        soundEnabled: gameState.soundEnabled,
      };
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch (_err) {
      // Ignore storage quota / privacy mode restrictions cleanly
    }
  },

  loadSessionProgress() {
    try {
      if (typeof window === "undefined" || !window.sessionStorage) return 0;
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.unlockedLevels)) {
        const validIds = parsed.unlockedLevels.filter((id) => LEVELS.some((lvl) => lvl.id === id));
        gameState.unlockedLevels = Array.from(new Set([1, ...validIds])).sort((a, b) => a - b);
      }
      if (Array.isArray(parsed.completedLevels)) {
        gameState.completedLevels = Array.from(
          new Set(parsed.completedLevels.filter((id) => LEVELS.some((lvl) => lvl.id === id)))
        ).sort((a, b) => a - b);
      }
      if (typeof parsed.bestScore === "number") {
        gameState.bestScore = parsed.bestScore;
      }
      if (typeof parsed.soundEnabled === "boolean") {
        gameState.soundEnabled = parsed.soundEnabled;
      }
      const savedIdx = typeof parsed.lastLevelIndex === "number" ? parsed.lastLevelIndex : 0;
      const targetDef = LEVELS[savedIdx];
      return targetDef && this.isLevelUnlocked(targetDef.id) ? savedIdx : 0;
    } catch (_err) {
      return 0;
    }
  },

  unlockNextLevel(completedLevelId) {
    if (!gameState.completedLevels.includes(completedLevelId)) {
      gameState.completedLevels.push(completedLevelId);
    }
    const nextLevelNum = completedLevelId + 1;
    if (nextLevelNum <= LEVELS.length && !gameState.unlockedLevels.includes(nextLevelNum)) {
      gameState.unlockedLevels.push(nextLevelNum);
    }
    this.saveSessionProgress();
  },

  loadLevel(index) {
    const safeIndex = Math.max(0, Math.min(index, LEVELS.length - 1));
    const levelDef = LEVELS[safeIndex];

    if (!this.isLevelUnlocked(levelDef.id)) {
      setStatusBanner(`Complete Level ${levelDef.id - 1} to unlock ${levelDef.name}`, "warn", 2.4);
      return false;
    }

    gameState.currentLevelIndex = safeIndex;
    gameState.currentLevel = levelDef.id;
    gameState.currentLevelData = levelDef;
    gameState.levelSelectOpen = false;
    if (gameState.lives <= 0 || gameState.mode === "game_over") {
      gameState.lives = CONFIG.GAMEPLAY.INITIAL_LIVES;
    }

    gameState.dayProgress = levelDef.startDayProgress;
    gameState.dayDuration = levelDef.dayDuration;
    gameState.pressureEnabled = levelDef.pressureEnabled !== false;
    gameState.pressureGauge = 0;
    gameState.pressureLimit = levelDef.pressureLimit;
    gameState.pressureTelemetry = {
      zone: gameState.pressureEnabled ? "safe" : "calm",
      previousZone: gameState.pressureEnabled ? "safe" : "calm",
      netRate: 0,
      strainReasons: [],
      displayNeedle: 0,
      pulsePhase: 0,
      warningCooldown: 0,
    };
    gameState.illuminationLevel = 0;
    gameState.tutorialProgress = {
      active: Boolean(levelDef.isTutorial),
      hasSelectedMirror: false,
      hasRotatedMirror: false,
      hasIlluminatedCollector: false,
    };

    gameState.levelObjectives = {
      description: levelDef.objectives.description,
      collectorsRequired: levelDef.objectives.collectorsRequired,
      collectorsActivated: 0,
      minIllumination: levelDef.objectives.minIllumination,
      maintaining: false,
      sustainedTime: 0,
      trackedTime: 0,
      sustainedRatio: 1,
      completed: false,
    };

    gameState.environment = {
      sun: { ...levelDef.sun },
      clouds: levelDef.clouds.map((c) => ({ ...c })),
      platforms: levelDef.platforms.map((p) => ({
        ...p,
        points: p.points ? p.points.map((pt) => ({ ...pt })) : null,
      })),
      pools: levelDef.pools.map((pool) => ({ ...pool })),
      channels: levelDef.channels.map((ch) => ({
        ...ch,
        points: ch.points.map((pt) => ({ ...pt })),
      })),
      reflectiveSurfaces: levelDef.reflectiveSurfaces.map((surf) => ({ ...surf })),
      vegetation: levelDef.vegetation.map((veg) => ({ ...veg })),
      ambientMotes: levelDef.ambientMotes.map((mote) => ({ ...mote })),
    };

    gameState.mirrorNodes = levelDef.mirrorNodes.map((m) => ({
      ...m,
      displayAngle: m.angle,
      rotationFeedbackTimer: 0,
      pivotY: m.y - m.mountHeight,
      pedestalRadius: CONFIG.HELIOSTAT.PEDESTAL_RADIUS,
      interactRadius: CONFIG.HELIOSTAT.INTERACT_RADIUS,
      interactionZoneActive: false,
      normal: { x: Math.sin(m.angle), y: -Math.cos(m.angle) },
      receivingLight: false,
      receivingFromNodeId: null,
      reflectedRays: [],
      alignedBonusAwarded: false,
    }));
    gameState.nodeConnections = levelDef.nodeConnections.map((conn) => ({ ...conn }));
    gameState.selectedMirrorId = gameState.mirrorNodes[0]?.id || null;
    gameState.hoveredMirrorId = null;
    gameState.nearbyMirrorId = null;
    gameState.carryingMirrorId = null;
    gameState.dragMountState = {
      mirrorId: null,
      startX: 0,
      startY: 0,
      active: false,
      preview: null,
    };
    gameState.carryPreview = null;

    gameState.collectors = levelDef.collectors.map((c) => ({
      ...c,
      x: c.anchorX ?? c.x ?? 640,
      y: c.anchorY ?? c.y ?? 500,
      illumination: 0,
      charge: 0,
      isLit: false,
      wasLit: false,
      litByRelay: false,
      active: false,
      activated: false,
      activationBonusAwarded: false,
      hitBurstTimer: 0,
      spinAngle: 0,
      verifyingPaths: [],
      pulsePhase: Math.random() * Math.PI * 2,
    }));

    gameState.tideEddies = levelDef.tideEddies.map((eddy) => {
      const activeR = eddy.radius || 34;
      return {
        ...eddy,
        x: eddy.baseX,
        y: eddy.baseY,
        surgeX: eddy.surgeX ?? eddy.baseX,
        surgeY: eddy.surgeY ?? eddy.baseY,
        activeRadius: activeR * 0.55,
        angle: eddy.phase || 0,
        state: "ebbing", // "ebbing" | "warning" | "surging" | "blocking" | "receding"
        warningCountdown: 0,
        warnedThisCycle: false,
        turbulent: false,
        bounds: {
          x: eddy.baseX - activeR,
          y: eddy.baseY - activeR,
          width: activeR * 2,
          height: activeR * 2,
        },
      };
    });

    gameState.environmentalSprites = (levelDef.environmentalSprites || []).map((sprite) => ({
      ...sprite,
      bounds: {
        x: sprite.x - sprite.radius,
        y: sprite.y - sprite.radius,
        width: sprite.radius * 2,
        height: sprite.radius * 2,
      },
      sparkleTimer: 0,
    }));

    const spawn = levelDef.playerSpawn || { x: CONFIG.WIDTH / 2, y: CONFIG.HEIGHT / 2 };
    gameState.player = {
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      radius: CONFIG.PLAYER.RADIUS,
      facingAngle: 0,
      lastSafeX: spawn.x,
      lastSafeY: spawn.y,
      inWaterHazard: false,
      inTideEddy: false,
      hazardFlashTimer: 0,
      blockedFlashTimer: 0,
      bobPhase: 0,
    };
    gameState.playerPosition = { x: spawn.x, y: spawn.y };

    gameState.waterHazards = {
      pools: levelDef.pools.map((pool) => ({
        id: pool.id,
        name: pool.name,
        x: pool.x,
        y: pool.waterY,
        width: pool.width,
        height: pool.depth,
      })),
      channels: levelDef.channels.map((ch) => ({
        id: ch.id,
        width: ch.width,
        points: ch.points.map((pt) => ({ ...pt })),
      })),
    };

    gameState.effects = {
      splashes: [],
      pulses: [],
      particles: [],
    };
    gameState.statusBanner = { text: levelDef.name, timer: 2.2, tone: "info" };

    gameState.entities = levelDef.entities.map((entity) => ({ ...entity }));
    gameState.colliders = levelDef.platforms.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      points: p.points ? p.points.map((pt) => ({ ...pt })) : null,
    }));

    gameState.paused = false;
    gameState.tutorialModalOpen = false;
    gameState.failureReason = "";
    gameState.transitionAlpha = 0.85;
    gameState.mode = "playing";
    this.saveSessionProgress();
    updateSunFromDayProgress();
    return true;
  },

  resetLevel() {
    this.loadLevel(gameState.currentLevelIndex);
  },

  restartGame() {
    gameState.score = 0;
    gameState.scoreAccumulator = 0;
    gameState.lives = CONFIG.GAMEPLAY.INITIAL_LIVES;
    this.loadLevel(0);
  },

  nextLevel() {
    const nextIndex = gameState.currentLevelIndex + 1;
    if (nextIndex < LEVELS.length) {
      return this.loadLevel(nextIndex);
    }
    return false;
  },
};

/* ============================================================================
 * 5. UPDATE & SIMULATION
 * ========================================================================== */

function getHudControlButtons() {
  return [
    {
      id: "pause",
      label: gameState.paused ? "Resume [P]" : "Pause [P]",
      x: 882,
      y: 15,
      width: 90,
      height: 28,
      active: gameState.paused,
      tone: gameState.paused ? "accent" : "normal",
    },
    {
      id: "restart",
      label: "Restart [R]",
      x: 978,
      y: 15,
      width: 86,
      height: 28,
      active: false,
      tone: "normal",
    },
    {
      id: "sound",
      label: gameState.soundEnabled ? "Sound ON [N]" : "Muted [N]",
      x: 1070,
      y: 15,
      width: 102,
      height: 28,
      active: gameState.soundEnabled,
      tone: gameState.soundEnabled ? "good" : "muted",
    },
    {
      id: "levels",
      label: "Levels [M]",
      x: 1178,
      y: 15,
      width: 82,
      height: 28,
      active: gameState.levelSelectOpen,
      tone: gameState.levelSelectOpen ? "accent" : "normal",
    },
  ];
}

function getHudMirrorPillRects() {
  const startX = 82;
  const y = 84;
  const pillW = 54;
  const pillH = 20;
  const gap = 5;
  return gameState.mirrorNodes.map((m, i) => ({
    mirrorId: m.id,
    x: startX + i * (pillW + gap),
    y,
    width: pillW,
    height: pillH,
  }));
}

function getTitleScreenButtons() {
  const cx = CONFIG.WIDTH / 2;
  return [
    {
      id: "title_play",
      label: gameState.unlockedLevels.length > 1 || gameState.completedLevels.length > 0 ? "Play / Continue [Enter]" : "Play Game [Enter]",
      x: cx - 140,
      y: 356,
      width: 280,
      height: 44,
      primary: true,
    },
    { id: "levels", label: "Level Select [M]", x: cx - 140, y: 412, width: 134, height: 36 },
    { id: "tutorial", label: "How to Play [H]", x: cx + 6, y: 412, width: 134, height: 36 },
    {
      id: "sound",
      label: gameState.soundEnabled ? "Sound: ON [N]" : "Sound: OFF [N]",
      x: cx - 140,
      y: 458,
      width: 280,
      height: 34,
      tone: gameState.soundEnabled ? "good" : "muted",
    },
  ];
}

function getPauseOverlayButtons() {
  const w = 236;
  const h = 34;
  const x = CONFIG.WIDTH / 2 - w / 2;
  const startY = CONFIG.HEIGHT / 2 - 44;
  const gap = 8;
  return [
    { id: "resume", label: "Resume Game [P]", x, y: startY, width: w, height: h, primary: true },
    { id: "restart", label: "Restart Level [R]", x, y: startY + (h + gap), width: w, height: h },
    { id: "levels", label: "Level Select [M]", x, y: startY + 2 * (h + gap), width: w, height: h },
    { id: "tutorial", label: "Tutorial & Controls [H]", x, y: startY + 3 * (h + gap), width: w, height: h },
    {
      id: "sound",
      label: gameState.soundEnabled ? "Sound: ON [N]" : "Sound: OFF [N]",
      x,
      y: startY + 4 * (h + gap),
      width: w,
      height: h,
    },
    { id: "title", label: "Title Screen", x, y: startY + 5 * (h + gap), width: w, height: h },
  ];
}

function getEndOverlayButtons() {
  const hasNext = gameState.mode === "level_complete" && gameState.currentLevelIndex + 1 < LEVELS.length;
  if (gameState.mode === "level_complete") {
    const y = hasNext ? CONFIG.HEIGHT / 2 + 86 : CONFIG.HEIGHT / 2 + 124;
    const h = 34;
    if (hasNext) {
      return [
        { id: "next", label: "Next Level [Enter]", x: CONFIG.WIDTH / 2 - 228, y, width: 164, height: h, primary: true },
        { id: "replay", label: "Replay [R]", x: CONFIG.WIDTH / 2 - 54, y, width: 112, height: h },
        { id: "levels", label: "Levels [M]", x: CONFIG.WIDTH / 2 + 68, y, width: 118, height: h },
      ];
    }
    return [
      { id: "restart_game", label: "Play Again [Enter]", x: CONFIG.WIDTH / 2 - 246, y, width: 152, height: h, primary: true },
      { id: "replay", label: "Replay Finale [R]", x: CONFIG.WIDTH / 2 - 84, y, width: 132, height: h },
      { id: "levels", label: "Levels [M]", x: CONFIG.WIDTH / 2 + 58, y, width: 92, height: h },
      { id: "title", label: "Title", x: CONFIG.WIDTH / 2 + 160, y, width: 86, height: h },
    ];
  }
  const y = CONFIG.HEIGHT / 2 + 86;
  const h = 34;
  return [
    { id: "restart", label: "Retry Level [R]", x: CONFIG.WIDTH / 2 - 226, y, width: 146, height: h, primary: true },
    { id: "restart_game", label: "New Run", x: CONFIG.WIDTH / 2 - 70, y, width: 100, height: h },
    { id: "levels", label: "Levels [M]", x: CONFIG.WIDTH / 2 + 40, y, width: 96, height: h },
    { id: "title", label: "Title", x: CONFIG.WIDTH / 2 + 146, y, width: 80, height: h },
  ];
}

function triggerHudAction(actionId) {
  if (actionId === "title_play") {
    gameState.tutorialModalOpen = false;
    gameState.levelSelectOpen = false;
    const savedIdx = LevelManager.loadSessionProgress();
    LevelManager.loadLevel(savedIdx);
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "tutorial") {
    gameState.tutorialModalOpen = !gameState.tutorialModalOpen;
    if (gameState.tutorialModalOpen) gameState.levelSelectOpen = false;
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "title") {
    gameState.paused = false;
    gameState.levelSelectOpen = false;
    gameState.tutorialModalOpen = false;
    gameState.mode = "title";
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "pause" || actionId === "resume") {
    if (gameState.mode === "playing" || gameState.mode === "paused") {
      gameState.levelSelectOpen = false;
      gameState.tutorialModalOpen = false;
      gameState.paused = !gameState.paused;
      gameState.mode = gameState.paused ? "paused" : "playing";
      SoundEngine.playClick();
    }
    return true;
  }
  if (actionId === "restart" || actionId === "replay") {
    gameState.levelSelectOpen = false;
    gameState.tutorialModalOpen = false;
    LevelManager.resetLevel();
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "restart_game") {
    gameState.levelSelectOpen = false;
    gameState.tutorialModalOpen = false;
    LevelManager.restartGame();
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "next") {
    if (!LevelManager.nextLevel()) {
      LevelManager.restartGame();
    }
    SoundEngine.playClick();
    return true;
  }
  if (actionId === "sound") {
    SoundEngine.toggle();
    return true;
  }
  if (actionId === "levels") {
    gameState.tutorialModalOpen = false;
    gameState.levelSelectOpen = !gameState.levelSelectOpen;
    SoundEngine.playClick();
    return true;
  }
  return false;
}

function handleHudPointerInput() {
  if (!Input.pointer.justPressed) return false;
  const px = Input.pointer.x;
  const py = Input.pointer.y;

  if (gameState.tutorialModalOpen) {
    const closeBtn = { x: CONFIG.WIDTH / 2 - 90, y: 556, width: 180, height: 34 };
    const cardRect = { x: CONFIG.WIDTH / 2 - 360, y: 112, width: 720, height: 496 };
    if (Collision.pointInRect(px, py, closeBtn) || !Collision.pointInRect(px, py, cardRect)) {
      gameState.tutorialModalOpen = false;
      SoundEngine.playClick();
    }
    Input.pointer.justPressed = false;
    Input.pointer.isDown = false;
    return true;
  }

  if (gameState.mode === "title" && !gameState.levelSelectOpen) {
    for (const btn of getTitleScreenButtons()) {
      if (Collision.pointInRect(px, py, btn)) {
        triggerHudAction(btn.id);
        Input.pointer.justPressed = false;
        Input.pointer.isDown = false;
        return true;
      }
    }
    return false;
  }

  // Always check top-right HUD control bar during active/paused/end screens
  if (gameState.mode !== "title") {
    const topButtons = getHudControlButtons();
    for (const btn of topButtons) {
      if (Collision.pointInRect(px, py, btn)) {
        triggerHudAction(btn.id);
        Input.pointer.justPressed = false;
        Input.pointer.isDown = false;
        return true;
      }
    }
  }

  if (gameState.levelSelectOpen) {
    return false;
  }

  if (gameState.paused && gameState.mode === "paused") {
    for (const btn of getPauseOverlayButtons()) {
      if (Collision.pointInRect(px, py, btn)) {
        triggerHudAction(btn.id);
        Input.pointer.justPressed = false;
        Input.pointer.isDown = false;
        return true;
      }
    }
  }

  if (gameState.mode === "level_complete" || gameState.mode === "game_over") {
    for (const btn of getEndOverlayButtons()) {
      if (Collision.pointInRect(px, py, btn)) {
        triggerHudAction(btn.id);
        Input.pointer.justPressed = false;
        Input.pointer.isDown = false;
        return true;
      }
    }
  }

  if (gameState.mode === "playing" && !gameState.paused) {
    for (const pill of getHudMirrorPillRects()) {
      if (Collision.pointInRect(px, py, pill)) {
        gameState.selectedMirrorId = pill.mirrorId;
        gameState.tutorialProgress.hasSelectedMirror = true;
        const m = findMirrorById(pill.mirrorId);
        if (m) {
          spawnPulseEffect(m.x, m.pivotY, CONFIG.COLORS.accent);
          setStatusBanner(`Selected ${m.name}`, "info", 1.4);
        }
        SoundEngine.playSelect();
        Input.pointer.justPressed = false;
        Input.pointer.isDown = false;
        return true;
      }
    }
  }

  return false;
}

function update(dt) {
  if (gameState.transitionAlpha > 0) {
    gameState.transitionAlpha = Math.max(0, gameState.transitionAlpha - dt * 2.6);
  }

  if (wasKeyPressed("KeyN")) {
    SoundEngine.toggle();
  }

  if (wasKeyPressed("KeyH")) {
    triggerHudAction("tutorial");
    return;
  }

  if (handleHudPointerInput()) {
    updateEffects(dt);
    return;
  }

  if (gameState.tutorialModalOpen) {
    if (wasKeyPressed("Escape") || wasKeyPressed("Enter") || wasKeyPressed("Space")) {
      gameState.tutorialModalOpen = false;
      SoundEngine.playClick();
    }
    updateEffects(dt);
    return;
  }

  if (wasKeyPressed("KeyM")) {
    gameState.levelSelectOpen = !gameState.levelSelectOpen;
    SoundEngine.playClick();
    return;
  }

  if (gameState.levelSelectOpen) {
    handleLevelSelectInput();
    updateEffects(dt);
    return;
  }

  if (gameState.mode === "title") {
    gameState.elapsedTime += dt;
    for (const cloud of gameState.environment.clouds) {
      cloud.x += cloud.speed * dt;
      if (cloud.x > CONFIG.WIDTH + 140) cloud.x = -140;
    }
    for (const mote of gameState.environment.ambientMotes) {
      mote.x += mote.speedX * dt;
      if (mote.x > CONFIG.WIDTH + 20) mote.x = -20;
    }
    if (wasKeyPressed("Enter") || wasKeyPressed("Space")) {
      triggerHudAction("title_play");
    }
    return;
  }

  if (gameState.mode === "level_complete") {
    if (wasKeyPressed("Enter") || wasKeyPressed("Space")) {
      if (!LevelManager.nextLevel()) {
        LevelManager.restartGame();
      }
      SoundEngine.playClick();
      return;
    }
    if (wasKeyPressed("KeyR")) {
      LevelManager.resetLevel();
      SoundEngine.playClick();
      return;
    }
    updateEffects(dt);
    return;
  }

  if (gameState.mode === "game_over") {
    if (wasKeyPressed("KeyR")) {
      LevelManager.resetLevel();
      SoundEngine.playClick();
      return;
    }
    if (wasKeyPressed("Enter") || wasKeyPressed("Space")) {
      LevelManager.restartGame();
      SoundEngine.playClick();
      return;
    }
    updateEffects(dt);
    return;
  }

  if (wasKeyPressed("BracketLeft")) {
    if (gameState.currentLevelIndex > 0) {
      LevelManager.loadLevel(gameState.currentLevelIndex - 1);
    }
    return;
  }
  if (wasKeyPressed("BracketRight")) {
    if (gameState.currentLevelIndex + 1 < LEVELS.length) {
      LevelManager.loadLevel(gameState.currentLevelIndex + 1);
    }
    return;
  }

  if (wasKeyPressed("KeyP") || wasKeyPressed("Escape")) {
    gameState.paused = !gameState.paused;
    gameState.mode = gameState.paused ? "paused" : "playing";
  }

  if (wasKeyPressed("KeyR")) {
    LevelManager.resetLevel();
    return;
  }

  if (gameState.paused) {
    return;
  }

  gameState.elapsedTime += dt;

  // Drift sky clouds gently across the sheltered cove horizon
  for (const cloud of gameState.environment.clouds) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > CONFIG.WIDTH + 140) {
      cloud.x = -140;
    }
  }

  // Drift sunlit coastal sea-mist motes
  for (const mote of gameState.environment.ambientMotes) {
    mote.x += mote.speedX * dt;
    if (mote.x > CONFIG.WIDTH + 20) {
      mote.x = -20;
    }
  }

  for (const entity of gameState.entities) {
    if (typeof entity.update === "function") {
      entity.update(dt, gameState, Input);
    }
  }

  updatePlayerMovement(dt);
  updateHeliostatControls(dt);
  updateMovingCollectors(dt);
  updateEnvironmentalSprites(dt);
  updateSolarSystem(dt);
  updateTideEddies(dt);
  updateCollectorsAndObjectives(dt);
  updatePressureSystem(dt);
  updateEffects(dt);
}

function updateEnvironmentalSprites(dt) {
  const t = gameState.elapsedTime;

  for (const s of gameState.environmentalSprites) {
    s.sparkleTimer = Math.max(0, (s.sparkleTimer || 0) - dt);

    if (s.kind === "crab") {
      s.x += s.vx * dt;
      if (s.x < s.minX) {
        s.x = s.minX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > s.maxX) {
        s.x = s.maxX;
        s.vx = -Math.abs(s.vx);
      }
      s.y = Math.max(s.minY, Math.min(s.maxY, s.y + Math.sin(t * 5 + s.phase) * 14 * dt));
    } else if (s.kind === "fish") {
      s.x += s.vx * dt;
      s.y += (s.vy + Math.sin(t * 2.8 + s.phase) * 16) * dt;
      if (s.x < s.minX) {
        s.x = s.minX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > s.maxX) {
        s.x = s.maxX;
        s.vx = -Math.abs(s.vx);
      }
      if (s.y < s.minY) {
        s.y = s.minY;
        s.vy = Math.abs(s.vy);
      } else if (s.y > s.maxY) {
        s.y = s.maxY;
        s.vy = -Math.abs(s.vy);
      }
    } else if (s.kind === "gull") {
      s.x += s.vx * dt;
      s.y += (s.vy + Math.cos(t * 1.9 + s.phase) * 18) * dt;
      if (s.x < s.minX) {
        s.x = s.minX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > s.maxX) {
        s.x = s.maxX;
        s.vx = -Math.abs(s.vx);
      }
      if (s.y < s.minY) {
        s.y = s.minY;
        s.vy = Math.abs(s.vy);
      } else if (s.y > s.maxY) {
        s.y = s.maxY;
        s.vy = -Math.abs(s.vy);
      }
    }

    s.bounds.x = s.x - s.radius;
    s.bounds.y = s.y - s.radius;
    s.bounds.width = s.radius * 2;
    s.bounds.height = s.radius * 2;
  }
}

function updateMovingCollectors(dt) {
  const t = gameState.elapsedTime;

  for (const c of gameState.collectors) {
    const theta = t * (c.speed || 0.5) + (c.phase || 0);
    const ax = c.anchorX ?? c.x;
    const ay = c.anchorY ?? c.y;
    const ampX = c.ampX ?? 0;
    const ampY = c.ampY ?? 0;

    if (c.pattern === "horizontal_glide") {
      c.x = ax + Math.sin(theta) * ampX;
      c.y = ay + Math.cos(theta * 2) * ampY;
    } else if (c.pattern === "figure8") {
      c.x = ax + Math.sin(theta) * ampX;
      c.y = ay + Math.sin(theta * 2) * ampY;
    } else if (c.pattern === "orbit") {
      c.x = ax + Math.cos(theta) * ampX;
      c.y = ay + Math.sin(theta) * ampY;
    } else {
      c.x = ax;
      c.y = ay + Math.sin(theta) * ampY;
    }

    c.hitBurstTimer = Math.max(0, (c.hitBurstTimer || 0) - dt);
    const tBob = Math.sin(t * 2.6 + (c.pulsePhase || 0)) * 2.2;
    c.y += tBob;

    // Subtle luminous wake particle behind fast-gliding active/lit collectors
    if ((c.isLit || c.active) && Math.random() < dt * 7) {
      spawnEffectParticle(
        c.x + (Math.random() - 0.5) * 10,
        c.y + (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 14,
        -12 - Math.random() * 14,
        c.active ? "rgba(114, 245, 212, 0.78)" : "rgba(255, 232, 156, 0.72)",
        1.6 + Math.random() * 1.4,
        0.55
      );
    }

    const spinRate = c.isLit ? 3.2 : c.active ? 1.8 : 0.45;
    c.spinAngle = (c.spinAngle || 0) + spinRate * dt;
  }
}

function updateSunFromDayProgress() {
  const dp = Math.max(0, Math.min(1, gameState.dayProgress));

  // Sun moves gradually across the sky arc from east (right) to west (left)
  const sunX = 1120 - dp * 960;
  const sunY = 186 - Math.sin(dp * Math.PI) * 108;
  gameState.environment.sun.x = sunX;
  gameState.environment.sun.y = sunY;
  gameState.environment.sun.intensity = 0.62 + 0.38 * Math.sin(dp * Math.PI);

  // Optional atmospheric solar refraction sway for expert daylight levels
  const swayAmp = gameState.currentLevelData?.sunRefractionAmp ?? 0;
  const swayFreq = gameState.currentLevelData?.sunRefractionFreq ?? 1.0;
  const refractionOffset = swayAmp > 0 ? Math.sin(dp * Math.PI * 2 * swayFreq) * swayAmp : 0;

  // Incoming light direction points from the sun into the sheltered cove
  gameState.sunAngle = Math.atan2(460 - sunY, 640 - sunX) + refractionOffset;
  gameState.sunDirection = {
    x: Math.cos(gameState.sunAngle),
    y: Math.sin(gameState.sunAngle),
  };
}

function handleLevelSelectInput() {
  if (wasKeyPressed("Escape")) {
    gameState.levelSelectOpen = false;
    return;
  }

  for (let i = 0; i < LEVELS.length; i++) {
    if (wasKeyPressed(`Digit${i + 1}`)) {
      LevelManager.loadLevel(i);
      return;
    }
  }

  if (Input.pointer.justPressed) {
    const closeBtn = { x: CONFIG.WIDTH / 2 - 90, y: 598, width: 180, height: 32 };
    if (Collision.pointInRect(Input.pointer.x, Input.pointer.y, closeBtn)) {
      gameState.levelSelectOpen = false;
      SoundEngine.playClick();
      return;
    }
    const cards = getLevelSelectCardRects();
    for (let i = 0; i < cards.length; i++) {
      if (Collision.pointInRect(Input.pointer.x, Input.pointer.y, cards[i])) {
        if (LevelManager.loadLevel(i)) {
          SoundEngine.playClick();
        } else {
          SoundEngine.playWarning();
        }
        return;
      }
    }
    gameState.levelSelectOpen = false;
    SoundEngine.playClick();
  }
}

function getLevelSelectCardRects() {
  const cardW = 520;
  const cardH = 66;
  const startX = CONFIG.WIDTH / 2 - cardW / 2;
  const startY = 176;
  const gap = 12;
  return LEVELS.map((_, i) => ({
    x: startX,
    y: startY + i * (cardH + gap),
    width: cardW,
    height: cardH,
  }));
}

function updatePlayerMovement(dt) {
  const player = gameState.player;
  if (!player) return;

  player.bobPhase += dt * 3.2;
  player.hazardFlashTimer = Math.max(0, player.hazardFlashTimer - dt);
  player.blockedFlashTimer = Math.max(0, player.blockedFlashTimer - dt);

  let moveX = 0;
  let moveY = 0;

  if (isKeyDown("KeyA") || isKeyDown("ArrowLeft")) moveX -= 1;
  if (isKeyDown("KeyD") || isKeyDown("ArrowRight")) moveX += 1;
  if (isKeyDown("KeyW") || isKeyDown("ArrowUp")) moveY -= 1;
  if (isKeyDown("KeyS") || isKeyDown("ArrowDown")) moveY += 1;

  if (moveX !== 0 || moveY !== 0) {
    const len = Math.hypot(moveX, moveY);
    moveX /= len;
    moveY /= len;

    player.vx += moveX * CONFIG.PLAYER.ACCEL * dt;
    player.vy += moveY * CONFIG.PLAYER.ACCEL * dt;
    player.facingAngle = Math.atan2(moveY, moveX);
  } else {
    const damping = Math.exp(-CONFIG.PLAYER.FRICTION * dt);
    player.vx *= damping;
    player.vy *= damping;

    if (Math.abs(player.vx) < 2) player.vx = 0;
    if (Math.abs(player.vy) < 2) player.vy = 0;
  }

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > CONFIG.PLAYER.MAX_SPEED) {
    const scale = CONFIG.PLAYER.MAX_SPEED / speed;
    player.vx *= scale;
    player.vy *= scale;
  }

  player.x += player.vx * dt;
  player.y += player.vy * dt;

  gameState.playerPosition.x = player.x;
  gameState.playerPosition.y = player.y;
}

function findMirrorById(id) {
  if (!id) return null;
  return gameState.mirrorNodes.find((m) => m.id === id) || null;
}

function findValidMountPlacement(targetX, targetY, ignoreMirrorId, maxSnapDist = 115) {
  let best = null;
  let bestDist = maxSnapDist;

  for (const platform of gameState.environment.platforms) {
    if (platform.kind !== "platform" && platform.kind !== "cliff") continue;
    if (!platform.points || platform.points.length < 3) continue;

    for (let i = 0; i < platform.points.length; i++) {
      const a = platform.points[i];
      const b = platform.points[(i + 1) % platform.points.length];

      // Identify upper walkable rock ledges
      if (Math.abs(b.x - a.x) < 28) continue;
      if (a.y > platform.topY + 26 || b.y > platform.topY + 26) continue;

      const leftX = Math.min(a.x, b.x) + 18;
      const rightX = Math.max(a.x, b.x) - 18;
      if (rightX <= leftX) continue;

      const snapX = Math.max(leftX, Math.min(rightX, targetX));
      const t = (snapX - a.x) / (b.x - a.x);
      const snapY = a.y + (b.y - a.y) * t;

      const dist = Math.hypot(targetX - snapX, targetY - snapY);
      if (dist < bestDist) {
        bestDist = dist;
        best = {
          x: snapX,
          y: snapY,
          platformId: platform.id,
          valid: true,
          reason: "",
        };
      }
    }
  }

  if (!best) {
    return {
      x: targetX,
      y: targetY,
      platformId: null,
      valid: false,
      reason: "Move over a dry rocky platform",
    };
  }

  // Ensure placement stays clear of tidepool basins and cascading water channels (AABB + segment)
  const mountBounds = Collision.circleBounds({ x: best.x, y: best.y, radius: 14 });
  for (const pool of gameState.waterHazards.pools) {
    const paddedPool = {
      x: pool.x - 6,
      y: pool.y - 12,
      width: pool.width + 12,
      height: pool.height + 20,
    };
    if (Collision.rectsOverlap(mountBounds, paddedPool)) {
      return { ...best, valid: false, reason: "Blocked by tidepool water" };
    }
  }

  for (const channel of gameState.waterHazards.channels) {
    const pts = channel.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const pt = Collision.closestPointOnSegment(
        best.x,
        best.y,
        pts[i].x,
        pts[i].y,
        pts[i + 1].x,
        pts[i + 1].y
      );
      if (Math.hypot(best.x - pt.x, best.y - pt.y) < channel.width + 12) {
        return { ...best, valid: false, reason: "Blocked by water spillway" };
      }
    }
  }

  // Ensure circular clearance from other mirror nodes, collectors, and player
  const nodeCircle = { x: best.x, y: best.y, radius: CONFIG.HELIOSTAT.MIN_NODE_SPACING * 0.5 };
  for (const m of gameState.mirrorNodes) {
    if (m.id === ignoreMirrorId) continue;
    if (
      Collision.circlesOverlap(nodeCircle, {
        x: m.x,
        y: m.y,
        radius: CONFIG.HELIOSTAT.MIN_NODE_SPACING * 0.5,
      })
    ) {
      return { ...best, valid: false, reason: "Too close to other heliostat node" };
    }
  }

  for (const c of gameState.collectors) {
    if (Collision.circlesOverlap({ x: best.x, y: best.y, radius: 24 }, c)) {
      return { ...best, valid: false, reason: "Too close to solar collector" };
    }
  }

  if (
    gameState.player &&
    Collision.circlesOverlap(
      { x: best.x, y: best.y - 8, radius: CONFIG.HELIOSTAT.PEDESTAL_RADIUS },
      gameState.player
    )
  ) {
    return { ...best, valid: false, reason: "Clear player before placing mount" };
  }

  for (const eddy of gameState.tideEddies) {
    const surgeZone = { x: eddy.surgeX, y: eddy.surgeY, radius: eddy.radius + 10 };
    const currentZone = { x: eddy.x, y: eddy.y, radius: eddy.activeRadius + 10 };
    if (
      (eddy.state !== "ebbing" && Collision.circlesOverlap({ x: best.x, y: best.y, radius: 14 }, surgeZone)) ||
      Collision.circlesOverlap({ x: best.x, y: best.y, radius: 14 }, currentZone)
    ) {
      return { ...best, valid: false, reason: "Moon-tide eddy blocks this ledge" };
    }
  }

  return best;
}

function repositionMirrorMount(mirror, x, y, platformId) {
  mirror.x = x;
  mirror.y = y;
  mirror.platformId = platformId;
  mirror.pivotY = mirror.y - mirror.mountHeight;
}

function updateHeliostatControls(dt) {
  const player = gameState.player;
  const ptr = Input.pointer;

  // 1. Mouse-based hover, selection, and drag-repositioning (circular hit-zone check)
  let hovered = null;
  let bestHoverDist = Infinity;
  for (const m of gameState.mirrorNodes) {
    if (!isMirrorAnchored(m) && gameState.carryingMirrorId === m.id) continue;
    const hitCircle = { x: m.x, y: m.pivotY, radius: CONFIG.HELIOSTAT.HIT_RADIUS };
    if (Collision.pointInCircle(ptr.x, ptr.y, hitCircle)) {
      const d = Math.hypot(ptr.x - m.x, ptr.y - m.pivotY);
      if (d < bestHoverDist) {
        bestHoverDist = d;
        hovered = m;
      }
    }
  }
  gameState.hoveredMirrorId = hovered ? hovered.id : null;

  if (ptr.justPressed) {
    if (hovered) {
      gameState.selectedMirrorId = hovered.id;
      gameState.tutorialProgress.hasSelectedMirror = true;
      gameState.dragMountState = {
        mirrorId: hovered.id,
        startX: ptr.x,
        startY: ptr.y,
        active: false,
        preview: null,
      };
    } else if (!gameState.carryingMirrorId) {
      gameState.selectedMirrorId = null;
    }
  }

  if (ptr.isDown && gameState.dragMountState.mirrorId) {
    const dragDist = Math.hypot(ptr.x - gameState.dragMountState.startX, ptr.y - gameState.dragMountState.startY);
    if (dragDist >= CONFIG.HELIOSTAT.DRAG_THRESHOLD) {
      gameState.dragMountState.active = true;
      gameState.dragMountState.preview = findValidMountPlacement(
        ptr.x,
        ptr.y,
        gameState.dragMountState.mirrorId,
        140
      );
    }
  }

  if (ptr.justReleased && gameState.dragMountState.mirrorId) {
    const draggedMirror = findMirrorById(gameState.dragMountState.mirrorId);
    if (gameState.dragMountState.active && draggedMirror) {
      const preview = gameState.dragMountState.preview;
      if (preview && preview.valid) {
        repositionMirrorMount(draggedMirror, preview.x, preview.y, preview.platformId);
        spawnPulseEffect(draggedMirror.x, draggedMirror.pivotY, "#72f5d4");
        SoundEngine.playReposition();
        setStatusBanner(`Repositioned ${draggedMirror.name}`, "success", 1.8);
      } else {
        setStatusBanner(preview?.reason || "Place mirror mount on a dry rock ledge", "warn", 2.0);
      }
    } else if (draggedMirror) {
      spawnPulseEffect(draggedMirror.x, draggedMirror.pivotY, CONFIG.COLORS.accent);
      setStatusBanner(`Selected ${draggedMirror.name}`, "info", 1.6);
    }

    gameState.dragMountState = {
      mirrorId: null,
      startX: 0,
      startY: 0,
      active: false,
      preview: null,
    };
  }

  // Quick keyboard node selection (1 / 2 / 3 / 4 / 5 / Tab)
  if (wasKeyPressed("Digit1") && gameState.mirrorNodes[0]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[0].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[0].x, gameState.mirrorNodes[0].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Digit2") && gameState.mirrorNodes[1]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[1].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[1].x, gameState.mirrorNodes[1].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Digit3") && gameState.mirrorNodes[2]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[2].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[2].x, gameState.mirrorNodes[2].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Digit4") && gameState.mirrorNodes[3]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[3].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[3].x, gameState.mirrorNodes[3].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Digit5") && gameState.mirrorNodes[4]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[4].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[4].x, gameState.mirrorNodes[4].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Digit6") && gameState.mirrorNodes[5]) {
    gameState.selectedMirrorId = gameState.mirrorNodes[5].id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(gameState.mirrorNodes[5].x, gameState.mirrorNodes[5].pivotY, CONFIG.COLORS.accent);
  } else if (wasKeyPressed("Tab") && gameState.mirrorNodes.length > 1) {
    const idx = gameState.mirrorNodes.findIndex((m) => m.id === gameState.selectedMirrorId);
    const next = gameState.mirrorNodes[(idx + 1) % gameState.mirrorNodes.length];
    gameState.selectedMirrorId = next.id;
    gameState.tutorialProgress.hasSelectedMirror = true;
    spawnPulseEffect(next.x, next.pivotY, CONFIG.COLORS.accent);
  }

  // 2. Mirror interaction zone collision check (player vs circular station zones)
  const nearby = updateMirrorInteractionZones();

  // Determine active target mirror: selected via mouse, or nearby station
  const activeMirror = findMirrorById(gameState.selectedMirrorId) || nearby;

  // 3. Keyboard-based rotation (Q / E or J / L) & mount height adjustment (Z / X)
  let rotateDir = 0;
  if (isKeyDown("KeyQ") || isKeyDown("KeyJ")) rotateDir -= 1;
  if (isKeyDown("KeyE") || isKeyDown("KeyL")) rotateDir += 1;

  if (rotateDir !== 0 && activeMirror && !gameState.carryingMirrorId) {
    gameState.tutorialProgress.hasRotatedMirror = true;
    const fine = isKeyDown("ShiftLeft") || isKeyDown("ShiftRight");
    const rate = fine ? CONFIG.HELIOSTAT.FINE_ROTATE_SPEED : CONFIG.HELIOSTAT.ROTATE_SPEED;
    const nextAngle = activeMirror.angle + rotateDir * rate * dt;
    activeMirror.angle = Math.max(activeMirror.minAngle, Math.min(activeMirror.maxAngle, nextAngle));
    activeMirror.normal.x = Math.sin(activeMirror.angle);
    activeMirror.normal.y = -Math.cos(activeMirror.angle);
    activeMirror.rotationFeedbackTimer = 0.22;
    if (activeMirror.receivingLight && Math.random() < dt * 14) {
      spawnEffectParticle(
        activeMirror.x + (Math.random() - 0.5) * 18,
        activeMirror.pivotY - 4 + (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 28,
        -18 - Math.random() * 20,
        "#fff2b8",
        1.8,
        0.38
      );
    }
    SoundEngine.playRotate();
  }

  // Smooth visual mirror angle interpolation & calibration decay
  for (const m of gameState.mirrorNodes) {
    if (typeof m.displayAngle !== "number") m.displayAngle = m.angle;
    m.displayAngle += (m.angle - m.displayAngle) * Math.min(1, dt * 18);
    m.rotationFeedbackTimer = Math.max(0, (m.rotationFeedbackTimer || 0) - dt);
  }

  let heightDir = 0;
  if (isKeyDown("KeyZ")) heightDir -= 1;
  if (isKeyDown("KeyX")) heightDir += 1;
  if (heightDir !== 0 && activeMirror && !gameState.carryingMirrorId) {
    activeMirror.mountHeight = Math.max(
      CONFIG.HELIOSTAT.MIN_MOUNT_HEIGHT,
      Math.min(CONFIG.HELIOSTAT.MAX_MOUNT_HEIGHT, activeMirror.mountHeight + heightDir * 24 * dt)
    );
    activeMirror.pivotY = activeMirror.y - activeMirror.mountHeight;
  }

  // 4. Keyboard-based carry & reposition (G key)
  if (gameState.carryingMirrorId && player) {
    const carried = findMirrorById(gameState.carryingMirrorId);
    if (carried) {
      carried.x = player.x;
      carried.y = player.y + 18;
      carried.pivotY = carried.y - carried.mountHeight;
      gameState.carryPreview = findValidMountPlacement(player.x, player.y + 24, carried.id, 90);
    }
  } else {
    gameState.carryPreview = null;
  }

  if (wasKeyPressed("KeyG")) {
    if (gameState.carryingMirrorId) {
      const carried = findMirrorById(gameState.carryingMirrorId);
      const preview = gameState.carryPreview;
      if (carried && preview && preview.valid) {
        repositionMirrorMount(carried, preview.x, preview.y, preview.platformId);
        gameState.carryingMirrorId = null;
        gameState.carryPreview = null;
        gameState.selectedMirrorId = carried.id;
        spawnPulseEffect(carried.x, carried.pivotY, "#72f5d4");
        SoundEngine.playReposition();
        setStatusBanner(`Mounted ${carried.name} on rock ledge`, "success", 2.0);
      } else {
        setStatusBanner(gameState.carryPreview?.reason || "Move over dry rock to place mount", "warn", 2.0);
      }
    } else if (nearby) {
      gameState.carryingMirrorId = nearby.id;
      gameState.selectedMirrorId = nearby.id;
      SoundEngine.playSelect();
      setStatusBanner(`Carrying ${nearby.name} — Press G over dry rock to place`, "info", 2.4);
    } else {
      setStatusBanner("Move near a mirror node or drag with mouse to reposition", "info", 2.0);
    }
  }

  // 5. Toggle node optical connections (C key) & manual pressure vent (V key)
  if (wasKeyPressed("KeyC") && gameState.nodeConnections.length > 0) {
    const allEnabled = gameState.nodeConnections.every((conn) => conn.enabled);
    const nextState = !allEnabled;
    for (const conn of gameState.nodeConnections) {
      conn.enabled = nextState;
    }
    setStatusBanner(
      nextState ? "Heliostat Network Links Enabled" : "Heliostat Network Links Unlinked",
      nextState ? "success" : "info",
      1.8
    );
  }

  if (wasKeyPressed("KeyV") && gameState.pressureEnabled && player) {
    if (!player.inWaterHazard && !player.inTideEddy && gameState.pressureGauge > 0) {
      gameState.pressureGauge = Math.max(0, gameState.pressureGauge - 18);
      spawnPulseEffect(player.x, player.y, "#72f5d4");
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI + Math.random() * Math.PI;
        spawnEffectParticle(
          CONFIG.WIDTH / 2 + (Math.random() - 0.5) * 44,
          104,
          Math.cos(ang) * (35 + Math.random() * 45),
          Math.sin(ang) * (28 + Math.random() * 35),
          "#9cf7e6",
          2.2 + Math.random() * 1.6,
          0.55
        );
      }
      SoundEngine.playVent();
      setStatusBanner("Pressure Vented (-18)", "success", 1.4);
    } else if (player.inWaterHazard || player.inTideEddy) {
      setStatusBanner("Move onto dry rock to vent pressure!", "warn", 1.6);
    }
  }

  // 6. Keyboard-based interaction control (Space / F), strictly gated by interaction zone
  if (wasKeyPressed("Space") || wasKeyPressed("KeyF")) {
    if (gameState.carryingMirrorId) {
      setStatusBanner("Mount the carried heliostat first ([G]) before toggling", "warn", 2.0);
      return;
    }

    const interactTarget = nearby || findMirrorById(gameState.selectedMirrorId);
    if (!interactTarget) {
      setStatusBanner("Move into a heliostat interaction zone first", "info", 2.0);
    } else if (interactTarget.interactionZoneActive && nearby && interactTarget.id === nearby.id) {
      gameState.selectedMirrorId = interactTarget.id;
      interactTarget.engaged = !interactTarget.engaged;
      SoundEngine.playToggleMirror(interactTarget.engaged);
      spawnPulseEffect(
        interactTarget.x,
        interactTarget.pivotY,
        interactTarget.engaged ? "#72f5d4" : CONFIG.COLORS.accent
      );
      setStatusBanner(
        `${interactTarget.name} ${interactTarget.engaged ? "Engaged" : "Standby"}`,
        interactTarget.engaged ? "success" : "info",
        2.0
      );
    } else {
      setStatusBanner(`Move into ${interactTarget.name}'s interaction zone`, "warn", 2.0);
      if (player) {
        spawnPulseEffect(interactTarget.x, interactTarget.pivotY, "rgba(246, 185, 77, 0.7)");
      }
    }
  }
}

function updateMirrorInteractionZones() {
  const player = gameState.player;
  let nearest = null;
  let bestDist = Infinity;

  for (const m of gameState.mirrorNodes) {
    m.interactionZoneActive = false;
    if (!player || !isMirrorAnchored(m)) continue;

    const zone = {
      x: m.x,
      y: m.pivotY,
      radius: m.interactRadius || CONFIG.HELIOSTAT.INTERACT_RADIUS,
    };

    if (Collision.circlesOverlap(player, zone)) {
      m.interactionZoneActive = true;
      const d = Math.hypot(player.x - zone.x, player.y - zone.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = m;
      }
    }
  }

  gameState.nearbyMirrorId = nearest ? nearest.id : null;
  return nearest;
}

function updateNodeConnections() {
  for (const conn of gameState.nodeConnections) {
    const fromNode = findMirrorById(conn.fromId);
    const toNode = findMirrorById(conn.toId);
    if (!fromNode || !toNode) continue;

    conn.distance = Math.hypot(toNode.x - fromNode.x, toNode.pivotY - fromNode.pivotY);

    const anyUnmounted =
      gameState.carryingMirrorId === fromNode.id ||
      gameState.carryingMirrorId === toNode.id ||
      (gameState.dragMountState.active &&
        (gameState.dragMountState.mirrorId === fromNode.id ||
          gameState.dragMountState.mirrorId === toNode.id));

    if (anyUnmounted) {
      conn.lineOfSight = false;
      conn.relayActive = false;
      continue;
    }

    conn.lineOfSight = !Collision.isSegmentBlockedByPolygons(
      fromNode.x,
      fromNode.pivotY,
      toNode.x,
      toNode.pivotY,
      gameState.colliders
    );
    conn.relayActive = false;
  }
}

function isMirrorAnchored(mirror) {
  if (!mirror) return false;
  if (gameState.carryingMirrorId === mirror.id) return false;
  if (gameState.dragMountState.active && gameState.dragMountState.mirrorId === mirror.id) return false;
  return true;
}

function updateSolarSystem(dt) {
  gameState.dayProgress = Math.min(1, gameState.dayProgress + dt / gameState.dayDuration);
  updateSunFromDayProgress();
  updateNodeConnections();

  // Clear previous frame beam state
  for (const m of gameState.mirrorNodes) {
    m.pivotY = m.y - m.mountHeight;
    m.normal.x = Math.sin(m.angle);
    m.normal.y = -Math.cos(m.angle);
    m.receivingLight = false;
    m.sunOccluded = false;
    m.receivingFromNodeId = null;
    m.reflectedRays = [];
    m.targetVerified = false;
    m.verifiedTargetName = null;
    m.reflectionData = null;
  }

  for (const c of gameState.collectors) {
    c.wasLit = c.isLit;
    c.isLit = false;
    c.litByRelay = false;
    c.beamHitCount = 0;
    c.verifyingPaths = [];
    c.pulsePhase += dt * 3;
  }

  const inc = gameState.sunDirection;
  for (const m of gameState.mirrorNodes) {
    if (!isMirrorAnchored(m)) continue;

    // Verify incoming sunlight isn't occluded by cove cliffs or rock platforms
    const sunBlocked = Collision.isSegmentBlockedByPolygons(
      m.x - inc.x * 650,
      m.pivotY - inc.y * 650,
      m.x,
      m.pivotY,
      gameState.colliders
    );
    m.sunOccluded = sunBlocked;

    // Mirror reflects if direct sunlight reaches it and its reflective normal faces the sun
    const facingSunDot = m.normal.x * -inc.x + m.normal.y * -inc.y;
    if (!sunBlocked && facingSunDot > 0.05) {
      m.receivingLight = true;
      if (m.engaged) {
        traceMirrorReflectionChain(m, inc.x, inc.y, 0, new Set([m.id]), false, null, m.label);
      }
    }
  }
}

function markNodeConnectionRelay(nodeAId, nodeBId) {
  for (const conn of gameState.nodeConnections) {
    const matches =
      (conn.fromId === nodeAId && conn.toId === nodeBId) ||
      (conn.fromId === nodeBId && conn.toId === nodeAId);
    if (matches && conn.enabled && conn.lineOfSight) {
      conn.relayActive = true;
      if (!conn.relayBonusAwarded) {
        conn.relayBonusAwarded = true;
        gameState.score += 100;
        setStatusBanner("Two-Node Sunlight Relay Active! (+100)", "success", 2.2);
      }
      return true;
    }
  }
  return false;
}

function traceMirrorReflectionChain(
  mirror,
  incX,
  incY,
  depth,
  visited,
  isRelay,
  sourceNodeId,
  pathLabel
) {
  if (depth >= CONFIG.HELIOSTAT.MAX_BOUNCES) {
    return { verified: false, targetName: null };
  }
  if (!isMirrorAnchored(mirror)) {
    return { verified: false, targetName: null };
  }

  const nx = mirror.normal.x;
  const ny = mirror.normal.y;
  const dot = incX * nx + incY * ny;
  if (dot >= -0.02) {
    return { verified: false, targetName: null };
  }

  // Law of reflection: R = I - 2 * (I · N) * N
  let rx = incX - 2 * dot * nx;
  let ry = incY - 2 * dot * ny;
  const rLen = Math.hypot(rx, ry) || 1;
  rx /= rLen;
  ry /= rLen;

  const incidentAngleDeg = Math.round(((Math.atan2(incY, incX) * 180) / Math.PI + 360) % 360);
  const reflectionAngleDeg = Math.round(((Math.atan2(ry, rx) * 180) / Math.PI + 360) % 360);

  const hit = castSolarRay(mirror.x, mirror.pivotY, rx, ry, mirror.id);
  const rayRecord = {
    x1: mirror.x,
    y1: mirror.pivotY,
    x2: hit.x,
    y2: hit.y,
    dx: rx,
    dy: ry,
    length: hit.t,
    hitType: hit.type,
    isRelay,
    sourceNodeId,
    verified: false,
  };
  mirror.reflectedRays.push(rayRecord);

  let verifiedResult = { verified: false, targetName: null };

  if (hit.type === "collector" && hit.target) {
    hit.target.isLit = true;
    hit.target.beamHitCount = (hit.target.beamHitCount || 0) + 1;
    if (isRelay) {
      hit.target.litByRelay = true;
    }
    hit.target.verifyingPaths.push(pathLabel);
    rayRecord.verified = true;
    verifiedResult = { verified: true, targetName: hit.target.name };

    if (!mirror.alignedBonusAwarded) {
      mirror.alignedBonusAwarded = true;
      gameState.score += 150;
    }
  } else if (hit.type === "mirror" && hit.target && !visited.has(hit.target.id)) {
    const targetNode = hit.target;
    targetNode.receivingLight = true;
    targetNode.receivingFromNodeId = mirror.id;

    const connected = markNodeConnectionRelay(mirror.id, targetNode.id);
    if (targetNode.engaged && (connected || gameState.nodeConnections.length === 0)) {
      visited.add(targetNode.id);
      const relayResult = traceMirrorReflectionChain(
        targetNode,
        rx,
        ry,
        depth + 1,
        visited,
        true,
        mirror.id,
        `${pathLabel} → ${targetNode.label}`
      );
      if (relayResult.verified) {
        rayRecord.verified = true;
        verifiedResult = relayResult;
      }
    }
  }

  mirror.targetVerified = mirror.targetVerified || verifiedResult.verified;
  if (verifiedResult.targetName) {
    mirror.verifiedTargetName = verifiedResult.targetName;
  }
  mirror.reflectionData = {
    incidentAngleDeg,
    reflectionAngleDeg,
    hitType: hit.type,
    targetName: verifiedResult.targetName || hit.target?.name || null,
    verified: mirror.targetVerified,
  };

  return verifiedResult;
}

function castSolarRay(ox, oy, dx, dy, ignoreMirrorId) {
  let bestT = 1500;
  let bestType = "sky";
  let bestTarget = null;

  // Check rocky platform polygons (with AABB broadphase culling)
  for (const collider of gameState.colliders) {
    if (!collider.points) continue;
    if (!Collision.raycastRectBounds(ox, oy, dx, dy, collider)) continue;
    const hit = Collision.raycastPolygon(ox, oy, dx, dy, collider.points);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestType = "rock";
      bestTarget = collider;
    }
  }

  // Check moving solar collectors via beam-to-collector intersection detection
  for (const collector of gameState.collectors) {
    const collectorBounds = Collision.circleBounds(collector);
    if (!Collision.raycastRectBounds(ox, oy, dx, dy, collectorBounds)) continue;
    const hit = Collision.intersectBeamWithCollector(ox, oy, dx, dy, collector);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestType = "collector";
      bestTarget = collector;
    }
  }

  // Check other anchored mirror nodes
  for (const m of gameState.mirrorNodes) {
    if (m.id === ignoreMirrorId || !isMirrorAnchored(m)) continue;
    const hit = Collision.raycastCircle(ox, oy, dx, dy, m.x, m.pivotY, 22);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      bestType = "mirror";
      bestTarget = m;
    }
  }

  // Trigger a gentle shimmer when beams cross moving environmental sprites
  for (const sprite of gameState.environmentalSprites) {
    if (!Collision.raycastRectBounds(ox, oy, dx, dy, sprite.bounds)) continue;
    const hit = Collision.raycastCircle(ox, oy, dx, dy, sprite.x, sprite.y, sprite.radius);
    if (hit && hit.t < bestT) {
      sprite.sparkleTimer = 0.25;
    }
  }

  return {
    t: bestT,
    x: ox + dx * bestT,
    y: oy + dy * bestT,
    type: bestType,
    target: bestTarget,
  };
}

function updateTideEddies(dt) {
  const player = gameState.player;
  if (player) {
    player.inTideEddy = false;
  }

  for (const eddy of gameState.tideEddies) {
    eddy.angle += eddy.spinSpeed * dt;
    eddy.turbulent = false;

    const cycleDuration = eddy.cycleDuration || 16;
    const warningTime = eddy.warningTime || 3.0;
    const holdTime = eddy.holdTime || 5.5;
    const travelTime = 2.4;

    const cyclePos =
      ((gameState.elapsedTime + (eddy.phase || 0) * cycleDuration) % cycleDuration);

    const warnStart = Math.max(0, cycleDuration - (warningTime + travelTime * 2 + holdTime));
    const surgeStart = warnStart + warningTime;
    const holdStart = surgeStart + travelTime;
    const recedeStart = holdStart + holdTime;

    let progress = 0;
    if (cyclePos < warnStart) {
      eddy.state = "ebbing";
      eddy.warningCountdown = warnStart - cyclePos;
      eddy.warnedThisCycle = false;
      progress = 0;
    } else if (cyclePos < surgeStart) {
      eddy.state = "warning";
      eddy.warningCountdown = surgeStart - cyclePos;
      progress = 0;
      if (!eddy.warnedThisCycle && eddy.routeName) {
        eddy.warnedThisCycle = true;
        SoundEngine.playWarning();
        setStatusBanner(
          `Moon-Tide Warning: ${eddy.routeName} surging in ${Math.ceil(eddy.warningCountdown)}s`,
          "warn",
          2.2
        );
      }
    } else if (cyclePos < holdStart) {
      eddy.state = "surging";
      eddy.warningCountdown = 0;
      const u = (cyclePos - surgeStart) / travelTime;
      progress = u * u * (3 - 2 * u); // smoothstep surge
    } else if (cyclePos < recedeStart) {
      eddy.state = "blocking";
      eddy.warningCountdown = recedeStart - cyclePos;
      progress = 1;
    } else {
      eddy.state = "receding";
      eddy.warningCountdown = 0;
      const u = Math.min(1, (cyclePos - recedeStart) / travelTime);
      progress = 1 - u * u * (3 - 2 * u); // smoothstep recede
    }

    const driftX = Math.sin(gameState.elapsedTime * 1.4 + (eddy.phase || 0) * 6) * (6 + progress * 8);
    const driftY = Math.cos(gameState.elapsedTime * 1.1 + (eddy.phase || 0) * 4) * (4 + progress * 6);
    eddy.x = eddy.baseX + (eddy.surgeX - eddy.baseX) * progress + driftX;
    eddy.y = eddy.baseY + (eddy.surgeY - eddy.baseY) * progress + driftY;

    // Expand radius as the moon-tide eddy surges onto the rock route, shrink when receding
    eddy.activeRadius = eddy.radius * (0.55 + 0.45 * progress);
    eddy.bounds.x = eddy.x - eddy.activeRadius;
    eddy.bounds.y = eddy.y - eddy.activeRadius;
    eddy.bounds.width = eddy.activeRadius * 2;
    eddy.bounds.height = eddy.activeRadius * 2;

    // Emit swirling tidepool eddy foam & bioluminescent vortex particles
    const spawnChance = eddy.state === "blocking" || eddy.state === "surging" ? 26 : eddy.state === "warning" ? 18 : 7;
    if (Math.random() < dt * spawnChance) {
      const orbitA = Math.random() * Math.PI * 2;
      const dist = eddy.activeRadius * (0.45 + Math.random() * 0.6);
      const tangentDir = Math.sign(eddy.spinSpeed || 1);
      const px = eddy.x + Math.cos(orbitA) * dist;
      const py = eddy.y + Math.sin(orbitA) * dist;
      const speed = 28 + progress * 34;
      const vx = (-Math.sin(orbitA) * tangentDir + Math.cos(orbitA) * 0.25) * speed;
      const vy = (Math.cos(orbitA) * tangentDir + Math.sin(orbitA) * 0.25) * speed;
      const color =
        eddy.state === "warning"
          ? "rgba(255, 210, 112, 0.85)"
          : eddy.turbulent
            ? "rgba(185, 252, 255, 0.9)"
            : "rgba(140, 232, 248, 0.72)";
      spawnEffectParticle(px, py, vx, vy, color, 1.7 + Math.random() * 1.6, 0.48 + Math.random() * 0.24);
    }
  }

  // Check whether surging moon-tide eddies are disturbing anchored mirror mounts
  for (const m of gameState.mirrorNodes) {
    m.eddyDisturbed = false;
    if (!isMirrorAnchored(m)) continue;
    for (const eddy of gameState.tideEddies) {
      if (eddy.state !== "surging" && eddy.state !== "blocking") continue;
      if (
        Collision.circlesOverlap(
          { x: m.x, y: m.y, radius: 18 },
          { x: eddy.x, y: eddy.y, radius: eddy.activeRadius + 16 }
        )
      ) {
        m.eddyDisturbed = true;
        break;
      }
    }
  }
}

function updateCollectorsAndObjectives(dt) {
  let illumSum = 0;
  let litCount = 0;
  let activeCount = 0;
  const sunIntensity = gameState.environment.sun.intensity ?? 1;

  const decayRate = gameState.currentLevelData?.collectorDecayRate ?? 0.065;
  for (const collector of gameState.collectors) {
    if (collector.isLit) {
      litCount += 1;
      if (!collector.wasLit) {
        collector.hitBurstTimer = 0.42;
        spawnPulseEffect(collector.x, collector.y, "#ffe89c");
        SoundEngine.playBeamLocked();
      }
      const relayBoost = collector.litByRelay ? 1.35 : 1.0;
      collector.illumination = Math.min(
        1,
        collector.illumination + dt * 0.52 * relayBoost * Math.max(0.75, sunIntensity)
      );
    } else {
      collector.illumination = Math.max(0, collector.illumination - dt * decayRate);
    }

    collector.charge = collector.illumination;

    const wasActive = collector.active;
    collector.active = collector.illumination >= (collector.activeThreshold ?? 0.55);
    collector.activated = collector.active;

    if (!wasActive && collector.active) {
      spawnPulseEffect(collector.x, collector.y, "#72f5d4");
      SoundEngine.playCollectorActive();
      if (!collector.activationBonusAwarded) {
        collector.activationBonusAwarded = true;
        gameState.score += 200;
        setStatusBanner(`${collector.name} Active! (+200)`, "success", 2.0);
      }
    }

    if (collector.active) {
      activeCount += 1;
    }
    illumSum += collector.illumination;
  }

  // Smoothly update overall cove illuminationLevel (0..1)
  const targetIllumination =
    gameState.collectors.length > 0 ? illumSum / gameState.collectors.length : 0;
  gameState.illuminationLevel += (targetIllumination - gameState.illuminationLevel) * Math.min(1, dt * 6);

  // Award continuous score ticks while beams illuminate collectors
  if (litCount > 0) {
    gameState.tutorialProgress.hasIlluminatedCollector = true;
    gameState.scoreAccumulator += litCount * 12 * dt;
    if (gameState.scoreAccumulator >= 1) {
      const whole = Math.floor(gameState.scoreAccumulator);
      gameState.score += whole;
      gameState.scoreAccumulator -= whole;
    }
  }

  // Track whether sufficient illumination is maintained across the daylight cycle
  const obj = gameState.levelObjectives;
  obj.collectorsActivated = activeCount;
  obj.maintaining = gameState.illuminationLevel >= obj.minIllumination;

  // Give a brief dawn warm-up window (first 16% of daylight) before scoring stability ratio
  if (gameState.dayProgress >= 0.16) {
    obj.trackedTime += dt;
    if (obj.maintaining) {
      obj.sustainedTime += dt;
    }
    obj.sustainedRatio = obj.trackedTime > 0 ? obj.sustainedTime / obj.trackedTime : 1;
  }

  // Evaluate daylight cycle completion when the sun reaches dusk
  if (gameState.dayProgress >= 1 && !obj.completed && gameState.mode === "playing") {
    const sufficientAtDusk = gameState.illuminationLevel >= obj.minIllumination;
    const allCollectorsActive =
      !gameState.currentLevelData?.requireAllActive ||
      obj.collectorsActivated >= obj.collectorsRequired;
    const sustainedEnough = obj.sustainedRatio >= (gameState.currentLevelData?.minSustainedRatio ?? 0.45);
    const safeLimit = gameState.pressureLimit * (gameState.currentLevelData?.safePressureRatio ?? 0.75);
    const pressureSafe = !gameState.pressureEnabled || gameState.pressureGauge <= safeLimit;

    if (sufficientAtDusk && allCollectorsActive && sustainedEnough && pressureSafe) {
      obj.completed = true;
      const pressureMargin = Math.max(0, gameState.pressureLimit - gameState.pressureGauge);
      const stabilityBonus = Math.round(obj.sustainedRatio * 400);
      const bonus = 400 + stabilityBonus + Math.round(pressureMargin * 2);
      gameState.score += bonus;
      gameState.bestScore = Math.max(gameState.bestScore, gameState.score);

      LevelManager.unlockNextLevel(gameState.currentLevel);
      LevelManager.saveSessionProgress();

      gameState.mode = "level_complete";
      SoundEngine.playLevelComplete();
      setStatusBanner(`Daylight Cycle Stabilized! +${bonus} Bonus`, "success", 3.5);
    } else {
      handleLifeLost("Insufficient Illumination Through Daylight Cycle!");
      if (gameState.mode === "playing") {
        gameState.dayProgress = gameState.currentLevelData?.startDayProgress ?? 0.08;
        obj.sustainedTime = 0;
        obj.trackedTime = 0;
        obj.sustainedRatio = 1;
        updateSunFromDayProgress();
      }
    }
  }
}

function updatePressureSystem(dt) {
  const player = gameState.player;
  const telemetry = gameState.pressureTelemetry;
  if (!player || gameState.mode !== "playing") return;

  telemetry.pulsePhase += dt * (telemetry.zone === "critical" ? 8 : telemetry.zone === "warning" ? 4.2 : 1.8);
  telemetry.warningCooldown = Math.max(0, telemetry.warningCooldown - dt);

  if (!gameState.pressureEnabled) {
    gameState.pressureGauge = 0;
    telemetry.zone = "calm";
    telemetry.netRate = 0;
    telemetry.strainReasons = [];
    telemetry.displayNeedle += (0 - telemetry.displayNeedle) * Math.min(1, dt * 8);
    return;
  }

  let strainRate = 0;
  let recoveryRate = 0;
  const reasons = [];

  // 1. Heliostat Network Strain: occluded, back-facing, disturbed, or blocked optical links
  let engagedCount = 0;
  let verifiedNodes = 0;
  let misalignedNodes = 0;
  let disturbedNodes = 0;
  let rockBounceBackCount = 0;

  for (const m of gameState.mirrorNodes) {
    if (!m.engaged || !isMirrorAnchored(m)) continue;
    engagedCount += 1;

    if (m.eddyDisturbed) {
      disturbedNodes += 1;
    }

    if (m.sunOccluded || !m.receivingLight) {
      misalignedNodes += 1;
    } else if (m.targetVerified) {
      verifiedNodes += 1;
    } else if (m.reflectedRays.some((r) => r.hitType === "rock" && r.length < 210)) {
      rockBounceBackCount += 1;
    }
  }

  if (disturbedNodes > 0) {
    strainRate += disturbedNodes * 4.8;
    reasons.unshift("Relocate Mirror!");
  }
  if (misalignedNodes > 0) {
    strainRate += misalignedNodes * 2.4;
    reasons.push("Mirror Misaligned");
  }

  // 2. Incorrect Configurations: blocked links or close-range rock reflections
  let blockedLinks = 0;
  for (const conn of gameState.nodeConnections) {
    if (conn.enabled && !conn.lineOfSight) {
      blockedLinks += 1;
    }
  }
  if (blockedLinks > 0) {
    strainRate += blockedLinks * 2.8;
    reasons.push("Blocked Link");
  }
  if (rockBounceBackCount > 0) {
    strainRate += rockBounceBackCount * 2.6;
    reasons.push("Rock Glare");
  }

  // 3. Excessive System Load: over-concentrating beams onto saturated collectors or idle full-array load
  const overloadedCollectors = gameState.collectors.filter(
    (c) => (c.beamHitCount || 0) >= 2 && c.illumination >= 0.92
  ).length;
  if (overloadedCollectors > 0) {
    strainRate += overloadedCollectors * 4.5;
    reasons.push("Collector Overload");
  } else if (engagedCount >= 3 && gameState.illuminationLevel < 0.2 && gameState.dayProgress > 0.14) {
    strainRate += 3.8;
    reasons.push("Excessive Load");
  }

  // 4. Low Illumination & Tidepool / Eddy Surges
  if (gameState.dayProgress > 0.18 && !gameState.levelObjectives.maintaining) {
    strainRate += 4.6 * (1 - gameState.illuminationLevel);
    if (reasons.length < 2) reasons.push("Low Illumination");
  }

  if (player.inWaterHazard) {
    strainRate += 18;
    reasons.unshift("Water Surge");
  }
  if (player.inTideEddy) {
    strainRate += 14;
    reasons.unshift("Tide Eddy");
  }

  // 5. Pressure Recovery through proper mirror adjustments, balanced load & dry footing
  if (!player.inWaterHazard && !player.inTideEddy) {
    recoveryRate += 3.5;
  }
  if (verifiedNodes > 0) {
    recoveryRate += verifiedNodes * 2.6;
  }
  if (gameState.levelObjectives.maintaining && overloadedCollectors === 0) {
    recoveryRate += 4.5 + gameState.illuminationLevel * 4;
  }
  if (engagedCount < gameState.mirrorNodes.length && gameState.levelObjectives.maintaining) {
    // Load-shedding standby bonus when fewer mirrors are needed
    recoveryRate += 1.8;
  }

  const sensitivity = gameState.currentLevelData?.pressureSensitivity ?? 1.0;
  const netRate = strainRate * sensitivity - recoveryRate;
  telemetry.netRate = netRate;
  telemetry.strainReasons = reasons.slice(0, 2);

  gameState.pressureGauge = Math.max(
    0,
    Math.min(gameState.pressureLimit, gameState.pressureGauge + netRate * dt)
  );

  const ratio = gameState.pressureGauge / (gameState.pressureLimit || 1);
  telemetry.displayNeedle += (ratio - telemetry.displayNeedle) * Math.min(1, dt * 8);

  telemetry.previousZone = telemetry.zone;
  if (ratio >= 0.8) {
    telemetry.zone = "critical";
  } else if (ratio >= 0.55) {
    telemetry.zone = "warning";
  } else {
    telemetry.zone = "safe";
  }

  if (telemetry.zone !== telemetry.previousZone && telemetry.warningCooldown <= 0) {
    if (telemetry.zone === "critical") {
      SoundEngine.playWarning();
      setStatusBanner(
        `CRITICAL REDLINE! ${reasons[0] || "Adjust mirrors or press [V] to vent"}`,
        "warn",
        2.6
      );
      telemetry.warningCooldown = 3.0;
    } else if (telemetry.zone === "warning" && telemetry.previousZone === "safe") {
      SoundEngine.playWarning();
      setStatusBanner(
        `Pressure Warning: ${reasons[0] || "Rebalance heliostat load"}`,
        "warn",
        2.0
      );
      telemetry.warningCooldown = 2.5;
    } else if (telemetry.zone === "safe" && telemetry.previousZone !== "safe") {
      setStatusBanner("Pressure Stabilized in Safe Zone", "success", 1.8);
      telemetry.warningCooldown = 2.0;
    }
  }

  if (gameState.pressureGauge >= gameState.pressureLimit) {
    handleLifeLost("Tidal Pressure Overload!");
  }
}

function handleLifeLost(reason) {
  SoundEngine.playLifeLost();
  const player = gameState.player;
  gameState.lives = Math.max(0, gameState.lives - 1);
  gameState.pressureGauge = 0;
  gameState.pressureTelemetry.zone = gameState.pressureEnabled ? "safe" : "calm";
  gameState.pressureTelemetry.displayNeedle = 0;

  if (player) {
    spawnSplashEffect(player.x, player.y, 14);
    const spawn = gameState.currentLevelData?.playerSpawn || { x: 640, y: 344 };
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.lastSafeX = spawn.x;
    player.lastSafeY = spawn.y;
    gameState.playerPosition.x = player.x;
    gameState.playerPosition.y = player.y;
  }

  if (gameState.lives <= 0) {
    gameState.failureReason = reason;
    gameState.mode = "game_over";
    setStatusBanner(`${reason} — Out of Lives`, "warn", 4.0);
  } else {
    setStatusBanner(
      `${reason} (${gameState.lives} ${gameState.lives === 1 ? "Life" : "Lives"} left)`,
      "warn",
      2.6
    );
  }
}

function updateEffects(dt) {
  if (gameState.statusBanner.timer > 0) {
    gameState.statusBanner.timer = Math.max(0, gameState.statusBanner.timer - dt);
  }

  const splashes = gameState.effects.splashes;
  for (let i = splashes.length - 1; i >= 0; i--) {
    const p = splashes[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 320 * dt;
    p.life -= dt;
    if (p.life <= 0) {
      splashes.splice(i, 1);
    }
  }

  const pulses = gameState.effects.pulses;
  for (let i = pulses.length - 1; i >= 0; i--) {
    const ring = pulses[i];
    ring.radius += ring.speed * dt;
    ring.life -= dt;
    if (ring.life <= 0) {
      pulses.splice(i, 1);
    }
  }

  const particles = gameState.effects.particles;
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.96;
    pt.vy *= 0.96;
    pt.life -= dt;
    if (pt.life <= 0) {
      particles.splice(i, 1);
    }
  }
}

function spawnEffectParticle(x, y, vx, vy, color, radius = 2, maxLife = 0.5) {
  if (!gameState.effects.particles) {
    gameState.effects.particles = [];
  }
  if (gameState.effects.particles.length >= 160) return;
  gameState.effects.particles.push({
    x,
    y,
    vx,
    vy,
    color,
    radius,
    life: maxLife,
    maxLife,
  });
}

function setStatusBanner(text, tone = "info", duration = 2.0) {
  gameState.statusBanner.text = text;
  gameState.statusBanner.tone = tone;
  gameState.statusBanner.timer = duration;
}

function spawnSplashEffect(x, y, count = 8) {
  if (gameState.effects.splashes.length > 60) return;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * (0.15 + Math.random() * 0.7);
    const speed = 70 + Math.random() * 110;
    gameState.effects.splashes.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 2 + Math.random() * 2.2,
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.6,
    });
  }
}

function spawnPulseEffect(x, y, color = CONFIG.COLORS.accent) {
  gameState.effects.pulses.push({
    x,
    y,
    radius: 14,
    speed: 95,
    life: 0.45,
    maxLife: 0.45,
    color,
  });
}

/* ============================================================================
 * 6. COLLISION DETECTION
 * ========================================================================== */

const Collision = {
  circleBounds(circle) {
    return {
      x: circle.x - circle.radius,
      y: circle.y - circle.radius,
      width: circle.radius * 2,
      height: circle.radius * 2,
    };
  },

  rectsOverlap(a, b) {
    return (
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y
    );
  },

  circlesOverlap(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const radiusSum = a.radius + b.radius;
    return dx * dx + dy * dy <= radiusSum * radiusSum;
  },

  pointInCircle(px, py, circle) {
    const dx = px - circle.x;
    const dy = py - circle.y;
    return dx * dx + dy * dy <= circle.radius * circle.radius;
  },

  pointInRect(px, py, rect) {
    return (
      px >= rect.x &&
      px <= rect.x + rect.width &&
      py >= rect.y &&
      py <= rect.y + rect.height
    );
  },

  resolveCircleOverlap(a, b, weightA = 1) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const radiusSum = a.radius + b.radius;
    const distSq = dx * dx + dy * dy;

    if (distSq >= radiusSum * radiusSum) return null;

    const dist = Math.sqrt(distSq);
    const nx = dist > 0.0001 ? dx / dist : 0;
    const ny = dist > 0.0001 ? dy / dist : -1;
    const penetration = radiusSum - dist;
    const weightB = 1 - weightA;

    a.x += nx * penetration * weightA;
    a.y += ny * penetration * weightA;
    b.x -= nx * penetration * weightB;
    b.y -= ny * penetration * weightB;

    return { nx, ny, penetration };
  },

  resolveCircleRect(circle, rect) {
    const closestX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.width));
    const closestY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.height));
    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq >= circle.radius * circle.radius) return null;

    const dist = Math.sqrt(distSq);
    const nx = dist > 0.0001 ? dx / dist : 0;
    const ny = dist > 0.0001 ? dy / dist : -1;
    const penetration = circle.radius - dist;

    return { nx, ny, penetration, closestX, closestY };
  },

  raycastRectBounds(ox, oy, dx, dy, rect, maxT = 1500) {
    const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e6;
    const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e6;

    const t1 = (rect.x - ox) * invX;
    const t2 = (rect.x + rect.width - ox) * invX;
    const t3 = (rect.y - oy) * invY;
    const t4 = (rect.y + rect.height - oy) * invY;

    const tMin = Math.max(Math.min(t1, t2), Math.min(t3, t4));
    const tMax = Math.min(Math.max(t1, t2), Math.max(t3, t4));

    return tMax >= 0 && tMin <= tMax && tMin <= maxT;
  },

  closestPointOnSegment(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq === 0) return { x: ax, y: ay };
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    return { x: ax + abx * t, y: ay + aby * t };
  },

  pointInPolygon(px, py, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const xi = points[i].x;
      const yi = points[i].y;
      const xj = points[j].x;
      const yj = points[j].y;

      const intersect =
        yi > py !== yj > py &&
        px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-6) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  },

  resolveCirclePolygon(circle, points) {
    if (!points || points.length < 3) return null;

    let closestX = points[0].x;
    let closestY = points[0].y;
    let minDistSq = Infinity;

    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const pt = this.closestPointOnSegment(circle.x, circle.y, a.x, a.y, b.x, b.y);
      const dx = circle.x - pt.x;
      const dy = circle.y - pt.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDistSq) {
        minDistSq = distSq;
        closestX = pt.x;
        closestY = pt.y;
      }
    }

    const inside = this.pointInPolygon(circle.x, circle.y, points);
    if (!inside && minDistSq >= circle.radius * circle.radius) {
      return null;
    }

    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    const dist = Math.sqrt(minDistSq);

    if (dist > 0.0001) {
      const sign = inside ? -1 : 1;
      const nx = (dx / dist) * sign;
      const ny = (dy / dist) * sign;
      const penetration = inside ? circle.radius + dist : circle.radius - dist;
      return { nx, ny, penetration };
    }

    return { nx: 0, ny: -1, penetration: circle.radius };
  },

  raycastSegment(ox, oy, dx, dy, ax, ay, bx, by) {
    const sx = bx - ax;
    const sy = by - ay;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-6) return null;

    const qpx = ax - ox;
    const qpy = ay - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;

    if (t > 1e-3 && u >= 0 && u <= 1) {
      return { t, x: ox + dx * t, y: oy + dy * t };
    }
    return null;
  },

  raycastPolygon(ox, oy, dx, dy, points) {
    let best = null;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const hit = this.raycastSegment(ox, oy, dx, dy, a.x, a.y, b.x, b.y);
      if (hit && (!best || hit.t < best.t)) {
        best = hit;
      }
    }
    return best;
  },

  raycastCircle(ox, oy, dx, dy, cx, cy, radius) {
    const fx = ox - cx;
    const fy = oy - cy;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - radius * radius;
    const disc = b * b - 4 * c;
    if (disc < 0) return null;

    const t = (-b - Math.sqrt(disc)) / 2;
    if (t > 1e-3) {
      return { t, x: ox + dx * t, y: oy + dy * t };
    }
    return null;
  },

  intersectBeamWithCollector(ox, oy, dx, dy, collector) {
    const hit = this.raycastCircle(ox, oy, dx, dy, collector.x, collector.y, collector.radius);
    if (!hit) return null;
    return {
      t: hit.t,
      x: hit.x,
      y: hit.y,
      collector,
    };
  },

  isSegmentBlockedByPolygons(ax, ay, bx, by, colliders) {
    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-3) return false;
    const ux = dx / dist;
    const uy = dy / dist;

    for (const collider of colliders) {
      if (!collider.points) continue;
      const hit = this.raycastPolygon(ax, ay, ux, uy, collider.points);
      if (hit && hit.t > 4 && hit.t < dist - 4) {
        return true;
      }
    }
    return false;
  },
};

function checkCollisions() {
  if (gameState.paused || gameState.levelSelectOpen || gameState.mode !== "playing") return;

  // Check active entities against level colliders
  for (let i = 0; i < gameState.entities.length; i++) {
    const entity = gameState.entities[i];
    if (!entity || !entity.bounds) continue;

    for (const collider of gameState.colliders) {
      if (Collision.rectsOverlap(entity.bounds, collider)) {
        if (typeof entity.onCollision === "function") {
          entity.onCollision(collider);
        }
      }
    }
  }

  resolvePlayerCollisions();
  resolveEnvironmentalSpriteCollisions();
  updateMirrorInteractionZones();
}

function resolvePlayerCollisions() {
  const player = gameState.player;
  if (!player) return;

  let touchedRock = false;
  let touchedNode = false;
  let touchedWater = false;

  // 1. Keep player within single-screen playable bounds
  const minX = player.radius + 8;
  const maxX = CONFIG.WIDTH - player.radius - 8;
  const minY = CONFIG.HUD_TOP_CLEARANCE + player.radius;
  const maxY = CONFIG.HEIGHT - player.radius - 8;

  if (player.x < minX) {
    player.x = minX;
    if (player.vx < 0) player.vx = 0;
  } else if (player.x > maxX) {
    player.x = maxX;
    if (player.vx > 0) player.vx = 0;
  }

  if (player.y < minY) {
    player.y = minY;
    if (player.vy < 0) player.vy = 0;
  } else if (player.y > maxY) {
    player.y = maxY;
    if (player.vy > 0) player.vy = 0;
  }

  // 2. Solid collision resolution against rocky platforms and cove cliffs (AABB broadphase + polygon)
  for (let pass = 0; pass < 2; pass++) {
    const playerBox = Collision.circleBounds(player);
    for (const collider of gameState.colliders) {
      if (!collider.points || !Collision.rectsOverlap(playerBox, collider)) continue;
      const hit = Collision.resolveCirclePolygon(player, collider.points);
      if (hit) {
        touchedRock = true;
        player.x += hit.nx * hit.penetration;
        player.y += hit.ny * hit.penetration;

        const inwardVel = player.vx * hit.nx + player.vy * hit.ny;
        if (inwardVel < 0) {
          player.vx -= inwardVel * hit.nx;
          player.vy -= inwardVel * hit.ny;
        }
      }
    }
  }

  // 3. Solid circular collision between player and anchored heliostat node pedestals
  for (const m of gameState.mirrorNodes) {
    if (!isMirrorAnchored(m)) continue;
    const pedestal = {
      x: m.x,
      y: m.y - 8,
      radius: m.pedestalRadius || CONFIG.HELIOSTAT.PEDESTAL_RADIUS,
    };
    const hit = Collision.resolveCircleOverlap(player, pedestal, 1);
    if (hit) {
      touchedNode = true;
      const inwardVel = player.vx * hit.nx + player.vy * hit.ny;
      if (inwardVel < 0) {
        player.vx -= inwardVel * hit.nx;
        player.vy -= inwardVel * hit.ny;
      }
    }
  }

  if ((touchedRock || touchedNode) && player.blockedFlashTimer <= 0) {
    player.blockedFlashTimer = 0.2;
  }

  // 4. Water hazard restrictions (tidepool bounding boxes and cascading water channels)
  const playerBounds = Collision.circleBounds(player);
  for (const pool of gameState.waterHazards.pools) {
    if (!Collision.rectsOverlap(playerBounds, pool)) continue;
    const hit = Collision.resolveCircleRect(player, pool);
    if (!hit) continue;

    touchedWater = true;
    const submergedDepth = player.y - pool.y;

    if (submergedDepth > 14) {
      // Deep water hazard: splash and return to last dry spot (pressure surge only when active)
      spawnSplashEffect(player.x, pool.y, 12);
      SoundEngine.playSplash();
      if (gameState.pressureEnabled) {
        const surge = gameState.currentLevelData?.waterHazardSurge ?? 18;
        gameState.pressureGauge = Math.min(gameState.pressureLimit, gameState.pressureGauge + surge);
      }
      player.x = player.lastSafeX;
      player.y = player.lastSafeY;
      player.vx = 0;
      player.vy = 0;
      setStatusBanner(
        gameState.pressureEnabled
          ? "Water Hazard — Tidepools restrict passage (+Pressure)"
          : "Tidepool Edge — Keep on dry rock ledges",
        "warn",
        2.0
      );
      break;
    }

    player.x += hit.nx * hit.penetration;
    player.y += hit.ny * hit.penetration;
    player.vx = player.vx * CONFIG.PLAYER.WATER_DRAG + hit.nx * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.4;
    player.vy = player.vy * CONFIG.PLAYER.WATER_DRAG + hit.ny * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.4;
  }

  for (const channel of gameState.waterHazards.channels) {
    const pts = channel.points;
    const limit = player.radius + channel.width * 0.45;
    for (let i = 0; i < pts.length - 1; i++) {
      const closest = Collision.closestPointOnSegment(
        player.x,
        player.y,
        pts[i].x,
        pts[i].y,
        pts[i + 1].x,
        pts[i + 1].y
      );
      const dx = player.x - closest.x;
      const dy = player.y - closest.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < limit * limit) {
        touchedWater = true;
        const dist = Math.sqrt(distSq);
        const nx = dist > 0.001 ? dx / dist : 0;
        const ny = dist > 0.001 ? dy / dist : -1;
        const push = limit - dist;

        player.x += nx * push;
        player.y += ny * push;
        player.vx = player.vx * CONFIG.PLAYER.WATER_DRAG + nx * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.35;
        player.vy = player.vy * CONFIG.PLAYER.WATER_DRAG + ny * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.35;
      }
    }
  }

  player.inWaterHazard = touchedWater;

  // 5. Sprite collision detection between player and active receding moon-tide eddies
  let hitEddy = false;
  for (const eddy of gameState.tideEddies) {
    const eddyCircle = { x: eddy.x, y: eddy.y, radius: eddy.activeRadius };
    if (!Collision.rectsOverlap(playerBounds, eddy.bounds)) continue;
    if (!Collision.circlesOverlap(player, eddyCircle)) continue;

    hitEddy = true;
    eddy.turbulent = true;
    const dx = player.x - eddy.x;
    const dy = player.y - eddy.y;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : -1;
    const tx = -ny * Math.sign(eddy.spinSpeed);
    const ty = nx * Math.sign(eddy.spinSpeed);

    // Blocking/surging moon-tide eddies physically repel the player off the blocked route
    if (eddy.state === "blocking" || eddy.state === "surging") {
      const penetration = eddyCircle.radius + player.radius - dist;
      if (penetration > 0) {
        player.x += nx * penetration * 0.85;
        player.y += ny * penetration * 0.85;
      }
      player.vx = player.vx * 0.6 + (nx * eddy.strength * 1.15 + tx * eddy.strength * 0.55);
      player.vy = player.vy * 0.6 + (ny * eddy.strength * 1.15 + ty * eddy.strength * 0.55);
    } else {
      player.vx += (tx * eddy.strength * 0.7 + nx * eddy.strength * 0.8) * 0.06;
      player.vy += (ty * eddy.strength * 0.7 + ny * eddy.strength * 0.8) * 0.06;
    }

    if (player.hazardFlashTimer <= 0) {
      spawnSplashEffect(player.x, player.y, 10);
      SoundEngine.playHazardBump();
      setStatusBanner(
        `Moon-Tide Eddy Blocking ${eddy.routeName || "Route"}! Reposition around surge`,
        "warn",
        1.8
      );
      player.hazardFlashTimer = 0.4;
    }
  }
  player.inTideEddy = hitEddy;

  if (touchedWater || hitEddy) {
    if (touchedWater && player.hazardFlashTimer <= 0) {
      spawnSplashEffect(player.x, player.y + player.radius * 0.4, 8);
      SoundEngine.playSplash();
      setStatusBanner("Water Hazard — Keep clear of tidepools & cascades", "warn", 1.8);
      player.hazardFlashTimer = 0.35;
    }
  } else if (!touchedRock && !touchedNode) {
    player.lastSafeX = player.x;
    player.lastSafeY = player.y;
  }

  gameState.playerPosition.x = player.x;
  gameState.playerPosition.y = player.y;
}

function resolveEnvironmentalSpriteCollisions() {
  const sprites = gameState.environmentalSprites;
  const player = gameState.player;

  for (let i = 0; i < sprites.length; i++) {
    const s = sprites[i];

    // Keep moving environmental sprites away from rocky platform polygons
    if (s.kind === "crab" || s.kind === "fish") {
      const sBox = Collision.circleBounds(s);
      for (const collider of gameState.colliders) {
        if (!collider.points || !Collision.rectsOverlap(sBox, collider)) continue;
        const hit = Collision.resolveCirclePolygon(s, collider.points);
        if (hit) {
          s.x += hit.nx * hit.penetration;
          s.y += hit.ny * hit.penetration;
          if (hit.nx * s.vx < 0) s.vx = -s.vx;
          if (hit.ny * s.vy < 0) s.vy = -s.vy;
        }
      }
    }

    // Prevent ground sprites from overlapping anchored heliostat node pedestals
    if (s.kind === "crab") {
      for (const m of gameState.mirrorNodes) {
        if (!isMirrorAnchored(m)) continue;
        const pedestal = {
          x: m.x,
          y: m.y - 8,
          radius: m.pedestalRadius || CONFIG.HELIOSTAT.PEDESTAL_RADIUS,
        };
        const hit = Collision.resolveCircleOverlap(s, pedestal, 1);
        if (hit && hit.nx * s.vx < 0) {
          s.vx = -s.vx;
        }
      }

      // Gentle circular separation between player and coastal crabs
      if (player) {
        const hit = Collision.resolveCircleOverlap(s, player, 0.7);
        if (hit) {
          if (hit.nx * s.vx < 0) s.vx = -s.vx;
          const inwardPlayer = player.vx * -hit.nx + player.vy * -hit.ny;
          if (inwardPlayer < 0) {
            player.vx += hit.nx * 55;
            player.vy += hit.ny * 55;
          }
        }
      }
    }

    // Prevent moving environmental sprites from overlapping each other
    for (let j = i + 1; j < sprites.length; j++) {
      const other = sprites[j];
      if (s.kind !== other.kind) continue;
      const hit = Collision.resolveCircleOverlap(s, other, 0.5);
      if (hit) {
        s.vx = -s.vx;
        other.vx = -other.vx;
      }
    }

    s.bounds.x = s.x - s.radius;
    s.bounds.y = s.y - s.radius;
  }
}

/* ============================================================================
 * 7. RENDERING
 * ========================================================================== */

function render(ctx) {
  renderBackground(ctx);
  renderDistantCove(ctx);
  if (CONFIG.SHOW_DEBUG_GRID) {
    renderGrid(ctx);
  }
  renderRockyPlatforms(ctx);
  renderTidepoolBasins(ctx);
  renderWaterChannels(ctx);
  renderCoastalVegetationLayer(ctx, "submerged");
  renderWaterSurfaceAndReflections(ctx);
  renderReflectiveSurfaces(ctx);
  renderCoastalVegetationLayer(ctx, "surface");
  renderTideEddies(ctx);
  renderSolarBeams(ctx);
  renderWorld(ctx);
  renderAtmosphericMotes(ctx);

  if (gameState.mode !== "title") {
    renderHud(ctx);
  }

  if (gameState.tutorialModalOpen) {
    renderTutorialModalOverlay(ctx);
  } else if (gameState.levelSelectOpen) {
    renderLevelSelectOverlay(ctx);
  } else if (gameState.mode === "title") {
    renderTitleOverlay(ctx);
  } else if (gameState.paused) {
    renderPauseOverlay(ctx);
  } else if (gameState.mode === "level_complete") {
    renderLevelCompleteOverlay(ctx);
  } else if (gameState.mode === "game_over") {
    renderGameOverOverlay(ctx);
  }

  if (gameState.transitionAlpha > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(7, 13, 22, ${gameState.transitionAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.restore();
  }
}

function lerpHexColor(hexA, hexB, t) {
  const clampT = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * clampT);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * clampT);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * clampT);
  return `rgb(${r}, ${g}, ${bl})`;
}

function renderBackground(ctx) {
  const { sun, clouds } = gameState.environment;
  const dp = Math.max(0, Math.min(1, gameState.dayProgress));

  // Smooth daylight palette transition: Dawn (0.0) -> Noon (0.5) -> Sunset (1.0)
  let topColor;
  let midColor;
  let horizonColor;
  if (dp < 0.5) {
    const t = dp * 2;
    topColor = lerpHexColor("#3b4c7a", CONFIG.COLORS.skyTop, t);
    midColor = lerpHexColor("#9293a8", CONFIG.COLORS.skyMid, t);
    horizonColor = lerpHexColor("#f4be95", CONFIG.COLORS.skyHorizon, t);
  } else {
    const t = (dp - 0.5) * 2;
    topColor = lerpHexColor(CONFIG.COLORS.skyTop, "#253154", t);
    midColor = lerpHexColor(CONFIG.COLORS.skyMid, "#b26f6c", t);
    horizonColor = lerpHexColor(CONFIG.COLORS.skyHorizon, "#f29d63", t);
  }

  const skyGrad = ctx.createLinearGradient(0, 0, 0, 340);
  skyGrad.addColorStop(0, topColor);
  skyGrad.addColorStop(0.58, midColor);
  skyGrad.addColorStop(1, horizonColor);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  // Subtle solar trajectory arc across the sky
  ctx.save();
  ctx.strokeStyle = "rgba(255, 244, 208, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 8]);
  ctx.beginPath();
  for (let s = 0; s <= 1.001; s += 0.05) {
    const ax = 1120 - s * 960;
    const ay = 186 - Math.sin(s * Math.PI) * 108;
    if (s === 0) ctx.moveTo(ax, ay);
    else ctx.lineTo(ax, ay);
  }
  ctx.stroke();
  ctx.restore();

  // Warm solar halo & sun disc
  const sunGlow = ctx.createRadialGradient(sun.x, sun.y, 10, sun.x, sun.y, 260);
  sunGlow.addColorStop(0, "rgba(255, 245, 210, 0.92)");
  sunGlow.addColorStop(0.22, CONFIG.COLORS.sunGlow);
  sunGlow.addColorStop(1, "rgba(255, 214, 130, 0)");
  ctx.fillStyle = sunGlow;
  ctx.fillRect(sun.x - 260, sun.y - 260, 520, 520);

  ctx.save();
  ctx.fillStyle = dp > 0.78 ? "#ffd79c" : CONFIG.COLORS.sunCore;
  ctx.beginPath();
  ctx.arc(sun.x, sun.y, sun.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft coastal clouds
  for (const cloud of clouds) {
    renderCloud(ctx, cloud.x, cloud.y, cloud.scale, cloud.alpha);
  }
}

function renderCloud(ctx, x, y, scale, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = `rgba(255, 246, 232, ${alpha})`;
  ctx.beginPath();
  ctx.arc(-34, 6, 20, 0, Math.PI * 2);
  ctx.arc(-6, -4, 28, 0, Math.PI * 2);
  ctx.arc(28, 2, 22, 0, Math.PI * 2);
  ctx.arc(52, 9, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function renderDistantCove(ctx) {
  const t = gameState.elapsedTime;
  const horizonY = 236;

  // Distant open ocean beyond the sheltered cove mouth
  const seaGrad = ctx.createLinearGradient(0, horizonY, 0, 420);
  seaGrad.addColorStop(0, CONFIG.COLORS.oceanFar);
  seaGrad.addColorStop(1, CONFIG.COLORS.oceanMid);
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, horizonY, CONFIG.WIDTH, 220);

  // Sun reflection shimmer path across distant ocean
  const sunX = gameState.environment.sun.x;
  ctx.save();
  for (let i = 0; i < 11; i++) {
    const rowY = horizonY + 8 + i * 11;
    const width = 36 + i * 10 + Math.sin(t * 2 + i) * 12;
    const offset = Math.sin(t * 1.4 + i * 0.9) * 10;
    ctx.fillStyle = `rgba(255, 235, 180, ${0.32 - i * 0.022})`;
    ctx.fillRect(sunX - width / 2 + offset, rowY, width, 3);
  }
  ctx.restore();

  // Distant rocky sea-stacks & sheltered cove headlands
  ctx.save();
  ctx.fillStyle = CONFIG.COLORS.cliffFar;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 45);
  ctx.lineTo(0, 146);
  ctx.lineTo(95, 162);
  ctx.lineTo(185, 198);
  ctx.lineTo(275, 224);
  ctx.lineTo(355, horizonY + 14);
  ctx.lineTo(0, horizonY + 45);
  ctx.closePath();
  ctx.fill();

  // Far right sea-stack & headland
  ctx.beginPath();
  ctx.moveTo(865, horizonY + 16);
  ctx.lineTo(935, 196);
  ctx.lineTo(1002, 168);
  ctx.lineTo(1080, 186);
  ctx.lineTo(1165, 142);
  ctx.lineTo(1280, 128);
  ctx.lineTo(1280, horizonY + 55);
  ctx.closePath();
  ctx.fill();

  // Midground cove rocky rim enclosing the lagoon
  ctx.fillStyle = CONFIG.COLORS.cliffMid;
  ctx.beginPath();
  ctx.moveTo(0, 720);
  ctx.lineTo(0, 232);
  ctx.lineTo(165, 250);
  ctx.lineTo(285, 292);
  ctx.lineTo(445, 316);
  ctx.lineTo(640, 324);
  ctx.lineTo(845, 314);
  ctx.lineTo(1020, 286);
  ctx.lineTo(1155, 240);
  ctx.lineTo(1280, 218);
  ctx.lineTo(1280, 720);
  ctx.closePath();
  ctx.fill();

  // Gentle ocean swell line in cove mouth
  ctx.strokeStyle = "rgba(218, 247, 248, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 220; x <= 1040; x += 24) {
    const waveY = 266 + Math.sin(x * 0.025 + t * 1.4) * 2.5;
    if (x === 220) ctx.moveTo(x, waveY);
    else ctx.lineTo(x, waveY);
  }
  ctx.stroke();
  ctx.restore();

  // Recessed rocky backdrop behind the tidepool terraces
  ctx.save();
  const coveWallGrad = ctx.createLinearGradient(0, 310, 0, CONFIG.HEIGHT);
  coveWallGrad.addColorStop(0, "#1c2a34");
  coveWallGrad.addColorStop(1, "#121c24");
  ctx.fillStyle = coveWallGrad;
  ctx.fillRect(0, 318, CONFIG.WIDTH, CONFIG.HEIGHT - 318);
  ctx.restore();
}

function renderTidepoolBasins(ctx) {
  const t = gameState.elapsedTime;

  for (const pool of gameState.environment.pools) {
    ctx.save();

    // Stone basin hollow behind the water
    ctx.fillStyle = "#16242c";
    drawRoundedBasinPath(ctx, pool.x - 10, pool.waterY - 4, pool.width + 20, pool.depth + 14, 18);
    ctx.fill();

    // Clip to water volume for gradient + submerged caustics
    ctx.save();
    drawRoundedBasinPath(ctx, pool.x, pool.waterY, pool.width, pool.depth, 14);
    ctx.clip();

    if (!pool._cachedWaterGrad) {
      const waterGrad = ctx.createLinearGradient(0, pool.waterY, 0, pool.waterY + pool.depth);
      waterGrad.addColorStop(0, CONFIG.COLORS.waterShallow);
      waterGrad.addColorStop(1, CONFIG.COLORS.waterDeep);
      pool._cachedWaterGrad = waterGrad;
    }
    ctx.fillStyle = pool._cachedWaterGrad;
    ctx.fillRect(pool.x, pool.waterY, pool.width, pool.depth);

    // Animated dual-layer underwater caustic ribbons
    const sunShimmer = 0.2 + 0.14 * (gameState.environment.sun.intensity ?? 1);
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      ctx.strokeStyle = row === 0 ? `rgba(255, 240, 185, ${sunShimmer * 0.72})` : `rgba(176, 248, 245, ${sunShimmer})`;
      ctx.beginPath();
      const baseY = pool.waterY + 10 + row * (pool.depth * 0.26);
      for (let px = pool.x - 10; px <= pool.x + pool.width + 10; px += 14) {
        const py =
          baseY +
          Math.sin(px * 0.048 + t * pool.rippleSpeed + row * 1.4 + pool.phase) * 3.2 +
          Math.cos(px * 0.028 - t * 1.1 + row) * 1.6;
        if (px === pool.x - 10) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Gentle rising underwater micro-bubbles
    for (let b = 0; b < 5; b++) {
      const bx = pool.x + 24 + ((b * 79 + pool.width * 0.3) % Math.max(40, pool.width - 48));
      const cycle = (t * 0.32 + b * 0.21 + pool.phase) % 1;
      const by = pool.waterY + pool.depth - 6 - cycle * (pool.depth - 12);
      ctx.fillStyle = `rgba(218, 252, 255, ${(1 - cycle) * 0.42})`;
      ctx.beginPath();
      ctx.arc(bx + Math.sin(t * 2.5 + b) * 3, by, 1.5 + (b % 2) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle submerged pebbles on pool floor
    ctx.fillStyle = "rgba(16, 40, 48, 0.45)";
    for (let i = 0; i < 6; i++) {
      const pebbleX = pool.x + 22 + ((i * 63 + pool.width) % (pool.width - 36));
      const pebbleY = pool.waterY + pool.depth - 7;
      ctx.beginPath();
      ctx.ellipse(pebbleX, pebbleY, 8 + (i % 3) * 3, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    ctx.restore();
  }
}

function renderWaterChannels(ctx) {
  const t = gameState.elapsedTime;

  for (const channel of gameState.environment.channels) {
    if (!channel.points || channel.points.length < 2) continue;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Wet carved stone channel bed
    ctx.strokeStyle = "rgba(20, 42, 52, 0.85)";
    ctx.lineWidth = channel.width + 6;
    tracePolyline(ctx, channel.points);
    ctx.stroke();

    // Shallow flowing water stream
    ctx.strokeStyle = "rgba(68, 190, 198, 0.65)";
    ctx.lineWidth = channel.width;
    tracePolyline(ctx, channel.points);
    ctx.stroke();

    // Animated glistening flow streaks connecting the tidepools
    ctx.strokeStyle = "rgba(225, 252, 255, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 16]);
    ctx.lineDashOffset = -t * 34 * channel.flowSpeed;
    tracePolyline(ctx, channel.points);
    ctx.stroke();

    ctx.restore();
  }
}

function renderWaterSurfaceAndReflections(ctx) {
  const t = gameState.elapsedTime;
  const sunX = gameState.environment.sun.x;

  for (const pool of gameState.environment.pools) {
    ctx.save();
    drawRoundedBasinPath(ctx, pool.x, pool.waterY, pool.width, pool.depth, 14);
    ctx.clip();

    // Mirrored sky & solar reflection band across the upper water surface
    const reflGrad = ctx.createLinearGradient(0, pool.waterY, 0, pool.waterY + 24);
    reflGrad.addColorStop(0, "rgba(255, 240, 195, 0.36)");
    reflGrad.addColorStop(1, "rgba(110, 210, 220, 0)");
    ctx.fillStyle = reflGrad;
    ctx.fillRect(pool.x, pool.waterY, pool.width, 24);

    // Subtle reflected cove cliff silhouette shimmer inside the pool
    ctx.fillStyle = "rgba(24, 42, 54, 0.2)";
    ctx.fillRect(pool.x, pool.waterY + 2, 38, 16);
    ctx.fillRect(pool.x + pool.width - 42, pool.waterY + 2, 42, 16);

    // Sun-glint ripples near the surface
    const glintCenterX = Math.max(pool.x + 28, Math.min(pool.x + pool.width - 28, sunX * 0.45 + pool.x * 0.55));
    for (let i = 0; i < 4; i++) {
      const rx = glintCenterX + Math.sin(t * 1.8 + i * 1.7 + pool.phase) * 18;
      const ry = pool.waterY + 4 + i * 4.5;
      const rw = 26 - i * 4 + Math.cos(t * 2.4 + i) * 4;
      ctx.fillStyle = `rgba(255, 248, 220, ${0.46 - i * 0.08})`;
      ctx.fillRect(rx - rw / 2, ry, rw, 2);
    }

    ctx.restore();

    // Animated multi-harmonic water meniscus & luminous aqua foam crest
    ctx.save();
    ctx.strokeStyle = "rgba(114, 245, 212, 0.28)";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    for (let x = pool.x + 3; x <= pool.x + pool.width - 3; x += 8) {
      const waveY =
        pool.waterY +
        Math.sin(x * 0.055 + t * pool.rippleSpeed * 1.45 + pool.phase) * 1.5 +
        Math.cos(x * 0.032 - t * 1.2 + pool.phase) * 0.7;
      if (x === pool.x + 3) ctx.moveTo(x, waveY + 1);
      else ctx.lineTo(x, waveY + 1);
    }
    ctx.stroke();

    ctx.strokeStyle = CONFIG.COLORS.foam;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = pool.x + 3; x <= pool.x + pool.width - 3; x += 8) {
      const waveY =
        pool.waterY +
        Math.sin(x * 0.055 + t * pool.rippleSpeed * 1.45 + pool.phase) * 1.5 +
        Math.cos(x * 0.032 - t * 1.2 + pool.phase) * 0.7;
      if (x === pool.x + 3) ctx.moveTo(x, waveY);
      else ctx.lineTo(x, waveY);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function renderRockyPlatforms(ctx) {
  for (const platform of gameState.environment.platforms) {
    if (!platform.points || platform.points.length < 3) continue;

    ctx.save();
    tracePolygon(ctx, platform.points);

    // Cached rock body gradient (sunlit top -> cool shaded base)
    if (!platform._cachedRockGrad) {
      const rockGrad = ctx.createLinearGradient(0, platform.y, 0, platform.y + platform.height);
      rockGrad.addColorStop(0, CONFIG.COLORS.rockLight);
      rockGrad.addColorStop(0.35, CONFIG.COLORS.rockMid);
      rockGrad.addColorStop(1, CONFIG.COLORS.rockDark);
      platform._cachedRockGrad = rockGrad;
    }
    ctx.fillStyle = platform._cachedRockGrad;
    ctx.fill();

    // Crisp rim & sunlit upper crest
    ctx.strokeStyle = "#19222a";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Sun-kissed top ridge highlight
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(235, 225, 198, 0.34)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(platform.points[0].x, platform.points[0].y + 1);
    ctx.lineTo(platform.points[1].x, platform.points[1].y + 1);
    if (platform.points.length > 2) {
      ctx.lineTo(platform.points[2].x, platform.points[2].y + 1);
    }
    ctx.stroke();

    // Wet coastal moss & mineral banding near tide waterline
    if (platform.wetEdge) {
      ctx.fillStyle = "rgba(38, 108, 92, 0.25)";
      ctx.fillRect(platform.x, platform.y + platform.height - 14, platform.width, 14);
    }
    ctx.restore();

    ctx.restore();
  }
}

function renderReflectiveSurfaces(ctx) {
  const t = gameState.elapsedTime;

  for (const surf of gameState.environment.reflectiveSurfaces) {
    ctx.save();
    ctx.translate(surf.x + surf.width / 2, surf.y + surf.height / 2);
    ctx.rotate(surf.tilt);

    // Polished crystalline slate / sea-glass base
    const grad = ctx.createLinearGradient(-surf.width / 2, 0, surf.width / 2, 0);
    grad.addColorStop(0, "rgba(120, 175, 190, 0.35)");
    grad.addColorStop(0.5, surf.tint);
    grad.addColorStop(1, "rgba(120, 175, 190, 0.35)");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-surf.width / 2, -surf.height / 2, surf.width, surf.height, 4);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 252, 238, 0.72)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Travelling specular reflection glint across the polished surface
    const sweep = ((t * 0.45 + surf.glintPhase) % 1) * (surf.width + 30) - surf.width / 2 - 15;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-surf.width / 2, -surf.height / 2, surf.width, surf.height, 4);
    ctx.clip();

    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    ctx.beginPath();
    ctx.moveTo(sweep, -surf.height);
    ctx.lineTo(sweep + 12, -surf.height);
    ctx.lineTo(sweep + 2, surf.height);
    ctx.lineTo(sweep - 10, surf.height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}

function renderCoastalVegetationLayer(ctx, layer) {
  const t = gameState.elapsedTime;

  for (const veg of gameState.environment.vegetation) {
    const isSubmerged = veg.kind === "kelp" || veg.kind === "anemone";
    if ((layer === "submerged") !== isSubmerged) continue;

    if (veg.kind === "tuft") {
      renderGrassTuft(ctx, veg, t);
    } else if (veg.kind === "kelp") {
      renderKelpCluster(ctx, veg, t);
    } else if (veg.kind === "anemone") {
      renderAnemone(ctx, veg, t);
    } else if (veg.kind === "vine") {
      renderHangingVine(ctx, veg, t);
    }
  }
}

function renderGrassTuft(ctx, veg, t) {
  ctx.save();
  ctx.translate(veg.x, veg.y);
  ctx.scale(veg.scale, veg.scale);

  for (let i = 0; i < veg.blades; i++) {
    const spread = (i - (veg.blades - 1) / 2) * 5.5;
    const height = 18 + (i % 3) * 6;
    const sway = Math.sin(t * 2.1 + veg.phase + i * 0.5) * 4;

    const bladeGrad = ctx.createLinearGradient(0, 0, spread + sway, -height);
    bladeGrad.addColorStop(0, veg.color);
    bladeGrad.addColorStop(1, veg.tipColor);

    ctx.strokeStyle = bladeGrad;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(spread * 0.25, 2);
    ctx.quadraticCurveTo(spread * 0.6, -height * 0.55, spread + sway, -height);
    ctx.stroke();
  }
  ctx.restore();
}

function renderKelpCluster(ctx, veg, t) {
  ctx.save();
  ctx.translate(veg.x, veg.y);

  for (let i = 0; i < veg.fronds; i++) {
    const offsetX = (i - (veg.fronds - 1) / 2) * 7;
    const h = veg.height - (i % 2) * 9;
    const sway1 = Math.sin(t * 1.9 + veg.phase + i) * 6;
    const sway2 = Math.cos(t * 1.6 + veg.phase + i * 0.7) * 8;

    const grad = ctx.createLinearGradient(0, 0, 0, -h);
    grad.addColorStop(0, veg.color);
    grad.addColorStop(1, veg.tipColor);

    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(offsetX, 0);
    ctx.bezierCurveTo(offsetX + sway1, -h * 0.35, offsetX - sway2, -h * 0.7, offsetX + sway2 * 0.9, -h);
    ctx.stroke();
  }
  ctx.restore();
}

function renderAnemone(ctx, veg, t) {
  ctx.save();
  ctx.translate(veg.x, veg.y);

  const pulse = 1 + Math.sin(t * 2.2 + veg.phase) * 0.08;
  const count = 7;

  ctx.strokeStyle = veg.glow;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * 0.88 + (i / (count - 1)) * Math.PI * 0.76;
    const sway = Math.sin(t * 2.5 + veg.phase + i) * 2;
    const tx = Math.cos(angle) * veg.radius * pulse + sway;
    const ty = Math.sin(angle) * veg.radius * pulse;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  ctx.fillStyle = veg.color;
  ctx.beginPath();
  ctx.ellipse(0, 1, veg.radius * 0.55, veg.radius * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function renderHangingVine(ctx, veg, t) {
  ctx.save();
  ctx.translate(veg.x, veg.y);
  const sway = Math.sin(t * 1.4 + veg.phase) * 6;

  ctx.strokeStyle = veg.color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(sway * 0.5, veg.length * 0.5, sway, veg.length);
  ctx.stroke();

  ctx.fillStyle = "#69ad6d";
  for (let step = 0.25; step <= 0.95; step += 0.22) {
    const lx = sway * step * step;
    const ly = veg.length * step;
    ctx.beginPath();
    ctx.ellipse(lx + (step * 10 % 2 === 0 ? 4 : -4), ly, 4.5, 2.2, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function renderAtmosphericMotes(ctx) {
  const t = gameState.elapsedTime;
  ctx.save();
  for (const mote of gameState.environment.ambientMotes) {
    const y = mote.y + Math.sin(t * 1.5 + mote.phase) * mote.bobAmp;
    ctx.fillStyle = `rgba(255, 245, 210, ${mote.alpha})`;
    ctx.beginPath();
    ctx.arc(mote.x, y, mote.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function tracePolygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

function tracePolyline(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

function drawRoundedBasinPath(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, [4, 4, radius, radius]);
}

function renderGrid(ctx) {
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.lineWidth = 1;
  ctx.beginPath();

  for (let x = CONFIG.GRID_SIZE; x < CONFIG.WIDTH; x += CONFIG.GRID_SIZE) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, CONFIG.HEIGHT);
  }

  for (let y = CONFIG.GRID_SIZE; y < CONFIG.HEIGHT; y += CONFIG.GRID_SIZE) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(CONFIG.WIDTH, y + 0.5);
  }

  ctx.stroke();
  ctx.restore();
}

function renderTideEddies(ctx) {
  const t = gameState.elapsedTime;

  for (const eddy of gameState.tideEddies) {
    const isWarning = eddy.state === "warning";
    const isBlocking = eddy.state === "blocking" || eddy.state === "surging";
    const isReceding = eddy.state === "receding";

    // 1. Surge path & route-block warning animation before the route closes
    if (isWarning || isBlocking || isReceding) {
      ctx.save();
      ctx.strokeStyle = isWarning
        ? `rgba(255, 196, 86, ${0.42 + Math.sin(t * 9) * 0.25})`
        : "rgba(110, 228, 255, 0.35)";
      ctx.lineWidth = isWarning ? 2.5 : 2;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -t * 36;
      ctx.beginPath();
      ctx.moveTo(eddy.x, eddy.y);
      ctx.lineTo(eddy.surgeX, eddy.surgeY);
      ctx.stroke();

      // Pulsing target hazard ring on the route about to become inaccessible
      if (isWarning) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 10);
        const expandR = eddy.radius * (0.75 + pulse * 0.28);

        ctx.setLineDash([6, 5]);
        ctx.fillStyle = `rgba(255, 130, 86, ${0.12 + pulse * 0.14})`;
        ctx.strokeStyle = `rgba(255, 205, 98, ${0.55 + pulse * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(eddy.surgeX, eddy.surgeY, expandR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Warning countdown pill
        const label = `SURGE ${eddy.warningCountdown.toFixed(1)}s`;
        ctx.setLineDash([]);
        ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
        const w = ctx.measureText(label).width + 12;
        ctx.fillStyle = "rgba(18, 12, 16, 0.84)";
        ctx.beginPath();
        ctx.roundRect(eddy.surgeX - w / 2, eddy.surgeY - 9, w, 18, 5);
        ctx.fill();
        ctx.fillStyle = "#ffd373";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, eddy.surgeX, eddy.surgeY);
      }
      ctx.restore();
    }

    // 2. Animated swirling moon-tide eddy sprite
    ctx.save();
    ctx.translate(eddy.x, eddy.y);

    // Outer tidal foam aura
    const aura = ctx.createRadialGradient(0, 0, eddy.activeRadius * 0.2, 0, 0, eddy.activeRadius * 1.15);
    aura.addColorStop(
      0,
      eddy.turbulent
        ? "rgba(110, 240, 255, 0.55)"
        : isBlocking
          ? "rgba(62, 198, 224, 0.45)"
          : "rgba(56, 175, 198, 0.28)"
    );
    aura.addColorStop(1, "rgba(40, 140, 170, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, eddy.activeRadius * 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(eddy.angle);

    const alpha = eddy.turbulent ? 0.88 : isBlocking ? 0.72 : 0.48;
    ctx.strokeStyle = isBlocking
      ? `rgba(175, 248, 255, ${alpha})`
      : `rgba(155, 234, 246, ${alpha})`;
    ctx.lineWidth = eddy.turbulent ? 3 : isBlocking ? 2.4 : 1.8;

    for (let ring = 0; ring < 3; ring++) {
      const r = eddy.activeRadius * (0.34 + ring * 0.28);
      ctx.beginPath();
      ctx.arc(0, 0, r, ring * 0.9, ring * 0.9 + Math.PI * 1.25);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r, ring * 0.9 + Math.PI, ring * 0.9 + Math.PI * 2.25);
      ctx.stroke();
    }

    // Orbital swirling foam beads around spiral arms
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2 + Math.sin(t * 2 + p) * 0.25;
      const pr = eddy.activeRadius * (0.45 + ((p % 3) * 0.24));
      ctx.fillStyle = isBlocking ? "rgba(215, 252, 255, 0.78)" : "rgba(180, 244, 255, 0.56)";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * pr, Math.sin(a) * pr, 1.8 + (p % 2) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Moon-tide luminous core
    ctx.fillStyle = eddy.turbulent ? "rgba(195, 252, 255, 0.65)" : "rgba(138, 232, 248, 0.34)";
    ctx.beginPath();
    ctx.arc(0, 0, eddy.activeRadius * 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    if (isBlocking) {
      ctx.save();
      ctx.font = "700 9px 'Consolas', 'Courier New', monospace";
      const tag = "ROUTE BLOCKED";
      const tw = ctx.measureText(tag).width + 10;
      ctx.fillStyle = "rgba(10, 20, 28, 0.78)";
      ctx.beginPath();
      ctx.roundRect(eddy.x - tw / 2, eddy.y - eddy.activeRadius - 14, tw, 15, 4);
      ctx.fill();
      ctx.fillStyle = "#9cf4ff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, eddy.x, eddy.y - eddy.activeRadius - 6.5);
      ctx.restore();
    }
  }
}

function renderNodeConnections(ctx) {
  const t = gameState.elapsedTime;

  for (const conn of gameState.nodeConnections) {
    const a = findMirrorById(conn.fromId);
    const b = findMirrorById(conn.toId);
    if (!a || !b) continue;

    ctx.save();
    ctx.setLineDash(conn.relayActive ? [10, 6] : [6, 8]);
    ctx.lineDashOffset = -t * (conn.relayActive ? 42 : 16);

    if (!conn.enabled) {
      ctx.strokeStyle = "rgba(155, 175, 192, 0.22)";
      ctx.lineWidth = 1.5;
    } else if (!conn.lineOfSight) {
      ctx.strokeStyle = "rgba(255, 128, 114, 0.42)";
      ctx.lineWidth = 1.8;
    } else if (conn.relayActive) {
      ctx.strokeStyle = "rgba(114, 245, 212, 0.72)";
      ctx.lineWidth = 2.6;
    } else {
      ctx.strokeStyle = "rgba(246, 185, 77, 0.45)";
      ctx.lineWidth = 1.8;
    }

    ctx.beginPath();
    ctx.moveTo(a.x, a.pivotY);
    ctx.lineTo(b.x, b.pivotY);
    ctx.stroke();

    // Connection status badge at midpoint
    const midX = (a.x + b.x) / 2;
    const midY = (a.pivotY + b.pivotY) / 2;
    const tag = !conn.enabled
      ? "UNLINKED"
      : !conn.lineOfSight
        ? "BLOCKED"
        : conn.relayActive
          ? "RELAY ACTIVE"
          : `LINKED ${Math.round(conn.distance)}px`;

    ctx.setLineDash([]);
    ctx.font = "600 10px 'Consolas', 'Courier New', monospace";
    const w = ctx.measureText(tag).width + 12;
    ctx.fillStyle = "rgba(10, 18, 26, 0.72)";
    ctx.beginPath();
    ctx.roundRect(midX - w / 2, midY - 9, w, 18, 5);
    ctx.fill();

    ctx.fillStyle = !conn.enabled
      ? "#9db0c2"
      : !conn.lineOfSight
        ? "#ff9d8f"
        : conn.relayActive
          ? "#8efbe2"
          : "#ffe09a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tag, midX, midY);

    ctx.restore();
  }
}

function renderSolarBeams(ctx) {
  const inc = gameState.sunDirection;
  const sun = gameState.environment.sun;
  const t = gameState.elapsedTime;
  const intensity = sun.intensity ?? 1;

  ctx.save();

  // Subtle moving atmospheric sun rays drifting across the cove sky
  for (let i = -2; i <= 2; i++) {
    const sway = Math.sin(t * 0.45 + i * 1.1) * 0.04;
    const dirX = inc.x + sway;
    const dirY = inc.y;
    const rayLen = 420;
    const endX = sun.x + dirX * rayLen + i * 42;
    const endY = sun.y + dirY * rayLen;
    const skyRayGrad = ctx.createLinearGradient(sun.x, sun.y, endX, endY);
    skyRayGrad.addColorStop(0, `rgba(255, 242, 185, ${0.09 * intensity})`);
    skyRayGrad.addColorStop(1, "rgba(255, 242, 185, 0)");
    ctx.strokeStyle = skyRayGrad;
    ctx.lineWidth = 22 + Math.sin(t * 1.3 + i) * 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sun.x, sun.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  }

  // Visible incoming sunlight shafts aligned with sunDirection onto receiving mirrors
  for (const m of gameState.mirrorNodes) {
    if (!m.receivingLight || !isMirrorAnchored(m)) continue;
    const shaftLen = 360;
    const beamStartX = m.x - inc.x * shaftLen;
    const beamStartY = m.pivotY - inc.y * shaftLen;

    const sunGrad = ctx.createLinearGradient(beamStartX, beamStartY, m.x, m.pivotY);
    sunGrad.addColorStop(0, "rgba(255, 242, 185, 0)");
    sunGrad.addColorStop(
      1,
      m.engaged
        ? `rgba(255, 236, 160, ${0.46 * intensity})`
        : `rgba(255, 236, 160, ${0.18 * intensity})`
    );

    ctx.strokeStyle = sunGrad;
    ctx.lineWidth = m.engaged ? 9 + Math.sin(t * 4.5 + m.x * 0.01) * 1.4 : 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(beamStartX, beamStartY);
    ctx.lineTo(m.x, m.pivotY);
    ctx.stroke();

    // Animated incoming solar photon stream (3 staggered motes)
    if (m.engaged) {
      for (let k = 0; k < 3; k++) {
        const travel = (t * 0.72 + k * 0.33) % 1;
        const px = beamStartX + inc.x * shaftLen * travel;
        const py = beamStartY + inc.y * shaftLen * travel;
        ctx.fillStyle = `rgba(255, 248, 214, ${0.3 + travel * 0.55})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.2 + travel * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Reflected beams from engaged mirrorNodes (direct + relayed between nodes)
  for (const m of gameState.mirrorNodes) {
    if (!m.reflectedRays || m.reflectedRays.length === 0) continue;

    for (const ray of m.reflectedRays) {
      const { x1, y1, x2, y2, hitType, isRelay, verified, length } = ray;

      ctx.strokeStyle = verified
        ? "rgba(114, 245, 212, 0.48)"
        : isRelay
          ? "rgba(114, 245, 212, 0.36)"
          : "rgba(255, 224, 130, 0.3)";
      ctx.lineWidth = (verified || isRelay ? 12 : 10) + Math.sin(t * 6) * 1.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = verified || hitType === "collector" ? "#eafff7" : isRelay ? "#c7fff0" : "#fff5cc";
      ctx.lineWidth = verified || isRelay ? 3.6 : 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Travelling directional photons along reflected beam
      if (length > 24) {
        const pulseSpeed = 240;
        const step = 90;
        const offset = (t * pulseSpeed) % step;
        for (let d = offset; d < length; d += step) {
          const px = x1 + ray.dx * d;
          const py = y1 + ray.dy * d;
          ctx.fillStyle = verified ? "#9effea" : "#fff7d1";
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = verified || hitType === "collector" || hitType === "mirror" ? "#72f5d4" : "#ffe69c";
      ctx.beginPath();
      ctx.arc(x2, y2, hitType === "collector" || hitType === "mirror" ? 6.5 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function renderCollectorTrajectory(ctx, c) {
  const ax = c.anchorX ?? c.x;
  const ay = c.anchorY ?? c.y;
  const ampX = c.ampX ?? 0;
  const ampY = c.ampY ?? 0;
  if (ampX === 0 && ampY === 0) return;

  ctx.save();
  ctx.strokeStyle = c.active ? "rgba(114, 245, 212, 0.22)" : "rgba(197, 214, 230, 0.16)";
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();

  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    let px = ax;
    let py = ay;
    if (c.pattern === "horizontal_glide") {
      px = ax + Math.sin(theta) * ampX;
      py = ay + Math.cos(theta * 2) * ampY;
    } else if (c.pattern === "figure8") {
      px = ax + Math.sin(theta) * ampX;
      py = ay + Math.sin(theta * 2) * ampY;
    } else if (c.pattern === "orbit") {
      px = ax + Math.cos(theta) * ampX;
      py = ay + Math.sin(theta) * ampY;
    } else {
      py = ay + Math.sin(theta) * ampY;
    }
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function renderCollectors(ctx) {
  const t = gameState.elapsedTime;

  for (const c of gameState.collectors) {
    renderCollectorTrajectory(ctx, c);

    const pct = Math.max(0, Math.min(1, c.illumination ?? 0));
    const threshold = c.activeThreshold ?? 0.55;

    ctx.save();

    // Impact burst ring when beam first hits
    if (c.hitBurstTimer > 0) {
      const burstProgress = 1 - c.hitBurstTimer / 0.42;
      ctx.strokeStyle = `rgba(255, 240, 170, ${1 - burstProgress})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 6 + burstProgress * 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Outer ambient glow when receiving light or active
    if (c.isLit || c.active) {
      const glowR = c.radius * (c.active ? 2.0 : 1.7) + Math.sin(t * 4 + c.pulsePhase) * 3;
      const glow = ctx.createRadialGradient(c.x, c.y, 3, c.x, c.y, glowR);
      glow.addColorStop(
        0,
        c.active ? "rgba(114, 245, 212, 0.58)" : "rgba(255, 232, 150, 0.48)"
      );
      glow.addColorStop(1, "rgba(114, 245, 212, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(c.x, c.y, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Buoyant stone/coral collector housing
    ctx.fillStyle = "#1c2d38";
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.radius - 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c.active ? "#72f5d4" : c.isLit ? "#f6b94d" : "#567082";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Radial illumination progress arc
    if (pct > 0) {
      ctx.strokeStyle = c.active ? "#72f5d4" : "#ffe082";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();
    }

    // Rotating faceted solar prism core
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.spinAngle || 0);
    ctx.fillStyle = c.active ? "#9effea" : c.isLit ? "#fff2be" : "#4a6575";
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(9, 0);
    ctx.lineTo(0, 10);
    ctx.lineTo(-9, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Illumination meter bar & active state badge below collector
    const meterW = 64;
    const meterH = 6;
    const meterX = c.x - meterW / 2;
    const meterY = c.y + c.radius + 9;

    ctx.fillStyle = "rgba(10, 18, 26, 0.78)";
    ctx.beginPath();
    ctx.roundRect(meterX - 3, meterY - 3, meterW + 6, meterH + 18, 5);
    ctx.fill();

    // Track
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.beginPath();
    ctx.roundRect(meterX, meterY, meterW, meterH, 3);
    ctx.fill();

    // Fill
    if (pct > 0) {
      ctx.fillStyle = c.active ? "#72f5d4" : c.isLit ? "#f6b94d" : "#e8886f";
      ctx.beginPath();
      ctx.roundRect(meterX, meterY, Math.max(3, meterW * pct), meterH, 3);
      ctx.fill();
    }

    // Minimum active threshold tick mark
    const tickX = meterX + meterW * threshold;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(tickX, meterY - 1);
    ctx.lineTo(tickX, meterY + meterH + 1);
    ctx.stroke();

    // State label
    const stateLabel = c.isLit && c.verifyingPaths?.length
      ? `${Math.round(pct * 100)}% • ${c.verifyingPaths[0]}`
      : c.active
        ? `ACTIVE ${Math.round(pct * 100)}%`
        : `${Math.round(pct * 100)}% LOW`;
    ctx.font = "600 9px 'Consolas', 'Courier New', monospace";
    ctx.fillStyle = c.active ? "#8efbe2" : c.isLit ? "#ffe8a6" : "#f4a393";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stateLabel, c.x, meterY + meterH + 7);

    ctx.restore();
  }
}

function renderEnvironmentalSprites(ctx) {
  const t = gameState.elapsedTime;

  for (const s of gameState.environmentalSprites) {
    ctx.save();
    ctx.translate(s.x, s.y);

    if (s.sparkleTimer > 0) {
      ctx.strokeStyle = `rgba(255, 240, 175, ${s.sparkleTimer * 3})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, s.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    const facing = s.vx >= 0 ? 1 : -1;
    ctx.scale(facing, 1);

    if (s.kind === "crab") {
      // Shore crab legs
      ctx.strokeStyle = "#b84e39";
      ctx.lineWidth = 1.8;
      for (let side = -1; side <= 1; side += 2) {
        for (let leg = 0; leg < 3; leg++) {
          const swing = Math.sin(t * 10 + leg + s.phase) * 2;
          ctx.beginPath();
          ctx.moveTo(side * (4 + leg * 2), 1);
          ctx.lineTo(side * (8 + leg * 2), 5 + swing);
          ctx.stroke();
        }
      }
      // Shell
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2b1b18";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Claws & eyes
      ctx.fillStyle = "#f29379";
      ctx.beginPath();
      ctx.arc(7, -4, 2.5, 0, Math.PI * 2);
      ctx.arc(-7, -4, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === "fish") {
      const tailWag = Math.sin(t * 8 + s.phase) * 3;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(-12, -4 + tailWag);
      ctx.lineTo(-12, 4 + tailWag);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(0, 0, 7.5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#142730";
      ctx.beginPath();
      ctx.arc(4, -1, 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === "gull") {
      const flap = Math.sin(t * 7 + s.phase) * 5.5;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-11, -flap);
      ctx.quadraticCurveTo(-5, -4 - flap * 0.4, 0, 0);
      ctx.quadraticCurveTo(5, -4 - flap * 0.4, 11, -flap);
      ctx.stroke();

      ctx.fillStyle = "#f6b94d";
      ctx.beginPath();
      ctx.arc(4, 1, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

function renderWorld(ctx) {
  renderNodeConnections(ctx);
  renderMountPlacementGuides(ctx);
  renderEnvironmentalSprites(ctx);
  renderCollectors(ctx);
  renderMirrorNodes(ctx);
  renderPlayer(ctx);
  renderEffects(ctx);

  for (const entity of gameState.entities) {
    if (typeof entity.render === "function") {
      entity.render(ctx);
    }
  }

  // Interactive pointer reticle (highlights when hovering over a mirror)
  if (Input.pointer.inside) {
    const hoveringMirror = Boolean(gameState.hoveredMirrorId);
    ctx.save();
    ctx.strokeStyle = hoveringMirror
      ? CONFIG.COLORS.accent
      : Input.pointer.isDown
        ? "#72f5d4"
        : "rgba(255, 240, 195, 0.5)";
    ctx.lineWidth = hoveringMirror ? 2 : 1.5;
    ctx.beginPath();
    ctx.arc(
      Input.pointer.x,
      Input.pointer.y,
      hoveringMirror ? 18 : Input.pointer.isDown ? 10 : 13,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    if (hoveringMirror) {
      ctx.beginPath();
      ctx.arc(Input.pointer.x, Input.pointer.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = CONFIG.COLORS.accent;
      ctx.fill();
    }
    ctx.restore();
  }
}

function renderMountPlacementGuides(ctx) {
  const isRepositioning = gameState.dragMountState.active || Boolean(gameState.carryingMirrorId);
  if (!isRepositioning) return;

  ctx.save();
  // Highlight dry rocky ledge surfaces where mirror mounts can anchor
  for (const platform of gameState.environment.platforms) {
    if (platform.kind !== "platform" && platform.kind !== "cliff") continue;
    if (!platform.points) continue;
    for (let i = 0; i < platform.points.length; i++) {
      const a = platform.points[i];
      const b = platform.points[(i + 1) % platform.points.length];
      if (Math.abs(b.x - a.x) < 28) continue;
      if (a.y > platform.topY + 26 || b.y > platform.topY + 26) continue;

      ctx.strokeStyle = "rgba(114, 245, 212, 0.45)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 2);
      ctx.lineTo(b.x, b.y - 2);
      ctx.stroke();
    }
  }

  const preview = gameState.dragMountState.active ? gameState.dragMountState.preview : gameState.carryPreview;
  if (preview) {
    const color = preview.valid ? "#72f5d4" : "#ff7d7d";
    ctx.setLineDash([]);
    ctx.fillStyle = preview.valid ? "rgba(114, 245, 212, 0.2)" : "rgba(255, 125, 125, 0.2)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(preview.x, preview.y - 16, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(preview.x - 14, preview.y);
    ctx.lineTo(preview.x + 14, preview.y);
    ctx.stroke();
  }
  ctx.restore();
}

function renderMirrorNodes(ctx) {
  const t = gameState.elapsedTime;
  const player = gameState.player;

  for (const m of gameState.mirrorNodes) {
    const isSelected = m.id === gameState.selectedMirrorId;
    const isHovered = m.id === gameState.hoveredMirrorId;
    const isNearby = m.id === gameState.nearbyMirrorId;
    const isCarried = m.id === gameState.carryingMirrorId;

    ctx.save();
    if (isCarried) {
      ctx.globalAlpha = 0.85;
    }

    // Soft interaction zone ring when player is near or mirror is selected
    if ((isNearby || isSelected) && !isCarried) {
      ctx.save();
      ctx.strokeStyle = isNearby
        ? "rgba(114, 245, 212, 0.32)"
        : "rgba(246, 185, 77, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(m.x, m.pivotY, CONFIG.HELIOSTAT.INTERACT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle tether from player to nearby station
    if (isNearby && player && !isCarried) {
      ctx.save();
      ctx.strokeStyle = "rgba(114, 245, 212, 0.38)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(m.x, m.pivotY);
      ctx.stroke();
      ctx.restore();
    }

    // Stone & bronze tripod pedestal
    ctx.fillStyle = "#2b3944";
    ctx.beginPath();
    ctx.moveTo(m.x - 14, m.y + 2);
    ctx.lineTo(m.x + 14, m.y + 2);
    ctx.lineTo(m.x + 7, m.y - 12);
    ctx.lineTo(m.x - 7, m.y - 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#182128";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Adjustable telescopic brass mount stem & locking collar
    ctx.strokeStyle = "#b58b46";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y - 11);
    ctx.lineTo(m.x, m.pivotY);
    ctx.stroke();

    ctx.fillStyle = "#e0b768";
    ctx.fillRect(m.x - 5, m.y - m.mountHeight * 0.55 - 2, 10, 4);

    // Selection / hover halo
    if (isSelected || isHovered) {
      const pulseR = 25 + Math.sin(t * 4) * 1.8;
      ctx.strokeStyle = isSelected ? CONFIG.COLORS.accent : "rgba(255, 240, 195, 0.7)";
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(m.x, m.pivotY, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Smooth rotating heliostat mirror gimbal & calibration feedback ring
    const visualAngle = typeof m.displayAngle === "number" ? m.displayAngle : m.angle;
    if ((m.rotationFeedbackTimer || 0) > 0 || isSelected) {
      ctx.save();
      const rotAlpha = m.rotationFeedbackTimer > 0 ? 0.65 : 0.25;
      ctx.strokeStyle = `rgba(246, 185, 77, ${rotAlpha})`;
      ctx.lineWidth = m.rotationFeedbackTimer > 0 ? 1.8 : 1;
      ctx.beginPath();
      ctx.arc(m.x, m.pivotY, 17, visualAngle - Math.PI * 0.65, visualAngle - Math.PI * 0.35);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(m.x, m.pivotY);
    ctx.rotate(visualAngle);

    // Brass mechanical pivot gear behind mirror
    ctx.fillStyle = "#c89d54";
    ctx.beginPath();
    ctx.arc(0, 1, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#7b5c29";
    ctx.lineWidth = 1.2;
    for (let tooth = 0; tooth < 4; tooth++) {
      const ta = (tooth * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ta) * -7.5, 1 + Math.sin(ta) * -7.5);
      ctx.lineTo(Math.cos(ta) * 7.5, 1 + Math.sin(ta) * 7.5);
      ctx.stroke();
    }

    // Mirror backing plate
    ctx.fillStyle = "#3a4b57";
    ctx.beginPath();
    ctx.roundRect(-20, -4, 40, 7, 3);
    ctx.fill();

    // Reflective glass face (aligned along top edge of mirror blade)
    const mirrorGrad = ctx.createLinearGradient(-18, -5, 18, -5);
    mirrorGrad.addColorStop(0, "#a8e6f0");
    mirrorGrad.addColorStop(0.5, m.engaged ? "#fff8d6" : "#dff8fc");
    mirrorGrad.addColorStop(1, "#9ad8e6");
    ctx.fillStyle = mirrorGrad;
    ctx.beginPath();
    ctx.roundRect(-18, -7, 36, 4, 2);
    ctx.fill();

    // Subtle mirror normal aiming tick
    ctx.strokeStyle = m.engaged ? "rgba(255, 232, 150, 0.85)" : "rgba(190, 242, 248, 0.45)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, -24);
    ctx.stroke();

    ctx.restore();

    // Center gimbal pivot node
    ctx.fillStyle = m.engaged ? "#72f5d4" : "#f6b94d";
    ctx.beginPath();
    ctx.arc(m.x, m.pivotY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#18222a";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Angle, mount height & interaction badge
    if (isSelected || isNearby || m.eddyDisturbed) {
      const deg = Math.round(((m.angle * 180) / Math.PI + 360) % 360);
      const label = m.eddyDisturbed
        ? `${m.label} • REPOSITION!`
        : isCarried
          ? `${m.label} • [G] Place on Rock`
          : isNearby
            ? `${m.label} ${deg}° • [Space] Toggle • [G] Move`
            : `${m.label} ${deg}° (Drag to move)`;
      ctx.font = "600 11px 'Consolas', 'Courier New', monospace";
      const textWidth = ctx.measureText(label).width;
      const pillW = textWidth + 14;
      const pillY = m.pivotY - 40;

      ctx.fillStyle = m.eddyDisturbed ? "rgba(42, 14, 18, 0.88)" : "rgba(10, 18, 26, 0.78)";
      ctx.beginPath();
      ctx.roundRect(m.x - pillW / 2, pillY - 10, pillW, 20, 6);
      ctx.fill();

      ctx.strokeStyle = m.eddyDisturbed
        ? "rgba(255, 110, 120, 0.85)"
        : isNearby
          ? "rgba(114, 245, 212, 0.6)"
          : "rgba(246, 185, 77, 0.5)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = m.eddyDisturbed ? "#ff9ca6" : isNearby ? "#b9fff0" : "#ffe6ad";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, m.x, pillY);
    }

    ctx.restore();
  }
}

function renderPlayer(ctx) {
  const player = gameState.player;
  if (!player) return;

  const t = gameState.elapsedTime;
  const bobY = Math.sin(player.bobPhase) * 2.2;
  const drawX = gameState.playerPosition.x;
  const drawY = gameState.playerPosition.y + bobY;

  ctx.save();

  // Hazard or rock-bump aura ring
  if (player.hazardFlashTimer > 0) {
    ctx.strokeStyle = `rgba(90, 228, 255, ${player.hazardFlashTimer * 2})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(drawX, drawY, player.radius + 7, 0, Math.PI * 2);
    ctx.stroke();
  } else if (player.blockedFlashTimer > 0) {
    ctx.strokeStyle = `rgba(246, 185, 77, ${player.blockedFlashTimer * 2.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(drawX, drawY, player.radius + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Soft solar glow
  const glow = ctx.createRadialGradient(drawX, drawY, 2, drawX, drawY, player.radius * 2.1);
  glow.addColorStop(0, "rgba(255, 232, 160, 0.45)");
  glow.addColorStop(1, "rgba(255, 232, 160, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(drawX, drawY, player.radius * 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Rotating outer gimbal ring
  ctx.save();
  ctx.translate(drawX, drawY);
  ctx.rotate(t * 1.1);
  ctx.strokeStyle = "#d9a94e";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, player.radius - 1, 0.25, Math.PI - 0.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, player.radius - 1, Math.PI + 0.25, Math.PI * 2 - 0.25);
  ctx.stroke();
  ctx.restore();

  // Surveyor chassis body
  ctx.fillStyle = "#1f2e3b";
  ctx.beginPath();
  ctx.arc(drawX, drawY, player.radius - 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#f6b94d";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Luminous solar core & directional visor
  ctx.fillStyle = player.inWaterHazard ? "#7df0ff" : "#72f5d4";
  ctx.beginPath();
  ctx.arc(drawX, drawY, 5.5, 0, Math.PI * 2);
  ctx.fill();

  const dirX = Math.cos(player.facingAngle) * 8;
  const dirY = Math.sin(player.facingAngle) * 8;
  ctx.fillStyle = "#fff5d6";
  ctx.beginPath();
  ctx.arc(drawX + dirX, drawY + dirY, 2.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function renderEffects(ctx) {
  ctx.save();

  for (const ring of gameState.effects.pulses) {
    const alpha = Math.max(0, ring.life / ring.maxLife);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  for (const drop of gameState.effects.splashes) {
    const alpha = Math.max(0, drop.life / drop.maxLife);
    ctx.fillStyle = `rgba(195, 248, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, drop.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const pt of gameState.effects.particles || []) {
    const alpha = Math.max(0, pt.life / pt.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function renderHudButton(ctx, btn, hovered, emphasized = false) {
  ctx.fillStyle = btn.primary || emphasized
    ? hovered
      ? "rgba(91, 230, 208, 0.34)"
      : "rgba(91, 230, 208, 0.22)"
    : btn.tone === "accent"
      ? hovered
        ? "rgba(246, 185, 77, 0.32)"
        : "rgba(246, 185, 77, 0.22)"
      : btn.tone === "muted"
        ? hovered
          ? "rgba(255, 125, 125, 0.26)"
          : "rgba(255, 125, 125, 0.14)"
        : hovered
          ? "rgba(42, 74, 96, 0.92)"
          : "rgba(18, 36, 48, 0.86)";
  ctx.beginPath();
  ctx.roundRect(btn.x, btn.y, btn.width, btn.height, 6);
  ctx.fill();

  ctx.strokeStyle =
    btn.primary || emphasized
      ? "#72f5d4"
      : btn.tone === "accent"
        ? "#f6b94d"
        : btn.tone === "muted"
          ? "rgba(255, 138, 138, 0.65)"
          : btn.tone === "good"
            ? "rgba(114, 245, 212, 0.55)"
            : hovered
              ? "#7de8ff"
              : "rgba(148, 184, 208, 0.42)";
  ctx.lineWidth = btn.primary || hovered ? 1.5 : 1.1;
  ctx.stroke();

  ctx.font = "600 11px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = btn.tone === "muted" ? "#ffb4b4" : CONFIG.COLORS.textPrimary;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(btn.label, btn.x + btn.width / 2, btn.y + btn.height / 2 + 0.5);
}

function renderTopHudButtons(ctx) {
  ctx.save();
  const buttons = getHudControlButtons();
  for (const btn of buttons) {
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, btn);
    renderHudButton(ctx, btn, hovered, false);
  }
  ctx.restore();
}

function getDaylightStageName(dp) {
  if (dp < 0.2) return "Dawn";
  if (dp < 0.42) return "Morning";
  if (dp < 0.62) return "Noon";
  if (dp < 0.84) return "Afternoon";
  return "Dusk";
}

function getTideHazardSummary() {
  const eddies = gameState.tideEddies || [];
  if (eddies.length === 0) {
    return { text: "TIDEPOOL HAZARDS: CALM TIDE • NO EDDIES", color: "#72f5d4", alert: false };
  }

  let warningEddy = null;
  let activeCount = 0;
  let soonestCountdown = Infinity;

  for (const eddy of eddies) {
    if (eddy.state === "warning") {
      if (!warningEddy || eddy.warningCountdown < warningEddy.warningCountdown) {
        warningEddy = eddy;
      }
    } else if (eddy.state === "surging" || eddy.state === "blocking") {
      activeCount += 1;
    } else if (eddy.state === "ebbing" && typeof eddy.warningCountdown === "number") {
      soonestCountdown = Math.min(soonestCountdown, eddy.warningCountdown);
    }
  }

  if (warningEddy) {
    const sec = Math.max(1, Math.ceil(warningEddy.warningCountdown || 1));
    return {
      text: `SURGE WARNING: ${warningEddy.routeName || "Tide Route"} in ${sec}s`,
      color: "#ff9b71",
      alert: true,
    };
  }
  if (activeCount > 0) {
    return {
      text: `ROUTE HAZARD: ${activeCount} ${activeCount === 1 ? "route" : "routes"} surging/blocked`,
      color: "#ff7d7d",
      alert: true,
    };
  }
  if (Number.isFinite(soonestCountdown)) {
    return {
      text: `ROUTES CLEAR • Next surge in ${Math.max(1, Math.ceil(soonestCountdown))}s`,
      color: "#7de8ff",
      alert: false,
    };
  }
  return { text: "TIDEPOOL HAZARDS: ACTIVE MONITORING", color: "#7de8ff", alert: false };
}

function renderLeftTelemetryWing(ctx) {
  const x = 12;
  const y = 56;
  const w = 516;
  const h = 84;
  const obj = gameState.levelObjectives;

  ctx.save();
  ctx.fillStyle = "rgba(10, 18, 26, 0.76)";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(125, 232, 255, 0.28)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Row 1: Objective & Status Badge
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.fillText("OBJECTIVE", x + 12, y + 15);

  ctx.font = "600 11.5px 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.fillText(obj.description || "Illuminate solar collectors", x + 76, y + 15, 342);

  const pressureDanger =
    gameState.pressureEnabled &&
    (gameState.pressureTelemetry.zone === "critical" || gameState.pressureTelemetry.zone === "warning");
  const statusLabel = pressureDanger
    ? "HIGH PRESSURE"
    : obj.maintaining && obj.collectorsActivated >= obj.collectorsRequired
      ? "ON TRACK"
      : gameState.dayProgress > 0.16
        ? "NEEDS LIGHT"
        : "ALIGNING";
  const statusColor = pressureDanger
    ? "#ff8484"
    : statusLabel === "ON TRACK"
      ? "#72f5d4"
      : "#ffe08a";

  ctx.textAlign = "right";
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = statusColor;
  ctx.fillText(statusLabel, x + w - 12, y + 15);

  // Row 2: Mirror Node Status Pills (interactive click-to-select)
  ctx.textAlign = "left";
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText("MIRRORS", x + 12, y + 38);

  const pillRects = getHudMirrorPillRects();
  for (let i = 0; i < pillRects.length; i++) {
    const pill = pillRects[i];
    const m = gameState.mirrorNodes[i];
    if (!m) continue;
    const isSel = m.id === gameState.selectedMirrorId;
    const isCarried = m.id === gameState.carryingMirrorId;
    const isHovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, pill);

    ctx.fillStyle = isCarried
      ? "rgba(246, 185, 77, 0.28)"
      : m.eddyDisturbed
        ? "rgba(255, 92, 108, 0.28)"
        : m.receivingLight
          ? "rgba(114, 245, 212, 0.22)"
          : isSel || isHovered
            ? "rgba(125, 232, 255, 0.22)"
            : "rgba(22, 38, 52, 0.85)";
    ctx.beginPath();
    ctx.roundRect(pill.x, pill.y, pill.width, pill.height, 5);
    ctx.fill();

    ctx.strokeStyle = isSel
      ? CONFIG.COLORS.accent
      : m.eddyDisturbed
        ? "#ff6e6e"
        : m.receivingLight
          ? "#72f5d4"
          : "rgba(155, 190, 210, 0.35)";
    ctx.lineWidth = isSel ? 1.6 : 1;
    ctx.stroke();

    const stateTag = isCarried ? "MOV" : m.eddyDisturbed ? "!" : m.receivingLight ? "☀" : "•";
    ctx.textAlign = "center";
    ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
    ctx.fillStyle = isSel ? "#fff4cf" : m.receivingLight ? "#9ffbe4" : CONFIG.COLORS.textPrimary;
    ctx.fillText(`M${i + 1} ${stateTag}`, pill.x + pill.width / 2, pill.y + pill.height / 2 + 0.5);
  }

  // Selected mirror angle readout on right of Row 2
  const selectedMirror = findMirrorById(gameState.selectedMirrorId);
  ctx.textAlign = "right";
  ctx.font = "600 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = selectedMirror ? "#ffe69c" : CONFIG.COLORS.textMuted;
  if (selectedMirror) {
    const deg = Math.round((selectedMirror.angle * 180) / Math.PI);
    const sIdx = gameState.mirrorNodes.findIndex((m) => m.id === selectedMirror.id) + 1;
    ctx.fillText(`M${sIdx}: ${deg >= 0 ? "+" : ""}${deg}°`, x + w - 12, y + 38);
  } else {
    ctx.fillText("Click M1-M6", x + w - 12, y + 38);
  }

  // Row 3: Tidepool Hazard Warning & Safe Pressure Margin
  const hazard = getTideHazardSummary();
  const pulseAlpha = hazard.alert ? 0.65 + 0.35 * Math.sin(gameState.elapsedTime * 7) : 1;
  ctx.fillStyle = hazard.color;
  ctx.globalAlpha = pulseAlpha;
  ctx.beginPath();
  ctx.arc(x + 17, y + 66, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.font = "700 10.5px 'Consolas', 'Courier New', monospace";
  ctx.fillText(hazard.text, x + 27, y + 66, 358);
  ctx.globalAlpha = 1;

  const safePct = Math.round((gameState.currentLevelData?.safePressureRatio ?? 0.75) * 100);
  ctx.textAlign = "right";
  ctx.font = "600 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(
    gameState.pressureEnabled ? `Safe Limit ≤ ${safePct}%` : "Pressure Standby",
    x + w - 12,
    y + 66
  );

  ctx.restore();
}

function renderRightTelemetryWing(ctx) {
  const x = 752;
  const y = 56;
  const w = 516;
  const h = 84;
  const sun = gameState.environment.sun;
  const sunDir = gameState.sunDirection;
  const sunDeg = Math.round(((gameState.sunAngle * 180) / Math.PI + 360) % 360);
  const dp = Math.max(0, Math.min(1, gameState.dayProgress));
  const stage = getDaylightStageName(dp).toUpperCase();

  ctx.save();
  ctx.fillStyle = "rgba(10, 18, 26, 0.76)";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(125, 232, 255, 0.28)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Mini Solar Compass / Position & Direction Dial (left half)
  const dialX = x + 36;
  const dialY = y + 44;
  const dialR = 23;

  ctx.fillStyle = "rgba(16, 32, 46, 0.9)";
  ctx.beginPath();
  ctx.arc(dialX, dialY, dialR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(246, 185, 77, 0.35)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Sky arc inside compass
  ctx.strokeStyle = "rgba(255, 224, 138, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(dialX, dialY + 4, dialR - 6, Math.PI, Math.PI * 2);
  ctx.stroke();

  // Sun marker along sky arc (right-to-left like world sun)
  const arcAngle = Math.PI * 2 - dp * Math.PI;
  const sx = dialX + Math.cos(arcAngle) * (dialR - 6);
  const sy = dialY + 4 + Math.sin(arcAngle) * (dialR - 6);
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Incoming light direction vector arrow from center
  const arrowLen = dialR - 6;
  const ax = dialX + sunDir.x * arrowLen;
  const ay = dialY + sunDir.y * arrowLen;
  ctx.strokeStyle = "#f6b94d";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(dialX - sunDir.x * 6, dialY - sunDir.y * 6);
  ctx.lineTo(ax, ay);
  ctx.stroke();

  ctx.fillStyle = "#fff2c6";
  ctx.beginPath();
  ctx.arc(ax, ay, 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Solar Position & Direction Readout
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.fillText(`SUN TELEMETRY • ${stage}`, x + 68, y + 16);

  ctx.font = "600 10.5px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.fillText(`POS: (${Math.round(sun.x)}, ${Math.round(sun.y)})`, x + 68, y + 34);
  ctx.fillStyle = "#ffe6ad";
  ctx.fillText(`DIR: ${sunDeg}°  [${sunDir.x.toFixed(2)}, ${sunDir.y.toFixed(2)}]`, x + 68, y + 51);
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(
    `INTENSITY ${Math.round((sun.intensity ?? 1) * 100)}%${(gameState.currentLevelData?.sunRefractionAmp ?? 0) > 0 ? " • SWAY" : ""}`,
    x + 68,
    y + 68
  );

  // Vertical divider
  const divX = x + 258;
  ctx.strokeStyle = "rgba(125, 232, 255, 0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(divX, y + 10);
  ctx.lineTo(divX, y + h - 10);
  ctx.stroke();

  // Collectors & Level Progress (right half)
  const colX = divX + 12;
  const obj = gameState.levelObjectives;
  ctx.textAlign = "left";
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = "#72f5d4";
  ctx.fillText(`COLLECTORS (${obj.collectorsActivated}/${obj.collectorsRequired})`, colX, y + 16);

  ctx.textAlign = "right";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(`FPS ${gameState.fps}`, x + w - 12, y + 16);

  // Mini collector illumination cards
  const count = Math.min(5, gameState.collectors.length);
  const chipW = 43;
  const chipH = 29;
  const gap = 5;
  for (let i = 0; i < count; i++) {
    const col = gameState.collectors[i];
    const cx = colX + i * (chipW + gap);
    const cy = y + 26;
    const pct = Math.round((col.illumination || 0) * 100);

    ctx.fillStyle = col.active
      ? "rgba(28, 84, 78, 0.85)"
      : col.isLit
        ? "rgba(74, 62, 28, 0.82)"
        : "rgba(20, 34, 46, 0.88)";
    ctx.beginPath();
    ctx.roundRect(cx, cy, chipW, chipH, 5);
    ctx.fill();

    ctx.strokeStyle = col.active
      ? "#72f5d4"
      : col.isLit
        ? "#f6b94d"
        : "rgba(140, 175, 198, 0.35)";
    ctx.lineWidth = col.active ? 1.4 : 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = "700 9px 'Consolas', 'Courier New', monospace";
    ctx.fillStyle = col.active ? "#9ffbe4" : CONFIG.COLORS.textPrimary;
    ctx.fillText(`C${i + 1}`, cx + chipW / 2, cy + 9);

    ctx.font = "600 9.5px 'Consolas', 'Courier New', monospace";
    ctx.fillStyle = col.active ? "#72f5d4" : col.isLit ? "#ffe08a" : "#b8cad8";
    ctx.fillText(`${pct}%`, cx + chipW / 2, cy + 21);
  }

  ctx.textAlign = "left";
  ctx.font = "600 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(
    `PROGRESS: ${gameState.unlockedLevels.length}/${LEVELS.length} UNLOCKED • ${gameState.completedLevels.length} CLEARED`,
    colX,
    y + 68
  );

  ctx.restore();
}

function renderHud(ctx) {
  ctx.save();
  // Top Unified HUD Bar
  ctx.fillStyle = "rgba(10, 18, 26, 0.78)";
  ctx.beginPath();
  ctx.roundRect(12, 8, CONFIG.WIDTH - 24, 42, 9);
  ctx.fill();
  ctx.strokeStyle = "rgba(125, 232, 255, 0.28)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  const obj = gameState.levelObjectives;
  const levelName = gameState.currentLevelData?.name || "Sheltered Cove";
  const illumPct = Math.round(gameState.illuminationLevel * 100);
  const minPct = Math.round((obj.minIllumination ?? 0.55) * 100);
  const stabilityPct = Math.round((obj.sustainedRatio ?? 1) * 100);
  const dp = Math.max(0, Math.min(1, gameState.dayProgress));
  const dayPct = Math.round(dp * 100);
  const dayStage = getDaylightStageName(dp);

  // 1. Current Level Badge & Title
  ctx.fillStyle = "rgba(114, 245, 212, 0.16)";
  ctx.beginPath();
  ctx.roundRect(20, 13, 62, 17, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(114, 245, 212, 0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = "700 10.5px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = "#72f5d4";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`LVL ${gameState.currentLevel}/${LEVELS.length}`, 51, 21.5);

  ctx.textAlign = "left";
  ctx.font = "700 12.5px 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.fillText(levelName, 88, 21.5, 250);

  // Level Progress Dots (1-5) + Score, Best & Lives
  for (let i = 0; i < LEVELS.length; i++) {
    const lvlId = LEVELS[i].id;
    const dotX = 25 + i * 13;
    const dotY = 39;
    const unlocked = LevelManager.isLevelUnlocked(lvlId);
    const completed = gameState.completedLevels.includes(lvlId);
    const isCurrent = gameState.currentLevel === lvlId;

    ctx.fillStyle = isCurrent
      ? CONFIG.COLORS.accent
      : completed
        ? "#72f5d4"
        : unlocked
          ? "#7de8ff"
          : "rgba(130, 150, 170, 0.32)";
    ctx.beginPath();
    ctx.arc(dotX, dotY, isCurrent ? 4.3 : 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = "600 10.5px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = "#d9e8f5";
  const hearts = `${"♥".repeat(gameState.lives)}${"♡".repeat(Math.max(0, CONFIG.GAMEPLAY.INITIAL_LIVES - gameState.lives))}`;
  ctx.fillText(`SCORE ${gameState.score} • BEST ${gameState.bestScore} • ${hearts}`, 94, 39, 246);

  // 2. Daylight Cycle Progress Bar
  const dayBarX = 352;
  const dayBarW = 228;
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = "#ffe69c";
  ctx.textAlign = "left";
  ctx.fillText(`DAYLIGHT ${dayPct}%`, dayBarX, 19);
  ctx.textAlign = "right";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(dayStage, dayBarX + dayBarW, 19);

  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.beginPath();
  ctx.roundRect(dayBarX, 30, dayBarW, 9, 4);
  ctx.fill();

  const dayGrad = ctx.createLinearGradient(dayBarX, 0, dayBarX + dayBarW, 0);
  dayGrad.addColorStop(0, "#f4be95");
  dayGrad.addColorStop(0.5, "#ffe48f");
  dayGrad.addColorStop(1, "#f28e63");
  ctx.fillStyle = dayGrad;
  if (dp > 0.01) {
    ctx.beginPath();
    ctx.roundRect(dayBarX, 30, Math.max(6, dayBarW * dp), 9, 4);
    ctx.fill();
  }
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(dayBarX + dayBarW * dp, 34.5, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // 3. Collector Illumination Percentage & Stability Bar
  const illumBarX = 598;
  const illumBarW = 266;
  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = obj.maintaining ? "#72f5d4" : gameState.dayProgress > 0.16 ? "#ff9d8f" : "#ffe6ad";
  ctx.textAlign = "left";
  ctx.fillText(`ILLUMINATION ${illumPct}%`, illumBarX, 19);
  ctx.textAlign = "right";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.fillText(`MIN ${minPct}% • STAB ${stabilityPct}%`, illumBarX + illumBarW, 19);

  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.beginPath();
  ctx.roundRect(illumBarX, 30, illumBarW, 9, 4);
  ctx.fill();

  const illumRatio = Math.max(0, Math.min(1, gameState.illuminationLevel));
  ctx.fillStyle = obj.maintaining ? "#5be6d0" : "#f6b94d";
  if (illumRatio > 0.01) {
    ctx.beginPath();
    ctx.roundRect(illumBarX, 30, Math.max(6, illumBarW * illumRatio), 9, 4);
    ctx.fill();
  }
  const minTickX = illumBarX + illumBarW * (obj.minIllumination ?? 0.55);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(minTickX, 28);
  ctx.lineTo(minTickX, 41);
  ctx.stroke();

  // 4. Top-Right Interactive Controls (Pause/Resume, Restart, Sound, Levels)
  renderTopHudButtons(ctx);

  // 5. Left, Center, and Right Telemetry Wings
  renderLeftTelemetryWing(ctx);
  renderCentralPressureGauge(ctx);
  renderRightTelemetryWing(ctx);

  if (gameState.tutorialProgress.active && gameState.mode === "playing") {
    renderTutorialCoachCard(ctx);
  }

  // Bottom unobtrusive control bar
  ctx.fillStyle = "rgba(10, 18, 26, 0.58)";
  ctx.beginPath();
  ctx.roundRect(CONFIG.WIDTH / 2 - 530, CONFIG.HEIGHT - 30, 1060, 22, 6);
  ctx.fill();
  ctx.font = "11px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.textAlign = "center";
  ctx.fillText(
    "[WASD/Arrows] Move  •  [Click/1-6/Tab] Mirror  •  [Drag/G] Reposition  •  [Q/E] Rotate  •  [C] Link  •  [V] Vent  •  [P] Pause  •  [N] Sound  •  [M] Levels",
    CONFIG.WIDTH / 2,
    CONFIG.HEIGHT - 19
  );

  // Transient status banner for interactions & water/rock warnings
  if (gameState.statusBanner.timer > 0 && gameState.statusBanner.text) {
    const alpha = Math.min(1, gameState.statusBanner.timer * 2);
    const text = gameState.statusBanner.text;
    ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
    const w = ctx.measureText(text).width + 28;
    const x = CONFIG.WIDTH / 2 - w / 2;
    const y = 144;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(10, 18, 26, 0.8)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, 28, 8);
    ctx.fill();

    const toneColor =
      gameState.statusBanner.tone === "warn"
        ? "#7de8ff"
        : gameState.statusBanner.tone === "success"
          ? "#72f5d4"
          : CONFIG.COLORS.accent;
    ctx.strokeStyle = toneColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = CONFIG.COLORS.textPrimary;
    ctx.textAlign = "center";
    ctx.fillText(text, CONFIG.WIDTH / 2, y + 14);
  }

  ctx.restore();
}

function renderCentralPressureGauge(ctx) {
  const telemetry = gameState.pressureTelemetry;
  const enabled = gameState.pressureEnabled;
  const zone = enabled ? telemetry.zone : "calm";
  const needleRatio = enabled ? Math.max(0, Math.min(1, telemetry.displayNeedle)) : 0;

  // Screen-edge warning vignette when pressure enters Critical Redline
  if (enabled && zone === "critical" && gameState.mode === "playing") {
    const pulse = 0.14 + Math.sin(telemetry.pulsePhase) * 0.08;
    const edgeGrad = ctx.createRadialGradient(
      CONFIG.WIDTH / 2,
      CONFIG.HEIGHT / 2,
      CONFIG.WIDTH * 0.34,
      CONFIG.WIDTH / 2,
      CONFIG.HEIGHT / 2,
      CONFIG.WIDTH * 0.68
    );
    edgeGrad.addColorStop(0, "rgba(255, 68, 88, 0)");
    edgeGrad.addColorStop(1, `rgba(255, 68, 88, ${pulse})`);
    ctx.save();
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    ctx.restore();
  }

  const shakeX = zone === "critical" ? Math.sin(telemetry.pulsePhase * 5) * 1.8 : 0;
  const shakeY = zone === "critical" ? Math.cos(telemetry.pulsePhase * 6) * 1.2 : 0;

  const panelW = 186;
  const panelH = 84;
  const panelX = CONFIG.WIDTH / 2 - panelW / 2 + shakeX;
  const panelY = 56 + shakeY;
  const cx = panelX + panelW / 2;
  const cy = panelY + 54;
  const radius = 38;

  const zoneColor =
    zone === "critical"
      ? "#ff5c6c"
      : zone === "warning"
        ? "#f6b94d"
        : zone === "safe"
          ? "#5be6d0"
          : "#78c8be";

  ctx.save();

  // Backing instrument bezel
  ctx.fillStyle = "rgba(10, 18, 26, 0.76)";
  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelW, panelH, 12);
  ctx.fill();

  const borderAlpha =
    zone === "critical"
      ? 0.55 + Math.sin(telemetry.pulsePhase) * 0.35
      : zone === "warning"
        ? 0.55
        : 0.35;
  ctx.strokeStyle =
    zone === "critical"
      ? `rgba(255, 92, 108, ${borderAlpha})`
      : zone === "warning"
        ? `rgba(246, 185, 77, ${borderAlpha})`
        : "rgba(91, 230, 208, 0.35)";
  ctx.lineWidth = zone === "critical" ? 2 : 1.3;
  ctx.stroke();

  // Semicircular Safe (0-55%), Warning (55-80%), and Critical Redline (80-100%) zones
  const startA = Math.PI;
  const endA = Math.PI * 2;
  const safeEnd = startA + Math.PI * 0.55;
  const warnEnd = startA + Math.PI * 0.8;

  ctx.lineCap = "butt";
  ctx.lineWidth = 7;

  // Safe zone arc
  ctx.strokeStyle = "rgba(91, 230, 208, 0.35)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startA, safeEnd);
  ctx.stroke();

  // Warning zone arc
  ctx.strokeStyle = "rgba(246, 185, 77, 0.42)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, safeEnd, warnEnd);
  ctx.stroke();

  // Critical Redline zone arc
  ctx.strokeStyle =
    zone === "critical"
      ? `rgba(255, 92, 108, ${0.7 + Math.sin(telemetry.pulsePhase) * 0.28})`
      : "rgba(255, 92, 108, 0.45)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, warnEnd, endA);
  ctx.stroke();

  // Active pressure sweep arc
  if (needleRatio > 0.005) {
    ctx.strokeStyle = zoneColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startA, startA + Math.PI * needleRatio);
    ctx.stroke();
  }

  // Animated dial needle & luminous tip flare
  const needleAngle = startA + Math.PI * needleRatio;
  const nx = cx + Math.cos(needleAngle) * (radius - 4);
  const ny = cy + Math.sin(needleAngle) * (radius - 4);
  ctx.strokeStyle = "#f4f7fb";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(nx, ny);
  ctx.stroke();

  if (enabled && needleRatio > 0.08) {
    ctx.fillStyle = zoneColor;
    ctx.beginPath();
    ctx.arc(nx, ny, zone === "critical" ? 3.4 + Math.sin(telemetry.pulsePhase) * 0.8 : 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Center pivot hub
  ctx.fillStyle = zoneColor;
  ctx.beginPath();
  ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
  ctx.fill();

  // Digital readout & zone indicator
  const pctText = enabled ? `${Math.round((gameState.pressureGauge / gameState.pressureLimit) * 100)}%` : "CALM";
  const zoneLabel =
    zone === "critical"
      ? "CRITICAL REDLINE"
      : zone === "warning"
        ? "WARNING"
        : zone === "safe"
          ? "SAFE"
          : "TUTORIAL CALM";

  ctx.font = "700 10px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = zoneColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(zoneLabel, cx, panelY + 11);

  ctx.font = "700 11px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = "#f4f7fb";
  ctx.textAlign = "left";
  ctx.fillText(pctText, panelX + 10, cy - 2);

  // Net pressure trend arrow (+ strain / - recovery)
  const rate = telemetry.netRate;
  ctx.textAlign = "right";
  if (enabled) {
    const rateArrow = rate > 0.4 ? `▲+${rate.toFixed(1)}` : rate < -0.4 ? `▼${rate.toFixed(1)}` : "• 0.0";
    ctx.fillStyle = rate > 0.4 ? "#ff8b94" : rate < -0.4 ? "#72f5d4" : "#c5d6e6";
    ctx.fillText(rateArrow, panelX + panelW - 10, cy - 2);
  } else {
    ctx.fillStyle = "#72f5d4";
    ctx.fillText("STABLE", panelX + panelW - 10, cy - 2);
  }

  // Strain or recovery cause footer inside bezel
  ctx.font = "600 9px 'Consolas', 'Courier New', monospace";
  ctx.textAlign = "center";
  if (!enabled) {
    ctx.fillStyle = "#9de8db";
    ctx.fillText("Pressure system on standby", cx, panelY + panelH - 11);
  } else if (telemetry.strainReasons.length > 0 && rate > 0.3) {
    ctx.fillStyle = zone === "critical" ? "#ffb3bb" : "#ffe09a";
    ctx.fillText(`STRAIN: ${telemetry.strainReasons.join(" • ")}`, cx, panelY + panelH - 11);
  } else {
    ctx.fillStyle = "#8efbe2";
    ctx.fillText(
      gameState.pressureGauge > 1 ? "RECOVERING • [V] Vent" : "OPTIMAL LOAD",
      cx,
      panelY + panelH - 11
    );
  }

  ctx.restore();
}

function renderTutorialCoachCard(ctx) {
  const tp = gameState.tutorialProgress;
  const obj = gameState.levelObjectives;
  const steps = [
    {
      done: tp.hasSelectedMirror,
      text: "Click a mirror or press [1]/[2]/[Tab] to select",
    },
    {
      done: tp.hasRotatedMirror,
      text: "Hold [Q]/[E] to rotate mirror angle toward sun",
    },
    {
      done: tp.hasIlluminatedCollector,
      text: "Aim reflected beam onto a moving collector",
    },
    {
      done: obj.maintaining && obj.collectorsActivated >= obj.collectorsRequired,
      text: `Keep collectors lit until dusk (${Math.round(gameState.dayProgress * 100)}%)`,
    },
  ];

  const cardX = 12;
  const cardY = 146;
  const cardW = 348;
  const cardH = 98;

  ctx.save();
  ctx.fillStyle = "rgba(10, 18, 26, 0.74)";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 8);
  ctx.fill();

  ctx.strokeStyle = "rgba(246, 185, 77, 0.45)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("TUTORIAL GUIDE • SHELTERED COVE", cardX + 12, cardY + 15);

  ctx.font = "11px 'Consolas', 'Courier New', monospace";
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const rowY = cardY + 35 + i * 18;
    ctx.fillStyle = step.done ? "#72f5d4" : "#d8e4f0";
    ctx.fillText(`${step.done ? "[✓]" : "[ ]"} ${step.text}`, cardX + 12, rowY);
  }
  ctx.restore();
}

function renderTitleOverlay(ctx) {
  ctx.save();
  const backdrop = ctx.createRadialGradient(
    CONFIG.WIDTH / 2,
    CONFIG.HEIGHT * 0.42,
    110,
    CONFIG.WIDTH / 2,
    CONFIG.HEIGHT * 0.5,
    680
  );
  backdrop.addColorStop(0, "rgba(10, 22, 34, 0.52)");
  backdrop.addColorStop(1, "rgba(5, 10, 18, 0.84)");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  const cardW = 540;
  const cardH = 382;
  const cardX = CONFIG.WIDTH / 2 - cardW / 2;
  const cardY = 148;

  ctx.fillStyle = "rgba(10, 22, 34, 0.88)";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(246, 185, 77, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Solar crest emblem
  const pulse = Math.sin(gameState.elapsedTime * 2.5) * 2.2;
  ctx.fillStyle = "rgba(255, 224, 138, 0.16)";
  ctx.beginPath();
  ctx.arc(CONFIG.WIDTH / 2, cardY + 52, 24 + pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.arc(CONFIG.WIDTH / 2, cardY + 52, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f4f7fb";
  ctx.font = "800 34px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("HALCYON HELIOSTAT", CONFIG.WIDTH / 2, cardY + 104);

  ctx.fillStyle = "#72f5d4";
  ctx.font = "600 13px 'Consolas', 'Courier New', monospace";
  ctx.fillText("SHELTERED COVE SOLAR OBSERVATORY", CONFIG.WIDTH / 2, cardY + 132);

  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    `5 Tidepool Levels  •  Unlocked: ${gameState.unlockedLevels.length}/${LEVELS.length}  •  Completed: ${gameState.completedLevels.length}/${LEVELS.length}  •  Best: ${gameState.bestScore}`,
    CONFIG.WIDTH / 2,
    cardY + 168
  );

  for (const btn of getTitleScreenButtons()) {
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, btn);
    renderHudButton(ctx, btn, hovered, Boolean(btn.primary));
  }

  ctx.fillStyle = "rgba(197, 214, 230, 0.78)";
  ctx.font = "11.5px 'Consolas', 'Courier New', monospace";
  ctx.fillText(
    "Press [Enter] Play  •  [M] Level Select  •  [H] Tutorial Guide  •  [N] Sound",
    CONFIG.WIDTH / 2,
    cardY + cardH - 18
  );
  ctx.restore();
}

function renderTutorialModalOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(6, 12, 20, 0.84)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  const cardW = 720;
  const cardH = 496;
  const cardX = CONFIG.WIDTH / 2 - cardW / 2;
  const cardY = 112;

  ctx.fillStyle = "rgba(12, 26, 38, 0.96)";
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 14);
  ctx.fill();
  ctx.strokeStyle = "rgba(114, 245, 212, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#72f5d4";
  ctx.font = "700 24px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("OBSERVATORY GUIDE & CONTROLS", CONFIG.WIDTH / 2, cardY + 34);

  const leftX = cardX + 32;
  const rightX = cardX + 378;
  ctx.textAlign = "left";

  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.font = "700 13px 'Consolas', 'Courier New', monospace";
  ctx.fillText("CONTROLS", leftX, cardY + 76);

  const controlRows = [
    ["WASD / Arrows", "Move across dry rock ledges"],
    ["Click / 1-6 / Tab", "Select mirror node"],
    ["Q / E (+Shift)", "Rotate mirror angle (fine)"],
    ["Drag / G Key", "Reposition mirror on dry rock"],
    ["Z / X", "Adjust mirror mount height"],
    ["Space / F", "Toggle nearby mirror on/off"],
    ["C Key", "Toggle mirror relay connections"],
    ["V Key", "Vent system pressure (dry rock)"],
    ["P / R / N / M", "Pause / Restart / Sound / Levels"],
  ];

  ctx.font = "12px 'Consolas', 'Courier New', monospace";
  controlRows.forEach(([key, desc], idx) => {
    const ry = cardY + 106 + idx * 32;
    ctx.fillStyle = "#ffe69c";
    ctx.fillText(key, leftX, ry);
    ctx.fillStyle = CONFIG.COLORS.textPrimary;
    ctx.font = "12px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(desc, leftX + 132, ry);
    ctx.font = "12px 'Consolas', 'Courier New', monospace";
  });

  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.font = "700 13px 'Consolas', 'Courier New', monospace";
  ctx.fillText("HOW TO COMPLETE LEVELS", rightX, cardY + 76);

  const guideLines = [
    "1. Track the Moving Sun",
    "   Sunlight direction shifts continuously from dawn",
    "   to dusk. Keep engaged mirrors angled to reflect",
    "   beams onto moving solar collectors.",
    "",
    "2. Illuminate Collectors Before Dusk",
    "   Hold target illumination % and keep required",
    "   collectors active until the daylight cycle ends.",
    "",
    "3. Manage the Central Pressure Gauge",
    "   Avoid misaligned mounts, saturated collector",
    "   overloads, and surging eddies. Stand on dry rock",
    "   and press [V] or un-engage surplus nodes to vent.",
    "",
    "4. Navigate Receding Moon-Tide Eddies",
    "   Watch amber surge warnings before causeways",
    "   flood, and relocate disturbed mirror mounts.",
  ];

  ctx.font = "12px 'Segoe UI', system-ui, sans-serif";
  guideLines.forEach((line, idx) => {
    const isHeading = /^[1-4]\./.test(line);
    ctx.fillStyle = isHeading ? "#72f5d4" : "#c8d9e8";
    ctx.font = isHeading ? "700 12.5px 'Segoe UI', system-ui, sans-serif" : "12px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(line, rightX, cardY + 106 + idx * 19.5);
  });

  const closeBtn = { id: "close_tutorial", label: "Back [Esc / H]", x: CONFIG.WIDTH / 2 - 90, y: 556, width: 180, height: 34, primary: true };
  const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, closeBtn);
  renderHudButton(ctx, closeBtn, hovered, true);
  ctx.restore();
}

function renderPauseOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(7, 11, 18, 0.72)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  const boxW = 328;
  const boxH = 344;
  const boxX = CONFIG.WIDTH / 2 - boxW / 2;
  const boxY = CONFIG.HEIGHT / 2 - 134;

  ctx.fillStyle = "rgba(12, 24, 34, 0.94)";
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 14);
  ctx.fill();
  ctx.strokeStyle = "rgba(246, 185, 77, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.font = "700 26px 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PAUSED", CONFIG.WIDTH / 2, boxY + 32);

  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "12px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    `Level ${gameState.currentLevel}/${LEVELS.length} • ${gameState.currentLevelData?.name || ""}`,
    CONFIG.WIDTH / 2,
    boxY + 60
  );

  for (const btn of getPauseOverlayButtons()) {
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, btn);
    renderHudButton(ctx, btn, hovered, Boolean(btn.primary));
  }

  renderTopHudButtons(ctx);
  ctx.restore();
}

function renderLevelSelectOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(7, 14, 22, 0.82)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#72f5d4";
  ctx.font = "700 28px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("COVE HELIOSTAT LEVELS", CONFIG.WIDTH / 2, 92);

  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    `Session Progress Saved  •  Unlocked: ${gameState.unlockedLevels.length}/${LEVELS.length}  •  Completed: ${gameState.completedLevels.length}/${LEVELS.length}  •  Best Score: ${gameState.bestScore}`,
    CONFIG.WIDTH / 2,
    126
  );

  const rects = getLevelSelectCardRects();
  for (let i = 0; i < LEVELS.length; i++) {
    const lvl = LEVELS[i];
    const rect = rects[i];
    const unlocked = LevelManager.isLevelUnlocked(lvl.id);
    const completed = gameState.completedLevels.includes(lvl.id);
    const isCurrent = gameState.currentLevel === lvl.id;
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, rect);

    ctx.fillStyle = !unlocked
      ? "rgba(18, 26, 36, 0.72)"
      : isCurrent
        ? "rgba(22, 68, 76, 0.9)"
        : hovered
          ? "rgba(24, 52, 66, 0.88)"
          : "rgba(14, 30, 42, 0.86)";
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 10);
    ctx.fill();

    ctx.strokeStyle = !unlocked
      ? "rgba(130, 150, 170, 0.25)"
      : isCurrent
        ? "#72f5d4"
        : completed
          ? "#5be6d0"
          : "rgba(125, 232, 255, 0.45)";
    ctx.lineWidth = isCurrent ? 2 : 1.2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = unlocked ? CONFIG.COLORS.textPrimary : "#7f92a3";
    ctx.font = "700 15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(`${lvl.id}. ${lvl.name}`, rect.x + 16, rect.y + 22);

    ctx.fillStyle = unlocked ? "#b9d7e3" : "#677887";
    ctx.font = "12px 'Segoe UI', system-ui, sans-serif";
    const pressureText = lvl.pressureEnabled === false ? "No Pressure" : `Max Pressure ${lvl.pressureLimit}`;
    const eddyText = lvl.tideEddies.length === 0 ? "Calm Tide" : `${lvl.tideEddies.length} Eddies`;
    ctx.fillText(
      `${lvl.mirrorNodes.length} Mirrors  •  ${lvl.collectors.length} Collectors  •  ${pressureText}  •  ${eddyText}`,
      rect.x + 16,
      rect.y + 44
    );

    ctx.textAlign = "right";
    ctx.font = "700 12px 'Consolas', 'Courier New', monospace";
    if (!unlocked) {
      ctx.fillStyle = "#8a9aa8";
      ctx.fillText("LOCKED", rect.x + rect.width - 16, rect.y + 33);
    } else if (completed) {
      ctx.fillStyle = "#72f5d4";
      ctx.fillText(isCurrent ? "ACTIVE • CLEARED" : "COMPLETED", rect.x + rect.width - 16, rect.y + 33);
    } else {
      ctx.fillStyle = isCurrent ? "#ffe69c" : "#7de8ff";
      ctx.fillText(isCurrent ? "ACTIVE" : "UNLOCKED", rect.x + rect.width - 16, rect.y + 33);
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Click a card or press [1-5] to load an unlocked level  •  [M] or [Esc] to return", CONFIG.WIDTH / 2, 574);

  const closeBtn = { id: "close_levels", label: "Back [Esc / M]", x: CONFIG.WIDTH / 2 - 90, y: 598, width: 180, height: 32 };
  const closeHovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, closeBtn);
  renderHudButton(ctx, closeBtn, closeHovered, false);
  ctx.restore();
}

function renderLevelCompleteOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(7, 14, 22, 0.78)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  const hasNext = gameState.currentLevelIndex + 1 < LEVELS.length;
  const nextLevelNum = gameState.currentLevel + 1;

  if (!hasNext) {
    // Final Grand Completion Screen (All 5 Levels Mastered)
    const boxW = 540;
    const boxH = 316;
    const boxX = CONFIG.WIDTH / 2 - boxW / 2;
    const boxY = CONFIG.HEIGHT / 2 - 144;

    ctx.fillStyle = "rgba(10, 26, 36, 0.94)";
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffe08a";
    ctx.font = "800 30px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("SOLSTICE OBSERVATORY MASTERED!", CONFIG.WIDTH / 2, boxY + 46);

    ctx.fillStyle = "#72f5d4";
    ctx.font = "600 15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("All Five Tidepool Heliostat Stages Completed", CONFIG.WIDTH / 2, boxY + 80);

    // Level 1-5 completion badges
    for (let i = 0; i < LEVELS.length; i++) {
      const bx = CONFIG.WIDTH / 2 - 110 + i * 55;
      const by = boxY + 122;
      const cleared = gameState.completedLevels.includes(LEVELS[i].id);
      ctx.fillStyle = cleared ? "rgba(114, 245, 212, 0.24)" : "rgba(40, 56, 72, 0.6)";
      ctx.beginPath();
      ctx.arc(bx, by, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = cleared ? "#72f5d4" : "#6c8296";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = cleared ? "#9ffbe4" : "#9db1c4";
      ctx.font = "700 12px 'Consolas', 'Courier New', monospace";
      ctx.fillText(`L${i + 1}`, bx, by + 0.5);
    }

    ctx.fillStyle = CONFIG.COLORS.textPrimary;
    ctx.font = "600 16px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(
      `Final Score: ${gameState.score}  •  Session Best: ${gameState.bestScore}`,
      CONFIG.WIDTH / 2,
      boxY + 168
    );

    ctx.fillStyle = CONFIG.COLORS.textMuted;
    ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(
      `Stability: ${Math.round((gameState.levelObjectives.sustainedRatio ?? 1) * 100)}%  •  Remaining Lives: ${gameState.lives}/${CONFIG.GAMEPLAY.INITIAL_LIVES}`,
      CONFIG.WIDTH / 2,
      boxY + 196
    );
  } else {
    ctx.fillStyle = "#72f5d4";
    ctx.font = "700 34px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`LEVEL ${gameState.currentLevel} COMPLETE`, CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 48);

    ctx.fillStyle = "#ffe69c";
    ctx.font = "600 18px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(
      `Level ${nextLevelNum} Unlocked: ${LEVELS[gameState.currentLevelIndex + 1].name}`,
      CONFIG.WIDTH / 2,
      CONFIG.HEIGHT / 2 - 10
    );

    ctx.fillStyle = CONFIG.COLORS.textPrimary;
    ctx.font = "15px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(
      `Score: ${gameState.score}  •  Session Best: ${gameState.bestScore}  •  Stability: ${Math.round((gameState.levelObjectives.sustainedRatio ?? 1) * 100)}%`,
      CONFIG.WIDTH / 2,
      CONFIG.HEIGHT / 2 + 24
    );

    ctx.fillStyle = CONFIG.COLORS.textMuted;
    ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("Choose an action below or press Enter / R / M", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 56);
  }

  for (const btn of getEndOverlayButtons()) {
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, btn);
    renderHudButton(ctx, btn, hovered, Boolean(btn.primary));
  }
  renderTopHudButtons(ctx);
  ctx.restore();
}

function renderGameOverOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(12, 8, 14, 0.8)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  ctx.fillStyle = "#ff7d7d";
  ctx.font = "700 34px 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("OBSERVATORY OVERLOAD", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 42);

  ctx.fillStyle = "#ffd1a6";
  ctx.font = "600 15px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    gameState.failureReason || `Level ${gameState.currentLevel} Interrupted`,
    CONFIG.WIDTH / 2,
    CONFIG.HEIGHT / 2 - 8
  );

  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.font = "15px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText(
    `Score: ${gameState.score}  •  Session Best: ${gameState.bestScore}  •  Level ${gameState.currentLevel}/${LEVELS.length}`,
    CONFIG.WIDTH / 2,
    CONFIG.HEIGHT / 2 + 24
  );

  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Press [R] Retry Level, [Enter] New Run, or choose below", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 56);

  for (const btn of getEndOverlayButtons()) {
    const hovered = Collision.pointInRect(Input.pointer.x, Input.pointer.y, btn);
    renderHudButton(ctx, btn, hovered, Boolean(btn.primary));
  }
  renderTopHudButtons(ctx);
  ctx.restore();
}

/* ============================================================================
 * 8. GAME LOOP & FRAME-RATE MANAGEMENT
 * ========================================================================== */

function updateFpsCounter(rawDt) {
  gameState.frameCount += 1;
  gameState.fpsSampleTimer += rawDt;

  if (gameState.fpsSampleTimer >= 0.5) {
    gameState.fps = Math.round(gameState.frameCount / gameState.fpsSampleTimer);
    gameState.frameCount = 0;
    gameState.fpsSampleTimer = 0;
  }
}

function gameLoop(timestamp) {
  if (!gameState.running) return;

  if (gameState.lastTimestamp === 0) {
    gameState.lastTimestamp = timestamp;
  }

  const rawElapsedMs = timestamp - gameState.lastTimestamp;

  // Frame-rate cap support for high-refresh displays (e.g., 120Hz/144Hz)
  if (rawElapsedMs >= CONFIG.MIN_FRAME_TIME - 0.5) {
    const rawDt = rawElapsedMs / 1000;
    const dt = Math.min(rawDt, CONFIG.MAX_DT);

    gameState.lastTimestamp = timestamp;
    gameState.dt = dt;

    updateFpsCounter(rawDt);

    update(dt);
    checkCollisions();
    render(Display.ctx);
    resetFrameInput();
  }

  gameState.rafId = window.requestAnimationFrame(gameLoop);
}

function startGameLoop() {
  if (gameState.running) return;
  gameState.running = true;
  gameState.lastTimestamp = 0;
  gameState.rafId = window.requestAnimationFrame(gameLoop);
}

function initGame() {
  initCanvas("game-canvas");
  initInput();
  const startIndex = LevelManager.loadSessionProgress();
  LevelManager.loadLevel(startIndex);
  gameState.transitionAlpha = 0.6;
  gameState.mode = "title";
  startGameLoop();
}

window.addEventListener("DOMContentLoaded", initGame);
