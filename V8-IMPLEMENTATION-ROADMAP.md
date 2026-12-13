# Island World Studio V8 — خارطة التنفيذ والتحضير الهندسي

**اسم الوثيقة:** `V8-IMPLEMENTATION-ROADMAP.md`  
**المنتج:** Island World Studio (تطوير فوق **Environment Asset Lab V7 — `7.3.0`**)  
**الهدف النهائي:** **Shattered World**  
**المنصات المستهدفة:** PC (Desktop Web) و Android (Mobile Web / Touch)  
**الحالة:** خطة تنفيذية ما قبل البدء — **توقف بعد التسليم بانتظار المراجعة قبل بدء Phase 1**

---

## 1. الخلاصة التنفيذية ومبدأ التطوير فوق V7

يمتلك المشروع حالياً نواة صلبة في **V7 (`GENERATOR_VERSION = '7.3.0'`)** تشمل:
- مولدات أصول إجرائية حتمية (`src/studios/oakStudioGenerator.ts`, `src/studios/plantGenerator.ts`, `src/variation/VariationEngine.ts`).
- إدارة خامات وموارد GPU خالية من التسريبات (`src/core/MaterialManager.ts`, `src/core/ResourceManager.ts`, `src/core/GroundTextures.ts`).
- عارض ومستورد GLB مخزناً محلياً عبر `IndexedDB` (`src/core/CustomGlbStorage.ts`, `src/components/GlbViewerPanel.tsx`).
- محرك بناء جزر حالي: تضاريس وبحر (`src/engine/IslandEnvironment.ts`)، توزيع أصول وLOD (`src/engine/IslandBuilder.ts`, `src/engine/IslandScatter.ts`)، ومحرر طرق وحواجز منحنية متكامل (`src/engine/IslandInfrastructure.ts`).
- منظومة تصدير GLB/ZIP/JSON واختبارات تحقق (`src/exporters/exportPipeline.ts`, `src/engine/VerificationSuite.ts`).

**قاعدة V8 الهندسية:** لن نعيد كتابة V7، بل سنبني طبقة عالم متقدمة فوق **نفس الـ `HeightSampler` والـ Asset Pipelines** الموجودة في V7 عبر جسر معماري تدريجي (Bridging Adapters)، مع معالجة 4 اختناقات حقيقية موجودة في V7 قبل أن تصبح عوائق في العوالم الكبيرة:
1. `src/core/IslandStorage.ts` يعتمد على `localStorage` (~5MB) ← لا يتحمل خرائط الارتفاعات وسجل النحت؛ سننقله في V8 إلى `IndexedDB`.
2. `src/App.tsx` (2182 سطراً) و`src/engine/LabViewportController.ts` (1792 سطراً) يجمعان الحالة والمنطق ← سنفصل ميزات V8 الجديدة في مخازن (Stores) ووحدات متخصصة تُربط بهما تدريجياً دون تضخيمهما أو كسر V7.
3. `src/engine/IslandBuilder.ts` يستخدم `InstancedMesh` داخل كل شجرة لكنه يضع كل Placement كـ `THREE.LOD`/`Group` مستقل ← سنضيف طبقة **World/Chunk Instancing** تفاعلية تحافظ على قابلية التحرير الفردي.
4. `src/engine/IslandScatter.ts` و`src/core/IslandStorage.ts` يستخدمان `Date.now()` في بعض المعرفات ← سنستبدلها بهويات مستقرة (Stable IDs) و`SeededRandom` فقط.

---

## 2. دمج التحسينات التقنية التسعة في معمارية التنفيذ

| التحسين المتفق عليه | أين وكيف يُطبَّق في V8 | علاقته بـ V7 |
|---|---|---|
| **1. `IndexedDB` للمشاريع الكبيرة** | قاعدة بيانات `island-world-studio-v8-db` تحفظ `WorldProject` كـ Metadata + مصفوفات ثنائية مضغوطة لـ `TerrainChunkData` (`Float32Array`/`Int16Array`) وسجل `Autosave`، مع الإبقاء على `localStorage` لتفضيلات الواجهة السريعة والترحيل من `env-asset-lab-v7-islands-workspace-v1`. | يماثل نمط `DB_NAME` المستخدم بنجاح في `src/core/CustomGlbStorage.ts`. |
| **2. World/Chunk-level Instancing** | تجميع الأصول المتكررة ذات القالب الواحد (أعشاب، زهور، صخور، أشجار متطابقة الـ Seed/النوع) داخل كل Terrain Chunk في `InstancedMesh` مشترك (لكل مستوى LOD عند اللزوم)، بدلاً من مئات الـ `THREE.Group` المستقلة. | يوسّع `templates` Cache الموجود أصلاً في `src/engine/IslandBuilder.ts`. |
| **3. قابلية تحرير العناصر بعد Instancing** | يبقى المصدر الحقيقي هو `WorldPlacement` مع `id` ثابت و`Chunk Spatial Index`. كل مثيل داخل `InstancedMesh` مرتبط بجدول `{ instanceIndex -> placementId }`. عند **Select / Move / Rotate / Scale / Erase** أو **Replace**: يتعامل النظام مع الـ `placementId` (عبر `raycast` + `instanceId`)، يفصله مؤقتاً كعنصر فردي أثناء التعديل أو يحدّث مصفوفته ويعلّم الـ Chunk كـ `dirty` لإعادة ربط الباقي دون لمس باقي العالم. | يحل قيد `THREE.InstancedMesh` دون المساس بسلاسة `Select/Move/Erase` الحالية في `LabViewportController.ts`. |
| **4. Non-destructive Generation** | كل مولد إجرائي (شكل جزيرة عشوائي، نحت جبال إجرائي، Scatter، ضفاف نهر) يعمل في طبقة/قناع مستقل مع معاينة حية (`Preview -> Apply / Cancel`). يتم دعم `lockedZones` / `manualOverrideMask` حتى لا تمس إعادة التوليد أي منطقة عدّلها المستخدم يدوياً. | يعالج سلوك `updateIslandConfig` التدميري جزئياً عند تغيير التضاريس في V7. |
| **5. فصل Runtime Package عن GLB Preview** | مساران منفصلان للتصدير: (أ) **Shattered World Runtime Package** يصدر `manifest.json` + ملفات ثنائية `terrain/chunks/chunk_x_z.bin` + جداول JSON صافية (`islands`, `biomes`, `roads`, `barriers`, `rivers`, `lakes`, `placements`, `markers`) + `asset-manifest.json`؛ (ب) **GLB Preview** الاختياري يستخدم `exportPipeline.ts` لجزيرة/منطقة محددة فقط حتى لا ينفجر استهلاك الذاكرة. | يحمي `src/exporters/exportPipeline.ts` من محاولة تفكيك ودمج عالم `1000 × 1000` عبر `bakeGroupForExport`. |
| **6. تحسين River Carving حسب دقة التضاريس** | حساب `minCarveWidth = Math.max(river.width, cellSize * 2.2)` مع تنعيم منحنى الضفاف (`bankBlendWidth >= cellSize * 1.5`) ورفع محلي اختياري لعينات حواف المجرى، وتغطية الحواف بشريط ضفة (Mud/Gravel/Sand Vertex Blend) لمنع التدرج المنشاري (`stair-stepping`) على دقة `Draft`. | يبني على نفس `HeightSampler` وتدرج `paintTerrainVertexColors` الموجود في `IslandEnvironment.ts`. |
| **7. واجهة متجاوبة مع Android** | تخطيط `Responsive` يطوي اللوحات الجانبية في `Collapsible Drawers` على الشاشات الضيقة (`< 900px`)، ويفصل بوضوح بين وضع **تحريك الكاميرا (Orbit/Pan)** ووضع **التحرير باللمس (Sculpt/Draw/Paint)** عبر زر عائم كبير، مع تكبير مقابض النقاط (`Hit Target >= 36px`) وإظهار شريط تقدم وإمكانية إلغاء للعمليات الثقيلة. | يطور تخطيط `Sidebar.tsx` و`ViewportOverlay.tsx` دون كسر اختصارات لوحة المفاتيح على PC. |
| **8. الحفاظ على معرفات الطرق والحواجز القديمة** | تثبيت `RoadStyleId` (`'dirt' \| 'cobble' \| 'stone' \| 'gravel' \| 'boardwalk'`) و`BarrierStyleId` (`'wood_fence' \| 'stone_wall' \| 'palisade' \| 'rope_post' \| 'hedge' \| 'iron_rail'`) وإبقاء `src/engine/IslandInfrastructure.ts` محرك التوليد الفعلي عبر Adapter يمرر له `TerrainSampler` و`dirtyTerrainChunks` فقط. | صفر إعادة كتابة لـ `IslandInfrastructure.ts` وضمان قراءة 100% من طرق وحواجز V7. |
| **9. اختبار التصدير داخل Shattered World** | مرحلة القبول النهائية للتصدير تتطلب عقد استيراد موثق (`Import Contract`) واختبار جولة كاملة (Round-trip + In-game Verification) على جزيرة متعددة البيئات تضم نهراً وطريقاً وحاجزاً وأصولاً ومبانٍ للتأكد من تطابق الإحداثيات والـ Units والـ Materials داخل اللعبة نفسها. | يمدد فلسفة `VerificationSuite.ts` (Round-trip) لتشمل عقد اللعبة المستهدفة. |

