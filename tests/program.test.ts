import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLS, World, startState } from '../src/world.ts';
import { type Block, type Program, RunError, execute, newId, parseValue, pyramidProgram } from '../src/program.ts';

function act(kind: 'forward' | 'jump' | 'turnLeft' | 'turnRight' | 'conjure' | 'drop'): Block {
  return { id: newId(), type: 'act', act: kind };
}

function world(heights: number[] = []): World {
  const h = Array.from({ length: COLS }, (_, i) => heights[i] ?? 0);
  return new World({ ...startState(), heights: h });
}

// Runs the whole program and returns the world and the variables afterwards.
function runAll(program: Program, w: World, vars = new Map<string, number>()) {
  let steps = 0;
  for (const _ of execute(program, w, vars)) steps += 1;
  return { world: w, vars, steps };
}

test('repeat runs its body the given number of times', () => {
  const w = world();
  const program: Program = {
    main: [{ id: newId(), type: 'repeat', count: 3, body: [act('forward')] }],
    functions: {},
  };
  runAll(program, w);
  assert.equal(w.x, 3);
});

test('a variable sets the repeat count', () => {
  const w = world();
  const program: Program = {
    main: [
      { id: newId(), type: 'set', name: 'n', value: 4 },
      { id: newId(), type: 'repeat', count: 'n', body: [act('forward')] },
    ],
    functions: {},
  };
  runAll(program, w);
  assert.equal(w.x, 4);
});

test('change adds to a variable', () => {
  const w = world();
  const program: Program = {
    main: [
      { id: newId(), type: 'set', name: 'i', value: 0 },
      { id: newId(), type: 'change', name: 'i', value: 2 },
      { id: newId(), type: 'repeat', count: 'i', body: [act('forward')] },
    ],
    functions: {},
  };
  const run = runAll(program, w);
  assert.equal(run.vars.get('i'), 2);
  assert.equal(w.x, 2);
});

test('if runs its body only when the sensor is true', () => {
  const w = world([0, 1]);
  const program: Program = {
    main: [
      { id: newId(), type: 'if', cond: { kind: 'sensor', sensor: 'wall' }, body: [act('jump')] },
      act('forward'),
    ],
    functions: {},
  };
  runAll(program, w);
  // The wall in front makes the robot jump onto column 1, then it walks forward and falls to column 2.
  assert.equal(w.x, 2);
  assert.equal(w.y, 0);
});

test('a called function runs its blocks', () => {
  const w = world();
  const program: Program = {
    main: [
      { id: newId(), type: 'call', name: 'go' },
      { id: newId(), type: 'call', name: 'go' },
    ],
    functions: { go: [act('forward'), act('forward')] },
  };
  runAll(program, w);
  assert.equal(w.x, 4);
});

test('a function that calls itself stops with an error', () => {
  const w = world();
  const program: Program = {
    main: [{ id: newId(), type: 'call', name: 'f' }],
    functions: { f: [{ id: newId(), type: 'call', name: 'f' }] },
  };
  assert.throws(() => runAll(program, w), RunError);
});

test('a loop with no action stops with an error instead of hanging', () => {
  const w = world();
  const program: Program = {
    main: [{ id: newId(), type: 'while', cond: { kind: 'var', name: 'x' }, body: [] }],
    functions: {},
  };
  assert.throws(() => runAll(program, w, new Map([['x', 1]])), RunError);
});

test('a long program stops after the action limit', () => {
  const w = world();
  const program: Program = {
    main: [
      {
        id: newId(),
        type: 'repeat',
        count: 999,
        body: [{ id: newId(), type: 'repeat', count: 999, body: [act('turnRight')] }],
      },
    ],
    functions: {},
  };
  const run = runAll(program, w);
  assert.equal(run.steps, 2000);
});

test('a blocked action is reported and the run goes on', () => {
  const w = world([0, 2]);
  const program: Program = { main: [act('forward'), act('turnLeft')], functions: {} };
  const outcomes: boolean[] = [];
  for (const step of execute(program, w, new Map())) outcomes.push(step.outcome.ok);
  assert.deepEqual(outcomes, [false, true]);
  assert.equal(w.facing, -1);
});

test('the POMOC pyramid program builds a full pyramid on an empty row', () => {
  const w = world();
  const run = runAll(pyramidProgram(), w);
  assert.deepEqual(w.heights, [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  assert.equal(w.held, false);
  assert.equal(run.steps > 0, true);
  // every action succeeded: none was blocked
  const w2 = world();
  for (const step of execute(pyramidProgram(), w2, new Map())) {
    assert.equal(step.outcome.ok, true, `blocked: ${step.outcome.ok ? '' : step.outcome.reason}`);
  }
});

test('parseValue reads numbers and keeps names as text', () => {
  assert.equal(parseValue(' 3 '), 3);
  assert.equal(parseValue('count'), 'count');
  assert.equal(parseValue(''), '');
});
