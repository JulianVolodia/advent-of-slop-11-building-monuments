// The block editor: the palette, the program tree with nested blocks, function tabs, and dragging.
// Dragging uses pointer events, so it works with mouse and touch alike. A click on a palette item appends it.
import { type ActionKind, type Sensor } from './world.ts';
import { type Block, type Program, newId, parseValue, removeBlock } from './program.ts';

export interface Hooks {
  // Saves without redrawing: used while typing in a field, so the field keeps its focus.
  save(): void;
  // Saves and redraws the editor: used after any change to the shape of the program.
  refresh(): void;
}

type CondBlock = Extract<Block, { type: 'while' } | { type: 'if' }>;

export const ACTION_LABELS: Record<ActionKind, string> = {
  forward: 'idź naprzód',
  jump: 'wskocz na bloczek',
  turnRight: 'obróć w prawo',
  turnLeft: 'obróć w lewo',
  turn: 'obróć bez strony',
  conjure: 'wyczaruj bloczek',
  drop: 'upuść bloczek',
};

const SENSOR_LABELS: Record<Sensor, string> = {
  wall: 'przede mną ściana',
  hole: 'przede mną dziura',
  holding: 'trzymam bloczek',
  free: 'nic nie trzymam',
};

// The colour class of a block: moves, stone, control, variables, functions.
type Tone = 'act' | 'stone' | 'ctrl' | 'var' | 'fn';

interface PaletteEntry {
  key: string;
  label: string;
  group: string;
  tone: Tone;
}

const PALETTE: PaletteEntry[] = [
  { key: 'act:forward', label: ACTION_LABELS.forward, group: 'Ruch', tone: 'act' },
  { key: 'act:jump', label: ACTION_LABELS.jump, group: 'Ruch', tone: 'act' },
  { key: 'act:turnLeft', label: ACTION_LABELS.turnLeft, group: 'Ruch', tone: 'act' },
  { key: 'act:turnRight', label: ACTION_LABELS.turnRight, group: 'Ruch', tone: 'act' },
  { key: 'act:turn', label: ACTION_LABELS.turn, group: 'Ruch', tone: 'act' },
  { key: 'act:conjure', label: ACTION_LABELS.conjure, group: 'Bloczki', tone: 'stone' },
  { key: 'act:drop', label: ACTION_LABELS.drop, group: 'Bloczki', tone: 'stone' },
  { key: 'repeat', label: 'powtórz N razy', group: 'Sterowanie', tone: 'ctrl' },
  { key: 'while', label: 'powtarzaj dopóki…', group: 'Sterowanie', tone: 'ctrl' },
  { key: 'if', label: 'jeśli…', group: 'Sterowanie', tone: 'ctrl' },
  { key: 'set', label: 'ustaw zmienną', group: 'Zmienne', tone: 'var' },
  { key: 'change', label: 'zmień zmienną o', group: 'Zmienne', tone: 'var' },
  { key: 'call', label: 'wywołaj funkcję', group: 'Funkcje', tone: 'fn' },
];

function toneOf(block: Block): Tone {
  switch (block.type) {
    case 'act':
      return block.act === 'conjure' || block.act === 'drop' ? 'stone' : 'act';
    case 'repeat':
    case 'while':
    case 'if':
      return 'ctrl';
    case 'set':
    case 'change':
      return 'var';
    case 'call':
      return 'fn';
  }
}

const NAME_PATTERN = /^[\p{L}_][\p{L}\p{N}_]{0,15}$/u;
export function isValidName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

const registry = new Map<string, Block[]>();

export function makeBlock(key: string, functions: string[]): Block | null {
  if (key.startsWith('act:')) {
    return { id: newId(), type: 'act', act: key.slice(4) as ActionKind };
  }
  switch (key) {
    case 'repeat':
      return { id: newId(), type: 'repeat', count: 3, body: [] };
    case 'while':
      return { id: newId(), type: 'while', cond: { kind: 'sensor', sensor: 'wall' }, body: [] };
    case 'if':
      return { id: newId(), type: 'if', cond: { kind: 'sensor', sensor: 'wall' }, body: [] };
    case 'set':
      return { id: newId(), type: 'set', name: 'x', value: 0 };
    case 'change':
      return { id: newId(), type: 'change', name: 'x', value: 1 };
    case 'call': {
      const first = functions[0];
      if (first === undefined) return null;
      return { id: newId(), type: 'call', name: first };
    }
    default:
      return null;
  }
}