---

## 3. استراتيجية البناء فوق V7 (ماذا يبقى، ماذا يُغلَّف، وماذا يُضاف)

### 3.1 أنظمة V7 التي تبقى كما هي تقريباً (Keep & Reuse)
- `src/studios/oakStudioGenerator.ts`, `src/studios/plantGenerator.ts`, `src/variation/VariationEngine.ts`
- `src/core/MaterialManager.ts`, `src/core/ResourceManager.ts`, `src/core/SeededRandom.ts`, `src/core/GeometryUtils.ts`
- `src/core/PresetStorage.ts`, `src/core/CustomGlbStorage.ts`, `src/components/GlbViewerPanel.tsx`
- `src/core/GroundTextures.ts` (مع توسيع لاحق لطبقات المزج/الـ Biomes في Phase 8)
- `src/engine/IslandInfrastructure.ts` (يُربط بمغيّر الارتفاعات وقواعد الاستبعاد دون إعادة بناء)
- `src/engine/SeasonEffects.ts`

### 3.2 أنظمة V7 التي يتم تغليفها أو ترقيتها تدريجياً (Wrap & Evolve)
- **`IslandEnvironment.ts` ← `WorldTerrainEngine`:**
  في V7، `IslandEnvironment` تحوي معادلة `sampleIslandHeight` الثابتة وشبكة `PlaneGeometry(span, span, 104, 104)` وبحر `CircleGeometry(210, 72)`. في V8 نجعل المحرك يقبل **مصدرين للارتفاع** خلف واجهة موحدة `TerrainSampler { getHeightAt(x, z), getSlopeAt(x, z), getLandMaskAt(x, z), isBuildableAt(x, z) }`:
  - وضع **V7 Quick Preset** (يعمل بالضبط كما في V7).
  - وضع **V8 World HeightField + Chunks** (شبكة مقطعة لـ Chunks مبنية من `WorldProject` و`IslandMask` و`SculptDeltas`).
- **`IslandBuilder.ts` ← `WorldPlacementManager` + `ChunkInstancer`:**
  يبقى `getOrBuildTemplate` ومولّدات LOD والـ GLB Animation كما هي، وتُضاف طبقة تجميع بالـ Chunk للمثيلات الثابتة مع آلية "Detach-on-Edit" لتحرير أي عنصر مفرد فور اختياره.
- **`IslandScatter.ts` ← `NatureScatterEngine`:**
  نفس منطق `isSuitableSite` و`minSpacingFor` يتوسع ليقبل `ExclusionMask` (الطرق + الحواجز + الأنهار + البحيرات + المباني + حدود الجزر) و`BiomeRules` و`Seed` لكل دفعة رسم.
- **`IslandStorage.ts` ← `WorldProjectStorage` + `migrateV7ToV8.ts`:**
  تبقى دوال التحقق من `IslandLayoutData` (`environment-island-layout-v7`) كما هي وتُستخدم كمدخل لطبقة الترحيل الآمنة نحو `WorldProject`.
- **`LabViewportController.ts` و `App.tsx`:**
  لا نضع منطق النحت والـ 2D Map والـ Biomes والـ Undo Commands داخل `App.tsx`؛ بل ننشئ وحدات `WorldStore` و`CommandHistory` ومُتحكّمات متخصصة (`SculptController`, `WaterEditorController`, `ShapeEditor2D`) تتصل بـ `LabViewportController` عبر واجهات واضحة وصغيرة.

---

## 4. بنية الملفات المقترحة (مع الحفاظ على بنية V7)

القاعدة: **نحافظ على مجلدات V7 القائمة (`components/`, `core/`, `engine/`, `exporters/`, `studios/`, `types/`, `variation/`)** ونضيف مجلدات V8 المستقلة تدريجياً عند بدء كل مرحلة (لا ننشئ ملفات فارغة مسبقاً ولا ننقل ملفات V7 إلا عند وجود حاجة واضحة):

