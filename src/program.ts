// Programs are trees of blocks. The interpreter runs them as a generator that yields after every
// robot action, so the page can show one action per STEP_MS while control blocks run instantly.
import { type ActionKind, type Outcome, type Sensor, World } from './world.ts';

export type Cond = { kind: 'sensor'; sensor: Sensor } | { kind: 'var'; name: string };

// A value is either a number typed into the block or the name of a variable.
export type Value = number | string;

export type Block =
  | { id: string; type: 'act'; act: ActionKind }
  | { id: string; type: 'repeat'; count: Value; body: Block[] }
  | { id: string; type: 'while'; cond: Cond; body: Block[] }
  | { id: string; type: 'if'; cond: Cond; body: Block[] }
  | { id: string; type: 'set'; name: string; value: number }
  | { id: string; type: 'change'; name: string; value: number }
  | { id: string; type: 'call'; name: string };

export interface Program {
  main: Block[];
  functions: Record<string, Block[]>;
}

export interface Step {
  blockId: string;
  act: ActionKind;
  outcome: Outcome;
}

// Thrown when a program can run forever without the robot doing anything.
export class RunError extends Error {}

// Stops the run quietly after too many actions.
class ActionLimit extends Error {}

export const MAX_ACTIONS = 2000;
const MAX_SPINS = 10000;
const MAX_DEPTH = 30;
const MAX_REPEAT = 999;

let counter = 0;
export function newId(): string {
  counter += 1;
  return `b${Date.now().toString(36)}${counter.toString(36)}`;
}

export function emptyProgram(): Program {
  return { main: [], functions: {} };
}

// The program for a full pyramid on an empty row, the robot on column 0 facing right.
// Rising: for column k, drop blocks in front of the robot until that column is one block higher than
// the robot's column, then jump onto it. Falling: drop the blocks, then walk forward and fall down the step.
// Result: heights 0,1,2,3,4,5,6,5,4,3,2,1 across the 12 columns.
export function pyramidProgram(): Program {
  const act = (kind: ActionKind): Block => ({ id: newId(), type: 'act', act: kind });
  const fill = (count: number): Block => ({
    id: newId(),
    type: 'repeat',
    count,
    body: [act('conjure'), act('drop')],
  });
  const main: Block[] = [];
  for (let k = 1; k <= 6; k++) main.push(fill(k), act('jump'));
  for (let k = 5; k >= 1; k--) main.push(fill(k), act('forward'));
  return { main, functions: {} };
}

export function execute(
  program: Program,
  world: World,
  vars: Map<string, number>,
): Generator<Step, void, void> {
  let spins = 0;
  let actions = 0;

  const spin = (): void => {
    spins += 1;
    if (spins > MAX_SPINS) {
      throw new RunError('Pętla bez ruchu: w środku musi być jakaś akcja');
    }
  };

  const resolve = (value: Value): number => {
    const n = typeof value === 'number' ? value : (vars.get(value) ?? 0);
    return Math.max(0, Math.min(MAX_REPEAT, Math.floor(n)));
  };

  const holds = (cond: Cond): boolean =>
    cond.kind === 'sensor' ? world.sense(cond.sensor) : (vars.get(cond.name) ?? 0) > 0;

  function* exec(blocks: Block[], depth: number): Generator<Step, void, void> {
    for (const block of blocks) {
      spin();
      switch (block.type) {
        case 'act': {
          if (actions >= MAX_ACTIONS) throw new ActionLimit();
          actions += 1;
          const outcome = world.act(block.act);
          spins = 0;
          yield { blockId: block.id, act: block.act, outcome };
          break;
        }
        case 'repeat': {
          const count = resolve(block.count);
          for (let i = 0; i < count; i++) {
            spin();
            yield* exec(block.body, depth);
          }
          break;
        }
        case 'while': {
          while (holds(block.cond)) {
            spin();
            yield* exec(block.body, depth);
          }
          break;
        }
        case 'if': {
          if (holds(block.cond)) yield* exec(block.body, depth);
          break;
        }
        case 'set':
          vars.set(block.name, block.value);
          break;
        case 'change':
          vars.set(block.name, (vars.get(block.name) ?? 0) + block.value);
          break;
        case 'call': {
          if (depth >= MAX_DEPTH) throw new RunError('Funkcje wywołują same siebie bez końca');
          const body = program.functions[block.name];
          if (body) yield* exec(body, depth + 1);
          break;
        }
      }
    }
  }

  return (function* () {
    try {
      yield* exec(program.main, 0);
    } catch (error) {
      if (!(error instanceof ActionLimit)) throw error;
    }
  })();
}

// Removes a block from wherever it is in the program. Returns the removed block and its list.
export function removeBlock(
  program: Program,
  id: string,
): { block: Block; list: Block[]; index: number } | null {
  const lists = [program.main, ...Object.values(program.functions)];
  const visit = (list: Block[]): { block: Block; list: Block[]; index: number } | null => {
    for (let i = 0; i < list.length; i++) {
      const block = list[i];
      if (!block) continue;
      if (block.id === id) {
        list.splice(i, 1);
        return { block, list, index: i };
      }
      if ('body' in block) {
        const found = visit(block.body);
        if (found) return found;
      }
    }
    return null;
  };
  for (const list of lists) {
    const found = visit(list);
    if (found) return found;
  }
  return null;
}

// Clones the blocks so a running program keeps its own copy while the user keeps editing.
export function cloneProgram(program: Program): Program {
  return structuredClone(program);
}

export function parseValue(text: string): Value {
  const trimmed = text.trim();
  const n = Number(trimmed);
  if (trimmed !== '' && Number.isInteger(n)) return n;
  return trimmed;
}
