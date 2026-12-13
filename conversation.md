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
