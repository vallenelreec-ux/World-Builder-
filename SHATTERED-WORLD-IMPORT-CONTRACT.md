# SHATTERED-WORLD-IMPORT-CONTRACT.md

> **Standalone External Integration Contract (`Phase 10 — V8.2`)**  
> **Architecture Boundary:** `Island World Studio ──▶ Generic Runtime Package (island-world-runtime-v1) ──▶ External Import Adapter`  
> **Status:** Separate specification document. **Island World Studio** contains zero runtime/code dependencies on **Shattered World**.

---

## Verification Boundary Notice

- Public target reference URL supplied for future compatibility review:
  `https://github.com/vallenelreec-ux/the-shattered-world-the-game-v2`
- **Read-Only Audit Outcome:** Checking public web records for `vallenelreec-ux/the-shattered-world-the-game-v2` returned no accessible public repository files in this environment.
- **Strict Enforcement:** No engine assumptions were hardcoded into `src/`. All Shattered World game-engine details in Section B are explicitly marked **`[PENDING VERIFICATION]`** until read-only access to the Shattered World repository is available.

---

## Section A — Exporter Guarantees (`island-world-runtime-v1`)

Every `.runtime.zip` exported by `src/exporters/RuntimePackageExporter.ts` guarantees the following self-describing structure:

1. **Manifest (`manifest.json`):**
   - `format`: `'island-world-runtime-v1'` (`formatVersion: 1`)
   - `coordinateSystem`: `'right-handed-y-up'` (`+X` East, `+Z` South, `+Y` Up)
   - `unitScale`: `1` (1 world unit = 1 meter)
   - `dimensions`: `{ width, length }` with centered world `bounds`: `minX = -width/2`, `maxX = +width/2`, `minZ = -length/2`, `maxZ = +length/2`
   - `seaLevel`, `seed`, `season`
   - `chunkLayout`: `{ chunkSize, cellSize, terrainResolution, chunksX, chunksZ, chunkOrder: 'row-major', heightFormat: 'float32-le', chunks[] }`
   - `assetReferences[]` & exact `stats` summary.

2. **Chunk Heightmaps (`terrain/chunks/chunk_<cx>_<cz>.bin`):**
   - Stored in IEEE-754 **little-endian `float32-le`** row-major order (`row = 0..gridRows-1`, `col = 0..gridCols-1`, offset = `(row * gridCols + col) * 4`).
   - Byte length is strictly `gridCols * gridRows * 4` and CRC32-checked against `manifest.chunkLayout.chunks[].crc32`.
   - Adjacent chunks share edge samples (`originX + spanX == next.originX`, `originZ + spanZ == next.originZ`) so any consumer can reconstruct seamless normals and LOD borders without cracks.

3. **Structured World Layers (`world/*.json`):**
   - `world/metadata.json`: World settings, seed, season, seaLevel, `GroundTextureSettings`, layer definitions (`00..12`).
   - `world/islands.json`: Multi-island definitions (`boundary`, `transform`, `coast`).
   - `world/water.json`: Rivers (`points`, `width`, `depth`, `bankWidth`, `carveTerrain`, `waterLevelOffset`, `flowSpeed`) and Lakes (`boundary`, `waterLevel`, `depth`, `bankWidth`, `kind`).
   - `world/biomes.json`: Biome polygons (`preset`, `boundary`, `blendWidth`, `transitionNoise`, `surfaceRules`, `scatterRules`, `enabled`, `locked`).
   - `world/roads.json`: V7-compatible road paths (`style: 'dirt' | 'cobble' | 'stone' | 'gravel' | 'boardwalk'`, `width`, `curbs`, `points`).
   - `world/barriers.json`: V7-compatible barrier paths (`style: 'wood_fence' | 'stone_wall' | 'palisade' | 'rope_post' | 'hedge' | 'iron_rail'`, `closed`, `height`, `spacing`, `points`).
   - `world/placements.json`: Logical placements (`id`, `assetKey`, `kind`, `layerId`, Euler `rotation` in radians `YXZ`, `position`, `scale`, `variantSeed`, `footprintRadius`, optional `preset`).
   - `world/markers.json`: Gameplay markers (`player-spawn`, `quest-zone`, `build-zone`, `landmark`, `custom`).

4. **Asset Resolution (`assets/asset-manifest.json` + optional `assets/models/*.glb`):**
   - Every placement carries a deterministic `assetKey` guaranteed to exist in `assets/asset-manifest.json`.
   - Sources are clearly typed as `'procedural-preset'`, `'builtin-template'`, or `'custom-glb'`.
   - Custom GLBs uploaded by the creator can be embedded directly under `assets/models/<slug>.glb` with byte length and CRC32 checksums.

