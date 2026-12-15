# V9-UI-AUDIT.md — Phase UI-0 Audit & Baseline

> **نوع الوثيقة:** مُخرَج تنفيذي لمرحلة `Phase UI-0` من `V9-EDITOR-UI-REDESIGN.md`.
> **ليست** ملف ذاكرة هندسية — الذاكرة الوحيدة تبقى `conversation.md` (قاعدة `AGENTS.md` §12).
> **تاريخ التنفيذ:** `2026-12-14` · **الفرع:** `main` · **آخر commit قبل المرحلة:** `eb577d3`.
> **نطاق المرحلة:** فحص وجرد فقط. **لم يُعدَّل أي محرك أو بيانات أو مكوّن واجهة.**

---

## 1. المنهجية

| المصدر | الاستخدام |
|---|---|
| قراءة `AGENTS.md` و`conversation.md` و`PROJECT-OVERVIEW.md` | قواعد الحماية وحالة المشاريع |
| فحص كود `src/` عبر `grep`/`wc` | جرد المكونات، نقاط الربط، الاختصارات، التخزين |
| تشغيل التطبيق فعلياً على `http://localhost:3000` | جرد DOM حقيقي لكل تبويب ولوحة عبر شجرة إمكانية الوصول |
| تشغيل البوابات | `tsc --noEmit`، `vite build`، واختبارات المراحل |

---

## 2. الواقع الحالي (Baseline مقاس)

### 2.1 أحجام الملفات المسؤولة عن الواجهة

| الملف | الأسطر | الدور |
|---|---:|---|
| `src/App.tsx` | `4,526` | كل حالة الواجهة والمنطق والاختصارات والربط |
| `src/engine/LabViewportController.ts` | `2,752` | المشهد، Renderer، التفاعل، كل مديري V8 |
| `src/components/world/WorldInspector.tsx` | `2,660` | 10 تبويبات خصائص/أدوات للعالم |
| `src/components/Sidebar.tsx` | `1,413` | 7 تبويبات علوية لكل الاستوديوهات |
| `src/components/world/IslandShapeEditor2D.tsx` | `963` | محرر الجزر ثنائي الأبعاد |
| `src/components/world/NewWorldWizard.tsx` | `567` | معالج إنشاء العالم |
| `src/components/world/WorldExportDialog.tsx` | `455` | تصدير/استيراد + فحص التصدير + فحص الذاكرة |
| `src/components/world/WorldToolbar.tsx` | `220` | أدوات العرض والكاميرا |

### 2.2 نقاط معمارية مؤكدة

- **Renderer واحد فقط:** `new THREE.WebGLRenderer(...)` في `src/engine/LabViewportController.ts:240`. لا يوجد Canvas/Renderer ثانٍ في المشروع.
- **محرك الطرق/الحواجز محمي:** `src/engine/IslandInfrastructure.ts` — SHA-256 `2051ccc5cdaa67ae8b03804f6ac8ef59e4a276e2c3a555526a1ab6b737bb6735` (مطابق للمراحل 0/9/10/11).
- **التخزين:** `localStorage` × `3` مفاتيح (`env-asset-lab-v7-presets`, `env-asset-lab-v7-islands-workspace-v1`, `env-asset-lab-v7-island-v1` القديم) + `IndexedDB` باسم `island-world-studio-v8-db`.
- **لا يوجد Router ولا نظام لوجات مركزي ولا مكتبة Docking** في التبعيات الحالية.
- **القياسات:** `ControllerCallbacks.onMetrics` → `App` (FPS، أعداد، أوضاع). خط الأساس المقاس في المرحلة 11: `59.3` FPS، p95 إطار `16.8 ms`.

---

## 3. جرد الوظائف الحقيقية (من DOM الحيّ + الكود)

### 3.1 التبويبات العلوية (`SidebarTabId`) — `7`

