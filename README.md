# Building monuments

A 2D robot builds with sand blocks. You build its program from blocks, like Scratch or Logo, and then watch it run
one action at a time.

## How to play

- The robot stands on the top block of its column. Click a column to add a block, right-click to take one away.
- Drag a block from a column onto another column to move the top block there.
- Drag a block from the palette into the program, or click it to add it to the end. Drag a block onto the palette to
  delete it. Blocks can go inside `powtórz`, `powtarzaj dopóki` and `jeśli`.
- Actions: `idź naprzód`, `wskocz na bloczek` (only onto a block exactly one higher), `obróć w prawo` and
  `obróć w lewo`, `obróć bez strony` (turns around), `wyczaruj bloczek` (puts one block in the robot's hands), and `upuść bloczek` (places the held block
  on the column in front).
- Control: `powtórz N razy`, `powtarzaj dopóki…` and `jeśli…`, with a sensor (wall in front, hole in front, holding a
  block, or holding nothing) or `zmienna > 0`.
- Variables: `ustaw zmienną` and `zmień zmienną o`. A repeat can use a variable as its count.
- Functions: `+ funkcja` adds a new tab. Call it with `wywołaj funkcję`.
- Each action takes 0.7 s. A blocked action shows its reason over the robot and the program goes on.
- Space starts and pauses the run. Everything is saved in this browser.

Labels are in Polish, as the block names were chosen in Polish.

## Sources

- No external pictures, sounds or data. The blocks, the robot and the sky are drawn in code.

## How it was made

- Model: Claude Haiku 5.5 (`claude-haiku-5-5`), in Claude Code.
- Tokens: not recorded.

## Commands

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm test     # the world rules and the interpreter
pnpm build    # typecheck and build to dist/; must pass before a push
```