5. **Neutral Standalone Reader:**
   - `readRuntimePackageZip()` validates CRC32, `manifest.json` schema, chunk binary lengths, finite elevation floats, and 100% placement asset resolution with zero dependency on React, UI stores, Three.js, or any game codebase.

---

## Section B — Shattered World Compatibility Requirements (`[PENDING VERIFICATION]`)

The following target-engine specifications must be verified by reading Shattered World's repository read-only before authoring Shattered World's external adapter:

| Category | Target Question for Shattered World | Status |
|---|---|---|
| **Runtime & Renderer** | Does Shattered World run Three.js (which version?), WebGL2, WebGPU, or another engine? | `[PENDING VERIFICATION]` |
| **Coordinate Frame & Scale** | Does Shattered World use `right-handed-y-up` with `1 unit = 1m`, or require handedness / axis swizzling? | `[PENDING VERIFICATION]` |
| **Terrain Streaming & Colliders** | How does Shattered World construct terrain meshes, heightfield physics colliders (Rapier/Cannon/custom), and chunk LODs? | `[PENDING VERIFICATION]` |
| **Material & Splat Pipeline** | Does Shattered World splat terrain by biome polygons, slope/height vertex colors, texture arrays, or custom GLSL shaders? | `[PENDING VERIFICATION]` |
| **Water & Swim Zones** | How are `seaLevel`, flowing rivers, and mountain/coastal lakes represented in rendering and physics/gameplay triggers? | `[PENDING VERIFICATION]` |
| **Procedural vs Pre-baked Foliage** | Can Shattered World run procedural `GENERATOR_REGISTRY` presets directly, or does its adapter need pre-baked `.glb` LOD meshes? | `[PENDING VERIFICATION]` |
| **Roads, Fences & Buildings** | Are roads/barriers imported as static baked meshes with navmesh/collision metadata or rebuilt using Shattered World prefabs? | `[PENDING VERIFICATION]` |
| **Spawn & Gameplay Markers** | What exact marker keys/schemas (`player-spawn`, `quest-zone`, `build-zone`) map to Shattered World world loading hooks? | `[PENDING VERIFICATION]` |

---

## Section C — External Import Adapter Architecture & Verification Protocol

### 1. Recommended Adapter Boundary (Inside Target Game Only)
The consuming game owns a standalone importer module (`ShatteredWorldImportAdapter`, Unity/Godot importer, or generic Three.js game loader) that never shares editor code with Island World Studio:

```text
  .runtime.zip  ──▶  Parse manifest.json & validate CRC32
                 ├─▶ Reconstruct HeightField chunks -> Engine Terrain + Physics Collider
                 ├─▶ Apply biomes + water mask -> Terrain Material / Water Meshes
                 ├─▶ Map asset-manifest assetKey -> Engine InstancedMesh / Prefab / GLB
                 ├─▶ Convert roads & barriers -> Driveable Splines / Obstacles
                 └─▶ Bind gameplay markers -> Spawn / Quest / Build Triggers
```

### 2. Multi-Engine Extensibility
Because `manifest.json` is pure JSON + little-endian `float32-le` height chunks + standard GLB references:
- **Three.js games / Shattered World `[PENDING VERIFICATION]`:** Map `Right-Handed Y-Up` directly into `THREE.BufferGeometry`, `THREE.InstancedMesh`, and `GLTFLoader`.
- **Godot 4:** Read `manifest.json` via `ZIPReader`, map `terrain/chunks/*.bin` directly to `HeightMapShape3D` + shader terrain chunks.
- **Unity:** Load `float32-le` heights directly via `TerrainData.SetHeights` (Z/X index mapping) and `asset-manifest.json` prefab registry.

### 3. Cross-Project Verification Protocol
1. Export a test world from Island World Studio using **Generic Runtime Package (`.runtime.zip`)**.
2. Confirm in Island World Studio's Export Verification that `Native Round-Trip` and `Runtime Neutral Reader` both pass with 0 errors.
3. Pass the exported `.runtime.zip` to the external game's Import Adapter test harness `[PENDING VERIFICATION for Shattered World]`.
4. Verify in the external game: terrain height parity, water elevation, zero buried/floating props, collision alignment on roads/fences/buildings, and spawn marker placement—updating Section B items from `[PENDING VERIFICATION]` to verified once confirmed.
