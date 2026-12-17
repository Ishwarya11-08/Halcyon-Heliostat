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
    INTERACT_RADIUS: 82,
    ROTATE_SPEED: 1.85,
    FINE_ROTATE_SPEED: 0.55,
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

const GameState = {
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

  // Level Management
  currentLevelIndex: 0,
  currentLevel: null,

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

  // World Entities (populated per level)
  player: null,
  heliostats: [],
  selectedHeliostatId: null,
  hoveredHeliostatId: null,
  nearbyHeliostatId: null,
  waterHazards: {
    pools: [],
    channels: [],
  },
  effects: {
    splashes: [],
    pulses: [],
  },
  statusBanner: {
    text: "",
    timer: 0,
    tone: "info", // "info" | "warn" | "success"
  },
  entities: [],
  colliders: [],
};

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

function onKeyDown(event) {
  const code = event.code;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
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

function createShelteredCoveLevel() {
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

  // Heliostat stations mounted across accessible rocky platforms
  const heliostats = [
    {
      id: "heliostat-west-cliff",
      name: "West Cliff Mirror",
      x: 78,
      y: 280,
      pivotOffsetY: -24,
      angle: -Math.PI * 0.2,
      engaged: false,
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
    {
      id: "heliostat-west-outcrop",
      name: "West Outcrop Mirror",
      x: 470,
      y: 513,
      pivotOffsetY: -24,
      angle: -Math.PI * 0.35,
      engaged: false,
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
    {
      id: "heliostat-central-arch",
      name: "Central Arch Mirror",
      x: 640,
      y: 441,
      pivotOffsetY: -26,
      angle: -Math.PI * 0.5,
      engaged: true,
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
    {
      id: "heliostat-east-terrace",
      name: "East Terrace Mirror",
      x: 868,
      y: 492,
      pivotOffsetY: -24,
      angle: -Math.PI * 0.65,
      engaged: false,
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
    {
      id: "heliostat-east-cliff",
      name: "East Headland Mirror",
      x: 1212,
      y: 256,
      pivotOffsetY: -24,
      angle: -Math.PI * 0.8,
      engaged: false,
      minAngle: -Math.PI * 0.92,
      maxAngle: Math.PI * 0.92,
    },
  ];

  const playerSpawn = { x: 640, y: 344 };

  return {
    id: 1,
    name: "Sheltered Cove Tidepools",
    sun: { x: 940, y: 132, radius: 44 },
    clouds,
    platforms,
    pools,
    channels,
    reflectiveSurfaces,
    vegetation,
    ambientMotes,
    heliostats,
    playerSpawn,
    entities: [],
  };
}

const LEVELS = [createShelteredCoveLevel()];

const LevelManager = {
  getTotalLevels() {
    return LEVELS.length;
  },

  loadLevel(index) {
    const safeIndex = Math.max(0, Math.min(index, LEVELS.length - 1));
    const levelDef = LEVELS[safeIndex];

    GameState.currentLevelIndex = safeIndex;
    GameState.currentLevel = levelDef;

    GameState.environment = {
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

    GameState.heliostats = levelDef.heliostats.map((h) => ({
      ...h,
      pivotY: h.y + h.pivotOffsetY,
    }));
    GameState.selectedHeliostatId = GameState.heliostats.length > 0 ? GameState.heliostats[2]?.id || GameState.heliostats[0].id : null;
    GameState.hoveredHeliostatId = null;
    GameState.nearbyHeliostatId = null;

    const spawn = levelDef.playerSpawn || { x: CONFIG.WIDTH / 2, y: CONFIG.HEIGHT / 2 };
    GameState.player = {
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      radius: CONFIG.PLAYER.RADIUS,
      facingAngle: 0,
      lastSafeX: spawn.x,
      lastSafeY: spawn.y,
      inWaterHazard: false,
      hazardFlashTimer: 0,
      blockedFlashTimer: 0,
      bobPhase: 0,
    };

    GameState.waterHazards = {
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

    GameState.effects = {
      splashes: [],
      pulses: [],
    };
    GameState.statusBanner = { text: "", timer: 0, tone: "info" };

    GameState.entities = levelDef.entities.map((entity) => ({ ...entity }));
    GameState.colliders = levelDef.platforms.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      points: p.points ? p.points.map((pt) => ({ ...pt })) : null,
    }));

    GameState.mode = "playing";
  },

  resetLevel() {
    this.loadLevel(GameState.currentLevelIndex);
  },

  nextLevel() {
    if (GameState.currentLevelIndex + 1 < LEVELS.length) {
      this.loadLevel(GameState.currentLevelIndex + 1);
      return true;
    }
    return false;
  },
};

/* ============================================================================
 * 5. UPDATE & SIMULATION
 * ========================================================================== */

function update(dt) {
  if (wasKeyPressed("KeyP") || wasKeyPressed("Escape")) {
    GameState.paused = !GameState.paused;
    GameState.mode = GameState.paused ? "paused" : "playing";
  }

  if (wasKeyPressed("KeyR")) {
    LevelManager.resetLevel();
  }

  if (GameState.paused) {
    return;
  }

  GameState.elapsedTime += dt;

  // Drift sky clouds gently across the sheltered cove horizon
  for (const cloud of GameState.environment.clouds) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > CONFIG.WIDTH + 140) {
      cloud.x = -140;
    }
  }

  // Drift sunlit coastal sea-mist motes
  for (const mote of GameState.environment.ambientMotes) {
    mote.x += mote.speedX * dt;
    if (mote.x > CONFIG.WIDTH + 20) {
      mote.x = -20;
    }
  }

  for (const entity of GameState.entities) {
    if (typeof entity.update === "function") {
      entity.update(dt, GameState, Input);
    }
  }

  updatePlayerMovement(dt);
  updateHeliostatControls(dt);
  updateEffects(dt);
}

function updatePlayerMovement(dt) {
  const player = GameState.player;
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
}

function findHeliostatById(id) {
  if (!id) return null;
  return GameState.heliostats.find((h) => h.id === id) || null;
}

function updateHeliostatControls(dt) {
  const player = GameState.player;
  const ptr = Input.pointer;

  // 1. Mouse-based hover and selection
  let hovered = null;
  let bestHoverDist = CONFIG.HELIOSTAT.HIT_RADIUS;
  for (const h of GameState.heliostats) {
    const d = Math.hypot(ptr.x - h.x, ptr.y - h.pivotY);
    if (d <= bestHoverDist) {
      bestHoverDist = d;
      hovered = h;
    }
  }
  GameState.hoveredHeliostatId = hovered ? hovered.id : null;

  if (ptr.justPressed) {
    if (hovered) {
      GameState.selectedHeliostatId = hovered.id;
      spawnPulseEffect(hovered.x, hovered.pivotY, CONFIG.COLORS.accent);
      setStatusBanner(`Selected ${hovered.name}`, "info", 1.8);
    } else {
      GameState.selectedHeliostatId = null;
    }
  }

  // 2. Proximity detection for player character moving between stations
  let nearby = null;
  if (player) {
    let bestPlayerDist = CONFIG.HELIOSTAT.INTERACT_RADIUS;
    for (const h of GameState.heliostats) {
      const d = Math.hypot(player.x - h.x, player.y - h.pivotY);
      if (d <= bestPlayerDist) {
        bestPlayerDist = d;
        nearby = h;
      }
    }
  }
  GameState.nearbyHeliostatId = nearby ? nearby.id : null;

  // Determine active target mirror: selected via mouse, or nearby station
  const activeMirror = findHeliostatById(GameState.selectedHeliostatId) || nearby;

  // 3. Keyboard-based rotation controls (Q / E or J / L; Shift for precision)
  let rotateDir = 0;
  if (isKeyDown("KeyQ") || isKeyDown("KeyJ")) rotateDir -= 1;
  if (isKeyDown("KeyE") || isKeyDown("KeyL")) rotateDir += 1;

  if (rotateDir !== 0 && activeMirror) {
    const fine = isKeyDown("ShiftLeft") || isKeyDown("ShiftRight");
    const rate = fine ? CONFIG.HELIOSTAT.FINE_ROTATE_SPEED : CONFIG.HELIOSTAT.ROTATE_SPEED;
    const nextAngle = activeMirror.angle + rotateDir * rate * dt;
    activeMirror.angle = Math.max(activeMirror.minAngle, Math.min(activeMirror.maxAngle, nextAngle));
  }

  // 4. Keyboard-based interaction control (Space / F)
  if (wasKeyPressed("Space") || wasKeyPressed("KeyF")) {
    const interactTarget = nearby || findHeliostatById(GameState.selectedHeliostatId);
    if (!interactTarget) {
      setStatusBanner("Select a mirror or move closer to a heliostat station", "info", 2.0);
    } else if (nearby && interactTarget.id === nearby.id) {
      GameState.selectedHeliostatId = interactTarget.id;
      interactTarget.engaged = !interactTarget.engaged;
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
      setStatusBanner(`Move closer to ${interactTarget.name} to interact`, "warn", 2.0);
      if (player) {
        spawnPulseEffect(interactTarget.x, interactTarget.pivotY, "rgba(246, 185, 77, 0.7)");
      }
    }
  }
}

function updateEffects(dt) {
  if (GameState.statusBanner.timer > 0) {
    GameState.statusBanner.timer = Math.max(0, GameState.statusBanner.timer - dt);
  }

  const splashes = GameState.effects.splashes;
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

  const pulses = GameState.effects.pulses;
  for (let i = pulses.length - 1; i >= 0; i--) {
    const ring = pulses[i];
    ring.radius += ring.speed * dt;
    ring.life -= dt;
    if (ring.life <= 0) {
      pulses.splice(i, 1);
    }
  }
}

function setStatusBanner(text, tone = "info", duration = 2.0) {
  GameState.statusBanner.text = text;
  GameState.statusBanner.tone = tone;
  GameState.statusBanner.timer = duration;
}

function spawnSplashEffect(x, y, count = 8) {
  if (GameState.effects.splashes.length > 60) return;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * (0.15 + Math.random() * 0.7);
    const speed = 70 + Math.random() * 110;
    GameState.effects.splashes.push({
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
  GameState.effects.pulses.push({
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

  pointInRect(px, py, rect) {
    return (
      px >= rect.x &&
      px <= rect.x + rect.width &&
      py >= rect.y &&
      py <= rect.y + rect.height
    );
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
};

function checkCollisions() {
  if (GameState.paused) return;

  // Check active entities against level colliders
  for (let i = 0; i < GameState.entities.length; i++) {
    const entity = GameState.entities[i];
    if (!entity || !entity.bounds) continue;

    for (const collider of GameState.colliders) {
      if (Collision.rectsOverlap(entity.bounds, collider)) {
        if (typeof entity.onCollision === "function") {
          entity.onCollision(collider);
        }
      }
    }
  }

  resolvePlayerCollisions();
}

function resolvePlayerCollisions() {
  const player = GameState.player;
  if (!player) return;

  let touchedRock = false;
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

  // 2. Solid collision resolution against rocky platforms and cove cliffs
  for (let pass = 0; pass < 2; pass++) {
    for (const collider of GameState.colliders) {
      if (!collider.points) continue;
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

  if (touchedRock && player.blockedFlashTimer <= 0) {
    player.blockedFlashTimer = 0.2;
  }

  // 3. Water hazard restrictions (tidepool basins and cascading water channels)
  for (const pool of GameState.waterHazards.pools) {
    const closestX = Math.max(pool.x, Math.min(player.x, pool.x + pool.width));
    const closestY = Math.max(pool.y, Math.min(player.y, pool.y + pool.height));
    const dx = player.x - closestX;
    const dy = player.y - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq < player.radius * player.radius) {
      touchedWater = true;
      const submergedDepth = player.y - pool.y;

      if (submergedDepth > 14) {
        // Deep water hazard: splash and return safely to last dry spot
        spawnSplashEffect(player.x, pool.y, 12);
        player.x = player.lastSafeX;
        player.y = player.lastSafeY;
        player.vx = 0;
        player.vy = 0;
        setStatusBanner("Water Hazard — Tidepools restrict passage", "warn", 2.0);
        break;
      }

      const dist = Math.sqrt(distSq);
      const nx = dist > 0.001 ? dx / dist : 0;
      const ny = dist > 0.001 ? dy / dist : -1;
      const push = player.radius - dist;

      player.x += nx * push;
      player.y += ny * push;
      player.vx = player.vx * CONFIG.PLAYER.WATER_DRAG + nx * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.4;
      player.vy = player.vy * CONFIG.PLAYER.WATER_DRAG + ny * CONFIG.PLAYER.WATER_REPEL_SPEED * 0.4;
    }
  }

  for (const channel of GameState.waterHazards.channels) {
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
  if (touchedWater) {
    if (player.hazardFlashTimer <= 0) {
      spawnSplashEffect(player.x, player.y + player.radius * 0.4, 8);
      setStatusBanner("Water Hazard — Keep clear of tidepools & cascades", "warn", 1.8);
    }
    player.hazardFlashTimer = 0.35;
  } else if (!touchedRock) {
    player.lastSafeX = player.x;
    player.lastSafeY = player.y;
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
  renderWorld(ctx);
  renderAtmosphericMotes(ctx);
  renderHud(ctx);

  if (GameState.paused) {
    renderPauseOverlay(ctx);
  }
}

function renderBackground(ctx) {
  const { sun, clouds } = GameState.environment;

  // Coastal sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 340);
  skyGrad.addColorStop(0, CONFIG.COLORS.skyTop);
  skyGrad.addColorStop(0.58, CONFIG.COLORS.skyMid);
  skyGrad.addColorStop(1, CONFIG.COLORS.skyHorizon);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  // Warm solar halo & sun disc
  const sunGlow = ctx.createRadialGradient(sun.x, sun.y, 10, sun.x, sun.y, 260);
  sunGlow.addColorStop(0, "rgba(255, 245, 210, 0.92)");
  sunGlow.addColorStop(0.22, CONFIG.COLORS.sunGlow);
  sunGlow.addColorStop(1, "rgba(255, 214, 130, 0)");
  ctx.fillStyle = sunGlow;
  ctx.fillRect(sun.x - 260, sun.y - 260, 520, 520);

  ctx.save();
  ctx.fillStyle = CONFIG.COLORS.sunCore;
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
  const t = GameState.elapsedTime;
  const horizonY = 236;

  // Distant open ocean beyond the sheltered cove mouth
  const seaGrad = ctx.createLinearGradient(0, horizonY, 0, 420);
  seaGrad.addColorStop(0, CONFIG.COLORS.oceanFar);
  seaGrad.addColorStop(1, CONFIG.COLORS.oceanMid);
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, horizonY, CONFIG.WIDTH, 220);

  // Sun reflection shimmer path across distant ocean
  const sunX = GameState.environment.sun.x;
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
  const t = GameState.elapsedTime;

  for (const pool of GameState.environment.pools) {
    ctx.save();

    // Stone basin hollow behind the water
    ctx.fillStyle = "#16242c";
    drawRoundedBasinPath(ctx, pool.x - 10, pool.waterY - 4, pool.width + 20, pool.depth + 14, 18);
    ctx.fill();

    // Clip to water volume for gradient + submerged caustics
    ctx.save();
    drawRoundedBasinPath(ctx, pool.x, pool.waterY, pool.width, pool.depth, 14);
    ctx.clip();

    const waterGrad = ctx.createLinearGradient(0, pool.waterY, 0, pool.waterY + pool.depth);
    waterGrad.addColorStop(0, CONFIG.COLORS.waterShallow);
    waterGrad.addColorStop(1, CONFIG.COLORS.waterDeep);
    ctx.fillStyle = waterGrad;
    ctx.fillRect(pool.x, pool.waterY, pool.width, pool.depth);

    // Animated underwater caustic ribbons
    ctx.strokeStyle = "rgba(176, 248, 245, 0.24)";
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      const baseY = pool.waterY + 11 + row * (pool.depth * 0.27);
      for (let px = pool.x - 10; px <= pool.x + pool.width + 10; px += 18) {
        const py = baseY + Math.sin(px * 0.045 + t * pool.rippleSpeed + row * 1.4 + pool.phase) * 3.5;
        if (px === pool.x - 10) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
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
  const t = GameState.elapsedTime;

  for (const channel of GameState.environment.channels) {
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
  const t = GameState.elapsedTime;
  const sunX = GameState.environment.sun.x;

  for (const pool of GameState.environment.pools) {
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

    // Animated water meniscus / surface wave line
    ctx.save();
    ctx.strokeStyle = CONFIG.COLORS.foam;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = pool.x + 3; x <= pool.x + pool.width - 3; x += 10) {
      const waveY = pool.waterY + Math.sin(x * 0.06 + t * pool.rippleSpeed * 1.4 + pool.phase) * 1.5;
      if (x === pool.x + 3) ctx.moveTo(x, waveY);
      else ctx.lineTo(x, waveY);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function renderRockyPlatforms(ctx) {
  for (const platform of GameState.environment.platforms) {
    if (!platform.points || platform.points.length < 3) continue;

    ctx.save();
    tracePolygon(ctx, platform.points);

    // Rock body gradient (sunlit top -> cool shaded base)
    const rockGrad = ctx.createLinearGradient(0, platform.y, 0, platform.y + platform.height);
    rockGrad.addColorStop(0, CONFIG.COLORS.rockLight);
    rockGrad.addColorStop(0.35, CONFIG.COLORS.rockMid);
    rockGrad.addColorStop(1, CONFIG.COLORS.rockDark);
    ctx.fillStyle = rockGrad;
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
  const t = GameState.elapsedTime;

  for (const surf of GameState.environment.reflectiveSurfaces) {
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
  const t = GameState.elapsedTime;

  for (const veg of GameState.environment.vegetation) {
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
  const t = GameState.elapsedTime;
  ctx.save();
  for (const mote of GameState.environment.ambientMotes) {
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

function renderWorld(ctx) {
  renderHeliostats(ctx);
  renderPlayer(ctx);
  renderEffects(ctx);

  for (const entity of GameState.entities) {
    if (typeof entity.render === "function") {
      entity.render(ctx);
    }
  }

  // Interactive pointer reticle (highlights when hovering over a mirror)
  if (Input.pointer.inside) {
    const hoveringMirror = Boolean(GameState.hoveredHeliostatId);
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

function renderHeliostats(ctx) {
  const t = GameState.elapsedTime;
  const player = GameState.player;

  for (const h of GameState.heliostats) {
    const isSelected = h.id === GameState.selectedHeliostatId;
    const isHovered = h.id === GameState.hoveredHeliostatId;
    const isNearby = h.id === GameState.nearbyHeliostatId;

    ctx.save();

    // Soft interaction zone ring when player is near or mirror is selected
    if (isNearby || isSelected) {
      ctx.save();
      ctx.strokeStyle = isNearby
        ? "rgba(114, 245, 212, 0.32)"
        : "rgba(246, 185, 77, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(h.x, h.pivotY, CONFIG.HELIOSTAT.INTERACT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle tether from player to nearby station
    if (isNearby && player) {
      ctx.save();
      ctx.strokeStyle = "rgba(114, 245, 212, 0.38)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(player.x, player.y);
      ctx.lineTo(h.x, h.pivotY);
      ctx.stroke();
      ctx.restore();
    }

    // Stone & bronze tripod pedestal
    ctx.fillStyle = "#2b3944";
    ctx.beginPath();
    ctx.moveTo(h.x - 14, h.y + 2);
    ctx.lineTo(h.x + 14, h.y + 2);
    ctx.lineTo(h.x + 7, h.y - 12);
    ctx.lineTo(h.x - 7, h.y - 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#182128";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Brass support stem
    ctx.strokeStyle = "#b58b46";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(h.x, h.y - 11);
    ctx.lineTo(h.x, h.pivotY);
    ctx.stroke();

    // Selection / hover halo
    if (isSelected || isHovered) {
      const pulseR = 25 + Math.sin(t * 4) * 1.8;
      ctx.strokeStyle = isSelected ? CONFIG.COLORS.accent : "rgba(255, 240, 195, 0.7)";
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(h.x, h.pivotY, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotating heliostat mirror assembly
    ctx.save();
    ctx.translate(h.x, h.pivotY);
    ctx.rotate(h.angle);

    // Mirror backing plate
    ctx.fillStyle = "#3a4b57";
    ctx.beginPath();
    ctx.roundRect(-20, -4, 40, 7, 3);
    ctx.fill();

    // Reflective glass face (aligned along top edge of mirror blade)
    const mirrorGrad = ctx.createLinearGradient(-18, -5, 18, -5);
    mirrorGrad.addColorStop(0, "#a8e6f0");
    mirrorGrad.addColorStop(0.5, h.engaged ? "#fff8d6" : "#dff8fc");
    mirrorGrad.addColorStop(1, "#9ad8e6");
    ctx.fillStyle = mirrorGrad;
    ctx.beginPath();
    ctx.roundRect(-18, -7, 36, 4, 2);
    ctx.fill();

    // Subtle mirror normal aiming tick
    ctx.strokeStyle = h.engaged ? "rgba(255, 232, 150, 0.85)" : "rgba(190, 242, 248, 0.45)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, -24);
    ctx.stroke();

    ctx.restore();

    // Center gimbal pivot node
    ctx.fillStyle = h.engaged ? "#72f5d4" : "#f6b94d";
    ctx.beginPath();
    ctx.arc(h.x, h.pivotY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#18222a";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Angle & interaction badge when selected or nearby
    if (isSelected || isNearby) {
      const deg = Math.round(((h.angle * 180) / Math.PI + 360) % 360);
      const label = isNearby
        ? `${deg}° • [Space/F] ${h.engaged ? "Standby" : "Engage"}`
        : `${deg}°`;
      ctx.font = "600 11px 'Consolas', 'Courier New', monospace";
      const textWidth = ctx.measureText(label).width;
      const pillW = textWidth + 14;
      const pillY = h.pivotY - 40;

      ctx.fillStyle = "rgba(10, 18, 26, 0.78)";
      ctx.beginPath();
      ctx.roundRect(h.x - pillW / 2, pillY - 10, pillW, 20, 6);
      ctx.fill();

      ctx.strokeStyle = isNearby ? "rgba(114, 245, 212, 0.6)" : "rgba(246, 185, 77, 0.5)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isNearby ? "#b9fff0" : "#ffe6ad";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, h.x, pillY);
    }

    ctx.restore();
  }
}

function renderPlayer(ctx) {
  const player = GameState.player;
  if (!player) return;

  const t = GameState.elapsedTime;
  const bobY = Math.sin(player.bobPhase) * 2.2;
  const drawX = player.x;
  const drawY = player.y + bobY;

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

  for (const ring of GameState.effects.pulses) {
    const alpha = Math.max(0, ring.life / ring.maxLife);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  for (const drop of GameState.effects.splashes) {
    const alpha = Math.max(0, drop.life / drop.maxLife);
    ctx.fillStyle = `rgba(195, 248, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, drop.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function renderHud(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(10, 18, 26, 0.5)";
  ctx.beginPath();
  ctx.roundRect(14, 12, CONFIG.WIDTH - 28, 34, 8);
  ctx.fill();

  ctx.font = "600 14px 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.textBaseline = "middle";

  const selected = findHeliostatById(GameState.selectedHeliostatId);
  const mirrorStatus = selected
    ? `${selected.name} (${Math.round(((selected.angle * 180) / Math.PI + 360) % 360)}°${selected.engaged ? " • Engaged" : ""})`
    : "No mirror selected";

  ctx.fillText(`HALCYON HELIOSTAT  |  ${mirrorStatus}`, 26, 29);

  ctx.font = "12px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.textAlign = "right";
  ctx.fillText(
    `[WASD/Arrows] Move  [Click] Select  [Q/E] Rotate  [Space/F] Interact  |  FPS: ${GameState.fps}`,
    CONFIG.WIDTH - 26,
    29
  );

  // Transient status banner for interactions & water/rock warnings
  if (GameState.statusBanner.timer > 0 && GameState.statusBanner.text) {
    const alpha = Math.min(1, GameState.statusBanner.timer * 2);
    const text = GameState.statusBanner.text;
    ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
    const w = ctx.measureText(text).width + 28;
    const x = CONFIG.WIDTH / 2 - w / 2;
    const y = 56;

    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(10, 18, 26, 0.78)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, 28, 8);
    ctx.fill();

    const toneColor =
      GameState.statusBanner.tone === "warn"
        ? "#7de8ff"
        : GameState.statusBanner.tone === "success"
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

function renderPauseOverlay(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(7, 11, 18, 0.65)";
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  ctx.fillStyle = CONFIG.COLORS.accent;
  ctx.font = "700 32px 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PAUSED", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 - 14);

  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.font = "15px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("Press P or Esc to resume", CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 22);
  ctx.restore();
}

/* ============================================================================
 * 8. GAME LOOP & FRAME-RATE MANAGEMENT
 * ========================================================================== */

function updateFpsCounter(rawDt) {
  GameState.frameCount += 1;
  GameState.fpsSampleTimer += rawDt;

  if (GameState.fpsSampleTimer >= 0.5) {
    GameState.fps = Math.round(GameState.frameCount / GameState.fpsSampleTimer);
    GameState.frameCount = 0;
    GameState.fpsSampleTimer = 0;
  }
}

function gameLoop(timestamp) {
  if (!GameState.running) return;

  if (GameState.lastTimestamp === 0) {
    GameState.lastTimestamp = timestamp;
  }

  const rawElapsedMs = timestamp - GameState.lastTimestamp;

  // Frame-rate cap support for high-refresh displays (e.g., 120Hz/144Hz)
  if (rawElapsedMs >= CONFIG.MIN_FRAME_TIME - 0.5) {
    const rawDt = rawElapsedMs / 1000;
    const dt = Math.min(rawDt, CONFIG.MAX_DT);

    GameState.lastTimestamp = timestamp;
    GameState.dt = dt;

    updateFpsCounter(rawDt);

    update(dt);
    checkCollisions();
    render(Display.ctx);
    resetFrameInput();
  }

  GameState.rafId = window.requestAnimationFrame(gameLoop);
}

function startGameLoop() {
  if (GameState.running) return;
  GameState.running = true;
  GameState.lastTimestamp = 0;
  GameState.rafId = window.requestAnimationFrame(gameLoop);
}

function initGame() {
  initCanvas("game-canvas");
  initInput();
  LevelManager.loadLevel(0);
  startGameLoop();
}

window.addEventListener("DOMContentLoaded", initGame);
