// The 2D world: a row of columns of sand blocks and one robot standing on top of a column.
// Side view with gravity: the robot always stands on the top block of its column.

export const COLS = 12;
export const MAX_HEIGHT = 8;
// One program action takes this long on screen.
export const STEP_MS = 700;

export type Facing = 1 | -1;
export type Sensor = 'wall' | 'hole' | 'holding' | 'free';
export type ActionKind = 'forward' | 'jump' | 'turnRight' | 'turnLeft' | 'turn' | 'conjure' | 'drop';
export type Outcome = { ok: true } | { ok: false; reason: string };

export interface Pose {
  x: number;
  y: number;
  facing: Facing;
  held: boolean;
}

export interface WorldState {
  heights: number[];
  x: number;
  facing: Facing;
  held: boolean;
}

export function startState(): WorldState {
  return { heights: Array.from({ length: COLS }, () => 0), x: 0, facing: 1, held: false };
}

export class World {
  heights: number[];
  x: number;
  facing: Facing;
  held: boolean;

  constructor(state: WorldState = startState()) {
    this.heights = [...state.heights];
    this.x = state.x;
    this.facing = state.facing;
    this.held = state.held;
  }

  get y(): number {
    return this.height(this.x);
  }

  state(): WorldState {
    return { heights: [...this.heights], x: this.x, facing: this.facing, held: this.held };
  }

  pose(): Pose {
    return { x: this.x, y: this.y, facing: this.facing, held: this.held };
  }

  inBounds(x: number): boolean {
    return x >= 0 && x < COLS;
  }

  height(x: number): number {
    return this.heights[x] ?? 0;
  }

  front(): number {
    return this.x + this.facing;
  }

  sense(sensor: Sensor): boolean {
    const f = this.front();
    switch (sensor) {
      case 'wall':
        return !this.inBounds(f) || this.height(f) > this.y;
      case 'hole':
        return this.inBounds(f) && this.height(f) < this.y;
      case 'holding':
        return this.held;
      case 'free':
        return !this.held;
    }
  }

  act(kind: ActionKind): Outcome {
    const f = this.front();
    switch (kind) {
      case 'forward': {
        if (!this.inBounds(f)) return fail('Koniec świata');
        if (this.height(f) > this.y) return fail('Za wysoko: trzeba wskoczyć');
        this.x = f; // a lower column makes the robot fall onto it
        return ok();
      }
      case 'jump': {
        if (!this.inBounds(f)) return fail('Koniec świata');
        if (this.height(f) !== this.y + 1) return fail('Bloczek nie jest o jeden wyżej');
        this.x = f;
        return ok();
      }
      case 'turnRight':
        this.facing = 1;
        return ok();
      case 'turnLeft':
        this.facing = -1;
        return ok();
      case 'turn':
        // turns around, without choosing a side
        this.facing = this.facing === 1 ? -1 : 1;
        return ok();
      case 'conjure':
        if (this.held) return fail('Już coś trzymam');
        this.held = true;
        return ok();
      case 'drop': {
        if (!this.held) return fail('Nic nie trzymam');
        if (!this.inBounds(f)) return fail('Koniec świata');
        if (this.height(f) > this.y) return fail('Za wysoko, nie sięgam');
        if (this.height(f) >= MAX_HEIGHT) return fail('Kolumna jest pełna');
        this.heights[f] = this.height(f) + 1;
        this.held = false;
        return ok();
      }
    }
  }

  // Sandbox editing: click adds a block on top of a column, right click removes one.
  addBlock(x: number): void {
    if (this.inBounds(x) && this.height(x) < MAX_HEIGHT) this.heights[x] = this.height(x) + 1;
  }

  removeBlock(x: number): void {
    if (this.inBounds(x) && this.height(x) > 0) this.heights[x] = this.height(x) - 1;
  }

  // Dragging a block: the top block of one column goes on top of another column.
  moveBlock(from: number, to: number): boolean {
    if (from === to || !this.inBounds(from) || !this.inBounds(to)) return false;
    if (this.height(from) === 0 || this.height(to) >= MAX_HEIGHT) return false;
    this.heights[from] = this.height(from) - 1;
    this.heights[to] = this.height(to) + 1;
    return true;
  }

  resetRobot(): void {
    this.x = 0;
    this.facing = 1;
    this.held = false;
  }
}

function ok(): Outcome {
  return { ok: true };
}

function fail(reason: string): Outcome {
  return { ok: false, reason };
}