| التبويب | المحتوى الرئيسي (أزرار مقاسة) | Workspace المقترح |
|---|---|---|
| `studio` | Asset type (`6`)، Shape controls، Appearance، Generate asset/variants، LOD preview، Forest test، Wind، Export GLB/LOD ZIP، Save to Library | **Asset Work** |
| `oak` | `8` أقسام Oak Studio مع Lock/Randomize/Reset لكل قسم، Compare A/B، Pin Baseline، Export GLB/LOD ZIP | **Asset Work** |
| `variants` | أعداد `5/10/20/50`، `3` أنماط، Generate Variants | **Asset Work** |
| `glb` | Choose .GLB، `4` مقاسات، Wireframe/Bounds/Spin، Frame، Save & Place، Save to Library | **Asset Work** |
| `foundation` (`Lib`) | Save/Import/Place/Load/Del للمكتبة، Run Foundation Checks | **Asset Work** |
| `island` | My Islands (`Clone`/`Del`/`+ New`)، Library Components، `7` أدوات (`Place/Brush/Move/Select/Erase/Road/Barrier`)، Scatter، `5` أشكال جزر، `8` أرضيات، `4` LOD profiles، Export GLB/Layout، Import JSON | **World** (جزئياً) |
| `world` | `New/Open`، `Save World`، `2D Islands`، `Export/Import`، Undo/Redo، `10` تبويبات Inspector | **World** |

### 3.2 تبويبات Inspector للعالم — `10`

| التبويب | المحتوى | الحالة |
|---|---|---|
| `sculpt` | `13` فرشاة (Raise…Mountain)، `3` منحنيات سقوط، نصف قطر/قوة/ارتفاع، `4` أوضاع كاميرا | مكتمل |
| `water` | Draw River Path، Draw Lake Polygon، `3` قوالب، `4` أنماط ساحلية | مكتمل |
| `roads` | Draw Road Path، Draw Fence/Wall، `2` قوالب، `5` أنماط طريق، `6` أنماط حاجز | مكتمل |
| `biomes` | `6` قوالب، Draw Polygon، Paint Brush، إضافة عيّنات | مكتمل |
| `nature` | `14` أصل، `4` قواعد استثناء، `3` كثافات، Paint/Erase/Replace/Scatter/Clear | مكتمل (Phase 9) |
| `objects` | `6` قوالب مبنية + GLB، `3` ملفات جودة، Select/Place/Move | مكتمل (Phase 9) |
| `guards` | إعدادات حماية النحت | مكتمل |
| `dims` | `4` دقات تضاريس، أبعاد الشبكة | مكتمل |
| `layers` | `13` طبقة مع Shown/Lock | مكتمل |
| `v7` | Migrate Active V7 Island to World | مكتمل |

### 3.3 الحوارات — `3`

| الحوار | المحتوى |
|---|---|
| `NewWorldWizard` | `6` قوالب عالم، `4` أبعاد جاهزة، `4` دقات، حقول (اسم/عرض/طول/بحر/بذرة)، `3` أحجام chunk، `5` فصول |
| `IslandShapeEditor2D` | Pan/Move/Vertices/Polygon/Freehand، Zoom، `+ Circle`/`+ Polygon`، قائمة جزر، Del، Preview Random Shape |
| `WorldExportDialog` | Native ZIP/JSON، Import، Runtime Package، GLB Preview، Export Check، **Memory & Performance (20 cycles)** |

### 3.4 أدوات عامة

- شريط الكاميرا: `3D Perspective`, `Top 3D`, `Top 2D`, `Game Camera`.
- أزرار العرض: `Water: ON`, `Ground: ON`, `Grid: ON`, `Center …`, `Snapshot PNG`.
- اختيار الأرضية: `8` خيارات.
- Undo/Redo: موجودة في العالم وفي الجزر وفي Oak Studio (مصادر مختلفة — انظر §5).

---

## 4. الاختصارات الحالية (فعلية من الكود)

