// Draws the world on a canvas: sand blocks with a brick pattern, and the robot with little paws.
import { COLS, MAX_HEIGHT, type Pose } from './world.ts';

export const CELL = 56;
export const CANVAS_W = COLS * CELL;
export const CANVAS_H = (MAX_HEIGHT + 1) * CELL;

const SAND = '#dcc08f';
const SAND_DARK = '#b08d5f';
const MORTAR = '#8f6d43';
const ROBOT = '#2f5d62';
const ROBOT_DARK = '#1f4044';

export interface Scene {
  heights: number[];
  pose: Pose;
  bubble: { text: string; ok: boolean } | null;
  // A block being dragged: where the pointer is, and the column it would land on.
  drag: { x: number; y: number; target: number | null } | null;
  // A block that was just dropped: it falls into place, squashes a little, and settles.
  landing: { col: number; level: number; dy: number; squash: number } | null;
  // The size of the block the robot holds (grows in when it is conjured).
  heldScale: number;
}

export function draw(ctx: CanvasRenderingContext2D, scene: Scene): void {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  drawSky(ctx);
  const landing = scene.landing;
  for (let x = 0; x < COLS; x++) {
    const h = scene.heights[x] ?? 0;
    for (let level = 0; level < h; level++) {
      if (landing && landing.col === x && landing.level === level) continue;
      drawBlock(ctx, x * CELL + 4, CANVAS_H - (level + 1) * CELL + 4, CELL - 8);
    }
  }
  if (landing) drawLanding(ctx, landing);
  drawRobot(ctx, scene.pose, scene.heldScale);
  if (scene.bubble) drawBubble(ctx, scene.pose, scene.bubble);
  if (scene.drag) drawDrag(ctx, scene, scene.drag);
}

function drawLanding(ctx: CanvasRenderingContext2D, landing: { col: number; level: number; dy: number; squash: number }): void {
  const s = CELL - 8;
  const x = landing.col * CELL + 4;
  const bottom = CANVAS_H - (landing.level + 1) * CELL + 4 + s;
  ctx.save();
  // squash around the bottom edge
  ctx.translate(0, bottom + landing.dy);
  ctx.scale(1 + (1 - landing.squash) * 0.25, landing.squash);
  ctx.translate(0, -bottom);
  drawBlock(ctx, x - ((1 + (1 - landing.squash) * 0.25) - 1) * s / 2, bottom - s, s);
  ctx.restore();
}

function drawDrag(ctx: CanvasRenderingContext2D, scene: Scene, drag: { x: number; y: number; target: number | null }): void {
  if (drag.target !== null) {
    const top = CANVAS_H - ((scene.heights[drag.target] ?? 0) + 1) * CELL;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#2f5d62';
    ctx.lineWidth = 3;
    roundRect(ctx, drag.target * CELL + 2, top + 2, CELL - 4, CELL - 4, 10);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = 0.85;
  drawBlock(ctx, drag.x - CELL / 2 + 4, drag.y - CELL / 2 + 4, CELL - 8);
  ctx.restore();
}

function drawSky(ctx: CanvasRenderingContext2D): void {
  const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  grad.addColorStop(0, '#f8efd9');
  grad.addColorStop(1, '#efe0bd');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  // the ground line
  ctx.fillStyle = '#c9a971';
  ctx.fillRect(0, CANVAS_H - 4, CANVAS_W, 4);
}

// A rounded square with brick joints: a full row on top, and two halves in the row below.
function drawBlock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const r = Math.round(s * 0.18);
  ctx.save();
  roundRect(ctx, x, y, s, s, r);
  const grad = ctx.createLinearGradient(0, y, 0, y + s);
  grad.addColorStop(0, '#e6d0a4');
  grad.addColorStop(1, SAND);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = MORTAR;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y + s / 2);
  ctx.lineTo(x + s, y + s / 2);
  ctx.moveTo(x + s / 2, y);
  ctx.lineTo(x + s / 2, y + s / 2);
  ctx.moveTo(x + s / 4, y + s / 2);
  ctx.lineTo(x + s / 4, y + s);
  ctx.moveTo(x + (3 * s) / 4, y + s / 2);
  ctx.lineTo(x + (3 * s) / 4, y + s);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, s, s, r);
  ctx.strokeStyle = SAND_DARK;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawRobot(ctx: CanvasRenderingContext2D, pose: Pose, heldScale: number): void {
  const s = CELL - 12;
  const x = pose.x * CELL + 6;
  const y = CANVAS_H - (pose.y + 1) * CELL + 6;

  // paws
  ctx.fillStyle = ROBOT_DARK;
  roundRect(ctx, x + 6, y + s - 4, 12, 9, 4);
  ctx.fill();
  roundRect(ctx, x + s - 18, y + s - 4, 12, 9, 4);
  ctx.fill();

  // body
  ctx.fillStyle = ROBOT;
  roundRect(ctx, x, y, s, s, 12);
  ctx.fill();

  // eyes look where the robot faces
  const eyeX = pose.facing > 0 ? x + s * 0.62 : x + s * 0.38;
  ctx.fillStyle = '#fffdf5';
  ctx.beginPath();
  ctx.arc(eyeX, y + s * 0.38, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ROBOT_DARK;
  ctx.beginPath();
  ctx.arc(eyeX + pose.facing * 2, y + s * 0.38, 3, 0, Math.PI * 2);
  ctx.fill();

  if (pose.held && heldScale > 0) {
    // the block the robot holds, above its head, grows in when it is conjured
    const size = 24 * heldScale;
    drawBlock(ctx, x + s / 2 - size / 2, y - 22 + (24 - size) / 2, size);
  }
}

function drawBubble(ctx: CanvasRenderingContext2D, pose: Pose, bubble: { text: string; ok: boolean }): void {
  const cx = pose.x * CELL + CELL / 2;
  const top = CANVAS_H - (pose.y + 1) * CELL - 34;
  ctx.font = '600 15px system-ui, sans-serif';
  const width = ctx.measureText(bubble.text).width + 20;
  const left = Math.max(4, Math.min(CANVAS_W - width - 4, cx - width / 2));
  ctx.fillStyle = bubble.ok ? '#2f5d62' : '#b3402b';
  roundRect(ctx, left, top, width, 26, 8);
  ctx.fill();
  ctx.fillStyle = '#fffdf5';
  ctx.textBaseline = 'middle';
  ctx.fillText(bubble.text, left + 10, top + 13);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
