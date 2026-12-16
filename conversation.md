# conversation.md — Island World Studio Engineering Log & Shared Memory

> **Canonical Memory File:** `/conversation.md` (single source of truth per `AGENTS.md` and `V8.2-IMPLEMENTATION-ROADMAP.md`).
> **Rule:** Append-only across phases. Read existing entries before appending; never replace or duplicate this file.

---

## Phase 0 — V7 Baseline, Governance & Safety Net (`2026-12-12`)

### 1. Repository & Governance Verification
- Checked root `/` and subdirectories (`ls -la`, `find`, `git status -s`):
  - Workspace is not initialized as a Git repository (`fatal: not a git repository`).
  - Verified neither `AGENTS.md` nor `conversation.md` pre-existed anywhere in the workspace before creation.
  - Created canonical `/AGENTS.md` and `/conversation.md` at the workspace root without modifying any `src/` runtime behavior.
- **No V7 `src/` application files were modified in Phase 0.**

---

### 2. Verified V7 (`7.3.0`) Architecture & Codebase Inventory
| Layer | Key Files | Role in V7 |
|---|---|---|
| **Types & Contracts** | `src/types/lab.ts`, `src/types/treeStudio.ts` | Defines `GENERATOR_VERSION = '7.3.0'`, `AssetPreset` (`environment-asset-recipe-v7`), `IslandLayoutData` (`environment-island-layout-v7`), `RoadStyleId` (5), `BarrierStyleId` (6), `GroundTextureSettings`, `TreeStudioConfig`. |
| **Core Utilities & Caches** | `src/core/SeededRandom.ts`, `src/core/GeometryUtils.ts`, `src/core/MaterialManager.ts`, `src/core/ResourceManager.ts`, `src/core/GroundTextures.ts` | Deterministic RNG (`createRng`), `SkelBuilder`, instancing helpers, cached Canvas2D PBR textures (`512x512` + Sobel normals), shared GPU resource tracking & disposal. |
| **V7 Persistence** | `src/core/PresetStorage.ts`, `src/core/IslandStorage.ts`, `src/core/CustomGlbStorage.ts` | `localStorage` for presets & island workspace; `IndexedDB` (`env-asset-lab-v7-glb-db`) for raw GLB `ArrayBuffer` assets; JSON validators. |
| **Procedural Studios** | `src/studios/plantGenerator.ts`, `src/studios/oakStudioGenerator.ts`, `src/variation/VariationEngine.ts` | `GENERATOR_REGISTRY` for `tree` (`generic`, `oak`, `pine`, `birch`, `palm`, `willow`, `dead`), `bush`, `flower`, `grass`, `rock`. |
| **Island & Scene Engine** | `src/engine/IslandEnvironment.ts`, `src/engine/IslandBuilder.ts`, `src/engine/IslandInfrastructure.ts`, `src/engine/IslandScatter.ts`, `src/engine/SeasonEffects.ts`, `src/engine/LabViewportController.ts`, `src/engine/VerificationSuite.ts` | Single radial island heightmap (`5` shapes), per-placement LOD/GLB builder, procedural roads & barriers engine, biome scatter, wind/season FX, Three.js viewport & verification. |
| **Export & UI** | `src/exporters/exportPipeline.ts`, `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/IslandBuilderPanel.tsx` | Bakes `InstancedMesh`/LOD meshes into single `.glb`, LOD `.zip`, or `.json`; React editor UI (`App.tsx`: 2,182 lines; `LabViewportController.ts`: 1,792 lines). |

---

### 3. Documented Behavior: `src/engine/IslandBuilder.ts`
- **Template Caching:** Caches procedural `CachedTemplate` levels keyed by `(qualityProfile, type, species, sub-species, seed, size, density, detail, palette, season, hueJitter, JSON(treeStudio))`.
- **LOD Policy:**
  - `high`: single level `[Math.max(2, preset.detail)]`.
  - `low-draw`: single level `[1]`.
  - `balanced`: up to 3 distinct `THREE.LOD` levels `[detail, max(1, detail - 1), 1]` using `LOD_DISTANCES`: `tree [0,18,38]`, `bush [0,11,24]`, `flower/grass [0,8,18]`, `rock [0,16,36]`, `glb [0,28,60]`.
- **Instancing Scope:** Leaf/petal sub-parts inside an asset use `THREE.InstancedMesh` sharing cached `instanceMatrix` / `instanceColor`, **but each placement creates its own `THREE.LOD` or `THREE.Group`** (`placementNodes: Map<string, PlacementNodeEntry>`), meaning 1,500 placements produce per-placement draw calls (key target for Phase 9 `ChunkInstancer`).
- **Special Handling:**
  - Winter trees (`type === 'tree' && season === 'winter'`) drop non-`keepInWinter` foliage instanced meshes.
  - Custom `glb` assets clone via `SkeletonUtils.clone`, auto-play clip `animations[0]` via `THREE.AnimationMixer` (`stepAnimations(dt)`), and fall back to a yellow wireframe `BoxGeometry` placeholder when the IndexedDB GLB is missing.
  - `stepDistanceCulling(cameraPos)` toggles `entry.node.visible` using squared distance against `optimization.cullDistance` (default `95`, clamped `[35, 180]`).

---

### 4. Documented Behavior: `src/engine/IslandInfrastructure.ts` (**PROTECTED**)
- **Canonical Styles Preserved:**
  - `RoadStyleId`: `dirt`, `cobble`, `stone`, `gravel`, `boardwalk`.
  - `BarrierStyleId`: `wood_fence`, `stone_wall`, `palisade`, `rope_post`, `hedge`, `iron_rail`.
- **Road Pipeline:**
  - `256x512` procedural CanvasTexture diffuse + wrap-around Sobel normal maps cached per style (`roadTextures`, `roadMaterials`).
  - `CatmullRomCurve3(..., false, 'centripetal', 0.45)` path sampling (`~1.1m` step), 5-column cross-section (`lSkirt, lEdge, center, rEdge, rSkirt`) skirted ribbon conforming to `heightFn(x, z)`, plus optional `safeMerge` curbs (stone/wood) and boardwalk cross-planks/pilings.
- **Barrier Pipeline:**
  - Supports `closed: boolean` loop, `height` (`[0.5, 3.5]`), `spacing` (`[1.0, 5.0]`), merging primary and accent sub-geometries cleanly per barrier via `safeMerge`.
- **Caching & Export Safety:**
  - `sync(roads, barriers, heightFn, terrainKey)` diffs active IDs and skips unchanged items via cache keys `${terrainKey}|...|${JSON.stringify(points)}`.
  - **V8 Note:** Currently a single global `terrainKey` invalidates *all* roads/barriers whenever terrain changes; Phase 7 will wrap `IslandInfrastructure` externally via `RoadBarrierAdapter` and chunk-scoped cache keys without rewriting `IslandInfrastructure.ts`.
  - `draftGroup.userData.excludeFromExport = true` prevents interactive draft markers from entering GLB exports.

---

### 5. Documented V7 Persistence & Export Pipeline
- **Presets (`PresetStorage.ts`):** `localStorage` key `'env-asset-lab-v7-presets'` (max 40 entries, format `'environment-asset-recipe-v7'`, density `[15, 100]`, size `[0.5, 2.0]`).
- **Islands (`IslandStorage.ts`):** `localStorage` key `'env-asset-lab-v7-islands-workspace-v1'` (auto-migrates legacy `'env-asset-lab-v7-island-v1'`), format `'environment-island-layout-v7'`, `radius` clamped `[22, 58]`, `cullDistance` clamped `[35, 180]`, preserves `roads` & `barriers`.
- **Custom GLBs (`CustomGlbStorage.ts`):** IndexedDB `'env-asset-lab-v7-glb-db'` (store `'glbs'`, raw `ArrayBuffer` + `MeshoptDecoder` support).
- **Export (`exportPipeline.ts`):** `bakeGroupForExport` skips `userData.excludeFromExport`, flattens `InstancedMesh` matrices into triangle buffers, exports binary `.glb`, multi-LOD `.zip`, or JSON.

---

### 6. Measured Verification, Build & Headless Baseline Results
Added canonical V7 regression fixture `/tests/fixtures/v7-baseline-sample.json` and headless runner `/tests/v7-baseline-check.ts` (zero side-effects on `src/`):

#### Build & Type Gates
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`** (0 errors).
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1696 modules transformed`, built in **`984ms`**).
  - `dist/index.html`: `1.31 kB` (`gzip: 0.57 kB`)
  - `dist/assets/index-B5p5ap2g.css`: `24.67 kB` (`gzip: 5.68 kB`)
  - `dist/assets/index-B_Tptl8n.js`: `1,513.75 kB` (`gzip: 404.60 kB`)

#### Headless Baseline Measurements (`npx tsx tests/v7-baseline-check.ts`)
- **Fixture & Validation:** `7,413 bytes` JSON, `validateIslandLayoutJson` = **`2.34 ms`** (`8 placements`, `5 roads`, `6 barriers`).
- **Terrain Shapes Determinism (`sampleIslandHeight`, 5 shapes):**
  - `meadow`: center `2.726m`, coast `-2.630m`, grid scan `1.89 ms`
  - `cove`: center `1.685m`, coast `-2.677m`, grid scan `1.25 ms`
  - `plateau`: center `2.612m`, coast `-2.630m`, grid scan `0.91 ms`
  - `archipelago`: center `2.411m`, coast `-3.506m`, grid scan `1.92 ms`
  - `volcanic`: center `2.504m`, coast `-2.630m`, grid scan `2.17 ms`
- **Procedural Generators (Exact Seed Determinism 100% Pass):**
  - `tree/oak(studio)` (`seed=1101`): `1,626` instances, `2` meshes, `21,004` tris, checksum `88113`, `179.38 ms`
  - `tree/pine` (`seed=1409`): `3,539` instances, `2` meshes, `38,194` tris, checksum `15281`, `96.06 ms`
  - `tree/dead` (`seed=1777`): `0` instances, `1` mesh, `11,842` tris, checksum `63037`, `64.06 ms`
  - `bush/flowering` (`seed=2105`): `4,873` instances, `3` meshes, `51,938` tris, checksum `28795`, `36.51 ms`
  - `flower/daisy` (`seed=3109`): `114` instances, `4` meshes, `1,680` tris, checksum `26270`, `4.12 ms`
  - `grass/meadow` (`seed=4111`): `216` instances, `1` mesh, `2,160` tris, checksum `6917`, `9.53 ms`
  - `rock/boulder` (`seed=5119`): `4` instances, `1` mesh, `420` tris, checksum `5929`, `50.43 ms`
- **`IslandBuilder` (`balanced` profile):** `171.54 ms`, `8` built placements (`7` cached procedural templates + `1` missing-GLB wireframe fallback), `10,373` instances; culling `8 -> 0` objects at `500m`.
- **`IslandInfrastructure` (5 Roads + 6 Barriers):**
  - Cold `sync()`: **`215.21 ms`** (`5` roads, `6` barriers)
  - Warm cache-hit `sync()`: **`0.24 ms`** (`0` rebuilds)
  - Roads total: **`8` meshes**, **`10,441` vertices**, **`5,144` triangles**, deterministic checksum **`-400134`**
  - Barriers total: **`12` meshes**, **`32,898` vertices**, **`10,966` triangles**, deterministic checksum **`1857870`**
- **`IslandScatter` (`medium`, `seed=9021`):** `5.68 ms`, **`136` placements** (100% deterministic transform parity).
- **Live Browser / Android WebGL Metrics (`FPS`, `drawCalls`, `gpuGeometries`, `gpuTextures`):** `[PENDING LIVE BROWSER/ANDROID PROFILING]` — not fabricated in headless CLI; will be recorded from WebGL `VerificationSuite` / browser profiler on PC & Android.

---

### 7. Identified V7 Technical Debt & Phase 1–11 Risks
1. **`localStorage` ~5 MB Limit:** Blocks large V8 `HeightField` chunks -> solved in **Phase 1** via `IndexedDB` (`WorldProjectStorage.ts`).
2. **`Date.now()` IDs:** Used in `IslandStorage.ts`, `IslandScatter.ts`, `PresetStorage.ts`, and `App.tsx` -> V8 entities must use deterministic/counter-backed stable IDs (`SeededRandom.ts`).
3. **Monolithic UI/Viewport Files:** `src/App.tsx` (2,182 lines) and `src/engine/LabViewportController.ts` (1,792 lines) -> extract focused adapters/modules incrementally starting Phase 2–5.
4. **Per-Placement Draw Calls:** `IslandBuilder` instantiates one `THREE.LOD` / `THREE.Group` per placement -> Phase 9 introduces `ChunkInstancer` (`Swap-Remove` + `Detach-on-Edit`).
5. **Global `terrainKey` & Limited Undo:** Sculpting would rebuild all roads unless chunk-scoped (`RoadBarrierAdapter`, Phase 7), and V7 undo only covers `placements` -> unified `CommandHistory` in Phase 1 & Phase 5.
6. **Preset Density Range Lesson Learned:** `validatePresetJson` strictly expects `density` in `[10, 150]` (V7 UI uses `[15, 100]`, NOT normalized `0..1`); all V7->V8 migration tests must validate real starter ranges.

---

### 8. Future Phase 10 External Integration Note (`[PENDING VERIFICATION]`)
- **Reference URL Provided for Phase 10 Study Only:** `https://github.com/vallenelreec-ux/the-shattered-world-the-game-v2`
- **Phase 0 Boundaries Preserved:** Repository was NOT cloned, inspected, modified, or linked in Phase 0.
- **V8.2 Architectural Mandate:** Island World Studio remains 100% standalone (`Export -> Generic Runtime Package -> External Import Adapter`). Integration verification against Shattered World belongs exclusively to Phase 10 via `SHATTERED-WORLD-IMPORT-CONTRACT.md` (`[PENDING VERIFICATION]`).

---
*Phase 0 complete. Halted pending user review before Phase 1.*

---

### 9. Phase 0 Review Addendum — Round-Trip Parity & Audit Boundaries (`2026-12-12`)
- **Serialize → Deserialize → `validateIslandLayoutJson` Verification:**
  - Verified that neither `src/` nor the initial script performed a full deep field-by-field equality check after `validateIslandLayoutJson`.
  - Added `assertLayoutRoundTripParity` inside `/tests/v7-baseline-check.ts` ONLY (zero changes to `src/`): verifies exact parity across `format`, `savedAt`, `name`, `config`, `ground`, `optimization`, all `8` placements (including nested `preset`, `locks`, `treeStudio`, and `customGlb*`), all `5` roads, and all `6` barriers, plus a second-pass `JSON.stringify -> JSON.parse -> validateIslandLayoutJson` byte-for-byte idempotence check (`idempotentPass2: true`, `validateMs: 2.07 ms`).
- **Git / Branch Audit Scope Limitation:**
  - Because `.git` is absent in the `/app/applet` container (`fatal: not a git repository`), file discovery for `AGENTS.md` and `conversation.md` covered **only the active workspace filesystem** (`find`, `ls -la`). No Git commit history, remotes, or external/other branches were accessible or claimed to have been inspected.