| الاختصار | السلوك | النطاق |
|---|---|---|
| `Ctrl/Cmd + Z` | تراجع | World + Island |
| `Ctrl/Cmd + Shift + Z` | إعادة | World |
| `Ctrl/Cmd + Y` | إعادة | World |
| `Enter` | تثبيت مسار ماء/طريق/حاجز/بيوم | World + Island |
| `Escape` | إلغاء الرسم / مسح التحديد / إنهاء أداة | World + Island |
| `Backspace` | حذف آخر نقطة في المسودة | World + Island |
| `Delete` / `Backspace` | حذف العنصر المحدد | World + Island |
| `1` … `7` | أدوات الجزيرة (place/brush/move/select/erase/road/barrier) | Island |

> **تعارض محتمل مع الخطة:** الخطة تقترح `Ctrl+Shift+Z` للإعادة؛ الكود يدعمه بالفعل في World، لكن `Ctrl+Y` أيضاً مستخدم. يجب توحيدهما لا استبدالهما. كما أن `F`, `Q`, `W`, `E`, `R` المقترحة غير مستخدمة حالياً — آمنة للإضافة بعد فحص حقول الإدخال.

---

## 5. مصادر الحالة والتخزين

| نوع الحالة | المصدر الحالي | ملاحظة |
|---|---|---|
| بيانات العالم | `WorldStore` + `WorldProjectStorage` (`IndexedDB`) | مصدر الحقيقة الوحيد |
| تراجع العالم | `CommandHistory` (`getSnapshot()` فقط: canUndo/canRedo/label الأخير) | **لا يوجد سجل كامل قابل للعرض** |
| تراجع الجزيرة | حالة `islandHistory` داخل `App` | منفصل عن `CommandHistory` |
| تراجع Oak | حالة داخل `App`/`Sidebar` | منفصل |
| المشروع النشط/التحديد | `App` state + `WorldStore` | يجب توحيد التحديد في V9 |
| التفضيلات الحالية | `localStorage` لمفاتيح V7 فقط | لا يوجد مفتاح تفضيلات واجهة |
| القياسات | `onMetrics` callback من المتحكم | FPS/أعداد فقط |

**الخلاصة:** لا يوجد اليوم أي تخزين لتخطيط اللوحات أو الثيم — أي إضافة يجب أن تكون بمفتاح مستقل (مقترح: `iwstudio-v9-editor-layout-v1`) ولا تلمس `IndexedDB` العالم.

---

## 6. نقاط الربط بالمحركات (Controller API المستخدم فعلياً من `App`)

`enterWorldMode`, `enterIslandMode`, `enterGlbViewerMode`, `syncWorldPlacements`, `syncWorldInfrastructure`, `syncWorldBiomes`, `syncIslandPlacements`, `setIslandToolState`, `setIslandDraftPreview`, `setWorldBiomeOutlines`, `rebuildWorldChunks`, `getWorldHeightField`, `getTerrainSampler`, `getWorldExclusionMask`, `getWorldChunkInstancer`, `getWorldObjectTransformController`, `getWorldInfraAdapter`, `getWorldInfraSyncReport`, `updateIslandConfig`, `generateSingle`, `generateCompare`, `restoreVariantsGrid`, `runVerification`, `exportCurrentGlb`, `exportLodZip`, `captureScreenshotPng`, `getIslandHeightAt`, `getIslandSlopeAt`, `resetCamera`, `getCurrentMode`.

**قاعدة V9:** أي لوحة جديدة تستدعي هذه الواجهات فقط. لا تُنسخ خوارزميات ولا تُنشأ حالة موازية للمشروع.

---

## 7. سجل المخاطر (Risk Register)

