# AGENTS.md — Island World Studio Governance & Engineering Rules

> Canonical governance file created in **Phase 0 (`V8.2`)** for **Island World Studio** (evolving over **Environment Asset Lab V7 — `7.3.0`**).

---

## 1. Standalone Architecture & External Boundary (V8.2 Final Decision)
1. **Complete Project Independence (`Standalone Tool`):**
   - Island World Studio MUST remain a completely standalone world-creation editor/tool.
   - NEVER merge this tool into **Shattered World** or make runtime/build depend on Shattered World's repository, engine files, or assets.
   - NEVER add direct code imports, shared runtime packages, or submodules coupling this codebase to Shattered World.
2. **Export / Import Boundary Only:**
   - Official integration boundary is strictly:
     `Island World Studio -> Generic Runtime Package -> External Import Adapter`
   - Any external game integration contract (such as Shattered World) MUST live in the separate contract document (`SHATTERED-WORLD-IMPORT-CONTRACT.md` in Phase 10).
   - **Future Phase 10 Reference Only:** Public Shattered World repository (`https://github.com/vallenelreec-ux/the-shattered-world-the-game-v2`) may be inspected read-only during Phase 10 to verify contract compatibility. NEVER modify Shattered World's repository and NEVER introduce code dependencies on it. Mark all unverified game details as `[PENDING VERIFICATION]`.

---

## 2. Core Preservation Rules (V7 Safety Net)
3. **Incremental Evolution, Never Rewrite:** Build V8 systems incrementally above existing V7 modules (`src/studios/*`, `src/variation/*`, `src/core/*`, `src/engine/*`). Do not delete existing working systems without prior analysis and explicit approval.
4. **Lock `src/engine/IslandInfrastructure.ts`:**
   - Do NOT rewrite `IslandInfrastructure.ts` or alter road/barrier geometry, materials, `RoadStyleId`, or `BarrierStyleId` as a side effect.
   - Prefer an external adapter (`RoadBarrierAdapter`) in Phase 7. Any change inside `IslandInfrastructure.ts` requires documented justification, impact scope, and prior user approval.
5. **Preserve V7 Compatibility:**
   - Do NOT break `environment-asset-recipe-v7` presets (`PresetStorage.ts`) or `environment-island-layout-v7` island layouts (`IslandStorage.ts`).
   - V7 -> V8 migration must be non-destructive (never delete or overwrite original V7 records in place).
6. **Separation of Data & Rendering:**
   - Never store `THREE.Object3D`, `THREE.BufferGeometry`, or `THREE.Material` references inside `WorldProject`, `WorldStore`, `CommandHistory`, or `WorldProjectStorage`.
   - `GLB` preview export (`src/exporters/exportPipeline.ts`) is strictly for asset/preview use and must NEVER replace `Native Project` or `Generic Runtime Package`.
7. **Determinism & Stable IDs:**
   - Never use `Math.random()` inside reproducible procedural generation (use `createRng` / `SeededRandom.ts`).
   - Do not use `Date.now()` as the permanent ID for generated V8 entities (use deterministic/counter-backed stable IDs).
8. **Incremental Updates & Chunk Isolation:**
   - Editing a local chunk, brush stroke, road, or placement must update only affected chunks/batches—never rebuild the entire world on every local edit.

---

## 3. Quality, Verification & Documentation Gates
9. **Phase Scope Discipline:** Complete one phase at a time per `V8.2-IMPLEMENTATION-ROADMAP.md`. Do not bundle multiple phases into one unverified change wave.
10. **Mandatory Build & Type Gate After Every Phase:**
    - Run `npm run lint` (`tsc --noEmit`) and confirm exit code `0`.
    - Run `npm run build` (`vite build`) and confirm exit code `0`.
    - Run Phase regression & verification checks (`tests/v7-baseline-check.ts` and `VerificationSuite.ts`).
11. **Measured Metrics Only:** Never state unmeasured FPS, draw-call, triangle, build-time, or memory-leak figures. Always record direct command/test output.
12. **Single Shared Memory (`conversation.md`):**
    - `conversation.md` in the repository root is the ONLY project engineering log/memory file. Do NOT create duplicate or replacement memory files.
    - **Append-only rule:** Always read the existing `conversation.md` first and append a new dated phase section—never erase or overwrite prior entries.

---

## 4. Human–AI Interaction Law (Mandatory, Applies To Every AI Agent)
13. **Arabic Communication Rule (Non-Negotiable):**
    - Every AI agent working on this project MUST talk to the project owner in **Arabic** — all explanations, questions, summaries, status reports, commit/PR descriptions, and conversation text.
    - Code, identifiers, file names, API names, and technical tokens remain in their original form (English), because they are code and MUST NOT be translated.
    - **Numerals:** Always write numbers with Western/Arabic numerals `1234567890` (ASCII digits). NEVER use Eastern Arabic-Indic numerals `٠١٢٣٤٥٦٧٨٩`.
    - If an AI agent replies in any other language first, it MUST immediately restate the answer in Arabic.

---

## 5. V9 Editor UI Redesign Rules (Approved `2026-12-14`)

14. **Governing Documents:** `V9-EDITOR-UI-REDESIGN.md` is the approved plan; `V9-UI-AUDIT.md` is the Phase UI-0 baseline and function-preservation checklist. Both are reference documents, not replacement memories.
15. **Phase Order Discipline:** Execute V9 phases in order (`UI-0` → `UI-8`), one phase per verified change wave. Do NOT start a later UI phase before the previous phase gate passes. `UI-0` is complete.
16. **UI-Only Boundary:** V9 changes are limited to the editor shell and interface layer. Never rewrite world engines, terrain/sculpt/water/biome/nature/object systems, save formats, or the `IndexedDB` schema (`island-world-studio-v8-db`) as part of a UI phase.
17. **Single Renderer:** Keep exactly one `THREE.WebGLRenderer` (`src/engine/LabViewportController.ts:240`). Never create a second renderer or replace the existing viewport canvas.
18. **No Fake UI Data:** Every panel must render real state from existing stores, callbacks, or metrics. Never invent placeholder numbers, logs, history entries, or job lists.
19. **Docking Decision (`V9.0`):** Do NOT add a third-party docking library. Use internal tabs, split regions, and resizable panels only. Re-evaluate only with a measured bundle-size justification.
20. **Layout Persistence:** Store UI layout/theme preferences under the dedicated key `iwstudio-v9-editor-layout-v1` in `localStorage`. Never store dock layout inside `WorldProject` or the world `IndexedDB` database.
21. **Shortcut Compatibility:** Preserve both `Ctrl/Cmd + Y` and `Ctrl/Cmd + Shift + Z` for redo, and keep the existing guard that ignores shortcuts inside `INPUT`/`SELECT`/`TEXTAREA`.
22. **Read-Only History API:** A full History panel requires a new read-only `CommandHistory.getEntries()` method. Treat that API addition as a separate, explicitly approved change; do not weaken undo/redo semantics.
23. **Regression Scope:** UI phases must keep `tests/v7-baseline-check.ts` and `tests/phase1` … `tests/phase11` green. Record measured FPS and frame-time baselines before and after UI work.
24. **Commit & Push Policy:** Do NOT commit or push V9 work unless the project owner explicitly requests it.
