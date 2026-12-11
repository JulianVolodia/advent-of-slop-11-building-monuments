import './style.css';
import { ACTION_LABELS, animateBlocks, isValidName, renderEditor, renderPalette, renderTabs, setRunning, snapshotBlocks, type Hooks } from './ui.ts';
import { CANVAS_H, CANVAS_W, CELL, draw, type Scene } from './render.ts';
import { RunError, cloneProgram, emptyProgram, execute, pyramidProgram, type Program, type Step } from './program.ts';
import { COLS, STEP_MS, World, startState, type Pose, type WorldState } from './world.ts';
import { showBuildInfo } from './build-info.ts';

const STORAGE_KEY = 'building-monuments:v1';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id} in index.html`);
  return el as T;
}

// ---- saved state ----

interface Saved {
  program: Program;
  world: WorldState;
  tab: string;
}

function load(): Saved {
  const fresh: Saved = { program: emptyProgram(), world: startState(), tab: 'main' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return fresh;
    const saved = JSON.parse(raw) as Saved;
    const validProgram = Array.isArray(saved.program?.main) && typeof saved.program?.functions === 'object';
    const validWorld = Array.isArray(saved.world?.heights) && saved.world.heights.length === COLS;
    if (!validProgram || !validWorld) return fresh;
    const tab = saved.tab === 'main' || saved.program.functions[saved.tab] !== undefined ? saved.tab : 'main';
    return { program: saved.program, world: saved.world, tab };
  } catch {
    return fresh;
  }
}

const saved = load();
let program: Program = saved.program;
let tab = saved.tab;
let world = new World(saved.world);

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ program, world: world.state(), tab }));
  } catch {
    // the page still works without saving
  }
}

// ---- elements ----

const scene = byId<HTMLCanvasElement>('scene');
const runButton = byId<HTMLButtonElement>('run');
const stepButton = byId<HTMLButtonElement>('step');
const status = byId<HTMLElement>('status');
const tabsEl = byId<HTMLElement>('tabs');
const editorEl = byId<HTMLElement>('editor');
const paletteEl = byId<HTMLElement>('palette');

const context: CanvasRenderingContext2D = scene.getContext('2d') ?? unsupported();
function unsupported(): never {
  throw new Error('Canvas is not supported');
}
scene.width = CANVAS_W;
scene.height = CANVAS_H;

// ---- running ----

let generator: Generator<Step, void, void> | null = null;
let timer: number | null = null;
let vars = new Map<string, number>();
let stepCount = 0;
// arc: how high the robot hops during this step (a jump) or bobs (a walk), in block heights.
let tween: { from: Pose; to: Pose; t0: number; arc: number } | null = null;
let bubble: { text: string; ok: boolean; until: number } | null = null;
let landing: { col: number; level: number; t0: number } | null = null;
let heldT0: number | null = null;

function setButtons(): void {
  runButton.textContent = timer !== null ? 'Pauza' : generator !== null ? 'Wznów' : 'Uruchom';
  stepButton.disabled = timer !== null;
}

function stopRun(message: string): void {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  generator = null;
  vars = new Map();
  stepCount = 0;
  setRunning(null);
  status.textContent = message;
  setButtons();
}

function pause(): void {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  status.textContent = 'Wstrzymano.';
  setButtons();
}

// Runs one program action. The robot moves over STEP_MS while the next step waits.
function runOne(): boolean {
  if (generator === null) {
    generator = execute(cloneProgram(program), world, vars);
    stepCount = 0;
  }
  const from = world.pose();
  let result: IteratorResult<Step, void>;
  try {
    result = generator.next();
  } catch (error) {
    const message = error instanceof RunError ? error.message : 'Błąd w programie.';
    if (!(error instanceof RunError)) console.error(error);
    stopRun(message);
    return false;
  }
  if (result.done) {
    stopRun('Program skończony. Uruchom go ponownie, żeby zacząć od tego, co jest na świecie.');
    return false;
  }
  const step = result.value;
  stepCount += 1;
  const now = performance.now();
  const to = world.pose();
  const ok = step.outcome.ok;
  const arc = step.act === 'jump' && ok ? 0.7 : step.act === 'forward' && ok && from.y === to.y ? 0.12 : 0;
  tween = { from, to, t0: now, arc };
  if (step.act === 'drop' && ok) {
    const col = to.x + to.facing;
    landing = { col, level: world.height(col) - 1, t0: now };
  }
  if (step.act === 'conjure' && ok) heldT0 = now;
  setRunning(step.blockId);
  const label = ACTION_LABELS[step.act];
  if (step.outcome.ok) {
    bubble = null;
    status.textContent = `Krok ${stepCount}: ${label}`;
  } else {
    bubble = { text: step.outcome.reason, ok: false, until: now + STEP_MS };
    status.textContent = `Krok ${stepCount}: ${label} nie wyszło: ${step.outcome.reason}`;
  }
  persist();
  return true;
}

function play(): void {
  if (timer !== null) {
    pause();
    return;
  }
  if (!runOne()) return;
  // runOne stops the timer itself when the program ends or fails.
  timer = window.setInterval(() => {
    runOne();
  }, STEP_MS);
  setButtons();
}

// ---- editing ----

const hooks: Hooks = {
  save: () => persist(),
  refresh: () => {
    if (generator !== null) stopRun('Program zmieniony: uruchom go od nowa.');
    const before = snapshotBlocks(editorEl);
    render();
    animateBlocks(editorEl, before);
    persist();
  },
};

function render(): void {
  renderTabs(tabsEl, program, tab, (next) => {
    tab = next;
    render();
    persist();
  }, addFunction, removeFunction);
  renderEditor(editorEl, program, tab, hooks);
  renderPalette(paletteEl, program, hooks);
}

function addFunction(): void {
  const name = window.prompt('Nazwa funkcji (bez spacji, np. schody):', '')?.trim();
  if (!name) return;
  if (!isValidName(name)) {
    window.alert('Nazwa może mieć litery, cyfry i _, do 16 znaków, i nie może zaczynać się od cyfry.');
    return;
  }
  if (program.functions[name] !== undefined || name === 'main') {
    window.alert('Taka funkcja już jest.');
    return;
  }
  program.functions[name] = [];
  tab = name;
  hooks.refresh();
}

function removeFunction(): void {
  if (tab === 'main') return;
  delete program.functions[tab];
  tab = 'main';
  hooks.refresh();
}

// ---- controls ----

runButton.addEventListener('click', play);
stepButton.addEventListener('click', () => {
  if (timer !== null) pause();
  runOne();
  setButtons();
});

byId<HTMLButtonElement>('reset-robot').addEventListener('click', () => {
  stopRun('Robot wrócił na start.');
  world.resetRobot();
  tween = null;
  bubble = null;
  persist();
});

byId<HTMLButtonElement>('clear-world').addEventListener('click', () => {
  stopRun('Świat wyczyszczony.');
  world = new World(startState());
  tween = null;
  bubble = null;
  persist();
});

byId<HTMLButtonElement>('clear-program').addEventListener('click', () => {
  if (!window.confirm('Usunąć cały program z tej zakładki?')) return;
  if (tab === 'main') program.main = [];
  else program.functions[tab] = [];
  hooks.refresh();
});

// Click a column to add a block on top of it, right-click to take one away.
// Drag the top block of a column onto another column to move it there.
scene.addEventListener('contextmenu', (e) => e.preventDefault());

function canvasPoint(e: PointerEvent): { x: number; y: number } {
  const rect = scene.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * CANVAS_W, y: ((e.clientY - rect.top) / rect.height) * CANVAS_H };
}

function columnAt(x: number): number | null {
  const col = Math.floor(x / CELL);
  return col >= 0 && col < COLS ? col : null;
}

interface WorldDrag {
  from: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
}
let worldDrag: WorldDrag | null = null;

scene.addEventListener('pointerdown', (e) => {
  const p = canvasPoint(e);
  const col = columnAt(p.x);
  if (col === null) return;
  if (e.button === 2) {
    world.removeBlock(col);
    persist();
    return;
  }
  if (e.button !== 0) return;
  worldDrag = { from: col, startX: p.x, startY: p.y, x: p.x, y: p.y, moved: false };
  scene.setPointerCapture(e.pointerId);
});

scene.addEventListener('pointermove', (e) => {
  if (worldDrag === null) return;
  const p = canvasPoint(e);
  worldDrag.x = p.x;
  worldDrag.y = p.y;
  if (!worldDrag.moved && Math.hypot(p.x - worldDrag.startX, p.y - worldDrag.startY) > 8) worldDrag.moved = true;
});

function endWorldDrag(e: PointerEvent, cancelled: boolean): void {
  const drag = worldDrag;
  worldDrag = null;
  if (drag === null) return;
  if (cancelled) return;
  if (!drag.moved) {
    world.addBlock(drag.from);
  } else {
    const to = columnAt(canvasPoint(e).x);
    if (to !== null) world.moveBlock(drag.from, to);
  }
  persist();
}

scene.addEventListener('pointerup', (e) => endWorldDrag(e, false));
scene.addEventListener('pointercancel', (e) => endWorldDrag(e, true));

// ---- help ----

const helpDialog = byId<HTMLDialogElement>('help');

function openHelp(): void {
  if (!helpDialog.open) helpDialog.showModal();
}

byId<HTMLButtonElement>('help-open').addEventListener('click', openHelp);
byId<HTMLButtonElement>('help-close').addEventListener('click', () => helpDialog.close());

// POMOC: puts the pyramid program into the main tab, with an empty world and the robot on the start.
byId<HTMLButtonElement>('help-pyramid').addEventListener('click', () => {
  const hasProgram = program.main.length > 0 || Object.keys(program.functions).length > 0;
  if (hasProgram && !window.confirm('Zastąpić program piramidą i wyczyścić świat?')) return;
  stopRun('');
  world = new World(startState());
  tween = null;
  bubble = null;
  landing = null;
  heldT0 = null;
  program = { main: pyramidProgram().main, functions: {} };
  tab = 'main';
  helpDialog.close();
  hooks.refresh();
  status.textContent = 'Program piramidy gotowy. Naciśnij Uruchom.';
});

document.addEventListener('keydown', (e) => {
  const target = e.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
  if (e.key === '?' && !typing) {
    e.preventDefault();
    openHelp();
    return;
  }
  if (e.code === 'Space' && !typing && !(target instanceof HTMLButtonElement) && !helpDialog.open) {
    e.preventDefault();
    play();
  }
});

// ---- drawing ----

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function frame(now: number): void {
  let pose = world.pose();
  if (tween !== null) {
    const t = Math.min(1, (now - tween.t0) / STEP_MS);
    pose = {
      x: lerp(tween.from.x, tween.to.x, t),
      y: lerp(tween.from.y, tween.to.y, t) + tween.arc * Math.sin(Math.PI * t),
      facing: tween.to.facing,
      held: tween.to.held,
    };
    if (t >= 1) tween = null;
  }
  if (bubble !== null && now > bubble.until) bubble = null;

  let landingScene: Scene['landing'] = null;
  if (landing !== null) {
    const t = (now - landing.t0) / 450;
    if (t >= 1) {
      landing = null;
    } else {
      // falls from above, squashes on arrival, then springs back
      const fall = Math.min(1, t / 0.6);
      const dy = -CELL * 1.6 * (1 - fall) * (1 - fall);
      const squash = t < 0.6 ? 1 : 1 - 0.15 * Math.sin((Math.PI * (t - 0.6)) / 0.4);
      landingScene = { col: landing.col, level: landing.level, dy, squash };
    }
  }

  let heldScale = 1;
  if (heldT0 !== null) {
    const t = Math.min(1, (now - heldT0) / 350);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    heldScale = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; // a small overshoot
    if (t >= 1) heldT0 = null;
  }

  let drag: Scene['drag'] = null;
  if (worldDrag !== null && worldDrag.moved) {
    drag = { x: worldDrag.x, y: worldDrag.y, target: columnAt(worldDrag.x) };
  }
  draw(context, {
    heights: world.heights,
    pose,
    bubble: bubble ? { text: bubble.text, ok: bubble.ok } : null,
    drag,
    landing: landingScene,
    heldScale,
  });
  requestAnimationFrame(frame);
}

showBuildInfo();
render();
setButtons();
status.textContent = 'Gotowe. Ułóż program i naciśnij Uruchom.';
requestAnimationFrame(frame);