| # | الخطر | الاحتمال | الأثر | التخفيف الملزم |
|---|---|---|---|---|
| R1 | `App.tsx` (`4,526` سطراً) يحمل كل الحالة → انحدار وظيفي عند بناء Shell | مرتفع | مرتفع | استخراج تدريجي + قائمة تحقق §9 + اختبار DOM smoke لكل Workspace |
| R2 | لا اختبارات UI آلية (الـ`12` اختباراً headless فقط) | مؤكد | مرتفع | إضافة فحص DOM/Playwright في UI-1 قبل نقل أي زر |
| R3 | نقل `WorldInspector` (`2,660` سطراً) يفقد أزراراً | مرتفع | مرتفع | مقارنة الجرد الحرفي بعد كل Workspace |
| R4 | History panel يحتاج سجلاً غير موجود | مؤكد | متوسط | إضافة `getEntries()` قراءة فقط لـ`CommandHistory` بموافقة مستقلة |
| R5 | Console panel بلا مصدر لوجات | مرتفع | متوسط | التقاط `console`/`window.onerror`/Toasts فعلياً، لا نصوص وهمية |
| R6 | مكتبة Docking تزيد الحزمة (`1,654 kB` + تحذير `>500 kB`) | متوسط | متوسط | tabs + resize داخلي فقط في V9.0 |
| R7 | Desktop-first يكسر الهاتف | متوسط | متوسط | مسار `compact` + فحص `390×844` |
| R8 | `Ctrl+K` يتعارض مع متصفح/إدخال | منخفض | منخفض | فحص `INPUT/SELECT/TEXTAREA` قبل التنفيذ (مطبّق حالياً) |
| R9 | تكرار منطق التحديد بين `App` و`WorldStore` | متوسط | مرتفع | `SelectionState` واحد في V9 |

---

## 8. تصحيحات مقترحة على خطة V9 (Reality Check — بانتظار موافقة المالك)

1. **§2.2-7 و§6.5:** المراحل `0 → 11` **مكتملة**؛ Nature/Objects ليستا مستقبليتين. يُمنع إخفاء أدواتهما.
2. **§18:** قائمة الانحدار تُوسَّع لتشمل `phase7` … `phase11`.
3. **§20-3:** لا Commit/Push إلا بطلب صريح من المالك (مُلتزم به).
4. **§5.4:** القرار: **لا مكتبة Docking** في V9.0؛ تبويبات + تقسيم أفقي/عمودي + resize داخلي.
5. **§5.3:** مفتاح تفضيلات مستقل `iwstudio-v9-editor-layout-v1` في `localStorage`.
6. **§12:** الإبقاء على `Ctrl+Y` **و** `Ctrl+Shift+Z` معاً.
7. **§11:** History يتطلب `CommandHistory.getEntries()` (قراءة فقط) — بند مستقل بموافقة.
8. **§18:** إضافة قياس FPS قبل/بعد؛ خط الأساس المسجّل: `59.3` FPS / p95 `16.8 ms` (PC، Chromium).
9. **§19:** نسخة الخطة داخل المستودع (`V9-EDITOR-UI-REDESIGN.md`) + قسم V9 في `AGENTS.md`.

---

## 9. قائمة التحقق لمنع فقدان الوظائف (تُملأ في UI-1 → UI-5)

| المجموعة | العناصر | المصدر الحالي | الوجهة في V9 | الحالة |
|---|---|---:|---|---|
| تبويبات علوية | `7` | `Sidebar.tsx` | Workspace Bar | موجود · متاح في UI-1 |
| Inspector عالم | `10` تبويبات | `WorldInspector.tsx` | Right Dock | موجود · متاح في UI-1 |
| فرش النحت | `13` | `SculptEngine` | Terrain Workspace | موجود · متاح في UI-1 |
| أنماط الطرق | `5` | `IslandInfrastructure` | Infrastructure | موجود · متاح في UI-1 |
| أنماط الحواجز | `6` | `IslandInfrastructure` | Infrastructure | موجود · متاح في UI-1 |
| أصول الطبيعة | `14` | `VegetationCluster` | Nature | موجود · متاح في UI-1 |
| كائنات مبنية | `6` | `ProceduralObjectTemplates` | Nature/Objects | موجود · متاح في UI-1 |
| قوالب عالم | `6` | `WorldPresets` | New World Wizard | موجود · متاح في UI-1 |
| أشكال جزر | `5` | `IslandStorage` | World/Terrain | موجود · متاح في UI-1 |
| أرضيات | `8` | `GroundTextures` | Viewport/World | موجود · متاح في UI-1 |
| أوضاع كاميرا | `4` | `WorldToolbar` | Viewport | موجود · متاح في UI-1 |
| حوارات | `3` | `App` | Shell | موجود · متاح في UI-1 |
| اختصارات | `8` مجموعات | `App` | ShortcutManager | موجود · متاح في UI-1 |
| تصدير | `3` أنواع + فحصان | `WorldExportDialog` | Export Workspace | موجود · متاح في UI-1 |
| تحقق/ذاكرة | `VerificationSuite` + Phase 11 | `VerificationSuite.ts` | Diagnostics | موجود · متاح في UI-1 |