// ---- small DOM helpers ----

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function text(label: string): HTMLSpanElement {
  return h('span', { class: 'lbl' }, label);
}

function field(value: string, onInput: (v: string) => void, extra = ''): HTMLInputElement {
  const input = h('input', { type: 'text', class: `field ${extra}`.trim(), value });
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

// ---- tabs for the main program and the functions ----

export function renderTabs(
  root: HTMLElement,
  program: Program,
  tab: string,
  select: (tab: string) => void,
  add: () => void,
  remove: () => void,
): void {
  const names = Object.keys(program.functions);
  const main = h('button', { class: tab === 'main' ? 'tab active' : 'tab' }, 'Główny');
  main.addEventListener('click', () => select('main'));
  const buttons: Node[] = [main];
  for (const name of names) {
    const b = h('button', { class: tab === name ? 'tab active' : 'tab' }, `funkcja ${name}`);
    b.addEventListener('click', () => select(name));
    buttons.push(b);
  }
  const plus = h('button', { class: 'tab ghost' }, '+ funkcja');
  plus.addEventListener('click', add);
  buttons.push(plus);
  if (tab !== 'main') {
    const del = h('button', { class: 'tab ghost danger' }, 'usuń tę funkcję');
    del.addEventListener('click', remove);
    buttons.push(del);
  }
  root.replaceChildren(...buttons);
}

// ---- the program tree ----

export function renderEditor(root: HTMLElement, program: Program, tab: string, hooks: Hooks): void {
  registry.clear();
  const list = tab === 'main' ? program.main : (program.functions[tab] ?? []);
  registry.set('root', list);
  const stack = h('div', { class: 'stack', 'data-list': 'root' });
  for (const block of list) stack.append(blockEl(block, program, hooks));
  root.replaceChildren(stack);
}

function blockEl(block: Block, program: Program, hooks: Hooks): HTMLElement {
  const el = h('div', { class: `blk ${toneOf(block)}`, 'data-id': block.id, 'data-type': block.type });
  // The whole block is a handle, except its fields and buttons, which keep working as usual.
  el.addEventListener('pointerdown', (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('input, select, button, option')) return;
    e.stopPropagation(); // a block nested inside this one starts its own drag
    startDrag({ kind: 'block', id: block.id }, e, program, hooks);
  });
  const grip = h('span', { class: 'grip', title: 'Przeciągnij' }, '⠿');
  const head = h('div', { class: 'head' }, grip);

  switch (block.type) {
    case 'act':
      head.append(text(ACTION_LABELS[block.act]));
      break;
    case 'repeat':
      head.append(text('powtórz'), field(String(block.count), (v) => {
        block.count = parseValue(v);
        hooks.save();
      }, 'num'), text('razy'));
      break;
    case 'while':
    case 'if':
      head.append(text(block.type === 'while' ? 'powtarzaj dopóki' : 'jeśli'), condEditor(block, hooks));
      break;
    case 'set':
      head.append(text('ustaw'), field(block.name, (v) => {
        block.name = v.trim();
        hooks.save();
      }, 'name'), text('na'), numberField(block.value, (n) => {
        block.value = n;
        hooks.save();
      }));
      break;
    case 'change':
      head.append(text('zmień'), field(block.name, (v) => {
        block.name = v.trim();
        hooks.save();
      }, 'name'), text('o'), numberField(block.value, (n) => {
        block.value = n;
        hooks.save();
      }));
      break;
    case 'call': {
      const select = h('select', { class: 'field' });
      const names = Object.keys(program.functions);
      if (!names.includes(block.name)) select.append(h('option', { value: block.name }, block.name || '—'));
      for (const name of names) {
        const opt = h('option', { value: name }, name);
        if (name === block.name) opt.selected = true;
        select.append(opt);
      }
      select.addEventListener('change', () => {
        block.name = select.value;
        hooks.save();
      });
      head.append(text('wywołaj'), select);
      break;
    }
  }

  const del = h('button', { class: 'del', title: 'Usuń blok' }, '×');
  del.addEventListener('click', () => {
    removeBlock(program, block.id);
    hooks.refresh();
  });
  head.append(del);
  el.append(head);

  if (block.type === 'repeat' || block.type === 'while' || block.type === 'if') {
    el.classList.add('has-body');
    const body = h('div', { class: 'stack inner', 'data-list': block.id });
    registry.set(block.id, block.body);
    for (const child of block.body) body.append(blockEl(child, program, hooks));
    el.append(body);
  }
  return el;
}