```text
/
├── AGENTS.md                           # (Phase 0) قواعد العمل والتنفيذ للوكلاء والمطورين
├── conversation.md                     # (Phase 0) سجل القرارات والتغييرات والاختبارات
├── V8-IMPLEMENTATION-ROADMAP.md        # هذه الوثيقة
│
└── src/
    ├── types/
    │   ├── lab.ts                      # (V7 موجود - يُحافظ على توافقه)
    │   ├── treeStudio.ts               # (V7 موجود)
    │   └── world.ts                    # (Phase 1) أنواع WorldProject, TerrainDocument, Water, Biome, Layers, Commands
    │
    ├── core/                           # (V7 موجود + توسيعات التخزين والقواميس)
    │   ├── CustomGlbStorage.ts         # (V7 موجود - IndexedDB)
    │   ├── GroundTextures.ts           # (V7 موجود + توسيع الطين/الضفة في Phase 6 & 8)
    │   ├── IslandStorage.ts            # (V7 موجود - يبقى كمدقق/قارئ لصيغة v7)
    │   ├── MaterialManager.ts          # (V7 موجود)
    │   ├── PresetStorage.ts            # (V7 موجود)
    │   ├── ResourceManager.ts          # (V7 موجود)
    │   ├── SeededRandom.ts             # (V7 موجود + توليد IDs حتمية/مستقرة)
    │   ├── WorldProjectStorage.ts      # (Phase 1) IndexedDB + Autosave + Recovery
    │   └── migrateV7ToV8.ts            # (Phase 1) محول آمن من environment-island-layout-v7 إلى WorldProject
    │
    ├── world/                          # (Phase 1+) حالة العالم، الأوامر، الطبقات، القواعد
    │   ├── WorldStore.ts               # (Phase 1) مصدر الحقيقة لـ WorldProject وإعدادات العالم
    │   ├── CommandHistory.ts           # (Phase 1) Undo/Redo عام يدعم Delta Commands
    │   ├── WorldLayers.ts              # (Phase 1) شجرة الطبقات (Show/Hide/Lock/Export)
    │   ├── IslandBoundaryValidator.ts  # (Phase 3) فحص التقاطع الذاتي، الحدود، المساحة الدنيا
    │   └── ExclusionMask.ts            # (Phase 7/9) قناع استبعاد الطرق/الحواجز/المياه/المباني
    │
    ├── terrain/                        # (Phase 3-5) بيانات التضاريس، الـ Chunks، النحت
    │   ├── HeightField.ts              # (Phase 4) مصفوفات الارتفاع، القناع، التحويل الثنائي
    │   ├── IslandMaskBuilder.ts        # (Phase 3-4) تحويل Polygon الجزر + الشواطئ إلى IslandMask & Coast
    │   ├── TerrainSampler.ts           # (Phase 4) واجهة أخذ العينات الموحدة (Height, Slope, Mask)
    │   ├── TerrainChunkManager.ts      # (Phase 4) تقسيم Chunks، الحواف المشتركة، Terrain LOD، Culling
    │   ├── SculptEngine.ts             # (Phase 5) فرش Raise/Lower/Smooth/Flatten/Level/Noise/Terrace/Ridge/Crater + Delta
    │   └── NonDestructiveLayer.ts      # (Phase 5) أقفال المناطق اليدوية ومعاينة Preview/Apply
    │
    ├── water/                          # (Phase 6) الأنهار والبحيرات والسواحل
    │   ├── RiverCarver.ts              # (Phase 6) حفر المجرى بوعي cellSize، الضفاف، ومزج الخامات
    │   ├── RiverMeshBuilder.ts         # (Phase 6) هندسة سطح النهر والانحدار
    │   └── LakeBuilder.ts              # (Phase 6) هندسة البحيرات ومستوى الماء والضفاف
    │
    ├── biomes/                         # (Phase 8) المناطق البيئية وقواعد السطح والتوزيع
    │   ├── BiomeEngine.ts              # (Phase 8) Polygons/Brushes، Blend Width، Transition Noise
    │   └── BiomePresets.ts             # (Phase 8) Forest, Plains, Volcanic, Farm, Beach, Custom
    │
    ├── engine/                         # (V7 موجود + ربط تدريجي بالوحدات الجديدة)
    │   ├── IslandEnvironment.ts        # يُرقّى ليعمل في وضع V7 Preset أو V8 TerrainChunkManager
    │   ├── IslandBuilder.ts            # يُرقّى ليدعم ChunkInstancer + Detach-on-Edit
    │   ├── ChunkInstancer.ts           # (Phase 9) تجميع InstancedMesh بالـ Chunk مع جدول placementId
    │   ├── IslandInfrastructure.ts     # (V7 موجود - يُحافظ عليه كما هو، ويُربط عبر TerrainSampler)
    │   ├── IslandScatter.ts            # يُوسَّع بدعم ExclusionMask وBiomeRules وClusters
    │   ├── LabViewportController.ts    # يوجه أدوات 3D Sculpt / Water / Nature / Buildings للوحدات المتخصصة
    │   ├── SeasonEffects.ts            # (V7 موجود)
    │   └── VerificationSuite.ts        # (V7 + اختبارات Regression لـ V8)
    │
    ├── components/                     # (واجهة V7 + لوحات V8 المتجاوبة لـ PC وAndroid)
    │   ├── IslandBuilderPanel.tsx      # يبقى لنمط Quick Start V7 أو يتكامل مع أدوات V8
    │   ├── world/
    │   │   ├── NewWorldWizard.tsx      # (Phase 2) معالج أبعاد العالم والدقة والقوالب
    │   │   ├── IslandShapeEditor2D.tsx # (Phase 3) خريطة 2D، الرسم الحر، جزر متعددة، التكبير والتحريك
    │   │   ├── WorldToolbar.tsx        # (Phase 5+) شريط الأدوات (متجاوب مع Android Touch Modes)
    │   │   ├── WorldInspector.tsx      # (Phase 5+) خصائص الأداة/العنصر/الجزيرة/الطبقات
    │   │   └── WorldExportDialog.tsx   # (Phase 10) تصدير Native Project vs Runtime Package vs GLB Preview
    │   └── ... (باقي لوحات V7 الحالية دون تغيير)
    │
    └── exporters/
        ├── exportPipeline.ts           # (V7 موجود - يبقى للـ Assets الفردية وGLB Preview)
        ├── RuntimePackageExporter.ts   # (Phase 10) حزمة Shattered World (manifest.json + chunks/*.bin + world/*.json)
        └── NativeProjectExporter.ts    # (Phase 10) حفظ/تصدير حزمة المشروع التحريري الكاملة
```

---

## 5. خارطة المراحل التفصيلية (Phase 0 → Phase 11)

> **قاعدة التنفيذ الصارمة:** لا تُدمج مرحلتان معاً. كل مرحلة تنتهي بـ `npm run lint` + `npm run build` ناجحين، وتشغيل اختبارات القبول والـ Regression، وتحديث `conversation.md`.

---

### Phase 0 — V7 Baseline, Governance & Safety Net
- **الهدف:** تثبيت مرجع V7 قبل أي تعديل معماري، وإنشاء مستندات الحوكمة والذاكرة واختبارات عدم التراجع (Regression).
- **الاعتماديات:** لا توجد (نقطة البداية).
- **الملفات المتأثرة / المضافة:**
  - جديد: `AGENTS.md`, `conversation.md`
  - جديد (بيانات مرجعية/اختبارات): `src/engine/__tests__` أو وحدة اختبارات داخل `VerificationSuite.ts` + ملفات JSON عينة من V7 (`tests/fixtures/v7-sample-island.json`).
  - قراءة/توثيق بدون تغيير وظيفي: `IslandBuilder.ts`, `IslandInfrastructure.ts`, `IslandStorage.ts`, `exportPipeline.ts`.