**قاعدة البوابة:** لا يُعلَّم أي صف «منقول» إلا بعد ظهوره في DOM الحيّ داخل Workspace الجديد وتشغيله فعلياً.

---

## 10. بوابة UI-0 (النتائج المقاسة)

| البند | النتيجة |
|---|---|
| جرد كامل للوظائف الحالية | ✅ `7` تبويبات + `10` لوحات + `3` حوارات + `8` مجموعات اختصارات |
| خريطة اعتماد المكونات | ✅ §2 + §6 |
| معرفة نقاط الربط مع المحركات | ✅ §6 (`30` واجهة متحكم) |
| عدم تعديل أي محرك أو بيانات | ✅ لا تغيير في `src/` |
| `tsc --noEmit` | ✅ exit `0` |
| `vite build` | ✅ exit `0` |
| اختبارات V8 | ✅ `12/12` exit `0` |
| خط أساس الأداء | ✅ `59.3` FPS، p95 `16.8 ms` |

**الخلاصة:** UI-0 مكتمل. لا يُسمح ببدء **UI-1** قبل مراجعة المالك لهذه الوثيقة والتصحيحات التسعة.

---

## 11. حالة Phase UI-1 (Editor Shell) — `2026-12-14`

| البند | النتيجة |
|---|---|
| `EditorShell` + `EditorMenuBar` + `TopToolbar` + `WorkspaceBar` + `StatusBar` | ✅ منشأة في `src/editor/shell/` |
| Left Dock | ✅ يحتوي `Sidebar` الحالي كاملاً (`embedded`, `hideTabStrip`) |
| Right Dock | ✅ `ContextDock` ببيانات حقيقية (`WorldProject` + `BuildMetrics`) — يظهر عند `≥1024px` |
| Bottom Dock | ✅ تبويبات `Performance` / `World` / `Shortcuts` ببيانات مقاسة |
| Viewport | ✅ نفس `<canvas>` الوحيد، بلا Renderer ثانٍ |
| الوظائف القديمة | ✅ `7` تبويبات + `10` تبويبات Inspector + `3` حوارات ظاهرة في DOM الحيّ |
| اختصارات | ✅ `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` / `Enter` / `Escape` / `Backspace` / `Delete` / `1…7` |
| `tsc --noEmit` | ✅ exit `0` |
| `vite build` | ✅ exit `0` — `1,675.27 kB` (gzip `442.51 kB`) في `575 ms` |
| اختبارات الانحدار | ✅ `12/12` exit `0` |
| Live FPS (PC Chromium, 180 frames) | ✅ `59.9` avg · `p95` `16.8 ms` · worst `33.3 ms` |
| أخطاء Console | ✅ `0` |

> **بوابة UI-1 مكتملة.** لا يُسمح ببدء **UI-2** قبل مراجعة المالك.

---

## 12. حالة Phase UI-2 (Docking & Layout Persistence) — `2026-12-14`

