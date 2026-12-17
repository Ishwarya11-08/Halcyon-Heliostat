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
  COLORS: {
    bgTop: "#0a101b",
    bgBottom: "#101a2b",
    grid: "rgba(143, 163, 191, 0.08)",
    accent: "#f6b94d",
    textPrimary: "#e8eef7",
    textMuted: "#8fa3bf",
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

  // World Entities (populated per level)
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

const LEVELS = [
  {
    id: 1,
    name: "Phase 01 — Observatory Calibration",
    entities: [],
    colliders: [],
  },
];

const LevelManager = {
  getTotalLevels() {
    return LEVELS.length;
  },

  loadLevel(index) {
    const safeIndex = Math.max(0, Math.min(index, LEVELS.length - 1));
    const levelDef = LEVELS[safeIndex];

    GameState.currentLevelIndex = safeIndex;
    GameState.currentLevel = levelDef;
    GameState.entities = levelDef.entities.map((entity) => ({ ...entity }));
    GameState.colliders = levelDef.colliders.map((collider) => ({ ...collider }));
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

  for (const entity of GameState.entities) {
    if (typeof entity.update === "function") {
      entity.update(dt, GameState, Input);
    }
  }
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
};

function checkCollisions() {
  if (GameState.paused) return;

  // Placeholder for entity-vs-entity and entity-vs-collider checks in upcoming phases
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
}

/* ============================================================================
 * 7. RENDERING
 * ========================================================================== */

function render(ctx) {
  renderBackground(ctx);
  renderGrid(ctx);
  renderWorld(ctx);
  renderHud(ctx);

  if (GameState.paused) {
    renderPauseOverlay(ctx);
  }
}

function renderBackground(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, CONFIG.HEIGHT);
  grad.addColorStop(0, CONFIG.COLORS.bgTop);
  grad.addColorStop(1, CONFIG.COLORS.bgBottom);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
}

function renderGrid(ctx) {
  ctx.save();
  ctx.strokeStyle = CONFIG.COLORS.grid;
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
  for (const entity of GameState.entities) {
    if (typeof entity.render === "function") {
      entity.render(ctx);
    }
  }

  // Subtle pointer reticle to confirm live canvas input coordinates
  if (Input.pointer.inside) {
    ctx.save();
    ctx.strokeStyle = Input.pointer.isDown ? CONFIG.COLORS.accent : "rgba(246, 185, 77, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(Input.pointer.x, Input.pointer.y, Input.pointer.isDown ? 10 : 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function renderHud(ctx) {
  ctx.save();
  ctx.font = "600 14px 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = CONFIG.COLORS.textPrimary;
  ctx.textBaseline = "top";

  const levelName = GameState.currentLevel ? GameState.currentLevel.name : "No Level";
  ctx.fillText(`HALCYON HELIOSTAT  |  ${levelName}`, 20, 18);

  ctx.font = "13px 'Consolas', 'Courier New', monospace";
  ctx.fillStyle = CONFIG.COLORS.textMuted;
  ctx.textAlign = "right";
  ctx.fillText(
    `FPS: ${GameState.fps}  |  PTR: (${Math.round(Input.pointer.x)}, ${Math.round(Input.pointer.y)})  |  [P] Pause  [R] Reset`,
    CONFIG.WIDTH - 20,
    19
  );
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