- **Read-Only Test Guarantee:**
  - `tests/v7-baseline-check.ts` runs strictly in memory (`validateIslandLayoutJson`, `sampleIslandHeight`, `GENERATOR_REGISTRY`, `IslandBuilder`, `IslandInfrastructure`, `generateIslandBiomeScatter`) with a process-local Node Canvas shim and zero writes to `src/`, `localStorage`, `IndexedDB`, or V7 user data.

---

## Phase 1 — World Project Foundation, `IndexedDB` Storage & V7 Migration (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/types/world.ts`**: Defined standalone `WorldProject` (`format: 'island-world-project-v8'`, `formatVersion: 8`), `WorldSettings` (`width`, `length`, `seaLevel`, `seed`, `terrainResolution`, `cellSize`, `chunkSize`), `IslandDefinition`, `TerrainChunkDocument`, `TerrainOperation`, `WaterDocument`, `BiomeDefinition`, `WorldPlacement`, `WorldLayer` (`00..12`), `WorldMarker`, `V7MigrationBridge`, `WorldSaveStatus`, and `WorldProjectBinaryPayload`. Reuses V7 `IslandRoad`, `IslandBarrier`, `AssetPreset`, and `GroundTextureSettings` directly from `src/types/lab.ts`. Zero `three` imports.
- **`src/core/SeededRandom.ts`**: Added deterministic `createStableId(prefix, counter, seed)` and `createStableIdSequence(seed, startCounter)` so V8 entities never rely on `Date.now()`.
- **`src/core/WorldProjectStorage.ts`**: Implemented `IndexedDbWorldProjectBackend` (object stores `'projects'`, `'chunks'`, `'recovery'`, `'recovery_chunks'` with transactional multi-store commits and recovery isolation), `MemoryWorldProjectBackend` (exact rollback semantics for headless tests and fault injection), and `WorldProjectStorage` (debounced `scheduleAutosave`, `flushAutosave`, `cancelAutosave`).
- **`src/world/CommandHistory.ts`**: Implemented logical data-only `CommandHistory` (`execute`, `pushExecuted`, `undo`, `redo`, subscriptions) with zero `three` imports.
- **`src/world/WorldLayers.ts`**: Implemented the 13 canonical layers (`00 World Settings` through `12 Gameplay Markers`) with `show/hide/lock/export` helpers.
- **`src/core/migrateV7ToV8.ts`**: Implemented non-destructive `migrateV7LayoutToWorldProject` and `migrateV7SavedIslandEntryToWorldProject` (preserves `placements`, `roads`, `barriers`, `seed`, `v7Bridge`, generates archipelago sub-islets when `shape === 'archipelago'`, and records warnings for unsupported fields without mutating V7 inputs).
- **`src/world/WorldStore.ts`**: Connected active `WorldProject`, `Float32Array` `chunkBuffers`, `CommandHistory`, `WorldLayers`, debounced autosave, `saveProjectNow(faultHook?)`, `loadProject`, `restoreRecovery`, and `importFromV7Layout`.
- **`tests/fixtures/v7-baseline-sample.ts` & `tests/phase1-foundation-check.ts`**: Extracted shared V7 baseline fixture cleanly and added Phase 1 headless verification suite.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`grep -rnE "from ['\"]three" src/types/world.ts src/world src/core/WorldProjectStorage.ts src/core/migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`) & `lint_applet`:** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2) & `compile_applet`:** Exit code **`0`** (`1696 modules transformed`, built in **`921ms`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1209.21 ms`; V7 round-trip parity `8 placements / 5 roads / 6 barriers / idempotentPass2: true`; `IslandInfrastructure` checksums `-400134` and `1857870`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`134 ms`):
  - Large `>5MB` binary chunk save & reopen parity: **`6,400,000 bytes`** across **`16` chunks** (`saveLargeProjectMs: 19.42 ms`, `loadLargeProjectMs: 21.27 ms`).
  - Fault-injection rollback before commit (`beforeCommitPut`): **`faultInjectionRollbackPassed: true`** (last committed snapshot preserved intact).
  - Recovery draft isolation: **`recoveryIsolationPassed: true`**, `13` canonical layers verified with `undo/redo`.
  - V7 -> V8 non-destructive migration parity on `V7_BASELINE_SAMPLE`: **`4.01 ms`**, **`8` placements**, **`5` roads**, **`6` barriers**, **`4` islands** generated for `archipelago`, non-fatal warnings verified (`1` legacy note / unknown top-level field warning).

---

## Phase 2 — New World Wizard & V7 Quick Start Bridge (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/world/WorldPresets.ts`**: Added `WORLD_PRESET_CATALOG` (`empty`, `single`, `twin`, `archipelago`, `circular`, `long`, `v7-preset`), `WORLD_DIMENSION_QUICK_PICKS`, `estimateWorldMemory(...)` (computes `chunksX × chunksZ`, exact shared-edge grid samples, heightfield + GPU mesh footprint in MB, and Android/mobile device memory risk warnings), `applyResolutionPreservingDimensions(...)`, and deterministic `createWorldFromPreset(...)` (zero `three` imports).
- **`src/world/WorldStore.ts`**: Added `updateTerrainResolution(res, chunkSize?)` (preserves exact `width` and `length` across undo/redo) and `deleteSavedProject(id)`.
- **`src/components/world/NewWorldWizard.tsx`**: Implemented responsive PC + Android modal/drawer wizard (`>= 44px` touch buttons, single-line controls, zero-pill tabular metadata) with `Create New World` + `Saved Worlds` switcher, independent `Width × Length` vs. `Terrain Resolution` controls, live memory & chunk forecast, V7 source layout selector, and `Open V7 Quick Start` shortcut.
- **`src/components/Sidebar.tsx` & `src/App.tsx`**: Added the `World` studio tab alongside V7 tabs (`Studio`, `Oak`, `Vars`, `GLB`, `Lib`, `Island`), keeping V7 Quick Start and all V7 modes intact while connecting `WorldStore`, IndexedDB saved-worlds management, and non-destructive V7 migration.
- **`tests/phase2-wizard-check.ts`**: Added headless verification for independent dimensions (`200×200`, `1000×200`), resolution-vs-dimension invariance, memory warnings on heavy budgets, bounds containment across all 7 presets, and V7 Quick Start parity.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/world`, `src/types/world.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`) & `lint_applet`:** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2) & `compile_applet`:** Exit code **`0`** (`1704 modules transformed`, built in **`973ms`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1181.39 ms`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`129.82 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`11.88 ms`):
  - Reopened worlds verified: **`2`** (`200×200 balanced` + `1000×200 draft`).
  - Dimension invariance verified across `draft / balanced / high / ultra` + `undo`: **`true`**.
  - Memory estimates: `200×200 balanced` = **`2.86 MB`** (`low`), `1000×200 ultra` = **`221.71 MB`** (`1` Android budget warning surfaced).
  - All `7` presets (`empty: 0`, `single: 1`, `twin: 2`, `archipelago: 4`, `circular: 1`, `long: 1`, `v7-preset: 1`) verified deterministic and strictly bounded within `[-width/2, width/2] × [-length/2, length/2]`.

---

## Phase 3 — Island Shape Editor (2D Top-Down) & Multi-Island Entities (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/world/IslandBoundaryValidator.ts`**: Added world/local coordinate transforms (`transformPointToWorld`, `worldToIslandLocal`), polygon signed/absolute area & AABB helpers, segment-segment self-intersection detector (`detectPolygonSelfIntersection`), closed-loop freehand path simplifier (`simplifyFreehandPath` via radial + Ramer-Douglas-Peucker passes), and `validateIslandBoundary(...)` enforcing vertex count, minimum area, non-self-intersection, world bounds containment, and overlap warnings (zero `three` imports).
- **`src/terrain/IslandMaskBuilder.ts`**: Added exact signed distance evaluation (`pointToPolygonSignedDistance`), AABB-accelerated multi-island SDF sampling (`prepareIslandMaskEntries`, `samplePreparedIslandMaskAt`, `sampleIslandMaskAt`), full `Float32Array` `buildIslandMaskGrid`, and deterministic `generateRandomIslandBoundary` (zero `three` imports).
- **`src/world/WorldStore.ts`**: Added logical undoable island entity commands (`replaceIslands`, `addIsland`, `updateIsland`, `deleteIsland`) wired through `CommandHistory`.
- **`src/components/world/IslandShapeEditor2D.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`**: Implemented responsive 2D top-down canvas editor with Pan/Zoom, Move Island, Edit Vertices (touch handles), Draw Polygon, Freehand drawing, non-destructive `Random Shape` (`Preview -> Apply / Cancel`), Coast/Rotation/Scale controls, and Undo/Redo.
- **`tests/phase3-shape-editor-check.ts`**: Added headless verification for independent twin-island edits/persistence/undo-redo, self-intersection & out-of-bounds rejection, freehand simplification, non-destructive random preview cancelation, and SDF ocean-channel separation.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world`, `src/terrain/IslandMaskBuilder.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`) & `lint_applet`:** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2) & `compile_applet`:** Exit code **`0`** (`1707 modules transformed`, built in **`943ms`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1105.4 ms`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`129.13 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`12.45 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`25.57 ms`):
  - Independent twin islands verified after edit + reload: **`2`**
  - Bowtie self-intersection & out-of-bounds rejection verified (`edge #1` & `edge #3`; `300×220m` bounds).
  - Freehand path simplification: **`120 -> 16`** vertices.
  - SDF ocean channel between twin islands: `+12.1196m`; interior island centers: `-38.6576m` & `-34.6870m`; mask grid: `4,256` cells.

---

## Phase 4 — World Terrain Engine (`HeightField` & `TerrainChunkManager`) (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/terrain/HeightField.ts`**: Implemented chunked `Float32Array` height storage (`makeChunkKey`, `allocateEmptyChunks`, `populateFromIslands`, `loadFromChunkBuffers`, `exportChunkBuffers`, bilinear `getHeightAt`, `getChunksInRect`, and seam-safe `modifyRect`) covering world coordinates `[-width/2, width/2] × [-length/2, length/2]` with zero `three` imports.
- **`src/terrain/TerrainSampler.ts`**: Added unified `TerrainSampler` contract (`getHeightAt`, `getSlopeAt`, `getNormalAt`, `isBuildableAt`, `isUnderwaterAt`) implemented by `HeightFieldTerrainSampler` (V8) and `ProceduralTerrainSampler` (V7), with zero `three` imports.
- **`src/terrain/TerrainChunkManager.ts`**: Implemented incremental Three.js chunk mesh builder with cross-chunk continuous normals evaluated directly from `HeightField`, `-1.4m` perimeter **Border Skirts** to prevent LOD seam cracks, multi-stride `Terrain LOD` (`1 / 2 / 4`), integer chunk UV tiling with `GroundTextures.ts`, incremental `rebuildDirtyChunks()`, and clean geometry/material disposal.
- **`src/engine/IslandEnvironment.ts`, `src/engine/LabViewportController.ts`, `src/world/WorldStore.ts`, `src/types/lab.ts`, `src/components/ViewportOverlay.tsx`, & `src/App.tsx`**: Bridged both V7 procedural islands and V8 chunked `WorldProject` worlds through `TerrainSampler` without breaking V7 workflows, adding `'world'` `ViewMode`, live LOD stepping, ground/water toggles, chunk buffer synchronization via `WorldStore.syncTerrainChunkBuffers`, and `updateGroundSettings`.
- **`tests/phase4-terrain-check.ts`**: Added verification for `1000×200` twin-island channels, zero-gap horizontal & vertical chunk borders, sampler-vs-mesh vertex height parity (`< 0.001m`), single-chunk incremental rebuild isolation, LOD stride updates, and V7 `ProceduralTerrainSampler` parity.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world`, `HeightField.ts`, `TerrainSampler.ts`, `IslandMaskBuilder.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1710 modules transformed`, built in **`1.06s`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1233.5 ms`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`127.59 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`12.51 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`26.34 ms`).
- **`npx tsx tests/phase4-terrain-check.ts`:** Passed (`303.13 ms`):
  - `1000×200` Twin Islands: `westPeak = 3.94m`, `eastPeak = 4.17m`, `channelMid = -3.78m`, `chunks = 16×4` (`64` chunks).
  - Seamless Chunk Borders & Skirts: **`0`** position/normal seam gaps across all horizontal & vertical chunk seams.
  - `TerrainSampler.getHeightAt` vs mesh vertex height parity: `maxDiff = 0.000000m` (`< 0.001m`).
  - Incremental dirty rebuild: `chunk_4_1` ONLY rebuilt in **`2.12 ms`** (`63` untouched chunks preserved).
  - LOD transition & single-chunk benchmark: `51` chunks transitioned on far camera move; cold build of 1× `64m` Balanced (`1.0m` cell) chunk = **`11.96 ms`**.

---

## Phase 5 — Sculpt Tools, Protection Guards & Responsive Android UI (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/world/ProtectedCorridorProvider.ts`**: Spatial corridor query layer with zero `three` imports indexing V7-compatible roads (`road.width * 0.5 + 1.2m` guard margin), barriers (`1.0m` guard margin), and pre-wired water corridors (`rivers`/`lakes` ready for Phase 6) via AABB-filtered polyline checks.
- **`src/terrain/SculptProtectionGuard.ts`**: Implements `DEFAULT_SCULPT_PROTECTION_OPTIONS` (`protectInfrastructure = true`, `protectPlacedAssets = true`, `editSeaFloor = false`, `protectWaterCorridors = true`, `respectLayerLocks = true`), real-time cursor lock inspection (`inspectBrushFootprint`), and automatic `WorldPlacement.position.y` synchronization (`computePlacementElevationUpdates`) inside the same atomic Undo/Redo command when unlocked. Zero `three` imports.
- **`src/terrain/NonDestructiveLayer.ts`**: Maintains sparse manual vertex delta offsets separately from procedural island masks (`recordAppliedDeltas`, `repopulateBasePreservingManualEdits`), plus `LockedSculptZone` support and snapshot serialization. Zero `three` imports.
- **`src/terrain/SculptEngine.ts`**: Full 13-tool brush engine (`raise`, `lower`, `smooth`, `flatten`, `level`, `set-height`, `noise`, `terrace`, `cliff`, `plateau`, `ridge`, `crater`, `mountain-stamp`) supporting multi-dab strokes (`beginStroke` -> `applyDab` -> `commitStroke` / `cancelStroke`) generating compact `ChunkHeightDelta[]` + `PlacementElevationDelta[]` commands. Zero `three` imports.
- **`src/components/world/WorldToolbar.tsx` & `src/components/world/WorldInspector.tsx`**: Touch-friendly responsive Android + Desktop toolbar (`Camera / Sculpt` touch-lock mode toggle, `>= 44px` hit targets, collapsible mobile drawer `Tools / Hide`, 4 camera presets: `3D Perspective`, `Top 3D`, `Top 2D`, `Game Camera`, `Undo / Redo`, quick Brush/Radius/Strength + live lock warnings) and 5-section World Inspector (`Sculpt`, `Guards`, `Grid`, `Layers`, `V7`).
- **`src/engine/IslandEnvironment.ts`, `src/engine/LabViewportController.ts`, `src/world/WorldStore.ts`, `src/components/Sidebar.tsx`, & `src/App.tsx`**: Wired 3D raycast sculpt dragging with OrbitControls touch-lock (`controls.enabled = false` during stroke), color-coded brush ring (`#a8d47b` valid / `#f4d35e` protected road/barrier/asset / `#f28fad` locked sea-floor/layer), incremental chunk rebuilds + store buffer sync, layer visibility/lock toggles, and `Ctrl/Cmd+Z` / `Ctrl+Shift+Z` Undo/Redo shortcuts.
- **`tests/phase5-sculpt-check.ts`**: Automated suite testing migrated V7 infrastructure protection, unlocked placement elevation tracking + Undo restore, sea-floor & pre-wired water corridor locks, 20-stroke multi-brush (`13` tools) + 20× `Undo/Redo` bit-exact `Float32Array` parity, and non-destructive island shape regeneration.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world`, `HeightField.ts`, `TerrainSampler.ts`, `IslandMaskBuilder.ts`, `SculptEngine.ts`, `SculptProtectionGuard.ts`, `NonDestructiveLayer.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1716 modules transformed`, built in **`1.09s`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1179.01 ms`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`140.38 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`12.72 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`26.12 ms`).
- **`npx tsx tests/phase4-terrain-check.ts`:** Passed (`304.98 ms`).
- **`npx tsx tests/phase5-sculpt-check.ts`:** Passed (`237.64 ms`):
  - Protected V7 Infrastructure: `roadVerts = 225` (`maxDelta = 0.0000m`), `barrierVerts = 31` (`maxDelta = 0.0000m`), nearby unlocked land sculpted = `166` vertices.
  - Unlocked Asset Y-Tracking & Undo: `6/6` V7 placements updated to exact terrain elevation and restored cleanly on Undo (`< 0.001m`).
  - Sea Floor Lock & Pre-Wired Water Corridor Guard: ocean stroke (`editSeaFloor = false`) produced `0` deltas; synthetic river corridor correctly flagged `'water-corridor'`.
  - `20×` Multi-Brush Strokes (covering all `13` brush tools) + `20× Undo` / `20× Redo` Parity: `undoDiff = 0.000000m`, `redoDiff = 0.000000m`.
  - Non-Destructive Layer: `469` modified delta vertices preserved cleanly across procedural island rebuild.