| البند | النتيجة |
|---|---|
| تغيير أحجام اللوحات | ✅ Left/Right/Bottom عبر Pointer Drag + أسهم لوحة المفاتيح + `Home` |
| حدود الأحجام | ✅ Left `260–560` · Right `240–480` · Bottom `120–360` (مع Clamp) |
| إخفاء وإظهار اللوحات | ✅ المفاتيح الثلاثة + القوائم، والحالة تُستعاد بعد إعادة التحميل |
| تبويبات اللوحات | ✅ تبويبات Bottom Dock محفوظة (Performance / World / Shortcuts) |
| Layout Presets | ✅ `Default` · `Wide Viewport` · `Scene Editing` · `Asset Work` · `Diagnostics` + `custom` |
| Reset Layout | ✅ يعيد `360 / 292 / 180` ويغلق Bottom Dock |
| حفظ التخطيط | ✅ `localStorage['iwstudio-v9-editor-layout-v1']` فقط |
| استعادة بعد إعادة التحميل | ✅ تم اختبار Left Dock وBottom Dock والحالة المخفية |
| بيانات العالم | ✅ لم تتغير — `Saved` باقٍ، ونفس Project، ولا كتابة في `WorldStore` أو `IndexedDB` |
| `tsc --noEmit` | ✅ exit `0` |
| `vite build` | ✅ exit `0` — `1,680.47 kB` (gzip `444.10 kB`) في `746 ms` |
| اختبارات الانحدار | ✅ `12/12` exit `0` |
| Live FPS (PC Chromium, 180 frames) | ✅ `59.4` avg · `p95` `16.8 ms` · worst `33.3 ms` |
| أخطاء Console | ✅ `0` |

> **بوابة UI-2 مكتملة.** لا يُسمح ببدء **UI-3** قبل مراجعة المالك.

---

## 13. حالة Phase UI-3 (Scene Hierarchy & Inspector) — `2026-12-14`

| البند | النتيجة |
|---|---|
| Scene Hierarchy من بيانات حقيقية | ✅ `15` عنصراً في المشروع الافتتاحي (Islands `2` · Layers `13` · الباقي `0` بصدق) |
| بحث وتصفية | ✅ بحث `West` ← صف واحد · فلتر Layers ← `13` صفاً · ترقيم `40`/مجموعة |
| ربط Hierarchy ← Viewport | ✅ اختيار جزيرة/طبقة صفّ العمود وفعّل Workspace ‏World؛ تحديد الكائنات يكتب في حالات الـViewport القائمة |
| ربط Viewport ← Hierarchy/Inspector | ✅ مزامنة عبر Effect يكشف تغيّر حالات التحديد القائمة دون لمس المحركات |
| Inspector بالتحديد | ✅ خصائص حقيقية عبر `resolveSceneSelection()`؛ قيم قديمة/محذوفة ← حالة صريحة بلا بيانات وهمية |
| تعديلات عبر خدمات معتمدة | ✅ Hide/Show Layer حيّاً عبر `handleToggleWorldLayerVisible`؛ بقية الإجراءات مربوطة بنفس Handlers ‏`WorldInspector` |
| حالة عدم التحديد والأداة النشطة | ✅ `No selection` + Active Tool حقيقي + أزرار Scene/Tools |
| عدم فقدان وظائف | ✅ تبويب Tools يعرض `Sidebar`/`WorldInspector` كاملاً ويُحفظ بعد إعادة التحميل |
| `tsc --noEmit` | ✅ exit `0` |
| `vite build` | ✅ exit `0` — `1,708.68 kB` (gzip `450.19 kB`) في `488 ms` |
| اختبارات الانحدار | ✅ `12/12` exit `0` |
| Live FPS (PC Chromium, 180 frames) | ✅ `60.3` avg · `p95` `16.7 ms` · worst `16.8 ms` |
| أخطاء Console | ✅ `0` |

> **بوابة UI-3 مكتملة.** لا يُسمح ببدء **UI-4** قبل مراجعة المالك.