- **المهام (تسلسل وتوازي):**
  - `[توازي A]` إنشاء `AGENTS.md` (قواعد V8 المعمارية) و`conversation.md` (توثيق خط الأساس V7 `7.3.0`).
  - `[توازي B]` تسجيل وتجميد عينات JSON حقيقية من V7 تشمل (أصول إجرائية، GLB مخصص، 5 أنماط طرق، 6 أنماط حواجز، و`GroundTextureSettings`).
  - `[تسلسل بعد A/B]` إضافة فحوصات Baseline لـ `VerificationSuite.ts` (فحص `IslandStorage` round-trip و`IslandInfrastructure` mesh checksum) وتشغيل `npm run lint` و`npm run build`.
- **اختبارات القبول:**
  1. `npm run lint` و`npm run build` ينجحان بصفر أخطاء.
  2. جميع اختبارات `VerificationSuite` الحالية + اختبار قراءة وحفظ عينة V7 الكاملة تنجح.
  3. توثيق بصمة الأداء الحالية (FPS / Draw Calls / Triangles) لمشهد جزيرة مرجعي في `conversation.md`.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* التسرع ببدء التعديل قبل توثيق السلوك الفعلي لـ V7. *الحل:* حظر أي تعديل على `src/engine` أو `src/types` في Phase 0 باستثناء إضافة فحوصات قراءة فقط.

---

### Phase 1 — World Project Foundation, IndexedDB & V7 Migration
- **الهدف:** تأسيس نموذج `WorldProject`، تخزينه في `IndexedDB` مع `Autosave`، نظام `CommandHistory` الموحد للـ Undo/Redo، شجرة الطبقات الأساسية، ومُرحّل آمن لمشاريع V7.
- **الاعتماديات:** Phase 0.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/types/world.ts`, `src/core/WorldProjectStorage.ts`, `src/core/migrateV7ToV8.ts`, `src/world/WorldStore.ts`, `src/world/CommandHistory.ts`, `src/world/WorldLayers.ts`.
  - تعديل محدود: `src/core/SeededRandom.ts` (إضافة مولد IDs مستقرة بدون `Date.now()`).
- **المهام (تسلسل وتوازي):**
  - `[تسلسل 1]` تعريف أنواع `src/types/world.ts` (`WorldProject`, `IslandDefinition`, `WorldLayer`, `Command`, `TerrainDocument`...) مع الحفاظ التام على `IslandRoad` و`IslandBarrier` و`AssetPreset` من `src/types/lab.ts`.
  - `[توازي 2A]` بناء `WorldProjectStorage.ts` باستخدام `IndexedDB` (تخزين المشروع + `Autosave` مؤجل غير متكرر مع نسخة استرداد لا تكتب فوق آخر نسخة سليمة عند الفشل).
  - `[توازي 2B]` بناء `CommandHistory.ts` (إطار `execute / undo / redo` عام) و`WorldLayers.ts` (الـ 13 طبقة القياسية: Show/Hide/Lock/Export).
  - `[توازي 2C]` بناء `migrateV7ToV8.ts` لتحويل أي `IslandLayoutData` (`v7`) إلى `WorldProject` (`v8`) مع الحفاظ على `seed` و`roads` و`barriers` و`placements` و`season` وإظهار تحذيرات لأي حقل غير مدعوم دون حذف ملف V7 الأصلي.
  - `[تسلسل 3]` ربط الكل داخل `WorldStore.ts`.
- **اختبارات القبول:**
  1. إنشاء مشروع `WorldProject` فارغ، حفظه في `IndexedDB`، إعادة تحميل الصفحة، وفتحه بنفس البيانات والـ IDs.
  2. استيراد عينة `v7` من Phase 0 والتحقق من بقاء كل `placements`, `roads`, `barriers`, و`seed` دون نقصان أو تغيير في خصائص الطريق والحاجز.
  3. محاكاة فشل حفظ أثناء `Autosave` والتأكد من عدم تلف آخر نسخة سليمة.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* استنزاف الحصة التخزينية لو بقيت بيانات التضاريس في `localStorage`. *الحل:* استخدام `IndexedDB` حصرياً من اليوم الأول في `WorldProjectStorage.ts`.

---

### Phase 2 — New World Wizard & Quick Start Bridge
- **الهدف:** واجهة إنشاء عالم جديد يحدد فيها المستخدم الأبعاد (`200×200`, `1000×200`, `1000×1000`, `2000×1000`...) ودقة التضاريس والـ Seed وقالب البداية، مع تقدير استهلاك الذاكرة قبل الإنشاء، والإبقاء على مسار **V7 Quick Start**.
- **الاعتماديات:** Phase 1.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/components/world/NewWorldWizard.tsx`, `src/world/WorldPresets.ts` (قوالب `Empty`, `Single`, `Twin`, `Archipelago`, `Circular`, `Long`, `V7 Preset`).
  - تعديل: `src/App.tsx` و`src/components/Sidebar.tsx` (نقطة دخول `New World` بجانب أوضاع الاستوديو الحالية).
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` كتابة حساب تقدير الذاكرة والـ Chunks (`estimateTerrainMemory(width, length, resolution, chunkSize)`) مع تحذيرات واضحة إذا تجاوزت الحدود الآمنة لجهاز المستخدم (PC vs Android).
  - `[توازي 1B]` بناء قوالب البداية في `WorldPresets.ts` كـ `IslandDefinition[]` قابلة للتعديل (غير مدمرة).
  - `[تسلسل 2]` بناء `NewWorldWizard.tsx` (متجاوب للشاشات الصغيرة والكبيرة) وربطه بـ `WorldStore`.
- **اختبارات القبول:**
  1. إنشاء عالم غير مربع (`1000 × 200`) وحفظ أبعاده (`width`, `length`, `seaLevel`, `terrainResolution`, `chunkSize`, `seed`) وإعادة فتحه.
  2. فصل `World Dimensions` عن `Terrain Resolution`: تغيير الدقة يحافظ على الأبعاد ويعرض تحذير الذاكرة الدقيق.
  3. خيار `V7 Preset Island` ما زال يفتح ويبني جزيرة V7 بنفس المظهر والسلوك القديم.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* إنشاء شبكة تضاريس `2000×1000` بدقة عالية على هاتف Android يؤدي لانهيار المتصفح. *الحل:* فصل الدقة (`Draft/Balanced/High/Custom`) وحساب استهلاك الـ `Float32Array` والـ Chunks قبل الإنشاء مع فرض حد تحذيري/أقصى مدروس.

---

### Phase 3 — Island Shape Editor (2D Top-Down) & Multi-Island Entities
- **الهدف:** خريطة علوية 2D تفاعلية لرسم وتعديل حدود جزيرة واحدة أو عدة جزر منفصلة (`Circle`, `Ellipse`, `Polygon`, `Freehand`, `Random Shape`) مع معاينة الساحل، وتوليد قناع الأرض (`IslandMask`).
- **الاعتماديات:** Phase 2.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/components/world/IslandShapeEditor2D.tsx`, `src/world/IslandBoundaryValidator.ts`, `src/terrain/IslandMaskBuilder.ts`.
  - تعديل: `src/world/CommandHistory.ts` (أوامر `Add/Move/Rotate/Scale/Delete/EditBoundary Island`).
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `IslandBoundaryValidator.ts`: كشف التقاطع الذاتي للـ Polygon، التحقق من وقوع الحدود داخل أبعاد العالم، الحد الأدنى للمساحة، وتبسيط مسار Freehand (خوارزمية Ramer-Douglas-Peucker).
  - `[توازي 1B]` `IslandMaskBuilder.ts`: تحويل مجموعة `IslandDefinition[]` إلى دالة/قناع مسافة موقعة (`Signed Distance / Smooth Mask`) تدعم القنوات المائية بين الجزر وخيارات الساحل (`shoreWidth`, `beachWidth`, `coastSlope`, `coastStyle`).
  - `[تسلسل 2]` `IslandShapeEditor2D.tsx`: Canvas 2D تفاعلي مع Pan/Zoom ومسطرة إحداثيات، مقابض لمس مريحة لـ Android، ومعاينة فورية (`Preview -> Apply`) لتوليد `Random Shape` غير المدمر.