function numberField(value: number, onInput: (n: number) => void): HTMLInputElement {
  const input = h('input', { type: 'number', class: 'field num', step: '1', value: String(value) });
  input.addEventListener('input', () => {
    const n = Math.trunc(Number(input.value));
    onInput(Number.isFinite(n) ? n : 0);
  });
  return input;
}

function condEditor(block: CondBlock, hooks: Hooks): HTMLElement {
  const select = h('select', { class: 'field' });
  for (const sensor of Object.keys(SENSOR_LABELS) as Sensor[]) {
    const opt = h('option', { value: sensor }, SENSOR_LABELS[sensor]);
    if (block.cond.kind === 'sensor' && block.cond.sensor === sensor) opt.selected = true;
    select.append(opt);
  }
  const varOpt = h('option', { value: 'var' }, 'zmienna > 0');
  if (block.cond.kind === 'var') varOpt.selected = true;
  select.append(varOpt);

  const name = h('input', {
    type: 'text',
    class: 'field name',
    value: block.cond.kind === 'var' ? block.cond.name : '',
    placeholder: 'nazwa',
  });
  name.hidden = block.cond.kind !== 'var';
  name.addEventListener('input', () => {
    block.cond = { kind: 'var', name: name.value.trim() };
    hooks.save();
  });

  select.addEventListener('change', () => {
    if (select.value === 'var') {
      block.cond = { kind: 'var', name: name.value.trim() };
      name.hidden = false;
    } else {
      block.cond = { kind: 'sensor', sensor: select.value as Sensor };
      name.hidden = true;
    }
    hooks.save();
  });

  const wrap = h('span', { class: 'cond' }, select, name);
  return wrap;
}

// ---- the palette ----

export function renderPalette(root: HTMLElement, program: Program, hooks: Hooks): void {
  const functions = Object.keys(program.functions);
  const groups = new Map<string, PaletteEntry[]>();
  for (const entry of PALETTE) {
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  }
  const sections: Node[] = [];
  for (const [group, entries] of groups) {
    const items = entries.map((entry) => {
      const disabled = entry.key === 'call' && functions.length === 0;
      const item = h('div', {
        class: `pal ${entry.tone}${disabled ? ' disabled' : ''}`,
        'data-key': entry.key,
        title: disabled ? 'Najpierw dodaj funkcję' : entry.label,
      }, entry.label);
      if (!disabled) {
        item.addEventListener('pointerdown', (e) =>
          startDrag({ kind: 'palette', key: entry.key }, e, program, hooks, () => {
            pulse(item);
            appendToRoot(entry.key, program, hooks);
          }),
        );
      }
      return item;
    });
    sections.push(h('h3', {}, group), ...items);
  }
  root.replaceChildren(...sections);
}

// ---- dragging ----

type Source = { kind: 'palette'; key: string } | { kind: 'block'; id: string };

interface Drag {
  source: Source;
  x0: number;
  y0: number;
  moved: boolean;
  ghost: HTMLElement | null;
  // The ghost eases towards the pointer, so it lags behind and tilts a little when it moves.
  gx: number;
  gy: number;
  px: number;
  py: number;
  frame: number | null;
  program: Program;
  hooks: Hooks;
  // What a click on a palette item does: appends it to the current list.
  onClick?: () => void;
}

let drag: Drag | null = null;
let overEl: HTMLElement | null = null;
// The line that shows where the dragged block will land.
const indicator = h('div', { class: 'drop-line' });

// Remembers where every block is, so that after a change they can glide from there to their new place.
export function snapshotBlocks(root: HTMLElement): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>('.blk').forEach((el) => {
    if (el.dataset.id) map.set(el.dataset.id, el.getBoundingClientRect());
  });
  return map;
}