---

## Phase 6 — Water Editor (Rivers, Lakes & Coasts) (`2026-12-12`)

### 1. Implemented Architecture & Files
- **`src/water/RiverCarver.ts`**: Pure data engine with zero `three` imports implementing:
  - `getAdaptiveRiverDimensions`: Enforces resolution-adaptive width and bank blending (`effectiveWidth = Math.max(river.width, cellSize * 2.2)`, `bankBlend = Math.max(river.bankWidth, cellSize * 1.5)`) to eliminate stair-stepped jagged artifacts across Draft (`2.0m`), Balanced (`1.0m`), and High (`0.5m`) terrains.
  - `getAdaptiveLakeBankBlend`: Adaptive lake rim blending (`Math.max(lake.bankWidth, cellSize * 1.5)`).
  - `resampleCatmullPolyline`: Smooth Catmull-Rom polyline resampling.
  - `buildRiverCarveProfile`: Samples left, right, and center banks before carving to compute local minimum bank elevation, enforcing monotonic non-increasing downstream `waterSurfaceY` (guaranteeing zero upward water spikes or floating ribbons on hillsides) and flagging `hasSlopeWarning`.
  - `WaterMaskSampler`: Spatial query sampler (`insideWater`, `submergedDepth`, `bankWetness`, `waterSurfaceY`, `kind: 'river' | 'lake' | 'none'`, `sourceId`).
  - `carveWaterFeaturesIntoHeightField`: Carves smooth U-shaped river channel beds and lake basins into `HeightField` only when `carveTerrain = true`, leaving surface-only water features untouched.
  - `buildWaterMaskFromExistingHeightField`: Reconstructs river profiles and water masks from already-carved chunk buffers without trough-dip distortion.
- **`src/water/RiverMeshBuilder.ts`**: Watertight terrain-conforming river ribbon strip meshes (`effectiveHalfWidth * 1.1` tucking into bank walls to prevent floating edges), animated shader flow UVs via `WindUniforms`, seasonal colors, and clean geometry/material disposal.
- **`src/water/LakeBuilder.ts`**: Polygon-triangulated lake surfaces using `THREE.ShapeUtils.triangulateShape` with top-facing (`+Y`) winding correction and `+0.35m` centroid rim expansion so edges tuck neatly under banks. Features distinct `mountain` vs `coastal` materials with animated wind ripples and full GPU disposal.
- **`src/core/GroundTextures.ts` & `src/terrain/TerrainChunkManager.ts`**: Added `WATER_BANK_PALETTES` (`wetMud`, `riverbedStone`, `dampBank`) and integrated `WaterMaskSampler` into chunk vertex color generation, rendering dark wet riverbeds, river stone centers, and damp soil blends along riverbanks and lake shores.
- **`src/engine/IslandEnvironment.ts`**: Integrated `RiverMeshBuilder`, `LakeBuilder`, `WaterMaskSampler`, and non-destructive water carving inside `syncWorldTerrain` (repopulating base + manual sculpt deltas first, carving water features, attaching `waterMask`, and updating dirty chunks), supporting `WATER` and `TERRAIN` layer visibility toggles and full disposal.
- **`src/engine/LabViewportController.ts`**: Added interactive click-to-draw river polyline and lake polygon modes (`setWorldWaterDrawMode`, `setWorldWaterDraftPoints`, `onWorldWaterClick`) with `#45d1e6` cursor and draft preview line.
- **`src/components/world/WorldInspector.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`**:
  - Added dedicated `'water'` tab to `WorldInspector` (`Sculpt | Water | Guards | Grid | Layers | V7`):
    - River list, `Draw River Path` / `Stop Drawing`, selected river controls (`name`, `carveTerrain` toggle, `width`, `depth`, `bankWidth`, `flowSpeed`, `Delete River`, `+ Sample River`).
    - Lake list, `Draw Lake Polygon` / `Stop Drawing`, selected lake controls (`name`, `carveTerrain` toggle, `kind: mountain | coastal`, `waterLevel`, `depth`, `bankWidth`, `Delete Lake`, `+ Mtn Lake`, `+ Coast Lake`).
    - Ocean Sea Level & Coast Shaping: global `Sea Level` slider (`store.updateSeaLevel`), plus primary island coast style (`sand | mixed | rock | cliff`), `beachWidth`, and `coastSlope` sliders.
    - Full `WorldStore` commands (`addRiver`, `updateRiver`, `deleteRiver`, `addLake`, `updateLake`, `deleteLake`, `updateSeaLevel`, `replaceWater`) and Undo/Redo parity (`Ctrl/Cmd+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`, `Enter` to commit water draft, `Escape` to cancel, `Backspace` to undo point).
- **`tests/phase6-water-check.ts`**: Comprehensive automated test verifying adaptive river carving at Draft (`2.0m`) and Balanced (`1.0m`), monotonic water profiles, surface-only rivers (`0` terrain edits), mountain/coastal lake binary persistence round-trip, sculpt protection mutual exclusion, and clean Undo/Redo.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world`, `HeightField.ts`, `TerrainSampler.ts`, `IslandMaskBuilder.ts`, `SculptEngine.ts`, `SculptProtectionGuard.ts`, `NonDestructiveLayer.ts`, `RiverCarver.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`0` matches).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1719 modules transformed`, built in **`1.11s`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1160.27 ms`).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`128.01 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`13.03 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`29.28 ms`).
- **`npx tsx tests/phase4-terrain-check.ts`:** Passed (`286.21 ms`).
- **`npx tsx tests/phase5-sculpt-check.ts`:** Passed (`239.99 ms`).
- **`npx tsx tests/phase6-water-check.ts`:** Passed (`454.38 ms`):
  - Adaptive River Dimensions: Draft (`2.0m` cell) produced `effectiveWidth = 4.40m`; Balanced (`1.0m` cell) produced `effectiveWidth = 2.20m` (`>= 2.2 * cellSize`).
  - Monotonic Downstream Profiles: `0` upward water jumps across all samples; channel center bed carved deeper by `> 0.5m`.
  - Water Mask: Center submerged (`kind = 'river'`, `bankWetness = 1.0`), outer bank wetness graduated smoothly (`0.05 < wetness < 1.0`).
  - Surface-Only River: `carveTerrain = false` modified **`0`** heightfield vertices (`maxDiff = 0.000000m`), while `RiverMeshBuilder` emitted `1` water mesh.
  - Lakes & Binary Persistence: Mountain lake (`2.20m` level, `1.6m` depth) & Coastal lake (`0.10m` level, `1.4m` depth) carved basins, exported chunk buffers, reloaded into a fresh store, and matched exact binary elevations (`< 1e-5m`).
  - SculptEngine Protection: Mountain stamp dab over river and lake verified **`0.000m`** modification with `protectWaterCorridors = true`; altering river bed succeeded only when corridor protection was explicitly unlocked; full Undo restored baseline heightfield to `maxDiff < 1e-5m`.

---

## Phase 7 — Roads & Barriers Integration (`2026-12-13`)

### 1. Implemented Architecture & Files
- **`src/engine/IslandInfrastructure.ts` (`LOCKED` / untouched):** Preserved without any modification per `AGENTS.md` Rule #4; all 5 `RoadStyleId` and 6 `BarrierStyleId` geometries/materials stay canonical.
- **`src/engine/RoadBarrierAdapter.ts`:** External adapter wrapping `IslandInfrastructure` for multi-chunk `WorldProject` worlds:
  - Separates anchor chunk buckets (`road:${chunkKey}` vs `barrier:${chunkKey}`) tracked by `lastTerrainToken` so editing terrain in `chunk_0_0` only rebuilds intersecting entities while untouched chunks incur `0` rebuild calls.
  - `sampleAdaptedHeight`: Routes roads across rivers/water via smooth elevated bridge decks (`waterSurfaceY + clearance`) when `bridgeOverWater: true`, while barriers sample terrain ground directly.
  - `analyzePathEntity` / `analyzeProject`: Live diagnostics for `water-crossing`, `steep-slope` (`> 35°`), and `short-path`.
  - `gradeTerrainAlongRoad`: Smooth roadbed terrain grading with selective dirty-chunk isolation.
  - `updateDraftPreview`: Real-time draft polyline/closed-loop viewport overlay.
- **`src/world/ExclusionMask.ts`:** Pure data spatial exclusion engine with zero `three` imports supporting rule presets `'default' | 'strict' | 'foliage-edge-allowed' | 'building' | 'small-prop'`. Checks roads, barriers, closed enclosure interiors (`barrier.closed`), rivers/lakes via `WaterMaskSampler` + geometry fallbacks, building footprints, underwater sea floor (`seaLevel + minShoreClearance`), and steep slopes.
- **`src/world/WorldStore.ts`:** Added undoable infrastructure commands (`replaceInfrastructure`, `addRoad`, `updateRoad`, `deleteRoad`, `addBarrier`, `updateBarrier`, `deleteBarrier`) using deterministic `allocateStableId`.
- **`src/engine/IslandEnvironment.ts` & `src/engine/LabViewportController.ts`:** Wired `RoadBarrierAdapter` (`worldInfraAdapter`) and `ExclusionMask` (`worldExclusionMask`) into `syncWorldTerrain`, dirty-chunk updates (`rebuildDirtyWorldTerrain`, `rebuildSpecificWorldChunks`), layer visibility toggles (`ROADS`, `BARRIERS`), and interactive click-to-draw road/fence modes.
- **`src/components/world/WorldInspector.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`:** Added the `'roads'` (`Roads`) inspector tab with Draw Road / Draw Fence controls, all 5 `ROAD_STYLE_OPTIONS` and 6 `BARRIER_STYLE_OPTIONS`, `Bridge Over Rivers & Shore` toggle, undoable `Grade Ground` roadbed smoothing (`type: 'infra-grade'`), sample builders, keyboard shortcuts (`Enter`, `Escape`, `Backspace`), and live slope/water-crossing diagnostics.
- **`tests/phase7-roads-barriers-check.ts`:** Verified V7 5-road + 6-barrier exact mesh/vertex/triangle/checksum parity, chunk-isolated selective rebuilds, bridge elevation + `> 35°` slope diagnostics + `gradeTerrainAlongRoad`, `ExclusionMask` spatial queries/presets, and `WorldStore` CRUD Undo/Redo parity.