- **اختبارات القبول:**
  1. رسم جزيرتين منفصلتين (واحدة دائرية والأخرى Polygon/Freehand)، تحريك وتدوير وتغيير حجم كل جزيرة مستقلة، وحفظهما وإعادة فتحهما.
  2. رفض أو تصحيح Polygon متقاطع ذاتياً أو خارج حدود العالم مع رسالة واضحة.
  3. توليد `Random Shape` بـ Seed مع معاينة قبل الاعتماد (`Apply/Cancel`) دون التأثير على الجزر المقفلة.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* تجمد واجهة 2D أثناء سحب النقاط إذا أعيد بناء الـ 3D Mesh في كل `pointermove`. *الحل:* تحديث معاينة 2D فوري على الـ Canvas، وبناء قناع/تضاريس 3D عند `Commit` أو الانتقال لمشهد 3D فقط.

---

### Phase 4 — World Terrain Engine, HeightField & Chunks
- **الهدف:** فصل بيانات التضاريس عن Three.js Mesh عبر `HeightField` و`TerrainChunkManager`، وتحديث الأجزاء (Chunks) المتأثرة فقط، مع دعم القنوات المائية والـ Terrain LOD والحفاظ على التوافق مع V7.
- **الاعتماديات:** Phase 3.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/terrain/HeightField.ts`, `src/terrain/TerrainSampler.ts`, `src/terrain/TerrainChunkManager.ts`.
  - تعديل: `src/engine/IslandEnvironment.ts` (يفوّض وضع V8 إلى `TerrainChunkManager` ويوفر `TerrainSampler` موحداً لباقي المحرك)، `src/engine/LabViewportController.ts` (دعم مديات الكاميرا والظلال والضباب حسب حجم العالم الكبير أو الصغير).
- **المهام (تسلسل وتوازي):**
  - `[تسلسل 1]` `HeightField.ts` + `TerrainSampler.ts`: تخزين ارتفاعات العالم بالـ `Float32Array` لكل Chunk مع فهرسة إحداثيات مترابطة وواجهة `getHeightAt / getSlopeAt / getLandMaskAt`.
  - `[تسلسل 2]` `TerrainChunkManager.ts`: توليد هندسة كل Chunk فقط من بيانات `HeightField` + `IslandMask`، مطابقة الـ Normals على الحدود المشتركة بين الـ Chunks لمنع أي فواصل (Seams)، دمج تدرج الشواطئ وألوان القمة/السفح مع `GroundTextures.ts`، وإضافة `Terrain LOD` مبدئي وFrustum/Distance Culling.
  - `[تسلسل 3]` ربط `IslandEnvironment.ts` و`LabViewportController.ts` مع قياس زمن بناء Chunk وإعادة بناء Chunk واحد على PC وAndroid لتثبيت `chunkSize` المثالي بناءً على القياس الفعلي.
- **اختبارات القبول:**
  1. التحقق من مطابقة حواف الـ Chunks المجاورة (0 فواصل مرئية وNormals متصلة).
  2. تعديل قيمة في Chunk واحد يعيد بناء ذلك الـ Chunk (+ الجار الملامس على الحافة المشتركة فقط) خلال زمن مستهدف سريع دون إعادة بناء العالم كله.
  3. دعم عوالم غير مربعة (`1000 × 200`) وظهور الساحل وقاع البحر وفق الـ `IslandMask`.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* ظهور شقوق (T-junction cracks) بين Chunk بدقة عالية وجار بدقة LOD منخفضة. *الحل:* إضافة حواف/حواجز سفلية (`Skirt`) خفيفة على حدود الـ Chunk أو توحيد عينات الحافة (Edge Stitching).

---

### Phase 5 — Terrain Sculpt Tools, Non-Destructive Layers & Responsive 3D Editing
- **الهدف:** تنفيذ أدوات نحت التضاريس بفرشاة ثلاثية الأبعاد (`Raise`, `Lower`, `Smooth`, `Flatten`, `Level`, `Set Height`, `Noise`, `Terrace`, `Cliff`, `Plateau`, `Ridge`, `Crater`, `Mountain Stamp`) مع نظام **Delta Undo/Redo** وحماية حدود الجزر والطرق والأنهار، وواجهة تحرير متجاوبة لـ PC وAndroid.
- **الاعتماديات:** Phase 4.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/terrain/SculptEngine.ts`, `src/terrain/NonDestructiveLayer.ts`, `src/components/world/WorldToolbar.tsx`, `src/components/world/WorldInspector.tsx`.
  - تعديل: `src/engine/LabViewportController.ts` (تمرير ضربات الفرشاة المستمرة على الـ Chunks + وضع الكاميرا vs وضع الرسم باللمس لـ Android + أوضاع العرض `Top 2D`, `3D Perspective`, `3D Top`, `Game Camera`).
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `SculptEngine.ts`: تنفيذ كل خوارزميات الفرشاة (`Falloff`, `Hardness`, `Target Height`, `Symmetry`) وإخراج `DirtyChunkRect` + تسجيل **Delta Patch** مضغوط في `CommandHistory` بدل نسخ الـ Heightmap كاملة.
  - `[توازي 1B]` `NonDestructiveLayer.ts`: تطبيق قفل الجزيرة، قناع حماية الماء (`Edit Sea Floor` اختياري)، وقفل المناطق المعدلة يدوياً، بالإضافة إلى وضع `Preview / Apply / Cancel` للعمليات الثقيلة مثل `Mountain Stamp`.
  - `[توازي 1C]` `WorldToolbar.tsx` و`WorldInspector.tsx`: تصميم متجاوب بـ Collapsible Drawers لشاشات Android + تبديل صريح بين `Camera Navigation` و`Sculpt Brush`.
  - `[تسلسل 2]` ربط `LabViewportController.ts`: تحديث حلقات الـ Brush Preview، حصر إعادة البناء في الـ Chunks المتأثرة فقط أثناء السحب، وتحديث ارتفاعات العناصر/الطرق الواقعة ضمن المساحة المنحوتة.