// Blocks that moved glide from their old place; new blocks pop in with a small overshoot.
export function animateBlocks(root: HTMLElement, before: Map<string, DOMRect>): void {
  root.querySelectorAll<HTMLElement>('.blk').forEach((el) => {
    const was = before.get(el.dataset.id ?? '');
    if (was === undefined) {
      el.animate(
        [
          { transform: 'scale(0.5)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 360, easing: 'cubic-bezier(.3,1.5,.5,1)' },
      );
      return;
    }
    const now = el.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
      { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  });
}

// A short squeeze of a palette item, so a click visibly does something.
export function pulse(el: HTMLElement): void {
  el.animate(
    [{ transform: 'scale(0.9)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }],
    { duration: 300, easing: 'ease-out' },
  );
}

function startDrag(
  source: Source,
  e: PointerEvent,
  program: Program,
  hooks: Hooks,
  onClick?: () => void,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  drag = {
    source,
    x0: e.clientX,
    y0: e.clientY,
    moved: false,
    ghost: null,
    gx: e.clientX,
    gy: e.clientY,
    px: e.clientX,
    py: e.clientY,
    frame: null,
    program,
    hooks,
    onClick,
  };
}

// The ghost is a copy of the block itself, or a label for a palette item.
function makeGhost(d: Drag): HTMLElement {
  if (d.source.kind === 'block') {
    const el = document.querySelector<HTMLElement>(`.blk[data-id="${d.source.id}"]`);
    if (el !== null) {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.classList.remove('dragging', 'running');
      copy.classList.add('drag-ghost');
      copy.style.width = `${el.offsetWidth}px`;
      return copy;
    }
  }
  const key = d.source.kind === 'palette' ? d.source.key : '';
  return h('div', { class: 'drag-ghost label' }, PALETTE.find((p) => p.key === key)?.label ?? '');
}

function follow(): void {
  const d = drag;
  if (d === null || d.ghost === null) return;
  d.gx += (d.px - d.gx) * 0.28;
  d.gy += (d.py - d.gy) * 0.28;
  const tilt = Math.max(-9, Math.min(9, (d.px - d.gx) * 0.3));
  d.ghost.style.transform = `translate(${d.gx}px, ${d.gy}px) translate(-30%, -50%) rotate(${tilt}deg)`;
  d.frame = requestAnimationFrame(follow);
}

type Target =
  | { kind: 'palette' }
  | { kind: 'list'; listId: string; el: HTMLElement; index: number };

// The list that is under the pointer, or the nearest one within a generous margin, so that dropping
// a little outside a list still lands in it. The innermost list wins where lists are nested.
const DROP_MARGIN = 22;
function zoneAt(x: number, y: number): HTMLElement | null {
  let found: HTMLElement | null = null;
  document.querySelectorAll<HTMLElement>('#editor [data-list]').forEach((zone) => {
    const r = zone.getBoundingClientRect();
    if (x >= r.left - DROP_MARGIN && x <= r.right + DROP_MARGIN && y >= r.top - DROP_MARGIN && y <= r.bottom + DROP_MARGIN) {
      found = zone;
    }
  });
  return found;
}

// Below the header of a loop or condition, the pointer is over its body, even where the body itself
// is not under it (the bottom padding of the block). Without this, a block dropped there lands after the loop.
function bodyBelowHeader(el: HTMLElement, y: number): HTMLElement | null {
  if (el.closest('.stack.inner')) return null;
  const block = el.closest<HTMLElement>('.blk.has-body');
  if (block === null) return null;
  const head = block.querySelector<HTMLElement>(':scope > .head');
  const body = block.querySelector<HTMLElement>(':scope > .stack.inner');
  if (head === null || body === null) return null;
  return y > head.getBoundingClientRect().bottom ? body : null;
}

function targetAt(x: number, y: number, draggedId?: string): Target | null {
  const el = document.elementFromPoint(x, y);
  if (el instanceof HTMLElement && el.closest('#palette')) return { kind: 'palette' };
  const list =
    (el instanceof HTMLElement ? bodyBelowHeader(el, y) ?? el.closest<HTMLElement>('[data-list]') : null) ??
    zoneAt(x, y);
  if (!list) return null;
  const children = [...list.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('blk') && c.dataset.id !== draggedId,
  );
  let index = 0;
  for (const child of children) {
    const r = child.getBoundingClientRect();
    if (y > r.top + r.height / 2) index += 1;
  }
  return { kind: 'list', listId: list.dataset.list ?? '', el: list, index };
}

// Shows the drop line at the index the block would land on, and highlights that list.
function highlight(target: Target | null, draggedId?: string): void {
  if (overEl) overEl.classList.remove('over');
  overEl = null;
  if (target?.kind !== 'list') {
    indicator.remove();
    return;
  }
  overEl = target.el;
  overEl.classList.add('over');
  const children = [...target.el.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('blk') && c.dataset.id !== draggedId,
  );
  const ref = children[target.index] ?? null;
  if (!indicator.isConnected) {
    indicator.animate([{ opacity: 0, transform: 'scaleX(0.3)' }, { opacity: 1, transform: 'scaleX(1)' }], {
      duration: 180,
      easing: 'ease-out',
    });
  }
  if (indicator.parentElement !== target.el || indicator.nextElementSibling !== ref) {
    target.el.insertBefore(indicator, ref);
  }
}

document.addEventListener('pointermove', (e) => {
  if (drag === null) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    drag.moved = true;
    drag.ghost = makeGhost(drag);
    document.body.append(drag.ghost);
    if (drag.source.kind === 'block') {
      document.querySelector(`.blk[data-id="${drag.source.id}"]`)?.classList.add('dragging');
    }
    drag.frame = requestAnimationFrame(follow);
  }
  drag.px = e.clientX;
  drag.py = e.clientY;
  document.querySelector('#editor')?.classList.add('is-dragging');
  const draggedId = drag.source.kind === 'block' ? drag.source.id : undefined;
  highlight(targetAt(e.clientX, e.clientY, draggedId), draggedId);
});

document.addEventListener('pointerup', (e) => {
  const d = drag;
  drag = null;
  highlight(null);
  indicator.remove();
  if (d === null) return;
  if (d.frame !== null) cancelAnimationFrame(d.frame);
  document.querySelector('#editor')?.classList.remove('is-dragging');
  if (!d.moved) {
    d.onClick?.();
    return;
  }
  const ghost = d.ghost;
  document.querySelector('.dragging')?.classList.remove('dragging');
  finishDrop(d, e.clientX, e.clientY);
  // the copy fades out where the block now is
  ghost?.animate([{ opacity: 0.95 }, { opacity: 0, transform: `${ghost.style.transform} scale(0.9)` }], {
    duration: 180,
    easing: 'ease-in',
  }).addEventListener('finish', () => ghost.remove());
});

function finishDrop(d: Drag, x: number, y: number): void {
  const draggedId = d.source.kind === 'block' ? d.source.id : undefined;
  const target = targetAt(x, y, draggedId);
  if (target === null) return;

  if (target.kind === 'palette') {
    if (draggedId !== undefined) {
      removeBlock(d.program, draggedId);
      d.hooks.refresh();
    }
    return;
  }

  const list = registry.get(target.listId);
  if (list === undefined) return;

  if (d.source.kind === 'block') {
    const dragged = document.querySelector<HTMLElement>(`[data-id="${d.source.id}"]`);
    if (dragged !== null && dragged.contains(target.el)) return; // a block cannot go inside itself
    const removed = removeBlock(d.program, d.source.id);
    if (removed === null) return;
    list.splice(target.index, 0, removed.block);
  } else {
    const block = makeBlock(d.source.key, Object.keys(d.program.functions));
    if (block === null) return;
    list.splice(target.index, 0, block);
  }
  d.hooks.refresh();
}

// Appends a palette block to the end of the current tab's main list (used by a click).
export function appendToRoot(key: string, program: Program, hooks: Hooks): void {
  const list = registry.get('root');
  if (list === undefined) return;
  const block = makeBlock(key, Object.keys(program.functions));
  if (block === null) return;
  list.push(block);
  hooks.refresh();
}

export function setRunning(blockId: string | null): void {
  document.querySelectorAll('.blk.running').forEach((el) => el.classList.remove('running'));
  if (blockId === null) return;
  document.querySelector(`.blk[data-id="${blockId}"]`)?.classList.add('running');
}