### 2. Measured Verification & Gate Results
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world` incl. `ExclusionMask.ts`, `HeightField.ts`, `TerrainSampler.ts`, `IslandMaskBuilder.ts`, `SculptEngine.ts`, `SculptProtectionGuard.ts`, `NonDestructiveLayer.ts`, `RiverCarver.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`CLEAN_ZERO_THREE_IMPORTS`).
- **`npm run lint` (`tsc --noEmit`) & `lint_applet`:** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2) & `compile_applet`:** Exit code **`0`** (`1721 modules transformed`, built in **`1.29s`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1345.8 ms`; `IslandInfrastructure` parity checksums `-400134` roads / `1857870` barriers).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`147.47 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`13.73 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`30.18 ms`).
- **`npx tsx tests/phase4-terrain-check.ts`:** Passed (`280.99 ms`).
- **`npx tsx tests/phase5-sculpt-check.ts`:** Passed (`243.30 ms`).
- **`npx tsx tests/phase6-water-check.ts`:** Passed (`463.81 ms`).
- **`npx tsx tests/phase7-roads-barriers-check.ts`:** Passed (`781.00 ms`).

---

## Phase 8 — Biome Editor & Multi-Surface Blending (`2026-12-13`)

### 1. Implemented Architecture & Files
- **`src/biomes/BiomePresets.ts`:** Pure data biome preset catalog (`forest`, `plains`, `volcanic`, `farm`, `beach`, `custom`) with zero `three` imports, RGB surface color palettes, hex swatches, default `SurfaceRule[]` (`grass`, `dirt`, `sand`, `rock`, `volcanic`, `farmland`, `cobble`, `wet_mud`), and default `ScatterRule[]`.
- **`src/biomes/BiomeEngine.ts`:** Pure data spatial biome engine with zero `three` imports implementing:
  - `createBiomeDefinition` and deterministic `createCircularBiomeBoundary` (`allocateStableId`).
  - `prepareBiomesForEvaluation`, `evaluateSingleBiomeWeight`, and `evaluateBiomesAt` combining exact polygon signed distance, `blendWidth` smoothstep falloff, deterministic `transitionNoise` seeded jitter, priority weighting, and surface rule evaluation.
  - `getBiomeBounds`, `getBiomeIntersectingChunks`, and `getChangedBiomeChunkKeys` for strict chunk-isolated dirty detection on biome edits.
  - Authoring operations: `duplicateBiome`, `stampBiomeBrushBoundary` (circular union stamping for drag-painting), `mergeBiomes`, and `splitBiome` (Sutherland-Hodgman polygon split with Marching-Squares SDF fallback).
- **`src/terrain/TerrainChunkManager.ts`:** Integrated WebGL-safe multi-surface biome blending on the shared 3-texture `MeshStandardMaterial` (`biomes` constructor option, selective dirty-chunk diffing via `setBiomes`, per-vertex biome palette & surface-rule blending combined with steep-slope rock and `WaterMaskSampler` wet bank palettes).
- **`src/world/WorldStore.ts`:** Added undoable biome commands (`replaceBiomes`, `addBiome`, `updateBiome`, `deleteBiome`, `duplicateBiomeById`, `mergeBiomesById`, `splitBiomeById`) using `type: 'biome-replace'` commands in `CommandHistory`.
- **`src/engine/IslandEnvironment.ts` & `src/engine/LabViewportController.ts`:** Wired `project.biomes` and `WORLD_LAYER_IDS.BIOMES` visibility into `TerrainChunkManager`, fast `syncWorldBiomes` without touching height buffers, viewport biome outlines (`setWorldBiomeOutlines`), polygon draft preview (`setWorldBiomeDraftPoints`), and interactive click/drag-brush raycasting (`onWorldBiomeClick`, `onWorldBiomeBrushStart`, `onWorldBiomeBrushDab`, `onWorldBiomeBrushEnd`).
- **`src/components/world/WorldInspector.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`:** Added the `'biomes'` (`Biomes`) inspector tab (6 presets, Draw Polygon & Paint Brush tools, Brush Radius slider, sample Forest & Volcanic pair, active biome list with `Shown/Hidden` & `Locked/Free` toggles, Blend Width & Transition Noise sliders, Primary Surface Rule selector, Duplicate/Split/Merge/Delete actions, Outlines toggle), layer-lock enforcement, consolidated single-Undo brush strokes, and keyboard shortcuts (`Enter`, `Escape`, `Backspace`).
- **`tests/phase8-biomes-check.ts`:** Automated suite testing 6 presets, `Forest` + `Volcanic` smooth `blendWidth = 16m` + deterministic `transitionNoise` seam blending, strict localized `1/16` NW chunk rebuild isolation, `TerrainChunkManager` vertex colors, Hide/Show, `locked` guard, `WORLD_LAYER_IDS.BIOMES` toggle, brush stamping, Duplicate/Split/Merge, `WorldProjectStorage` binary save/load parity, and Undo/Redo.

### 2. Measured Verification & Gate Results
- **Protected File Check (`src/engine/IslandInfrastructure.ts`):** Untouched (`31,995` bytes, SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Three.js Decoupling Check (`src/types/world.ts`, `src/world`, `src/biomes`, `HeightField.ts`, `TerrainSampler.ts`, `IslandMaskBuilder.ts`, `SculptEngine.ts`, `SculptProtectionGuard.ts`, `NonDestructiveLayer.ts`, `RiverCarver.ts`, `WorldProjectStorage.ts`, `migrateV7ToV8.ts`):** Exit code **`0`** (`CLEAN_ZERO_THREE_IMPORTS`).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`** (`0` errors).
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1723 modules transformed`, built in **`1.37s`**).
- **`npx tsx tests/v7-baseline-check.ts`:** Passed (`1931.35 ms`; `IslandInfrastructure` parity checksums `-400134` roads / `1857870` barriers).
- **`npx tsx tests/phase1-foundation-check.ts`:** Passed (`143.47 ms`).
- **`npx tsx tests/phase2-wizard-check.ts`:** Passed (`12.08 ms`).
- **`npx tsx tests/phase3-shape-editor-check.ts`:** Passed (`29.06 ms`).
- **`npx tsx tests/phase4-terrain-check.ts`:** Passed (`298.01 ms`).
- **`npx tsx tests/phase5-sculpt-check.ts`:** Passed (`212.94 ms`).
- **`npx tsx tests/phase6-water-check.ts`:** Passed (`492.99 ms`).
- **`npx tsx tests/phase7-roads-barriers-check.ts`:** Passed (`807.94 ms`).
- **`npx tsx tests/phase8-biomes-check.ts`:** Passed (`495.99 ms` on full sweep, `484.75 ms` standalone — 6 presets, `blendWidth=16m` + `transitionNoise` verified, NW corner add rebuilt strictly `1/16` chunks, Hide/Lock/Duplicate/Split/Merge/Brush/Save+Load/Undo+Redo verified).

**Next Phase:** Phase 9 — Ecosystem Scatter & Exclusion Rules (`ChunkInstancer`, `Swap-Remove`, `Detach-on-Edit`).

---

## Phase 9 — Nature Painter, Editable `ChunkInstancer` & World Objects (`2026-12-13`)

### 1. Implemented Architecture & Files
- **`src/nature/VegetationCluster.ts` & `src/nature/NaturePainter.ts`:** Pure-data vegetation catalog (`STARTER_NATURE_CATALOG`, 14 presets), biome-weighted species selection, clustered understory planting, terrain-snapped brush strokes (`paintStroke`, `eraseInRadius`, `replaceInRadius`, `scatterWorldArea`), zero `three` imports, `WorldLayer` lock checks, and strict `ExclusionMask.evaluateAt(...)` enforcement across roads, barriers, closed barrier interiors, rivers, lakes, sea floor, buildings, and steep slopes.
- **`src/engine/IslandScatter.ts`:** Upgraded V7 scatter with optional `exclusionMask`, `exclusionRule`, and deterministic `allocateId` while staying 100% V7 backward-compatible.
- **`src/engine/ProceduralObjectTemplates.ts`:** Added built-in procedural building and prop templates (`builtin-cabin`, `builtin-tower`, `builtin-shrine`, `builtin-crate`, `builtin-lantern`, `builtin-barrel`), `isBuiltinObjectGlbId`, and `buildBuiltinObjectGroup`.
- **`src/engine/ChunkInstancer.ts`:** Built editable chunk-batched GPU instancing per `(chunkKey, templateKey, lodLevel)`:
  - Batches repeated static `nature` and static builtin `prop` assets in `THREE.InstancedMesh` (`capacity >= 1.5×`, `×2` growth) with dynamic camera LOD (`updateLodForCamera`) and chunk distance culling (`stepDistanceCulling`).
  - Routes `kind === 'building'` and animated/custom GLBs to individual scene nodes with `AnimationMixer` support (`stepAnimations`).
  - Maintains bijective `slotToPlacement[]` (`length === mesh.count`) and `placementToSlot`, $O(1)$ `swapRemoveFromBatch`, `detachPlacement` / `reattachPlacement` live editing, `resolvePlacementFromIntersection` raycast lookup, and `verifyInvariants()`.
- **`src/scene/ObjectTransformController.ts`:** Added world building/prop placement, grid & angle snapping (`snapXZ`, `snapYaw`), `Align to Ground`, multi-select `Group` transform (`movePlacementsTo`, `transformPlacements`, `alignPlacementsToGround`), `duplicateSelected`, `deleteSelected`, custom GLB placement (`createPlacementFromCustomGlb`), and 3D selection/footprint gizmo.
- **`src/world/WorldStore.ts`:** Added undoable `replacePlacements`, `addPlacements`, `updatePlacements`, and `deletePlacementsById` (`type: 'placements-replace'`) storing logical JSON records only (zero `instanceIndex` or `THREE.Object3D` references).
- **`src/engine/LabViewportController.ts`, `src/components/world/WorldInspector.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`:** Wired `ChunkInstancer` & `ObjectTransformController` into World mode, live Nature stroke/click & Object place/select/drag-move handlers, mutual exclusion across World pointer tools, `Nature` & `Objects` inspector tabs (presets, exclusion rules, snapping, quality profile & cull distance, live instancer stats), consolidated Undo/Redo syncing, and `Escape` / `Delete` / `Backspace` shortcuts.
- **`tests/phase9-nature-instancer-check.ts`:** Automated Phase 9 test suite verifying `1,500`-asset `ChunkInstancer` batching/LOD/draw-call reduction, `200` additions + `30` cross-chunk Detach/Move/Reattach + `50` Swap-Remove deletions + Undo/Redo stress cycles, `NaturePainter` + `ExclusionMask` + locked-layer checks, upgraded V7 `IslandScatter`, built-in building/prop routing, and `WorldProjectStorage` save/load rebuild.

### 2. Measured Verification & Gate Results
- **Protected File Check (`src/engine/IslandInfrastructure.ts`):** Untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Three.js Decoupling Check (`src/nature`, `src/biomes`, `src/world`, `src/types/world.ts`, `src/core/WorldProjectStorage.ts`, `src/core/migrateV7ToV8.ts`):** Exit code **`0`** (zero `three` imports).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`**.
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1728 modules transformed`, `dist/assets/index-BS5k1A-t.js 1,916.63 kB`, built in **`1.22s`**).
- **Regression Suite (`tests/*`):**
  - `npx tsx tests/v7-baseline-check.ts`: Passed (`1338.16ms`)
  - `npx tsx tests/phase1-foundation-check.ts`: Passed (`144.33ms`)
  - `npx tsx tests/phase2-wizard-check.ts`: Passed (`14.85ms`)
  - `npx tsx tests/phase3-shape-editor-check.ts`: Passed (`31.36ms`)
  - `npx tsx tests/phase4-terrain-check.ts`: Passed (`328.42ms`)
  - `npx tsx tests/phase5-sculpt-check.ts`: Passed (`271.81ms`)
  - `npx tsx tests/phase6-water-check.ts`: Passed (`511.23ms`)
  - `npx tsx tests/phase7-roads-barriers-check.ts`: Passed (`799.03ms`)
  - `npx tsx tests/phase8-biomes-check.ts`: Passed (`519.25ms`)
  - `npx tsx tests/phase9-nature-instancer-check.ts`: Passed (`607ms` on full sweep; `564ms` standalone — `1500`-asset draw calls reduced to **`64`** vs **`3000`** single across `16` chunks and `64` batches; stress final count `352`; invariant violations: **`0`**).

**Next Phase:** Phase 10 — Export (`Native Project` + `Generic Runtime Package` + Shattered World external import contract).
---

## Phase 10 — Dual Export (`Native Project` + `Generic Runtime Package`) & External Contract Boundary (`2026-12-13`)

### 1. Implemented Architecture & Files
- **`src/core/ZipArchive.ts`:** Pure-TypeScript zero-dependency ZIP archive builder and reader (`buildZipBytes`, `zipStore`, `readZipEntries`, `crc32Bytes`) enforcing uncompressed `STORE` payload integrity, CRC32 round-trip verification, and standard End-of-Central-Directory parsing with zero `three` or `react` imports.
- **`src/exporters/NativeProjectExporter.ts`:**
  - `exportNativeProjectArchive`: Exports full editable `WorldProject` (`project.json`) + little-endian float32 terrain chunks (`terrain/chunks/*.bin`) + self-describing `native-manifest.json` into `.iwproj.zip` (`island-world-native-archive-v1`).
  - `exportNativeProjectJsonBundle`: Exports portable standalone `.iwproj.json` (`island-world-native-json-v1`) with base64-encoded float32 chunks.
  - `importNativeProjectArchive` & `importNativeProjectFromBytesOrText`: Imports `.iwproj.zip` and `.iwproj.json` restoring exact project IDs, seeds, layers, entities, and binary terrain chunks with CRC32 verification. Zero `three` imports.
- **`src/exporters/RuntimePackageExporter.ts`:**
  - `exportGenericRuntimePackage`: Generates self-describing engine-agnostic `island-world-runtime-v1` package:
    - `manifest.json`: Coordinate system `right-handed-y-up` (1 unit = 1m), world dimensions, centered bounds, sea level, seed, season, chunk layout, layer descriptors, and asset references.
    - `world/*.json`: Structured JSON descriptors for `metadata.json`, `islands.json`, `water.json` (rivers & lakes), `biomes.json`, `roads.json`, `barriers.json`, `placements.json`, and `markers.json`.
    - `terrain/chunks/*.bin`: Little-endian `float32-le` elevation grids with edge-shared normals and CRC32 verification.
    - `assets/asset-manifest.json` + optional `assets/models/*.glb`: Resolved asset references with deterministic keys (`procedural-preset`, `builtin-template`, `custom-glb`).
    - Respects layer `exportable` flags and includes custom GLB binary embeddings.
  - `readRuntimePackageZip`: Neutral standalone reference reader that parses, validates, and reconstructs runtime world representations with zero editor/React/Three.js or game engine dependencies.
- **`SHATTERED-WORLD-IMPORT-CONTRACT.md`:** Standalone external contract documenting Section A exporter guarantees, Section B Shattered World target questions (strictly marked `[PENDING VERIFICATION]`), and Section C adapter architectural guidance and cross-project verification protocols. Zero code coupling.
- **`src/components/world/WorldExportDialog.tsx`, `src/components/world/WorldInspector.tsx`, `src/components/Sidebar.tsx`, & `src/App.tsx`:**
  - Added `Export / Import` dialog modal accessible from the World Inspector header.
  - Supports 1-click `.iwproj.zip` & `.iwproj.json` native backups, drag/file re-import, `.runtime.zip` generic runtime package export (with layer flag & GLB embed options), visual mesh GLB preview export, and live package self-verification.
- **`src/engine/VerificationSuite.ts`:** Added `runWorldExportVerificationSuite` testing native round-trip bit-exactness and runtime package neutral reader verification.
- **`tests/phase10-export-check.ts`:** Automated Phase 10 verification script testing 12-chunk harbor world, native round-trip parity, runtime manifest/chunk verification, embedded GLB round-trip, layer export filtering, neutral reader assertions, and source decoupling checks.

### 2. Measured Verification & Gate Results
- **Protected File Check (`src/engine/IslandInfrastructure.ts`):** Untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Decoupling Checks:**
  - Zero Three.js imports in `src/core/ZipArchive.ts`, `src/exporters/NativeProjectExporter.ts`, `src/exporters/RuntimePackageExporter.ts`, `src/nature`, `src/biomes`, `src/world`, `src/types/world.ts`, `src/core/WorldProjectStorage.ts`, and `src/core/migrateV7ToV8.ts` (`CLEAN_ZERO_THREE_IMPORTS`).
  - Zero Shattered World references or imports in `src/` (`ZERO_SHATTERED_REFS`).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`**.
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1732 modules transformed`, `dist/assets/index-DzeLKy2f.js 1,945.59 kB`, built in **`1.27s`**).
- **Regression Suite Sweep (`tests/*`):**
  - `npx tsx tests/v7-baseline-check.ts`: Passed (`1262.29ms`)
  - `npx tsx tests/phase1-foundation-check.ts`: Passed (`134.65ms`)
  - `npx tsx tests/phase2-wizard-check.ts`: Passed (`13.15ms`)
  - `npx tsx tests/phase3-shape-editor-check.ts`: Passed (`27.72ms`)
  - `npx tsx tests/phase4-terrain-check.ts`: Passed (`308.29ms`)
  - `npx tsx tests/phase5-sculpt-check.ts`: Passed (`249.25ms`)
  - `npx tsx tests/phase6-water-check.ts`: Passed (`469.16ms`)
  - `npx tsx tests/phase7-roads-barriers-check.ts`: Passed (`826.78ms`)
  - `npx tsx tests/phase8-biomes-check.ts`: Passed (`501.59ms`)
  - `npx tsx tests/phase9-nature-instancer-check.ts`: Passed (`571ms`)
  - `npx tsx tests/phase10-export-check.ts`: Passed (**`256.89ms`**; Native ZIP: **`234,802 bytes`**, `12/12` chunks bit-exact; Runtime ZIP: **`257,668 bytes`**, `12/12` chunks verified, `11/11` asset references resolved, `1` embedded custom GLB, layer export filtering verified, VerificationSuite all passed).

**Next Phase:** Phase 11 — Cache-Aware Memory Verification, Baseline-Driven Profiling & Release Polish.

---

## Session Log — Fresh Clone Setup, Dependency Install & Gate Re-Verification (`2026-12-13`)

### 1. Repository Access & Governance Update (No Phase)
- Cloned `git@github.com:vallenelreec-ux/World-Builder-.git` into `/home/elreec/World-Builder-`; `origin` set to the SSH remote (was HTTPS on clone, switched to SSH).
- **`AGENTS.md` amended (append-only addition):** new section `## 4. Human–AI Interaction Law (Mandatory, Applies To Every AI Agent)`, item `13` — every AI agent must communicate with the project owner in Arabic (code/identifiers stay English), and must write numerals as `1234567890` (ASCII), never `٠١٢٣٤٥٦٧٨٩`.
- Commit `1d2c3be` (`docs(agents): add mandatory Arabic communication law`) pushed to `origin/main`.

### 2. Dependency Installation (Bun Lockfile Fidelity)
- `npm install` initially failed on a peer-dependency conflict: root `esbuild@^0.25.0` vs `vite@8` peer `esbuild@^0.27.0 || ^0.28.0`. **`--legacy-peer-deps` was deliberately NOT used** to avoid an invalid tree.
- Installed `bun` `1.4.5` and ran `bun install --frozen-lockfile` to honor the committed `bun.lock` exactly (root `esbuild@0.25.12`, nested `tsx/esbuild@0.28.2`). Result: `187 packages installed` in `5.27s`.
- Blocked lifecycle scripts reviewed via `bun pm untrusted`, then trusted: `@google/genai` (preinstall no-op) and `protobufjs` (postinstall).

### 3. Measured Gate Results (Fresh Clone)
- **`npm run lint` (`tsc --noEmit`):** exit code **`0`**.
- **`npm run build` (`vite build` v8.4.2):** exit code **`0`** — `1732 modules transformed`, `dist/assets/index-CFPuQtCp.js 1,637.76 kB` (gzip `432.39 kB`), `dist/assets/index-o1AxN96V.css 34.56 kB`, built in **`530ms`**.
  - Note: this bundle size differs from the Phase 10 entry (`1,945.59 kB`) because the reinstall resolved newer package versions (e.g. `vite@8.4.2`, `@vitejs/plugin-react@6.3.1`, `motion@12.43.0`, `@google/genai@2.32.0`) than the Phase 10 build environment. The number above is the directly measured current value.
- **Regression sweep (`npx tsx tests/*.ts`) — 11/11 passed, all exit `0`:**
  - `v7-baseline-check.ts` (`532.93ms`), `phase1-foundation-check.ts` (`49.91ms`), `phase2-wizard-check.ts` (`6.33ms`), `phase3-shape-editor-check.ts` (`12.41ms`), `phase4-terrain-check.ts` (`155.93ms`), `phase5-sculpt-check.ts` (`96.62ms`), `phase6-water-check.ts` (`216.39ms`), `phase7-roads-barriers-check.ts` (`351.26ms`), `phase8-biomes-check.ts` (`263.21ms`), `phase9-nature-instancer-check.ts` (`220ms`), `phase10-export-check.ts` (`verificationSuiteAllPassed: true`, `embeddedGlbs: 1`).

### 4. Dev Server
- `npm run dev` (`vite --port=3000 --host=0.0.0.0`) started successfully: `VITE v8.4.2 ready in 237 ms`, serving `http://localhost:3000/` (HTTP `200` verified via `curl`).
- Non-blocking Vite warning observed: `vite.config.ts` uses `__dirname` with `configLoader: 'native'`; future Vite versions require `import.meta.dirname`.

**Status:** Baseline green on the fresh clone. **Next Phase:** Phase 11 — Cache-Aware Memory Verification, Baseline-Driven Profiling & Release Polish.

---

## Phase 11 — Cache-Aware Memory Verification, Baseline-Driven Profiling & Release Polish (`2026-12-13`)

### 1. Implemented Architecture & Files
- **`src/engine/MemoryLifecycleAuditor.ts` (new):** Renderer-agnostic 3-stage lifecycle engine.
  - `createSceneResourceProbe(roots)`: counts unique live `BufferGeometry` / `Material` / `Texture` references reachable from scene roots, plus exact geometry byte size (attribute + index arrays) and decoded RGBA texture bytes. Works identically in Node and the browser, with no prototype patching.
  - `createRendererResourceProbe(renderer)`: reads authoritative GPU counters from `renderer.info.memory`.
  - `runMemoryLifecycle({ warmup, churn, clear, teardown, cycles, signal, onProgress, tolerance })`: **Stage 1** warm-up + post-clear baseline + peak snapshot; **Stage 2** `20` cycles comparing both settled and peak snapshots against the warm-up reference; **Stage 3** full teardown that must reach `0`. Supports `AbortSignal` (returns `aborted: true` with the completed portion, never throws) and a per-cycle progress callback.
- **`src/engine/PerformanceBudget.ts` (new):** `PHASE11_PERFORMANCE_BUDGETS` — seven ceilings, each with the recorded reference measurement and an explicit derivation (Phase 4 `3.66 ms` single-chunk build; Phase 0 `IslandBuilder 171.54 ms` + `IslandInfrastructure cold sync 215.21 ms`; Phase 9 `64` batched draw calls for `1,500` assets; chunk-grid geometry math). `PENDING_LIVE_PROFILING_METRICS` keeps browser/Android FPS and GPU counters explicitly marked as not yet sampled. `evaluatePerformanceBudgets()` never lets a partial run look green.
- **`src/engine/WorldLifecycleHarness.ts` (new):** Deterministic sample world over the real production managers — `HeightField` + river/lake carving, `TerrainChunkManager` (terrain, water, ground textures), `IslandInfrastructure` (V7 roads/barriers, file untouched), `ChunkInstancer` (placements). `churn(cycle)` sculpts a deterministic bump and rebuilds only dirty chunks, detaches/reattaches live edits, performs swap-remove + undo re-add, and adds/removes a draft road with cache invalidation. `clear()` disposes per-cycle managers; `teardown()` also releases the shared `ResourceManager` pools.
- **`src/core/ResourceManager.ts` (extended, additive):** `getInventory(): ResourceInventory` and `disposeAll(): ResourceInventory` now report released shared geometries/materials/textures so teardown can be asserted against `0`.
- **`src/engine/VerificationSuite.ts` (extended):** `runCacheAwareMemoryVerification({ harness, cycles, signal, onProgress })` composes the lifecycle auditor + budget evaluator into a `VerificationReport` (stage items, instancer invariant sweep, per-budget items, coverage item). Empty projects skip the draw-call budget as *not applicable* instead of failing it.
- **`src/components/world/WorldExportDialog.tsx`, `src/App.tsx` (wired):** New section **“5. Cache-Aware Memory & Performance (20 cycles)”** with Run/Cancel buttons, live phase/cycle progress bar, stage results, peak/settled deltas, teardown counters and the budget table. `App.handleRunWorldMemoryDiagnostics` builds a harness from the active project with real canvas textures and always tears it down in `finally`.
- **`src/types/lab.ts`:** `VerificationItem.id` widened to `string` so Phase 11 items can report stage/budget ids without lying about the union.
- **`tests/phase11-memory-perf-check.ts` (new)** + **`tests/support/headlessCanvas.ts` (new):** Automated Phase 11 gate — dense `320×320` / `25`-chunk world with `1,500` nature placements, `1` cobble road and `1` closed stone barrier.
- **Deviation from the roadmap's affected-file list (documented):** `LabViewportController.ts`, `TerrainChunkManager.ts` and `ChunkInstancer.ts` were **not modified**. The audit runs against an isolated deterministic harness instead of mutating the live viewport, which keeps the test reproducible and avoids destabilising the 2,752-line controller. No protected file was touched.

### 2. Measured Verification & Gate Results
- **Protected File Check (`src/engine/IslandInfrastructure.ts`):** Untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`, identical to Phase 0/9/10).
- **`npm run lint` (`tsc --noEmit`):** Exit code **`0`**.
- **`npm run build` (`vite build` v8.4.2):** Exit code **`0`** (`1732 modules transformed`, `dist/assets/index-BFYaJ56h.js 1,654.81 kB` (gzip `437.87 kB`), `dist/assets/index-DuGOYgvl.css 34.87 kB`, built in **`756ms`**).
- **Regression sweep (`npx tsx tests/*.ts`) — 12/12 passed, all exit `0`** (`v7-baseline`, `phase1` → `phase11`, each individually re-run).
- **Phase 11 headless lifecycle (`npx tsx tests/phase11-memory-perf-check.ts`, dense 1,500-placement world):**
  - Stage 1 warm-up: **`282 ms`**; baseline after clear: `0` geos / `0` mats / `0` tex.
  - Stage 2: **`20` cycles** in **`4,235 ms`** (avg **`211.8 ms`** per cycle) — settled drift `Δgeos 0`, `Δmats 0`, `Δtex 0`, `ΔgeoMem 0 B`, `ΔtexMem 0 B`; peak drift `0` on every counter.
  - Stage 3 teardown: **`0 ms`**, final **`0` geos / `0` mats / `0` tex**.
  - Peak live world: `34` geometries, `10` materials, `2` textures, `94` meshes, `1,500` instances, **`6,739,208 B` (6.43 MiB)** geometry + **`1,048,576 B` (1.00 MiB)** texture.
  - `ChunkInstancer`: **`64` batched draw calls** vs **`3,000`** per-placement, **`0`** invariant violations after 20 cycles.
  - `AbortSignal`: cancelled during churn cycle `2` → `aborted: true`, `passed: false`, `1` completed cycle, no exception.
- **Budget results (headless dense world):** `single-chunk-rebuild` **`5.47 ms` / `16 ms`** (2.93×) · `world-build` **`298 ms` / `3,000 ms`** (10.07×) · `churn-cycle` **`265 ms` / `1,500 ms`** (5.66×) · `dense-world-draw-calls` **`64` / `256`** (4×) · `geometry-bytes` **`6.43 MiB` / `12 MiB`** (1.87×) · `texture-bytes` **`1.00 MiB` / `16 MiB`** (16×) · `mobile-memory-ceiling` **`7.43 MiB` / `64 MiB`** (8.62×). All **PASS**.
- **Live browser run (PC, Chromium via the in-app browser, `http://localhost:3000`, World mode, default 2-island project, real canvas textures):** dialog reported **MEMORY & PERFORMANCE PASSED** — Stage 1 `134 ms`, Stage 2 `20` cycles in `2,582 ms` (avg `129.2 ms`) with `Δ0` drift, Stage 3 `1 ms` ending `0/0/0`; peak `17` geos / `3` mats / `3` tex (**`3.81 MiB`** geometry, **`3.00 MiB`** textures); chunk rebuild **`2.93 ms`** (5.47×), cold build **`130 ms`**, churn cycle **`147 ms`**; draw-call budget correctly reported *skipped (no placements in the active project)*. Browser console: **0 errors**.
- **Live browser frame timing (direct `requestAnimationFrame` sampling in the same session):** `180` frames over `3.03 s` → **`59.3` avg FPS**, `p95` frame **`16.8 ms`**, worst frame **`33.4 ms`**.
- **[PENDING LIVE PROFILING]:** Android device FPS/GPU counters and `renderer.info.memory` GPU-side counts were **not** measured in this phase (the harness is not rendered by the live renderer, so the scene probe is the source of truth here). They remain explicitly listed in `PENDING_LIVE_PROFILING_METRICS`; no figure is claimed for them.

### 3. Island World Studio Standalone Definition of Done
| Requirement | Status | Evidence |
|---|---|---|
| Custom world dimensions | PASS | `phase2-wizard-check.ts` |
| Multiple 2D islands | PASS | `phase3-shape-editor-check.ts` |
| Sculptable terrain + protection guards | PASS | `phase4` / `phase5` |
| Rivers & lakes | PASS | `phase6-water-check.ts` |
| V7 roads & barriers (protected file intact) | PASS | `phase7` + SHA-256 check |
| Biomes & surface blending | PASS | `phase8-biomes-check.ts` |
| Nature & buildings (`ChunkInstancer`) | PASS | `phase9` (`64` vs `3,000` draw calls) |
| Save & reopen | PASS | `phase1` + `phase9` storage rebuild |
| `Native` + `Generic Runtime` export | PASS | `phase10-export-check.ts` |
| Cache-aware memory + baseline budgets | PASS | `phase11-memory-perf-check.ts` |
| Standalone boundary (zero Shattered World coupling) | PASS | Phase 10 decoupling checks + `SHATTERED-WORLD-IMPORT-CONTRACT.md` |

**Phase 11 complete.** All roadmap phases `0` → `11` are now implemented and verified. Remaining work is optional release polish (Android on-device profiling, chunk code-splitting to address the `>500 kB` Vite chunk warning, and `__dirname` → `import.meta.dirname` in `vite.config.ts`).

## Phase V9-UI-0 — Audit & Baseline (`2026-12-14`)

### 1. Deliverables
- **`V9-EDITOR-UI-REDESIGN.md`** copied into the repository from the owner-supplied plan.
- **`V9-UI-AUDIT.md` (new):** reality-check of the plan against the current codebase — measured file sizes, real DOM inventory (`7` top tabs, `10` world inspector tabs, `3` dialogs, `8` shortcut groups), storage inventory, controller API list, risk register (`R1`–`R9`), nine approved plan corrections, and the function-preservation checklist.
- **`AGENTS.md`:** added §5 “V9 Editor UI Redesign Rules” (items `14`–`24`) covering phase order, UI-only boundary, single renderer, no fake UI data, no docking library, the `iwstudio-v9-editor-layout-v1` preference key, shortcut compatibility, the read-only `CommandHistory.getEntries()` requirement, regression scope, and the explicit commit/push policy.

### 2. Gate Results
- `npx tsc --noEmit`: exit `0`.
- `npm run build`: exit `0` (`1,654.81 kB`, gzip `437.87 kB`, `904 ms`).
- Regression sweep: `12/12` exit `0` (`v7-baseline`, `phase1` → `phase11`).
- No `src/` file was modified during UI-0.

### 3. Approved Plan Corrections
1. Phases `0` → `11` are complete; do not hide Nature/Objects as “future”.
2. Regression list expanded through `phase11`.
3. No commit/push without explicit owner request.
4. No third-party docking library in V9.0 (tabs + split + internal resize only).
5. Separate layout key `iwstudio-v9-editor-layout-v1`.
6. Keep both `Ctrl/Cmd+Y` and `Ctrl/Cmd+Shift+Z` for redo.
7. History panel needs a separate read-only `CommandHistory.getEntries()` approval.
8. Record FPS before/after (baseline `59.3` FPS, `p95` `16.8 ms`).
9. Keep the plan copy in the repository and add the V9 governance section.

---

## Phase V9-UI-1 — Editor Shell (`2026-12-14`)

### 1. Implemented Architecture & Files (additive UI only)
- **`src/editor/shell/EditorShell.tsx` (new):** owns the logical regions (menu chrome, left/center/right row, optional bottom dock, status bar) and passes the existing viewport through untouched. No engine state, no second renderer.
- **`src/editor/shell/EditorMenuBar.tsx` (new):** `File / Edit / View / World / Tools / Window / Help` menus wired to real handlers (`New/Open World`, `Save World`, `2D Island Editor`, `Export/Import`, `Snapshot PNG`, world undo/redo, camera presets, ground/grid toggles, dock toggles, workspace switching, shortcut reference).
- **`src/editor/shell/TopToolbar.tsx` (new):** real global actions — `Undo`, `Redo`, `Save World`, `New World`, `Open World`, `2D Islands`, `Export / Import`, `Ground`, `Grid`, `Center`, `Snapshot`.
- **`src/editor/shell/WorkspaceBar.tsx` (new):** workspace switching reuses the existing `SidebarTabId` set (`Studio`, `Oak Studio`, `Variants`, `GLB`, `Library`, `Island`, `World`) and exposes Left/Right/Bottom dock toggles.
- **`src/editor/shell/StatusBar.tsx` (new):** save state, workspace, mode, selection, measured FPS, draw calls, triangles and WebGL context health.
- **`src/editor/shell/ContextDock.tsx` (new):** right-dock context panel rendering real `WorldProject` and `BuildMetrics` values only. Inspector relocation is intentionally deferred to UI-3.
- **`src/editor/shell/BottomDock.tsx` (new):** `Performance` / `World` / `Shortcuts` tabs; every value comes from live state or the implemented shortcut table.
- **`src/components/Sidebar.tsx` (targeted, additive):** added optional `embedded` and `hideTabStrip` props so the unchanged sidebar body can live inside the shell dock while the Workspace Bar owns tab switching.
- **`src/App.tsx` (targeted):** dock open/tab state, real menu definitions, shell slots, and the existing `Sidebar`, `canvas`, `WorldToolbar`, `ViewportOverlay` and three dialogs preserved.
- **`AGENTS.md`, `V9-UI-AUDIT.md`:** governance section and UI-1 evidence added.

### 2. Function-Preservation Verification (live DOM, Chromium)
- `Studio`: `6` asset types, shape/appearance controls, generate/variants/LOD/forest/wind/export/save buttons all present.
- `Oak Studio`: all `8` sections with `Lock` / `Randomize` / `Reset`, `Compare A vs B`, `Pin Baseline A`, exports present.
- `Variants`: `5/10/20/50`, `subtle/balanced/expressive`, `Generate 10 Geometric Variants` present.
- `GLB`: `Choose .GLB File`, `4` scale presets, wireframe/bounds/spin, frame, save & place, save to library present.
- `Library`: save/import/place/load/delete and `Run Foundation Checks` present.
- `Island`: `My Islands`, library components, `7` tools, `5` shapes, `8` ground surfaces, `4` LOD profiles, export/import present.
- `World`: `New/Open`, `Save World`, `2D Islands`, `Export/Import`, `Undo`, `Redo`, and all `10` inspector tabs (`Sculpt`, `Water`, `Roads`, `Biomes`, `Nature`, `Objects`, `Guards`, `Grid`, `Layers`, `V7`) render in the live DOM.
- Dialogs verified by opening through the new menu: `2D Island Shape Editor` and `World Export & Transfer` both opened and closed cleanly.
- Dock toggles verified: Left off → canvas backing width `671` → `1121`; Left on → `1121` → `671`; no console errors.

### 3. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-B36ePdHR.js` **`1,675.27 kB`** (gzip **`442.51 kB`**) in **`575 ms`**, `dist/assets/index-*.css` `38.25 kB`. Bundle delta vs Phase 11: **`+20.46 kB`** raw / **`+4.64 kB`** gzip. The existing `>500 kB` Vite warning remains unchanged.
- **Regression sweep:** **`12/12`** exit `0` (`v7-baseline`, `phase1` → `phase11`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Live browser (PC Chromium, `http://localhost:3000`, viewport `912×599`, left dock open, right dock correctly hidden below `lg`):** `180` frames over `3,004 ms` → **`59.9` avg FPS**, avg frame **`16.69 ms`**, `p95` **`16.8 ms`**, worst **`33.3 ms`**; console errors **`0`**; canvas singleton intact.
- **Right dock content check (live DOM at `912px`, hidden by responsive rule):** real project `Starter Twin Islands`, `256×256`, `2` islands, `13` layers, FPS/draw-call/triangle counters.
- **Status bar verified at `599px` viewport height:** visible at `y=571`, height `28`, `Saved · Studio · Single asset · No selection · 60.0 FPS · 6 draws · 22,522 tris · WebGL ready`.

### 4. Deviations & Notes
- The right-dock Inspector was **not** moved in UI-1. The existing `WorldInspector` remains fully reachable in the left dock; `ContextDock` shows real context data and states that inspector docking lands in UI-3. This keeps UI-1 additive and avoids touching the 2,660-line inspector before its dedicated phase.
- Layout persistence, resizable panels and hiding/collapsing semantics beyond the three dock toggles are intentionally **not** implemented; they belong to UI-2.
- No commit or push was performed (owner policy; V9 §20-3).

**Phase V9-UI-1 complete.** Awaiting owner review before starting **Phase UI-2 (Docking & Layout Persistence)**.

## Phase V9-UI-2 — Docking & Layout Persistence (`2026-12-14`)

### 1. Implemented Architecture & Files (UI preferences only)
- **`src/editor/shell/editorLayout.ts` (new):** single source of truth for the V9 layout preference — `EditorLayoutState`, `EDITOR_LAYOUT_LIMITS`, `DEFAULT_EDITOR_LAYOUT`, five presets (`default`, `wide-viewport`, `scene-editing`, `asset-work`, `diagnostics`), defensive `sanitizeEditorLayout()`, and `loadEditorLayout()` / `saveEditorLayout()` against the dedicated key **`iwstudio-v9-editor-layout-v1`**.
- **`src/editor/shell/DockResizeHandle.tsx` (new):** reusable separator with pointer capture, `direction` sign, clamped min/max, keyboard resizing (`Arrow` keys, `Home` reset) and `role="separator"` + `aria-value*` metadata.
- **`src/editor/shell/EditorShell.tsx` (extended):** Left/Right widths and Bottom height now come from the shell; vertical/horizontal resize handles sit on the real dock edges. Responsive behaviour is preserved via CSS variables (`md:w-[var(--left-dock-w)]`, `lg:w-[var(--right-dock-w)]`), so mobile still stacks and the right dock still hides below `lg`.
- **`src/editor/shell/EditorMenuBar.tsx` (extended):** optional `checked` menu items with a check column, used by the layout preset entries.
- **`src/App.tsx` (refactored UI state):** replaced the three standalone dock booleans plus the bottom-tab state with one persisted `EditorLayoutState`; added `updateEditorLayout()` (marks `preset: 'custom'`), `applyEditorLayoutPreset()`, and a `250 ms` debounced `localStorage` save. `Window` menu now exposes all five presets with checkmarks plus `Reset Layout`.
- **No engine, store, save-format or `IndexedDB` file was touched.**

### 2. Live Verification (Chromium, `http://localhost:3000`, viewport `1112×599`)
- **Left dock keyboard resize:** `360 → 376 px`; persisted after full reload (`leftDockWidth: 376`, `preset: "custom"`).
- **Left dock pointer drag:** `360 → 560 px` (clamped at the configured maximum `560`).
- **Bottom dock:** opened at `180 px`, keyboard-resized to `196 px`, persisted after reload; canvas height adjusted `338 → 318` correctly.
- **Diagnostics preset:** Left `320`, Right `260`, Bottom `260` open, `preset: "diagnostics"`.
- **Asset Work preset:** Left `480`, Right `260`, Bottom closed, `preset: "asset-work"`.
- **Reset Layout:** back to Left `360`, Right `292`, Bottom closed, `preset: "default"`.
- **Hide/show persistence:** Left dock hidden (`leftDockOpen: false`) survived a reload; restoring it returned the sidebar and canvas sizing without errors.
- **World data integrity:** status bar stayed `Saved` through every layout change; project name, island/placement counts and save state unchanged; layout code only calls `localStorage`.
- **Console errors:** `0` in every run.

### 3. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-DI0UrCVf.js` **`1,680.47 kB`** (gzip **`444.10 kB`**) in **`746 ms`**, CSS **`38.76 kB`**. Bundle delta vs UI-1: **`+5.20 kB`** raw / **`+1.59 kB`** gzip. The existing `>500 kB` Vite warning remains unchanged.
- **Regression sweep:** **`12/12`** exit `0` (`v7-baseline`, `phase1` → `phase11`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Live frame timing (180 frames, default layout restored):** `3,032 ms` → **`59.4` avg FPS**, avg frame **`16.84 ms`**, `p95` **`16.8 ms`**, worst **`33.3 ms`**.

### 4. Notes
- Right dock is only rendered at `≥1024 px`; its resize handle follows the same breakpoint. No panel can be hidden without a visible restore control (`Left`/`Right`/`Bottom` toggles + `Window` menu + `Reset Layout`).
- Pointer drag and keyboard resize share one clamped setter, so layout values cannot escape the configured limits or corrupt the stored preference.
- No commit or push was performed (owner policy; V9 §20-3).

**Phase V9-UI-2 complete.** Awaiting owner review before starting **Phase UI-3 (Scene Hierarchy & Inspector)**.

---

## Phase V9-UI-3 — Scene Hierarchy & Inspector (`2026-12-14`)

### 1. Implemented Architecture & Files (UI/selection layer only)
- **`src/editor/shell/selectionModel.ts` (new):** unified `SceneSelection` (`{kind, id}`) for 12 real entity kinds (world islands, biomes, rivers, lakes, world roads/barriers, layers, world placements, V7 island project/placements/roads/barriers) plus `resolveSceneSelection()` which reads only `WorldProject` / `SavedIslandEntry` data and returns `null` for stale entities (no invented properties).
- **`src/editor/shell/SceneHierarchy.tsx` (new):** Left Dock "Scene" view built from real project data — grouped sections (Islands/Biomes/Rivers/Lakes/Roads/Barriers/Objects/Layers for the world; Objects/Roads/Barriers for the active V7 island), collapsible groups, search (max 200 matched rows), category filters (All/Objects/Terrain/Water/Infra/Layers), 40-row paging per group, active-tool label, and row highlight driven by the real viewport selection states.
- **`src/editor/shell/InspectorDock.tsx` (new):** Right Dock with `Inspector`/`Context` tabs. Inspector resolves the current `SceneSelection` and renders real properties; edits go exclusively through the existing approved handlers (`handleUpdateWorldBiome`, river/lake/road/barrier update+delete, layer visible/lock toggles, align/duplicate/delete world placements, duplicate/delete island placement, island road/barrier delete). Multi-selection (`>1` world placements) shows count + batch actions. Explicit "No selection" state shows the real active tool/workspace/project and shortcuts to Scene/Tools. The previous `ContextDock` content is preserved as the `Context` tab (`hideHeader` added).
- **`src/editor/shell/editorLayout.ts` (extended):** persisted `leftDockView` (`scene`|`tools`, default `scene`) and `rightDockTab` (`inspector`|`context`, default `inspector`) inside the same `iwstudio-v9-editor-layout-v1` preference; presets `asset-work`/`diagnostics` set their views explicitly. Old stored preferences sanitize safely to the new defaults.
- **`src/App.tsx` (wiring only):** one `sceneSelection` state; `handleSceneSelect` writes selection back into the existing viewport states (`setWorldSelectedPlacementIds`, `setSelectedPlacementId`, `setWorldSelectedBiomeId`, `handleSelectIsland`) and switches to the World workspace for world entities so highlights/gizmo sync; a change-detecting effect mirrors viewport-originated selection (placement click/place, island object pick, biome pick in `WorldInspector`) into `sceneSelection` without overriding hierarchy-only picks. Left Dock now has `Scene`/`Tools` tabs — `Tools` renders the untouched `Sidebar` (including `WorldInspector`) so no function is lost. `editorActiveToolLabel` derived from real mode/tool state.
- **No engine, store, save-format or `IndexedDB` file was touched.** `WorldInspector` itself was not modified or duplicated.

### 2. Live Verification (Chromium, `http://localhost:3000`, viewport `1112×599`)
- **Hierarchy (real starter data):** `15` items — Islands `2`, Layers `13`, all other groups `0` (truthful for `Starter Twin Islands`).
- **Hierarchy → Inspector:** clicking `West Island` highlighted the row (`aria-pressed`), switched workspace to `World`, and the Inspector showed `WORLD ISLAND · isl-3po-0002-ee1f` with real seed/position/boundary/coast values and `Frame world` actions.
- **Layer selection + edit:** selecting `World Settings` layer showed real index/visible/locked/opacity; `Hide layer` → `Visible: No` + `Modified` chip (proof edits flow through the approved handler), restored with `Show layer`.
- **Search/filter:** searching `West` left exactly `1` matching row; `Layers` filter showed exactly the `13` layer rows.
- **No-selection state:** after reload the Inspector shows `No selection` + Active tool (`Studio`) with `Open Scene hierarchy` / `Open Tools` actions.
- **Tools tab (no function loss):** `Tools` view renders the full existing `Sidebar`; with the World workspace active it shows `WorldInspector` (`256×256m · Seed #4812`, Sculpt/Water/Roads/Biomes sections). `Tools` persisted across reload (`leftDockView: "tools"`) and `Scene` restored it.
- **Context tab:** Right Dock `Context` tab shows the preserved project/workspace/world/performance data.
- **Console errors:** `0` in every run. Canvas singleton intact.

### 3. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-CoPxwsAu.js` **`1,708.68 kB`** (gzip **`450.19 kB`**) in **`488 ms`**, CSS **`40.57 kB`**. Bundle delta vs UI-2: **`+28.21 kB`** raw / **`+6.09 kB`** gzip (hierarchy + inspector + selection model). The existing `>500 kB` Vite warning remains unchanged.
- **Regression sweep:** **`12/12`** exit `0` (`v7-baseline`, `phase1` → `phase11`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched (SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`).
- **Live frame timing (180 frames):** `2,983 ms` → **`60.3` avg FPS**, avg frame **`16.57 ms`**, `p95` **`16.7 ms`**, worst **`16.8 ms`**.

### 4. Notes
- Starter project contains no biomes/rivers/lakes/roads/placements, so those hierarchy groups are legitimately empty; their Inspector actions are wired to the same handlers used by `WorldInspector` and activate automatically when such entities exist.
- Selecting island-project objects does not force a workspace switch (avoids stale-closure re-entry); the Inspector's `Island workspace` action performs the switch explicitly, while selection inside the Island workspace syncs the viewport ring immediately.
- No commit or push was performed (owner policy; V9 §20-3).

**Phase V9-UI-3 complete.** Awaiting owner review before starting **Phase UI-4 (Asset Browser)**.

## Phase V9-UI-3.1 — Viewport & Header Deduplication Cleanup (`2026-12-14`)

- **Reason:** Removed duplicate floating controls inside the 3D Viewport and redundant `Saved` badge observed after `UI-3` without losing any functionality.
- **Changes:**
  - [`src/editor/shell/TopToolbar.tsx`](src/editor/shell/TopToolbar.tsx): Added the `Floor` (`groundSurface`) selector and context-aware `Water`/`Ground` toggle label.
  - [`src/components/ViewportOverlay.tsx`](src/components/ViewportOverlay.tsx): Removed the duplicate bottom button bar (`Water/Ground`, `Floor`, `Grid`, `Center`, `Snapshot PNG`) and bulky top-corner hint/status boxes; preserved toast messages, GLB drag-drop overlay, and WebGL context-lost overlay.
  - [`src/components/world/WorldToolbar.tsx`](src/components/world/WorldToolbar.tsx): Removed duplicate `Undo`/`Redo` buttons (now exclusively in `TopToolbar`) and moved the bar to `top-2.5`.
  - [`src/editor/shell/InspectorDock.tsx`](src/editor/shell/InspectorDock.tsx): Removed the duplicate `Saved` badge from the dock tab header (kept in `EditorMenuBar` and `StatusBar`).
  - [`src/App.tsx`](src/App.tsx): Updated props passed to `TopToolbar`, `WorldToolbar`, and `ViewportOverlay`.
- **Verification:** `npx tsc --noEmit` (exit `0`), `npm run build` (exit `0`, `dist/assets/index-BwOV8c4X.js` `1,705.42 kB`), and all `12/12` regression checks (`v7-baseline-check.ts`, `phase1`–`phase11`) passed with exit `0`.

## Phase V9-UI-4 — Asset Browser (`2026-12-14`)

### 1. Implemented Architecture & Files
- **[`src/editor/shell/AssetBrowser.tsx`](src/editor/shell/AssetBrowser.tsx) (new):** Unified Asset Browser reading real data from `savedPresets`, `customGlbs`, `BUILTIN_OBJECT_TEMPLATES`, and `buildMergedNatureCatalog(savedPresets)` (starter entries).
  - Supports `Grid` / `List` toggle, text search, category filter pills (`All`, `Presets`, `GLBs`, `Objects`, `Nature`) with real counts.
  - Lightweight procedural badge/glyph previews with `40`-item paging (`Show more`) so large libraries never render all entries at once and never create extra WebGL contexts.
  - Drag-and-drop and file-picker import wired only to supported operations (`.glb`/`.gltf` import via `onImportGlbFiles`, `.json` preset import via `onImportPresetFile`).
  - Real per-item actions: `Load` / `Island` / `Del` for presets; `Inspect` / `To Lib` / `Del` for GLBs; `Place` for built-in objects; `Paint` for starter nature items.
- **[`src/editor/shell/editorLayout.ts`](src/editor/shell/editorLayout.ts):** Added `'assets'` to `EditorLeftDockView` (`'scene' | 'assets' | 'tools'`) and pointed the `asset-work` preset to `leftDockView: 'assets'`.
- **[`src/App.tsx`](src/App.tsx):** Added the `Assets` tab to the Left Dock tablist and wired `AssetBrowser` to existing handlers (`handleLoadLocalPreset`, `handleDeleteLocalPreset`, `handleImportPresetFile`, `handleAddStarterAssets`, `handleImportGlbFiles`, `handleSelectGlb`, `handleSaveGlbToLibrary`, `handleDeleteGlb`, `handleSetWorldObjectMode`, `handleSetWorldNatureMode`).

### 2. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-Ce7ikOVY.js` **`1,716.85 kB`** (gzip **`452.08 kB`**) in **`576 ms`**, CSS **`41.02 kB`**.
- **Regression sweep (`tests/v7-baseline-check.ts`, `tests/phase1`–`phase11`):** **`12/12`** passed (exit `0`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched.
- **Commit/Push:** None (owner policy; `AGENTS.md` §24).

**Phase V9-UI-4 complete.** Awaiting owner review before starting **Phase UI-5 (Workspaces)**.

## Phase V9-UI-5 — Workspaces (`2026-12-14`)

### 1. Implemented Architecture & Files
- **[`src/components/world/WorldInspector.tsx`](src/components/world/WorldInspector.tsx):** Exported `WorldInspectorSectionId` and added optional controlled `activeSection` / `onChangeSection` props (with internal state fallback) so workspaces can switch the active world tool section without duplicating or rewriting `WorldInspector`.
- **[`src/components/Sidebar.tsx`](src/components/Sidebar.tsx):** Added `worldInspectorSection` and `onChangeWorldInspectorSection` pass-through props to `WorldInspector`.
- **[`src/editor/shell/WorkspaceBar.tsx`](src/editor/shell/WorkspaceBar.tsx):** Added the 6 V9 task Workspaces (`World`, `Terrain`, `Water`, `Infrastructure`, `Nature`, `Export`) alongside the existing Asset/Island workspaces (`Studio`, `Oak Studio`, `Variants`, `GLB`, `Library`, `Island`).
- **[`src/App.tsx`](src/App.tsx):** Added `worldInspectorSection` state and `onSelectWorldWorkspace` handler (`World` → `dims`, `Terrain` → `sculpt`, `Water` → `water`, `Infrastructure` → `roads`, `Nature` → `nature`, `Export` → opens `WorldExportDialog`) without recreating the `WebGLRenderer` or losing unsaved edits.

### 2. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-DYRXYE_e.js` **`1,718.56 kB`** (gzip **`452.47 kB`**) in **`551 ms`**, CSS **`41.06 kB`**.
- **Regression sweep (`tests/v7-baseline-check.ts`, `tests/phase1`–`phase11`):** **`12/12`** passed (exit `0`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched.
- **Commit/Push:** None (owner policy; `AGENTS.md` §24).

**Phase V9-UI-5 complete.** Awaiting owner review before starting **Phase UI-6 (Command System)**.

## Phase V9-UI-6 — Command System (`2026-12-14`)

### 1. Implemented Architecture & Files
- **[`src/editor/shell/commandRegistry.ts`](src/editor/shell/commandRegistry.ts) (new):** Defines `EditorCommand`, `normalizeShortcut`, `detectShortcutConflicts`, and `filterCommands`.
- **[`src/editor/shell/CommandPalette.tsx`](src/editor/shell/CommandPalette.tsx) (new):** Accessible Command Palette dialog (`Ctrl/Cmd + K` and `Tools -> Command Palette…`) with live search, `ArrowUp`/`ArrowDown`/`Enter`/`Escape` keyboard navigation, category badges, shortcut display, and conflict indicators.
- **[`src/App.tsx`](src/App.tsx):** Wired `Ctrl/Cmd + K` after the existing `INPUT`/`SELECT`/`TEXTAREA` guard (`AGENTS.md` §21), added `Command Palette…` to the `Tools` menu, and registered real commands backed by existing handlers (`Save World`, `New / Open World`, `Export / Import`, `2D Island Editor`, `Undo`/`Redo`, `Water/Ground`, `Grid`, `Center Camera`, `Snapshot PNG`, `Camera Presets`, `Workspaces`, and `Dock/Layout` toggles).

### 2. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-CNuKp2Gw.js` **`1,725.67 kB`** (gzip **`454.05 kB`**) in **`581 ms`**, CSS **`41.94 kB`**.
- **Regression sweep (`tests/v7-baseline-check.ts`, `tests/phase1`–`phase11`):** **`12/12`** passed (exit `0`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched.
- **Commit/Push:** None (owner policy; `AGENTS.md` §24).

**Phase V9-UI-6 complete.** Awaiting owner review before starting **Phase UI-7 (Bottom Dock & Diagnostics)**.

## Phase V9-UI-7 — Bottom Dock & Diagnostics (`2026-12-14`)

### 1. Implemented Architecture & Files
- **[`src/editor/shell/editorDiagnosticsLog.ts`](src/editor/shell/editorDiagnosticsLog.ts) (new):** Bounded (`200`-entry) diagnostic ring buffer capturing real `console.warn`/`console.error`, `window` error/rejection events, and editor toast operations (`pushDiagnosticLog`), with subscription and clear support.
- **[`src/editor/shell/BottomDock.tsx`](src/editor/shell/BottomDock.tsx) (extended):** Expanded to 7 real-data tabs: `Performance`, `Console`, `History`, `Jobs`, `Assets Ops`, `World`, and `Shortcuts`.
  - `History` reads `CommandHistorySnapshot` (`undoCount`, `redoCount`, `undoLabel`, `redoLabel`) plus real Island/Oak undo counts without creating a parallel history or modifying `CommandHistory.ts` (`AGENTS.md` §22).
  - `Jobs` reflects real `saveState`, `isExporting`, `isVerifying`, and `isDirty` states.
  - `Assets Ops` displays real counts/memory/triangles for `savedPresets` and `customGlbs` with direct shortcuts to `Asset Browser` and `Export / Import`.
- **[`src/editor/shell/editorLayout.ts`](src/editor/shell/editorLayout.ts):** Updated `isBottomDockTab` to accept all 7 tabs.
- **[`src/App.tsx`](src/App.tsx):** Installed global diagnostics capture on mount, logged toast events into `editorDiagnosticsLog`, and wired all real state props to `BottomDock`.

### 2. Measured Verification & Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-BDDdynSi.js` **`1,732.97 kB`** (gzip **`455.67 kB`**) in **`582 ms`**, CSS **`42.21 kB`**.
- **Regression sweep (`tests/v7-baseline-check.ts`, `tests/phase1`–`phase11`):** **`12/12`** passed (exit `0`).
- **Protected file:** `src/engine/IslandInfrastructure.ts` untouched.
- **Commit/Push:** None (owner policy; `AGENTS.md` §24).

**Phase V9-UI-7 complete.** Awaiting owner review before starting **Phase UI-8 (Polish & Regression)**.

## Phase V9-UI-8 — Polish & Regression (`2026-12-14`)

### 1. Verification & Polish Scope
- **[`tests/v9-ui-shell-check.ts`](tests/v9-ui-shell-check.ts) (new):** Automated verification covering `editorLayout.ts` (`iwstudio-v9-editor-layout-v1`, limits clamping, all `7` bottom tabs, `5` presets), `commandRegistry.ts` (conflict detection & filtering), `editorDiagnosticsLog.ts` (`200`-entry ring buffer & clear), `selectionModel.ts`, and the single `THREE.WebGLRenderer` invariant (`src/engine/LabViewportController.ts`).
- **Protected Engine & Renderer Invariants:**
  - `src/engine/IslandInfrastructure.ts` SHA-256 verified unchanged: `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`.
  - Single `THREE.WebGLRenderer` verified at `src/engine/LabViewportController.ts:240`.

### 2. Final Measured Gate Results
- **`npx tsc --noEmit`:** exit `0`.
- **`npm run build`:** exit `0` — `dist/assets/index-BDDdynSi.js` **`1,732.97 kB`** (gzip **`455.67 kB`**) in **`563 ms`**, CSS **`42.21 kB`**.
- **V9 UI Shell Check (`tests/v9-ui-shell-check.ts`):** PASS (`4.83 ms`, exit `0`).
- **V7 + V8 Regression Sweep (`tests/v7-baseline-check.ts`, `tests/phase1`–`phase11`):** **`12/12`** passed (exit `0`).
- **Commit/Push:** None (owner policy; `AGENTS.md` §24).

**Phase V9-UI-8 complete — V9 Editor UI Redesign (`UI-0` → `UI-8`) finished.**

## Workspace Consolidation & World-First Cleanup (`2026-12-14`)

- **Summary:** Consolidated the top workspace strip from `12` tabs into `8` focused workspaces (`World`, `Terrain`, `Water`, `Infrastructure`, `Nature`, `Objects`, `Export`, and `Asset Lab`) while keeping V7 engine/storage files and `IslandInfrastructure.ts` intact.
- **Changes:**
  - [`src/editor/shell/WorkspaceBar.tsx`](src/editor/shell/WorkspaceBar.tsx): Removed `Island` and `Library` from the primary bar, added `Objects`, and unified `Studio`/`Oak`/`Variants`/`GLB` under `Asset Lab`.
  - [`src/components/Sidebar.tsx`](src/components/Sidebar.tsx): Added a compact `Generator | Oak | Variants | GLB` sub-switcher when `Asset Lab` is active in the embedded `Tools` dock.
  - [`src/editor/shell/AssetBrowser.tsx`](src/editor/shell/AssetBrowser.tsx): Replaced `Island` preset action with `World` (paints directly in World Nature mode).
  - [`src/editor/shell/BottomDock.tsx`](src/editor/shell/BottomDock.tsx): Added `Run Foundation Checks` button in `Jobs`.
  - [`src/App.tsx`](src/App.tsx): Added `Ctrl/Cmd + S` save shortcut (with input guard), updated `Tools` menu and `CommandPalette`, and wired `Objects` + `Asset Lab` workspaces.
  - [`src/engine/LabViewportController.ts`](src/engine/LabViewportController.ts) & [`src/components/world/WorldToolbar.tsx`](src/components/world/WorldToolbar.tsx): Enabled `zoomToCursor`, expanded World zoom/far/fog bounds, and added `Hand (Pan)` tool + `+`/`−` zoom buttons.
- **Verification:** `npx tsc --noEmit` (exit `0`), `npm run build` (exit `0`, `1,737.29 kB`), `tests/v9-ui-shell-check.ts` (PASS, `4.88 ms`), and all `12/12` V7/V8 regression checks passed (exit `0`).

## Characters Studio Steps 2 & 3 — Profiles, Clip Mapping, Collider, World Playback & Runtime Export (`2026-12-15`)

- **Summary:** Completed Steps 2 and 3 of `Characters Studio` while preserving all V7/V8 engines and regression gates.
- **Changes:**
  - [`src/characters/characterProfiles.ts`](src/characters/characterProfiles.ts) (new): `CharacterProfile` (`role`, `colliderRadius`, `colliderHeight`, `defaultClipName`, `clipMap` for `idle/walk/run/jump/attack/spellcast/hit/die`), `autoSuggestClipMap`, and `localStorage` persistence (`iwstudio-v9-character-profiles-v1`).
  - [`src/engine/LabViewportController.ts`](src/engine/LabViewportController.ts): Added `setGlbColliderPreview(visible, radius, height)` wireframe capsule helper (excluded from export and disposed cleanly).
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): Added `Folder` import (`webkitdirectory`), `Collider` preview + sliders, `Auto-Map`, `Profile & Clip Mapping` role selectors + quick-play buttons, and `Place in World`.
  - [`src/engine/ChunkInstancer.ts`](src/engine/ChunkInstancer.ts): Placed animated GLBs now resolve their mapped `defaultClipName` / `clipMap.idle` (including compatible shared clips across cached GLBs) instead of unconditionally playing `animations[0]`.
  - [`src/exporters/RuntimePackageExporter.ts`](src/exporters/RuntimePackageExporter.ts): Included optional `characterProfile` metadata on `RuntimeAssetReference` for custom GLBs that have saved profiles.
  - [`src/components/Sidebar.tsx`](src/components/Sidebar.tsx) & [`src/App.tsx`](src/App.tsx): Wired `onUpdateGlbColliderPreview` and `onPlaceCharacterInWorld`.
- **Verification:** `npx tsc --noEmit` (exit `0`), `npm run build` (exit `0`, `1,783.78 kB` in `451 ms`), `npx tsx tests/v9-ui-shell-check.ts` (PASS, `4.14 ms`), and all `12/12` V7/V8 regression checks passed (exit `0`).

## Animation Stockbase — Persistent Reusable Animation Library (`2026-12-15`)

- **Changes:**
  - [`src/characters/animationStockStorage.ts`](src/characters/animationStockStorage.ts) (new): Persistent `IndexedDB` animation stock (`iwstudio-animation-stock-v1`) using `THREE.AnimationClip.toJSON` / `THREE.AnimationClip.parse`, deduplicating by normalized clip name and providing synchronous cache access after hydration.
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): Added per-clip `Bookmark` save button, `Save All` batch save button, `Stock (N)` manager drawer (play/delete), and automatic merging of compatible `Stock` clips onto any matching skeleton GLB for playback and `Clip Mapping`.
  - [`src/engine/ChunkInstancer.ts`](src/engine/ChunkInstancer.ts) & [`src/App.tsx`](src/App.tsx): Hydrated `Animation Stockbase` on startup and resolved `Stock` clips when instantiating placed characters in `World`.
- **Verification:** `npx tsc --noEmit` (exit `0`), `npm run build` (exit `0`, `1,789.75 kB` in `680 ms`), `npx tsx tests/v9-ui-shell-check.ts` (PASS, `13.95 ms`), and all `12/12` V7/V8 regression checks passed (exit `0`).

## Characters Studio — Built-in CC0 Animation Library (`2026-12-16`)

- **Summary:** Added a browsable built-in humanoid animation library (`86` CC0 clips from Quaternius Universal Animation Library, baked as JSON) that plays directly on our Mixamo-named humanoid characters, with source filters, search/categories, preview, stock saving, and clip-role assignment.
- **Changes:**
  - [`public/animations/`](public/animations/) (new): `86` clip JSON files + `index.json` (`name`, `file`, `seconds`) + `LICENSE.txt` (`CC0 1.0`, source Quaternius UAL via `polyfork.dev/cdn`, fetched `2026-12-16`, total `2.7 MB`).
  - [`src/characters/animationLibrary.ts`](src/characters/animationLibrary.ts) (new): lazy index/clip loading, humanoid rig detection (`Hips`, `Spine2`, `LeftForeArm`, `RightUpLeg`), and `buildLibraryClip` converting baked tracks to `THREE.AnimationClip` bound by bone name with hip-height scaling (`0.95 m` reference).
  - [`src/characters/animationCatalog.ts`](src/characters/animationCatalog.ts): extended category regexes for library clip names and moved `emote` ahead of `locomotion` so `Sitting`, `Stand up`, `Phone call`, etc. classify correctly (`86` clips: Move `28`, Combat `24`, Magic `4`, Hit/Die `5`, Emote `25`, Other `0`).
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): character dropdown grouped into `Humanoid characters (42) · Animation Library ready` and `Animals / other rigs (134)` via real rig inspection; new `CC0 Animation Library` banner, source filter chips (`All / This GLB / Library / Stock / Shared`), clip durations, library badges, per-clip loading state, save-to-stock bookmark for library clips, role assignment auto-persists library clip into Animation Stockbase, non-humanoid rig warning; playback progress state updates throttled to ~`80 ms` (`~12 Hz`) to reduce panel re-renders.
  - [`src/App.tsx`](src/App.tsx): `handleSelectGlb` now keeps the `characters` tab active when a character is picked inside Characters Studio instead of jumping to the GLB tab.
- **Live Verification (browser, `dragon slayer`):** Library `82` unique new clips (`86` total, `3` own + `1` shared hidden as duplicates), search `sword` → `11` rows, played `Sword slash A` (timeline `0.4333 s`, advanced), `Dance` (`1.00 s`, looping), bookmark saved stock record `anim-sword-slash-a` (`23` tracks), `Attack` role mapped to `Sword slash A` and persisted in `iwstudio-v9-character-profiles-v1`, `farm goat` shows the non-humanoid library warning (`Library 0`), Console errors `0`.
- **Measured Gate Results:** `npx tsc --noEmit` exit `0`; `npm run build` exit `0` — `dist/assets/index-CrOP06Lj.js` `1,796.13 kB` (gzip `472.04 kB`); all `13/13` checks passed (`v7-baseline`, `phase1`–`phase11`, `v9-ui-shell`, exit `0`); `IslandInfrastructure.ts` SHA-256 unchanged `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`; FPS in this session: World workspace `58.0` avg / p95 `16.8 ms`, Characters idle `56.1` avg / p95 `33.3 ms`, during library clip playback `48.4` avg / p95 `49.9 ms`; Commit/Push: none.

## Characters Studio — Clip Grid View & `.GLB` Animation Pack Import (`2026-12-16`)

- **Summary:** Added a card grid view for the animation browser and a Stock-only `.GLB` animation pack importer (mesh discarded; clips persisted to Animation Stockbase) so extra CC0 packs can be added without polluting the character GLB list.
- **Changes:**
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): `List / Grid` view toggle with compact clip cards (`grid-cols-[repeat(auto-fill,minmax(150px,1fr))]`, name, duration, source badge, category, bookmark, play state), `Pack` import button + hidden `.glb` file input (`multiple`), import report banner (`N/M pack(s) · K clip(s) added to Stock` + failures), auto-switch to the `Stock` source filter after import, toolbar button renamed `Saved (n)` to distinguish saved Stockbase entries from compatible `Stock` filter clips, category tags updated via `animationCatalog.ts` (`sword`/`pistol` counted as combat: Combat `27`, Locomotion `25`, Emote `25`, Magic `4`, Reaction `5`, Other `0`).
  - [`src/characters/animationPackImport.ts`](src/characters/animationPackImport.ts) (new): `importAnimationPackFile` parses `.glb` with `GLTFLoader` + `MeshoptDecoder`, keeps only clips with tracks, disposes meshes/materials/textures, saves clips via `saveBatchToAnimationStock` with source label `Pack · <file>`.
  - [`tests/animation-library-check.ts`](tests/animation-library-check.ts) (new): verifies the `86` baked clips (`index.json` + `LICENSE.txt` CC0 + per-clip track/time integrity), category counts and search (`sword` → `11`), humanoid rig gating, `buildLibraryClip` bone-name binding & hip scaling, and pack importer wiring.
- **Live Verification (browser):** on `dragon slayer`, Grid view shows `86` cards (`182 px` card width, `0` horizontal overflow), no clipping; imported `Action_dance.glb` (KinemIQ CC0 pack from `/tmp`, not added to repo) → report `1/1 pack(s) · 1 clip(s) added to Stock`, stock record `anim-action-dance` (`67` tracks, `1.00 s`, `emote`, source `Pack · Action_dance`); imported `KinemIQ_Mannequin.glb` as a test character → `Action_dance` appears as compatible Stock and plays (timeline `1.00 s` looping, active row highlighted, measured `59.9` FPS avg / p95 `16.8 ms`), non-humanoid library warning shown for its Quaternius rig, Console errors `0`; test GLB + pack record removed afterwards (`176` stored GLBs remain).
- **Measured Gate Results:** `npx tsc --noEmit` exit `0`; `npm run build` exit `0` — `dist/assets/index--f2ySti-.js` `1,802.14 kB` (gzip `473.27 kB`); all `14/14` checks passed (`v7-baseline`, `phase1`–`phase11`, `v9-ui-shell`, `animation-library`, exit `0`); `IslandInfrastructure.ts` SHA-256 unchanged `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`; Commit/Push: none.

## Characters Studio — Skeleton Separation (Humanoid / Animals / Props) & Humanoid-on-Animal Gate (`2026-12-16`)

- **Summary:** Fixed rig classification to use the real GLB skeleton joints, separated stored GLBs into Humanoid characters / Animals & creatures / Props & scenes everywhere, and hard-blocked humanoid animations from ever being listed or played on non-humanoid rigs (Studio, Stockbase, Shared clips, and world `ChunkInstancer`).
- **Root cause:** the old `isHumanoidAnimationRigFromNames` check only required 4 bone names anywhere in the scene, so scene kits embedding a humanoid skeleton (`scene kit cozy farm`, `scene fikit`, `scene kit dragons lair`) were falsely grouped as humanoid (`42`), while all `116` static props were dumped into the "Animals" bucket.
- **Changes:**
  - [`src/characters/rigClassification.ts`](src/characters/rigClassification.ts) (new): `HUMANOID_RIG_BONES` (`22` Mixamo bones), `classifyRig(scene)` reading real `SkinnedMesh` skeleton joints, and `classifyRigFromStats()`. Rules: full humanoid skeleton (`>= 20/22` bones) and not a multi-prop assembly (`skinned meshes <= 32`, `meshes <= 100`) → `humanoid`; skinned non-humanoid rig (`>= 4` bones) → `animal`; static props and scene kits (43–231 skinned meshes, 452–1540 meshes in the real library) → `prop`.
  - [`src/characters/sharedAnimations.ts`](src/characters/sharedAnimations.ts): `classifyClipSkeleton(clip)` (`humanoid` / `creature` / `generic`); `isClipCompatibleWithSkeleton(names, clip, targetRigKind?)` now rejects humanoid clips on animals/props (by rig kind and by a `>= 18/22` humanoid-bone gate even without a kind) and rejects creature clips on humanoids/props.
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): three skeleton separator chips `Humanoid (38)` / `Animals (17)` / `Props (121)` filtering the active-character dropdown; selecting a group auto-selects its first GLB; rig badge line (`Rig: Humanoid · 22/22 humanoid`, `Rig: Animal · 4/22 humanoid`, `Rig: Prop / Scene · no character rig`); Animation Library and humanoid Stock/Shared clips are gated off for animals and props with explicit per-kind messages.
  - [`src/components/GlbViewerPanel.tsx`](src/components/GlbViewerPanel.tsx): Imported GLB list grouped under `Humanoid (38)` / `Animals & creatures (17)` / `Props & scenes (121)` headers using real skeleton classification; active asset shows a `Skeleton: …` badge and a note that humanoid library clips are blocked on animal/prop rigs.
  - [`src/engine/ChunkInstancer.ts`](src/engine/ChunkInstancer.ts): world placement passes the placed GLB's `classifyRig().kind` into stock/shared clip lookups, so a legacy or hand-edited animal profile can never bind a humanoid clip in-world.
  - [`tests/animation-library-check.ts`](tests/animation-library-check.ts): added skeleton-classification cases (humanoid, animal, prop, embedded-skeleton scene kits) and humanoid↔animal clip compatibility assertions.
- **Live Verification (browser, real `176` stored GLBs):** groups `Humanoid 38` / `Animals & creatures 17` / `Props & scenes 121` (`38 + 17 + 121 = 176`); `dragon slayer` → `Rig: Humanoid · 22/22`, Library `86` (`74` unique), `Dance` plays (`1.00 s`, timeline `0.16 → 0.58`, advancing); `farm goat` → `Rig: Animal · 4/22`, `Animations (5)` = own `3` + Shared `2` (`FireBreath` from `crystal dragon`, `PoisonBreath` from `green gas dragon`), Library `0`, Stock `0`, warning shown; `Stone Golem` (orphan skin, no skinned character mesh) lands in Props & scenes and plays its own `3` clips; GLB tab shows `Imported GLBs 176 · 3 skeleton groups`; Console errors `0`.
- **Measured Gate Results:** `npx tsc --noEmit` exit `0`; `npm run build` exit `0` — `dist/assets/index-EC2-WUYF.js` `1,807.34 kB`; all `14/14` checks passed (`v7-baseline`, `phase1`–`phase11`, `v9-ui-shell`, `animation-library`, exit `0`); `IslandInfrastructure.ts` SHA-256 unchanged `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`; Commit/Push: none.

## Characters Studio — Hardening the Rig Gate: Strict Library Check, Rig-Bound Profiles & Export Sanitization (`2026-12-16`)

- **Summary:** Closed the remaining animation-rig loopholes: the Animation Library now requires a real `20/22` Mixamo humanoid skeleton, stored character profiles are bound to the active rig and sanitized, and the Generic Runtime Package exporter strips invalid clip bindings before writing `characterProfile`.
- **Changes:**
  - [`src/characters/animationLibrary.ts`](src/characters/animationLibrary.ts): `LIBRARY_REQUIRED_BONES` now mirrors the full `22` `HUMANOID_RIG_BONES` and `isHumanoidAnimationRigFromNames()` requires `>= 20/22` (`LIBRARY_MIN_HUMANOID_BONES = 20`) instead of the old `4`-bone check; `isHumanoidAnimationRig(root)` delegates to `classifyRig(root).kind === 'humanoid'` (so scene kits / bone-only roots fail).
  - [`src/characters/characterProfiles.ts`](src/characters/characterProfiles.ts): `CharacterProfile.rigKind?: CharacterRigKind`; `createDefaultCharacterProfile(..., rigKind = 'humanoid')` sets `rigKind` and defaults role to `'animal'` for animal rigs; new `sanitizeProfileForRig(profile, rigKind, isClipAllowed)` drops disallowed `clipMap` entries and falls back `defaultClipName` to `idle ?? walk ?? undefined`.
  - [`src/characters/sharedAnimations.ts`](src/characters/sharedAnimations.ts): `classifyClipSkeleton` / `isClipCompatibleWithSkeleton` accept structural `ClipTrackSource` (keeps signature compatible with `THREE.AnimationClip`).
  - [`src/components/CharactersStudioPanel.tsx`](src/components/CharactersStudioPanel.tsx): passes the active rig kind to `createDefaultCharacterProfile`; new effect sanitizes the active profile against `combinedClips` + `isClipCompatibleWithSkeleton` (unknown names are allowed only on humanoid rigs, and names matching any cached GLB/stock clip are still checked so a creature clip cannot masquerade as a library clip), saves the repaired profile if it changed.
  - [`src/exporters/RuntimePackageExporter.ts`](src/exporters/RuntimePackageExporter.ts): memoized rig-aware profile gate (`classifyRig(loaded.scene).kind`, own clips + stock + other cached GLB clips + gateway for unknown humanoid library names); every exported `characterProfile` now runs through `sanitizeProfileForRig()`.
  - [`tests/animation-library-check.ts`](tests/animation-library-check.ts): added strict `20/22` library-rig assertions, bone-only root rejection, animal/humanoid profile defaults, legacy humanoid bindings stripped from animals, creature bindings stripped from humanoids, and exporter wiring assertions.
- **Stone Golem decision:** kept in `Props & scenes`. The GLB has an orphan glTF `skin` (`20` joints) not referenced by any mesh node, so there is no `SkinnedMesh`/`Bone` hierarchy to classify; its own embedded clips (`Attack`, `Idle`, `Walk`) still play in GLB viewer and world placements, while humanoid library/stock/shared clips remain blocked. No fragile name heuristics added.
- **Live Verification (browser):** injected a legacy humanoid profile on `farm goat` → after selecting the animal, `clipMap` became `{}` and `defaultClipName` dropped, `rigKind: 'animal'` persisted, all eight role selects show `— Unassigned —`, warning shown; injected `dragon slayer` profile `{ idle: 'Dance' (library), walk: 'FireBreath' (crystal dragon clip), run: 'Sword slash A' (library) }` → stored profile kept `idle: 'Dance'`, `run: 'Sword slash A'`, dropped `walk: 'FireBreath'`; playing mapped `Dance` advanced timeline `0.85 → 1.05`; test profiles removed afterwards, Console errors `0`.
- **Measured Gate Results:** `npx tsc --noEmit` exit `0`; `npm run build` exit `0` — `dist/assets/index-Bg4_Jush.js` `1,809.02 kB`; all `14/14` checks passed (`v7-baseline`, `phase1`–`phase11`, `v9-ui-shell`, `animation-library`, exit `0`); `IslandInfrastructure.ts` SHA-256 unchanged `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735`; Commit/Push: none.