- **اختبارات القبول:**
  1. استخدام `Raise Mountain` و`Lower` و`Smooth` و`Flatten` مع معاينة فرشاة ناعمة، وتعديل الـ Chunks المتأثرة فقط.
  2. `Undo/Redo` لـ 20 ضربة فرشاة متتالية يعيد القيم الدقيقة دون استهلاك مفرط للذاكرة.
  3. تفعيل حماية الحدود يمنع رفع قاع البحر ما لم يُفعّل `Edit Sea Floor`، وتحذير/حماية عند وجود طرق أو أصول أسفل الفرشاة.
  4. تجربة لمس صالحة على عرض هاتف (~390px) بدون تداخل اللوحات مع منطقة الرسم.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* انزلاق الكاميرا بالخطأ عند النحت على شاشة اللمس في Android. *الحل:* تعليق `OrbitControls` للمسة الواحدة أثناء تفعيل أداة التحرير والاعتماد على زر `Orbit/Pan` أو إيماءة الأصبعين عند التوجيه.

---

### Phase 6 — Water Editor (Rivers, Lakes & Coasts)
- **الهدف:** رسم الأنهار بالمسار (`CatmullRomCurve3`) وحفر مجراها تلقائياً في التضاريس بوعي دقة الشبكة (`cellSize`)، ورسم البحيرات (جبلية وساحلية)، وتعديل الشواطئ، مع توليد قناع استبعاد المياه.
- **الاعتماديات:** Phase 5.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/water/RiverCarver.ts`, `src/water/RiverMeshBuilder.ts`, `src/water/LakeBuilder.ts`.
  - تعديل: `src/core/GroundTextures.ts` (خامة/ألوان الطين وضفاف الأنهار)، `src/terrain/TerrainChunkManager.ts` (تطبيق تعديل الأنهار والبحيرات كطبقة غير مدمرة فوق `HeightField` + توليد `WaterMask`), `src/components/world/WorldInspector.tsx`.
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `RiverCarver.ts`: أخذ مسار النهر، حساب `effectiveWidth = Math.max(river.width, cellSize * 2.2)`، حفر قاع المجرى (`Carve Terrain`) مقابل وضع `Water Surface Only`، وتنعيم الضفتين مع مزج خامة ضفاف مبللة/طينية/حصوية.
  - `[توازي 1B]` `RiverMeshBuilder.ts` + `LakeBuilder.ts`: توليد شبكة سطح الماء المتصلة بالانحدار (للمصب البحري أو البحيرات) مع تأثير حركة الماء وتوافق مستوى `seaLevel`.
  - `[تسلسل 2]` ربط التحديث الجزئي: عند تعديل مسار النهر أو البحيرة أو نحت التضاريس قربه، يُعاد حساب الـ Chunks المتقاطعة فقط، ويُحدَّث `WaterMask` لاستبعاد النباتات والمباني تلقائياً.
- **اختبارات القبول:**
  1. رسم نهر من مرتفع جبلي إلى البحر، التحقق من حفر مجرى واضح وتدرج الضفتين وخلو السطح من تكسر الشبكة على دقة `Draft` و`Balanced`.
  2. رسم بحيرة جبلية (مستوى أعلى من سطح البحر) وبحيرة ساحلية، وحفظهما وإعادة فتحهما.
  3. تعديل نقطة في مسار النهر يحدّث الضفة وسطح الماء في الـ Chunks المتأثرة فقط دون تلف التضاريس المجاورة.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* ظهور الماء مخترقاً للضفة أو طافياً في الهواء على المنحدرات. *الحل:* تغطيس حواف سطح ماء النهر قليلاً تحت حافة الضفة المحفورة وأخذ حد أدنى للارتفاع من الـ `HeightField` على جانبي الشريط.

---

### Phase 7 — Roads & Barriers Integration (الحفاظ على نظام V7 100%)
- **الهدف:** ربط محرك `IslandInfrastructure.ts` الحالي بالكامل مع تضاريس العالم الكبيرة والـ Chunks، دون تغيير معرفات أو جودة الأنماط القديمة، وإضافة قناع الاستبعاد (`ExclusionMask`) لمنع نمو الأشجار أو الصخور فوق الطرق والحواجز.
- **الاعتماديات:** Phase 4 وPhase 6 (لتقاطع الطرق مع الأنهار والماء).
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/world/ExclusionMask.ts`, `src/engine/RoadBarrierAdapter.ts`.
  - تعديل: `src/engine/IslandInfrastructure.ts` (استخدام واجهة `TerrainSampler` وقبول قائمة `dirtyBounds` لتحديث الطرق/الحواجز المتأثرة بتعديلات التضاريس فقط — مع الحفاظ على سلوكه 100%).
  - تعديل: `src/engine/LabViewportController.ts`, `src/components/world/WorldInspector.tsx`.
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `ExclusionMask.ts`: حساب المسافة إلى أقرب قطعة طريق (مع `road.width + exclusionMargin`) أو حاجز (أو منطقة داخل حاجز مغلق `barrier.closed`) بالإضافة إلى مسطحات الماء.
  - `[توازي 1B]` `RoadBarrierAdapter.ts`: تغليف `IslandInfrastructure.ts` ليقرأ ارتفاعات `TerrainSampler`، يكتشف عبر أي طريق يمر فوق نهر/انحدار حاد لعرض تحذير غير مانع، ويسمح بخيار تسوية خفيفة تحت الطريق عند الطلب.
  - `[تسلسل 2]` تنفيذ اختبارات Regression كاملة مقارنة بـ Phase 0 للـ 5 أنماط طرق و6 أنماط حواجز، وربط التحديث الانتقائي عند النحت (`dirtyBounds`).
- **اختبارات القبول:**
  1. اجتياز 100% من اختبارات Regression لـ `IslandInfrastructure`: نفس الـ Mesh والخصائص (`dirt`, `cobble`, `stone`, `gravel`, `boardwalk` و`wood_fence`, `stone_wall`, `palisade`, `rope_post`, `hedge`, `iron_rail`) وحفظها واستيرادها من V7.
  2. تعديل ارتفاع التضاريس تحت طريق يحدث ذلك الطريق فقط دون إعادة بناء الطرق البعيدة.
  3. تحقُّق `ExclusionMask.isBlocked(x, z)` بدقة على جسم الطريق وعرض الحاجز.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* تغيّر إحداثيات أو شكل الطرق عن V7 إذا تم تغيير معادلة `CatmullRomCurve3` أو الـ Cross-section. *الحل:* منع لمس دوال `buildRoadGroup` و`buildBarrierGroup` إلا عبر تمرير `TerrainSampler` بدل `heightFn`.

---

