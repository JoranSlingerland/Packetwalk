# Status: Network planner merge (2026-12-07)

Where the work on merging Subnetting and VLSM, the VNet planner and the hub-and-spoke designer into one **Network planner** stands. The design is in `docs/PLAN.md` ("Network planner"). Delete this file once PR 4 is merged.

## Done

| PR  | What                                                                                                  | State       |
| --- | ----------------------------------------------------------------------------------------------------- | ----------- |
| #36 | Core: plan text parser, layout, edits, exports (`src/core/plan`)                                      | Merged      |
| #37 | The page: CodeMirror editor (in a shadow root, for the CSP), maps, editable rows                      | Merged      |
| #39 | Old three tools removed; zoom links; add and remove networks; Workload sizing, quick-open and palette | Open, CI ok |

Merge #39 before PR 4.

## In progress: PR 4, polish (branch `feat/network-planner-polish`, from #39)

Committed and pushed on the branch; no PR yet:

- **Phone layout**
  - The page no longer runs wider than the screen. The cause was the grid's single column sizing to its content, plus a screen-reader-only label in the subnet table header escaping its scroll wrapper. Fixed with `grid-cols-[minmax(0,1fr)]` and a `relative` wrapper.
  - Below `md`, subnet rows stack: name and size, then address, usable and remove, then purpose. The editor is shorter on phones. The add-subnet row wraps.
- **Keyboard use of the maps** (`src/components/address-bar.tsx`)
  - A bar whose blocks have `onSelect` is one tab stop. ← → Home End move between blocks, focus shows the block's tip and lights up its line and row, and Enter or a click jumps to the line in the editor.
  - Bars without `onSelect` render as before.
  - Checked in Chrome with a script: the arrow moves focus, the editor line and row light up, the tip shows, and a click jumps to the line.

- **Equal split in the GUI** (`setSplit` in `src/core/plan/edit.ts`, `SplitRow` in `NetworkCard.tsx`)
  - A network with one address space and no subnets offers "Or split it equally: [/26 · 4 subnets] Split", which writes `split into /26` under the network line.
  - A split network shows the same select to change the size, and "Remove split". A hand-typed `split into 4` is rewritten as a prefix on change; its indent and comment are kept.
  - Four tests in `tests/src/core/plan/edit-export.test.ts`; checked in Chrome (split, resize, remove).
- **Supernet locator** (`src/tools/planner/SupernetLocator.tsx`) replaces the zoom wedge (`ZoomLink`) above each network's bar, which read as a stray diagonal line. It is one row: "in 10.20.0.0/16", a slim strip of the supernet with the other networks in grey and this one in its role colour, and the share it takes.
- **Phone check of export and help:** with the hub-and-spoke example, help and rules open, nothing runs wider than a 390px frame; the export tabs fit and the code block scrolls inside itself.

## Next steps

1. Typecheck, lint, tests (307), format and build pass on the branch.
2. Open PR 4 against `main` after #39 merges, or against #39's branch.
3. After PR 4: remove this file; tick the Network planner off in `docs/PLAN.md`; release as the next minor version.

## Notes for testing

- **Phone-width check:** a 390px iframe of a dev server (`vite --port 5199 --bypass-lock`). Headless Chrome on Windows lays out wider than 390px, and the production CSP (`frame-ancestors 'none'`) blocks framing the preview build.
- **Another preview server:** one runs on port 4173 (PID 2228, not started here), so start yours with `--bypass-lock` on another port. Restart the preview after each build, because it caches the file list.
- **Screenshots and focus:** the Chrome extension blurs the page when it takes a screenshot, which clears focus-driven highlights. Check focus states with a script instead.