### Phase 8 — Biome Editor & Multi-Surface Blending
- **الهدف:** تمكين المستخدم من تحديد مناطق بيئية متعددة (`Forest`, `Plains`, `Volcanic`, `Farm`, `Beach`, `Custom`) على جزيرة واحدة عبر Polygon أو فرشاة، مع انتقال ناعم (`Blend Width` + `Transition Noise`) في خامات الأرض وقواعد التوزيع.
- **الاعتماديات:** Phase 4 وPhase 6.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/biomes/BiomeEngine.ts`, `src/biomes/BiomePresets.ts`.
  - تعديل: `src/core/GroundTextures.ts` و`src/terrain/TerrainChunkManager.ts` (دعم أوزان مزج الخامات/الألوان عبر قناع الـ Biome مع ضجيج الانتقال)، `src/components/world/WorldInspector.tsx`.
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `BiomePresets.ts`: قوالب قواعد السطح والتوزيع (`surfaceRules`, `vegetationRules`, `rockRules`, `height/slope/waterDistance`).
  - `[توازي 1B]` `BiomeEngine.ts`: تمثيل الحدود والفرشاة، عمليات الدمج/التقسيم/النسخ/القفل، وحساب وزن كل Biome عند أي `(x, z)` باستخدام `blendWidth` و`Transition Noise` حتمي.
  - `[تسلسل 2]` ربط `TerrainChunkManager.ts` لتحديث الـ Chunks المتأثرة برسم الـ Biomes فوراً دون إعادة بناء العالم.
- **اختبارات القبول:**
  1. رسم منطقتين مختلفتين (مثلاً `Forest` و`Volcanic`) على نفس الجزيرة، والتحقق من مزج ناعم في خامة الأرض عند الحدود دون خط فاصل حاد.
  2. إمكانية قفل أو إخفاء منطقة أو نسخ إعدادات Biome إلى منطقة أخرى.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* تجاوز عدد Texture Samplers المسموح به على أجهزة Android (WebGL limit غالباً 16) عند مزج 8 خامات معاً. *الحل:* استخدام `Texture2DArray` / Texture Atlas في WebGL2 أو مزج ذكي عبر Vertex Weights + Atlas ذي 4 قنوات للـ Chunk الواحد.

---

### Phase 9 — Nature Painter, Chunk Instancing & Buildings/World Objects
- **الهدف:** بناء أداة `Nature Painter` (فرشاة رسم وتشتيت وتبديل ومسح الأشجار والشجيرات والأعشاب والزهور والصخور و`Vegetation Clusters`) متصلة بالـ Biomes وقناع الاستبعاد، مع تفعيل **World/Chunk-level Instancing** القابل للتحرير، وإضافة نظام **Buildings & World Objects** (وضع، تحريك، تدوير، تكبير، محاذاة للأرض، Snap، تجميع، قفل، وإضافة Footprint استبعاد).
- **الاعتماديات:** Phase 7 وPhase 8.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/engine/ChunkInstancer.ts`, `src/nature/NaturePainter.ts`, `src/nature/VegetationCluster.ts`, `src/scene/ObjectTransformController.ts`.
  - تعديل: `src/engine/IslandBuilder.ts`, `src/engine/IslandScatter.ts`, `src/engine/LabViewportController.ts`, `src/components/world/WorldInspector.tsx`.
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `ChunkInstancer.ts` + ترقية `IslandBuilder.ts`: تجميع المثيلات المتشابهة في `InstancedMesh` لكل Chunk، مع الحفاظ على `Map<placementId, { chunkKey, groupKey, instanceIndex }>` وآلية **Detach-on-Edit** (عند تحديد عنصر يختفي مثيله من الـ InstancedMesh بوضع مقياس `0` ويظهر كـ Editable Node فوري للمعالجة أو الحذف أو التحريك ثم يعود للـ Batch عند إنهاء التحديد).
  - `[توازي 1B]` `NaturePainter.ts` + `VegetationCluster.ts`: رسم وتوزيع غير مدمر (تعديل منطقة بفرشاة `Paint / Erase / Replace / Scatter in Area` مع حفظ `Seed` وقواعد `ExclusionMask` للطرق والحواجز والمياه والمباني).
  - `[توازي 1C]` `ObjectTransformController.ts`: تحكم كامل بالمباني والأصول المخصصة (`GLB` وغيرها) مع `Align to Ground`, `Snap to Surface`, `Multi-select`, `Group`, و`Footprint` يمنع تشتيت النباتات داخل المبنى.
  - `[تسلسل 2]` ربط الكل في `LabViewportController.ts` والتحقق من عدم استخدام `Date.now()` أو `Math.random()`.
- **اختبارات القبول:**
  1. رسم 1,000+ عنصر عشب وصخور وأشجار، والتحقق من انخفاض الـ `Draw Calls` بفضل `ChunkInstancer`.
  2. النقر على شجرة داخل مجموعة `InstancedMesh`، تحريكها أو تدويرها أو حذفها (`Undo/Redo` يعمل)، دون تغيّر بقية العناصر.
  3. توليد `Scatter` أو الرسم بـ `Nature Painter` لا يضع أي شجرة أو صخرة فوق الطرق أو الحواجز أو داخل الأنهار أو المباني عند تفعيل قواعد الاستبعاد.
  4. إضافة مبنى GLB بمحاذاة الأرض وحفظ الـ `Footprint` والبيانات في المشروع.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* كسر رسوميات GLB المتحركة (`AnimationMixer`) أو الأصول ذات الخامات المتعددة عند إجبارها على `InstancedMesh`. *الحل:* حصر `ChunkInstancer` على الأصول الثابتة/الإجرائية القابلة للتكرار، وإبقاء المباني والـ GLB المتحركة كعقد `IslandBuilder` مع LOD/Culling.

---

### Phase 10 — Dual Export System & Shattered World Integration Test
- **الهدف:** فصل مسار التصدير إلى (1) **Native Project Export** لحفظ كامل بيانات التحرير بصيغة قابلة لإعادة الفتح، و(2) **Shattered World Runtime Package** (`manifest.json` + `terrain/chunks/*.bin` + `world/*.json` + `assets/`)، وتنفيذ Importer واختبار فعلي داخل Shattered World.
- **الاعتماديات:** Phase 9.
- **الملفات المتأثرة / المضافة:**
  - جديد: `src/exporters/NativeProjectExporter.ts`, `src/exporters/RuntimePackageExporter.ts`, `src/exporters/RuntimeManifestBuilder.ts`, `src/components/world/WorldExportDialog.tsx`.
  - تعديل: `src/exporters/exportPipeline.ts` (يبقى لـ GLB Preview المحدود أو تصدير الأصول الفردية)، `src/engine/VerificationSuite.ts` (اختبارات سلامة حزمة Runtime).
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` `NativeProjectExporter.ts`: تجميع المشروع الكامل وإعادة فتحه بملف واحد دون فقدان أي Seed أو قناع أو تاريخ نحت أساسي.
  - `[توازي 1B]` `RuntimePackageExporter.ts`: تصدير `manifest.json` (تحديد `coordinateSystem`, `unitScale`, `dimensions`, `seaLevel`, `chunkLayout`, `assetReferences`)، ملفات `chunk_x_z.bin`، وملفات JSON النظيفة للعالم، دون أي اعتماد على React أو واجهة المحرر.
  - `[توازي 1C]` `WorldExportDialog.tsx`: واجهة واضحة تختار بين التصدير التحريري، حزمة Shattered World، أو GLB Preview اختياري.
  - `[تسلسل 2]` **بوابة التحقق داخل Shattered World:** بناء/تشغيل Importer فعلي داخل Shattered World على مشروع يضم جزيرتين، أبعاداً غير مربعة، نهراً، بحيرة، طريقاً، حاجزاً، Biomes، ومباني، والتحقق البصري والمنطقي.
- **اختبارات القبول:**
  1. فتح Native Project المُصدّر يعيد العالم نفسه بنسبة 100%.
  2. فحص حزمة Runtime للتأكد من وجود `manifest.json` وكل `chunk_*.bin` وصحة تطابق `assetId`.
  3. استيراد الجزيرة داخل **Shattered World** وظهور التضاريس والماء والطرق والحواجز والأصول والمباني في إحداثياتها وارتفاعاتها الصحيحة دون أخطاء.
- **المخاطر وكيفية تجنبها:**
  - *الخطر:* اختلاف نظام الإحداثيات أو مقياس الوحدات أو ترتيب المحاور بين المحرر وShattered World. *الحل:* توثيق عقد `Coordinate System` و`Unit Scale` في `manifest.json` واختبار جزيرة حقيقية داخل اللعبة قبل اعتماد المرحلة.

---

### Phase 11 — Profiling, Memory Lifecycle & PC / Android Release Polish
- **الهدف:** قياس الأداء الفعلي على PC وAndroid، ضبط `chunkSize` ومسافات LOD/Culling، القضاء على أي تسريب ذاكرة GPU بعد دورات الإنشاء والحذف، وصقل تجربة الاستخدام على الهاتف والحاسوب.
- **الاعتماديات:** Phase 10.
- **الملفات المتأثرة / المضافة:**
  - تعديل: `src/terrain/TerrainChunkManager.ts`, `src/engine/ChunkInstancer.ts`, `src/engine/LabViewportController.ts`, `src/core/ResourceManager.ts`, `src/components/world/*`, `src/engine/VerificationSuite.ts`.
- **المهام (تسلسل وتوازي):**
  - `[توازي 1A]` فحوصات إجهاد الذاكرة (`VerificationSuite`: 20 دورة فتح/إغلاق عالم + نحت + إضافة/حذف أصول ← التحقق أن `Δgeometries === 0` و`Δtextures === 0`).
  - `[توازي 1B]` قياس ميداني على PC وجهاز Android فعلي لعوالم `200×200` و`1000×1000` لضبط `chunkSize`، دقة الشبكة الافتراضية، وميزانية الـ `Draw Calls` والـ `Triangles`، وإضافة إلغاء العمليات الطويلة (`AbortSignal`).
  - `[تسلسل 2]` صقل الواجهة اللمسية لـ Android (إيماءات، Collapsible Drawers، شريط الحالة السفلي للإحداثيات والارتفاع) وتوثيق أرقام الأداء الفعلية في `conversation.md`.
- **اختبارات القبول:**
  1. صفر تسريب GPU (`Δgeos === 0, Δtextures === 0`) في دورات الإنشاء والتدمير المتكررة.
  2. تحقيق أهداف أداء مقاسة وموثقة على PC وAndroid بدون تجميد أثناء النحت أو التبديل بين الجزر.
  3. اجتياز كامل قائمة **Definition of Done** في القسم 22 من وثيقة المعمارية.

---

## 6. خريطة الاعتماديات والتنفيذ المتوازي

```text
Phase 0 (Baseline & Regression)
   │
   ▼
Phase 1 (WorldProject + IndexedDB + Undo/Redo + V7 Migration)
   │
   ▼
Phase 2 (New World Wizard)
   │
   ▼
Phase 3 (2D Island Shape Editor + IslandMask)
   │
   ▼
Phase 4 (HeightField + TerrainChunkManager + TerrainSampler)
   │
   ├─────────────────────────────────────────┐
   ▼                                         ▼
Phase 5 (Sculpt Tools + Non-Destructive)   [بداية التخطيط البصري لـ GroundTextures]
   │
   ▼
Phase 6 (Water Editor: Rivers + Lakes + Coasts)
   │
   ├──────────────────────────┐
   ▼                          ▼
Phase 7 (Roads & Barriers   Phase 8 (Biome Editor
  + ExclusionMask)            + Surface Blending)
   └───────────┬──────────────┘
               ▼
Phase 9 (Nature Painter + ChunkInstancer + Buildings/Objects)
               │
               ▼
Phase 10 (Dual Export + Shattered World Importer Test)
               │
               ▼
Phase 11 (Profiling + Memory Lifecycle + PC/Android Release)
```

> **ملاحظة التوازي بين المراحل:** بعد إنهاء `Phase 4`، يمكن العمل على **`Phase 7` (دمج الطرق والحواجز)** جزئياً بالتوازي مع **`Phase 6`/`Phase 8`** طالما اكتملت واجهة `TerrainSampler` و`WaterMask`، لكن لا يُدمجان في كود واحد ضخم — يُرفع كل Phase كوحدة مستقلة بمراجعته واختباراته.

---

## 7. المخاطر الحرجة على مستوى المشروع وخطة احتوائها

| الخطر | التأثير | خطة الوقاية الصارمة |
|---|---|---|
| **تجاوز سعة الذاكرة على Android عند عالم `1000×1000` أو `2000×1000`** | انهيار المتصفح (WebGL Context Lost). | فصل أبعاد العالم عن `TerrainResolution`، استخدام `Float32Array` مدمج للـ Chunks النشطة فقط، تحميل/بناء Chunks عند اللزوم، وإظهار تحذير استباقي في `NewWorldWizard`. |
| **كسر مشاريع أو أدوات V7 أثناء بناء V8** | تراجع في `TreeStudio` أو `IslandInfrastructure` أو صيغة `v7`. | بقاء `IslandStorage.ts` و`IslandInfrastructure.ts` و`src/studios/*` دون تغييرات كاسرة، وتمرير بوابة اختبارات Phase 0 Regression بعد كل Phase. |
| **فقدان قابلية التعديل بعد تفعيل `Instancing`** | عجز المستخدم عن تحديد أو مسح شجرة فردية. | بناء `ChunkInstancer` منذ البداية على مبدأ `placementId` mapping + `Detach-on-Edit` مع عدم تحويل المباني أو GLB المتحركة إلى Instanced batches. |
| **تراجع جودة الطرق أو الحواجز عند النحت أو الرسم** | طفو الطريق أو غرقه أو تداخل الأشجار معه. | ربط `IslandInfrastructure` عبر `TerrainSampler` وتحديث الطرق المتقاطعة مع `DirtyChunkRect` تلقائياً، وتفعيل `ExclusionMask` قبل `NaturePainter` و`IslandScatter`. |
| **تصادم التصدير مع محرك Shattered World** | اختلاف مقياس أو اتجاه أو فشل ربط الأصول. | فصل `RuntimePackageExporter` عن GLB Preview، كتابة عقد `manifest.json` صريح، واشتراط اختبار استيراد فعلي داخل Shattered World لإغلاق `Phase 10`. |

---

## 8. الخطوة التالية المطلوبة (بانتظار مراجعتك)

هذه الخطة جاهزة للمراجعة والاعتماد. **لم يبدأ أي تعديل برمجي بعد على ملفات التطبيق.**  
بعد موافقتك على هذه الخارطة، ستكون أول خطوة تنفيذية معزولة هي:
**`Phase 0 — V7 Baseline, Governance & Safety Net`** (إنشاء `AGENTS.md` و`conversation.md`، تثبيت عينات V7، وتشغيل `lint`/`build`/بصمة الأداء المرجعية).
