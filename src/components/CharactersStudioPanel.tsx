import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bone,
  Bookmark,
  BookmarkPlus,
  Database,
  FolderOpen,
  Globe,
  LayoutGrid,
  Library,
  List,
  Loader2,
  Pause,
  Play,
  Repeat,
  Share2,
  Shield,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import * as THREE from 'three';
import { importAnimationPackFile } from '../characters/animationPackImport';
import {
  buildCategorizedAnimationList,
  categorizeAnimationName,
  filterCategorizedAnimations,
  formatClipDuration,
  type AnimationCategory,
} from '../characters/animationCatalog';
import {
  loadAnimationLibraryIndex,
  loadLibraryAnimationClip,
  type AnimationLibraryClipMeta,
} from '../characters/animationLibrary';
import {
  RIG_KIND_LABELS,
  RIG_KIND_ORDER,
  classifyRig,
  type CharacterRigInfo,
  type CharacterRigKind,
} from '../characters/rigClassification';
import {
  deleteFromAnimationStock,
  getAllStockAnimationClips,
  hydrateAnimationStock,
  saveBatchToAnimationStock,
  saveClipToAnimationStock,
} from '../characters/animationStockStorage';
import {
  CHARACTER_CLIP_ROLES,
  autoSuggestClipMap,
  createDefaultCharacterProfile,
  getCharacterProfile,
  sanitizeProfileForRig,
  saveCharacterProfile,
  type CharacterClipRole,
  type CharacterProfile,
  type CharacterRole,
} from '../characters/characterProfiles';
import {
  collectSkeletonNodeNames,
  isClipCompatibleWithSkeleton,
  type SharedAnimationEntry,
} from '../characters/sharedAnimations';
import { getCachedCustomGlb } from '../core/CustomGlbStorage';
import type { CustomGlbAssetInfo } from '../types/lab';

export interface CharactersStudioPanelProps {
  customGlbs: CustomGlbAssetInfo[];
  activeGlbId: string | null;
  glbScale: number;
  clipIndex: number;
  animPlaying: boolean;
  wireframe: boolean;
  showBounds: boolean;
  showSkeleton: boolean;
  playbackSpeed: number;
  loopMode: 'repeat' | 'once';
  crossfadeSec: number;
  getAnimationProgress: () => { time: number; duration: number };
  onImportGlbFiles: (files: FileList | File[]) => void;
  onSelectGlb: (id: string) => void;
  onChangeScale: (scale: number) => void;
  onChangeClipIndex: (idx: number) => void;
  onTogglePlay: () => void;
  onToggleWireframe: () => void;
  onToggleBounds: () => void;
  onToggleSkeleton: () => void;
  onChangeSpeed: (speed: number) => void;
  onChangeLoopMode: (mode: 'repeat' | 'once') => void;
  onChangeCrossfade: (sec: number) => void;
  onSeekTime: (timeSec: number) => void;
  onPlayExternalClip: (clip: THREE.AnimationClip) => void;
  onUpdateColliderPreview: (visible: boolean, radius: number, height: number) => void;
  onPlaceInWorld: (glbId: string) => void;
  onSaveToLibrary: () => void;
}

const CATEGORY_LABELS: Array<{ id: AnimationCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'locomotion', label: 'Move' },
  { id: 'combat', label: 'Combat' },
  { id: 'magic', label: 'Magic' },
  { id: 'reaction', label: 'Hit/Die' },
  { id: 'emote', label: 'Emote' },
  { id: 'other', label: 'Other' },
];

export const CharactersStudioPanel: React.FC<CharactersStudioPanelProps> = ({
  customGlbs,
  activeGlbId,
  glbScale,
  clipIndex,
  animPlaying,
  wireframe,
  showBounds,
  showSkeleton,
  playbackSpeed,
  loopMode,
  crossfadeSec,
  getAnimationProgress,
  onImportGlbFiles,
  onSelectGlb,
  onChangeScale,
  onChangeClipIndex,
  onTogglePlay,
  onToggleWireframe,
  onToggleBounds,
  onToggleSkeleton,
  onChangeSpeed,
  onChangeLoopMode,
  onChangeCrossfade,
  onSeekTime,
  onPlayExternalClip,
  onUpdateColliderPreview,
  onPlaceInWorld,
  onSaveToLibrary,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const packInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AnimationCategory>('all');
  const [includeShared, setIncludeShared] = useState(true);
  const [stockVersion, setStockVersion] = useState(0);
  const [showStockDrawer, setShowStockDrawer] = useState(false);
  const [activeSharedKey, setActiveSharedKey] = useState<string | null>(null);
  const [showCollider, setShowCollider] = useState(false);
  const [profile, setProfile] = useState<CharacterProfile | null>(null);
  const [progress, setProgress] = useState<{ time: number; duration: number }>({ time: 0, duration: 0 });
  const [libraryClips, setLibraryClips] = useState<AnimationLibraryClipMeta[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryLoadingKey, setLibraryLoadingKey] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'own' | 'library' | 'stock' | 'shared'>('all');
  const [clipView, setClipView] = useState<'list' | 'grid'>('list');
  const [packImporting, setPackImporting] = useState(false);
  const [packReport, setPackReport] = useState<{ ok: boolean; message: string } | null>(null);
  const [rigKindFilter, setRigKindFilter] = useState<CharacterRigKind>('humanoid');

  const activeGlb = customGlbs.find((g) => g.id === activeGlbId) ?? null;

  const handleImportAnimationPacks = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => /\.glb$/i.test(f.name));
    if (list.length === 0) return;
    setPackImporting(true);
    setPackReport(null);
    try {
      const results = [];
      for (const file of list) {
        results.push(await importAnimationPackFile(file));
      }
      const totalSaved = results.reduce((sum, r) => sum + r.clipsSaved, 0);
      const failed = results.filter((r) => r.error);
      const okPacks = results.filter((r) => !r.error && r.clipsSaved > 0);
      const parts = [
        `${okPacks.length}/${results.length} pack(s)`,
        `${totalSaved} clip(s) added to Stock`,
      ];
      if (failed.length > 0) {
        parts.push(`failed: ${failed.map((r) => `${r.packName} (${r.error})`).join('; ')}`);
      }
      setPackReport({ ok: failed.length === 0 && totalSaved > 0, message: parts.join(' · ') });
      if (totalSaved > 0) {
        setStockVersion((v) => v + 1);
        setSourceFilter('stock');
      }
    } finally {
      setPackImporting(false);
    }
  };

  useEffect(() => {
    void hydrateAnimationStock().then(() => setStockVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadAnimationLibraryIndex()
      .then((clips) => {
        if (!cancelled) setLibraryClips(clips);
      })
      .catch((err) => {
        if (!cancelled) setLibraryError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Real rig classification from each GLB's actual skeleton joints:
  // humanoid (full 22-bone Mixamo rig) vs animal (creature rig) vs prop/scene.
  const glbRigs = useMemo(() => {
    const map = new Map<string, CharacterRigInfo>();
    for (const glb of customGlbs) {
      const loaded = getCachedCustomGlb(glb.id);
      if (loaded) map.set(glb.id, classifyRig(loaded.scene));
    }
    return map;
  }, [customGlbs]);

  const glbsByRigKind = useMemo(() => {
    const groups: Record<CharacterRigKind, CustomGlbAssetInfo[]> = {
      humanoid: [],
      animal: [],
      prop: [],
    };
    for (const glb of customGlbs) {
      const kind = glbRigs.get(glb.id)?.kind ?? 'prop';
      groups[kind].push(glb);
    }
    return groups;
  }, [customGlbs, glbRigs]);

  const activeRigInfo = activeGlbId ? (glbRigs.get(activeGlbId) ?? null) : null;
  const activeRigKind: CharacterRigKind | null = activeRigInfo?.kind ?? null;
  const activeIsHumanoid = activeRigKind === 'humanoid';

  // Keep the rig separator in sync when the active GLB changes (import, world selection…).
  useEffect(() => {
    if (activeRigKind) setRigKindFilter(activeRigKind);
  }, [activeGlbId, activeRigKind]);

  const pickRigKind = (kind: CharacterRigKind) => {
    setRigKindFilter(kind);
    if (activeRigKind === kind) return;
    const first = glbsByRigKind[kind][0];
    if (first) onSelectGlb(first.id);
  };

  useEffect(() => {
    setActiveSharedKey(null);
    if (!activeGlb) {
      setProfile(null);
      return;
    }
    const existing = getCharacterProfile(activeGlb.id);
    const nextProfile =
      existing ??
      createDefaultCharacterProfile(
        activeGlb.id,
        activeGlb.name,
        activeGlb.animations,
        {
          width: activeGlb.width,
          height: activeGlb.height,
          depth: activeGlb.depth,
        },
        activeRigKind ?? 'humanoid',
      );
    setProfile(nextProfile);
  }, [activeGlbId, activeGlb, activeRigKind]);

  useEffect(() => {
    if (!profile) {
      onUpdateColliderPreview(false, 0.4, 1.8);
      return;
    }
    onUpdateColliderPreview(showCollider, profile.colliderRadius, profile.colliderHeight);
  }, [showCollider, profile, onUpdateColliderPreview]);

  const stockClips = useMemo(() => {
    void stockVersion;
    return getAllStockAnimationClips();
  }, [stockVersion]);

  const compatibleStockClips = useMemo(() => {
    if (!activeGlbId) return [];
    const activeLoaded = getCachedCustomGlb(activeGlbId);
    if (!activeLoaded) return [];
    const targetNodes = collectSkeletonNodeNames(activeLoaded.scene);
    const ownNames = new Set((activeGlb?.animations ?? []).map((n) => n.trim().toLowerCase()));
    return stockClips.filter(
      ({ entry, clip }) =>
        !ownNames.has(entry.name.trim().toLowerCase()) &&
        isClipCompatibleWithSkeleton(targetNodes, clip, activeRigKind ?? undefined),
    );
  }, [activeGlbId, activeGlb, stockClips, activeRigKind]);

  const compatibleSharedClips = useMemo<SharedAnimationEntry[]>(() => {
    if (!activeGlbId) return [];
    const activeLoaded = getCachedCustomGlb(activeGlbId);
    if (!activeLoaded) return [];
    const targetNodes = collectSkeletonNodeNames(activeLoaded.scene);
    const seenNames = new Set<string>([
      ...(activeGlb?.animations ?? []).map((n) => n.trim().toLowerCase()),
      ...compatibleStockClips.map((s) => s.entry.name.trim().toLowerCase()),
    ]);
    const shared: SharedAnimationEntry[] = [];
    for (const g of customGlbs) {
      if (g.id === activeGlbId) continue;
      const loaded = getCachedCustomGlb(g.id);
      if (!loaded || loaded.animations.length === 0) continue;
      for (let i = 0; i < loaded.animations.length; i++) {
        const clip = loaded.animations[i];
        const rawName = clip.name || `Animation ${i + 1}`;
        const normName = rawName.trim().toLowerCase();
        if (seenNames.has(normName)) continue;
        if (isClipCompatibleWithSkeleton(targetNodes, clip, activeRigKind ?? undefined)) {
          seenNames.add(normName);
          shared.push({
            key: `${g.id}:${i}`,
            name: rawName,
            sourceGlbId: g.id,
            sourceGlbName: g.name,
            clip,
          });
        }
      }
    }
    return shared;
  }, [activeGlbId, activeGlb, customGlbs, activeRigKind]);

  const hasAnyPlayableClip =
    (activeGlb?.animations.length ?? 0) > 0 ||
    compatibleStockClips.length > 0 ||
    (includeShared && compatibleSharedClips.length > 0) ||
    (activeIsHumanoid && libraryClips.length > 0);

  useEffect(() => {
    setProgress(getAnimationProgress());
    if (!animPlaying || !activeGlb || !hasAnyPlayableClip) return;
    let raf = 0;
    let lastUpdate = 0;
    const step = (now: number) => {
      // Throttle React updates (~12 Hz) instead of re-rendering the whole panel every frame.
      if (now - lastUpdate >= 80) {
        lastUpdate = now;
        setProgress(getAnimationProgress());
      }
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [animPlaying, activeGlbId, clipIndex, activeSharedKey, getAnimationProgress, activeGlb, hasAnyPlayableClip]);

  const categorized = useMemo(
    () => buildCategorizedAnimationList(activeGlb?.animations ?? []),
    [activeGlb],
  );

  const combinedClips = useMemo(() => {
    const loaded = activeGlbId ? getCachedCustomGlb(activeGlbId) : undefined;
    const own = categorized.map((c) => ({
      key: `own:${c.index}`,
      ownIndex: c.index as number | null,
      libraryId: null as string | null,
      name: c.name,
      category: c.category,
      sourceBadge: null as 'Stock' | 'Shared' | 'Library' | null,
      sourceType: 'own' as 'own' | 'stock' | 'shared' | 'library',
      sourceLabel: null as string | null,
      durationSec: loaded?.animations[c.index]?.duration ?? 0,
      clip: null as THREE.AnimationClip | null,
    }));
    const fromStock = compatibleStockClips.map((s) => ({
      key: `stock:${s.entry.id}`,
      ownIndex: null as number | null,
      libraryId: null as string | null,
      name: s.entry.name,
      category: s.entry.category,
      sourceBadge: 'Stock' as const,
      sourceType: 'stock' as const,
      sourceLabel: `Stock (${s.entry.sourceGlbName})`,
      durationSec: s.clip.duration,
      clip: s.clip,
    }));
    const extra = includeShared
      ? compatibleSharedClips.map((s) => ({
          key: s.key,
          ownIndex: null as number | null,
          libraryId: null as string | null,
          name: s.name,
          category: categorizeAnimationName(s.name),
          sourceBadge: 'Shared' as const,
          sourceType: 'shared' as const,
          sourceLabel: s.sourceGlbName,
          durationSec: s.clip.duration,
          clip: s.clip,
        }))
      : [];
    const takenNames = new Set<string>([
      ...own.map((c) => c.name.trim().toLowerCase()),
      ...fromStock.map((c) => c.name.trim().toLowerCase()),
      ...extra.map((c) => c.name.trim().toLowerCase()),
    ]);
    const fromLibrary = activeIsHumanoid
      ? libraryClips
          .filter((meta) => !takenNames.has(meta.name.trim().toLowerCase()))
          .map((meta) => ({
            key: `lib:${meta.id}`,
            ownIndex: null as number | null,
            libraryId: meta.id as string | null,
            name: meta.name,
            category: meta.category,
            sourceBadge: 'Library' as const,
            sourceType: 'library' as const,
            sourceLabel: 'Universal Animation Library (CC0)',
            durationSec: meta.seconds,
            clip: null as THREE.AnimationClip | null,
          }))
      : [];
    return [...own, ...fromStock, ...extra, ...fromLibrary];
  }, [
    activeGlbId,
    activeIsHumanoid,
    categorized,
    includeShared,
    compatibleSharedClips,
    compatibleStockClips,
    libraryClips,
  ]);

  // Keep the stored profile valid for the active rig: drop legacy humanoid clip
  // bindings on animals/props (and creature clips on humanoids).
  useEffect(() => {
    if (!profile || !activeGlbId) return;
    const rigKind = activeRigKind ?? 'humanoid';
    const resolvedClips = new Map<string, THREE.AnimationClip>();
    for (const item of combinedClips) {
      if (item.clip) resolvedClips.set(item.name.trim().toLowerCase(), item.clip);
    }
    const loaded = getCachedCustomGlb(activeGlbId);
    const targetNodes = loaded ? collectSkeletonNodeNames(loaded.scene) : new Set<string>();
    const isAllowed = (name: string): boolean => {
      const key = name.trim().toLowerCase();
      const clip = resolvedClips.get(key);
      if (clip) return isClipCompatibleWithSkeleton(targetNodes, clip, rigKind);
      if (rigKind !== 'humanoid') return false; // unknown names (e.g. library) are humanoid-only
      // Resolve from any cached GLB / stock so a creature clip name cannot slip
      // through as an "unknown library" binding on a humanoid profile.
      let resolved: THREE.AnimationClip | undefined;
      for (const { entry, clip: stockClip } of stockClips) {
        if (entry.name.trim().toLowerCase() === key) {
          resolved = stockClip;
          break;
        }
      }
      if (!resolved) {
        for (const g of customGlbs) {
          const other = getCachedCustomGlb(g.id);
          const found = other?.animations.find((c) => c.name.trim().toLowerCase() === key);
          if (found) {
            resolved = found;
            break;
          }
        }
      }
      if (resolved) return isClipCompatibleWithSkeleton(targetNodes, resolved, rigKind);
      return true; // built-in library clip (loaded on demand)
    };
    const sanitized = sanitizeProfileForRig(profile, rigKind, isAllowed);
    const changed =
      sanitized.rigKind !== profile.rigKind ||
      sanitized.defaultClipName !== profile.defaultClipName ||
      CHARACTER_CLIP_ROLES.some(({ id }) => sanitized.clipMap[id] !== profile.clipMap[id]);
    if (changed) {
      setProfile(sanitized);
      saveCharacterProfile(sanitized);
    }
  }, [profile, activeGlbId, activeRigKind, combinedClips, stockClips, customGlbs]);

  const sourceBaseClips = useMemo(
    () => (sourceFilter === 'all' ? combinedClips : combinedClips.filter((c) => c.sourceType === sourceFilter)),
    [combinedClips, sourceFilter],
  );

  const sourceCounts = useMemo(
    () => ({
      all: combinedClips.length,
      own: combinedClips.filter((c) => c.sourceType === 'own').length,
      library: combinedClips.filter((c) => c.sourceType === 'library').length,
      stock: combinedClips.filter((c) => c.sourceType === 'stock').length,
      shared: combinedClips.filter((c) => c.sourceType === 'shared').length,
    }),
    [combinedClips],
  );

  const counts = useMemo(() => {
    const map: Record<AnimationCategory, number> = {
      all: sourceBaseClips.length,
      locomotion: 0,
      combat: 0,
      magic: 0,
      reaction: 0,
      emote: 0,
      other: 0,
    };
    for (const item of sourceBaseClips) {
      map[item.category] += 1;
    }
    return map;
  }, [sourceBaseClips]);

  const filteredClips = useMemo(
    () =>
      filterCategorizedAnimations(
        sourceBaseClips.map((c, idx) => ({ index: idx, name: c.name, category: c.category })),
        query,
        category,
      ).map((item) => sourceBaseClips[item.index]),
    [sourceBaseClips, query, category],
  );

  const libraryMetaById = useMemo(() => {
    const map = new Map<string, AnimationLibraryClipMeta>();
    for (const meta of libraryClips) map.set(meta.id, meta);
    return map;
  }, [libraryClips]);

  const playLibraryClipMeta = async (meta: AnimationLibraryClipMeta) => {
    if (!activeGlbId) return;
    const loaded = getCachedCustomGlb(activeGlbId);
    if (!loaded) return;
    setLibraryLoadingKey(`lib:${meta.id}`);
    setLibraryError(null);
    try {
      const clip = await loadLibraryAnimationClip(meta, loaded.scene);
      setActiveSharedKey(`lib:${meta.id}`);
      onPlayExternalClip(clip);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibraryLoadingKey(null);
    }
  };

  const saveLibraryClipMetaToStock = async (meta: AnimationLibraryClipMeta) => {
    const loaded = activeGlbId ? getCachedCustomGlb(activeGlbId) : undefined;
    if (!loaded) return;
    try {
      const clip = await loadLibraryAnimationClip(meta, loaded.scene);
      await saveClipToAnimationStock(clip, 'Animation Library');
      setStockVersion((v) => v + 1);
      setActiveSharedKey((prev) => (prev === `lib:${meta.id}` ? `stock:anim-${meta.id}` : prev));
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : String(err));
    }
  };

  const playCombinedClip = (item: (typeof combinedClips)[number]) => {
    if (item.ownIndex !== null) {
      setActiveSharedKey(null);
      onChangeClipIndex(item.ownIndex);
      return;
    }
    if (item.libraryId) {
      const meta = libraryMetaById.get(item.libraryId);
      if (meta) void playLibraryClipMeta(meta);
      return;
    }
    if (item.clip) {
      setActiveSharedKey(item.key);
      onPlayExternalClip(item.clip);
    }
  };

  return (
    <div className="space-y-3 text-[12px]">
      {/* Character GLB Import & Picker */}
      <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9fb2a3]">
            Characters &amp; Animals
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              title="Import a folder of .GLB/.GLTF files"
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#34443a] bg-[#18231d] px-2 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
            >
              <FolderOpen className="h-3 w-3" />
              <span>Folder</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#4e6656] bg-[#213022] px-2 py-1 text-[11px] font-semibold text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
            >
              <Upload className="h-3 w-3" />
              <span>.GLB</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) onImportGlbFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            accept=".glb,.gltf"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={(e) => {
              const all = Array.from(e.target.files ?? []).filter((f) => /\.(glb|gltf)$/i.test(f.name));
              if (all.length > 0) onImportGlbFiles(all);
              e.target.value = '';
            }}
          />
        </div>

        {customGlbs.length === 0 ? (
          <div className="rounded-[7px] border border-dashed border-[#2c3b31] bg-[#152019] p-3 text-center text-[11.5px] text-[#8ea092]">
            Import a character or animal <span className="text-[#cde3bd]">.GLB</span> to inspect its rig and animations.
          </div>
        ) : (
          <>
            {/* Skeleton separators: Humanoid characters | Animals & creatures | Props & scenes */}
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { kind: 'humanoid', short: 'Humanoid' },
                  { kind: 'animal', short: 'Animals' },
                  { kind: 'prop', short: 'Props' },
                ] as const
              ).map(({ kind, short }) => {
                const selected = rigKindFilter === kind;
                const count = glbsByRigKind[kind].length;
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Show ${RIG_KIND_LABELS[kind]} (${count})`}
                    title={
                      kind === 'humanoid'
                        ? 'Humanoid characters — full Mixamo skeleton, Animation Library ready'
                        : kind === 'animal'
                          ? 'Animals & creatures — non-humanoid rigs; humanoid animations are blocked'
                          : 'Props & scenes — static meshes and scene assemblies with no character skeleton'
                    }
                    onClick={() => pickRigKind(kind)}
                    className={`flex min-w-0 flex-col items-center rounded-[6px] border px-1 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                      selected
                        ? kind === 'humanoid'
                          ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                          : kind === 'animal'
                            ? 'border-[#e2b86b] bg-[#33280f] text-[#ffe8bd]'
                            : 'border-[#8fa3b5] bg-[#1d2a33] text-[#dbe8f2]'
                        : 'border-[#2c3b31] bg-[#162019] text-[#94a698]'
                    }`}
                  >
                    <span className="truncate">{short}</span>
                    <span className="font-mono-nums text-[9px] opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>
            {glbsByRigKind[rigKindFilter].length === 0 ? (
              <div className="rounded-[7px] border border-dashed border-[#2c3b31] bg-[#152019] px-2 py-2 text-center text-[10.5px] text-[#8ea092]">
                No {RIG_KIND_LABELS[rigKindFilter].toLowerCase()} in the GLB library yet.
              </div>
            ) : (
              <select
                aria-label="Active character GLB"
                value={activeGlbId ?? ''}
                onChange={(e) => onSelectGlb(e.target.value)}
                className="w-full rounded-[6px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[11.5px] font-medium text-[#edf4e9] cursor-pointer"
              >
                {glbsByRigKind[rigKindFilter].map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.animations.length} anims · {g.triangles.toLocaleString()} tris)
                  </option>
                ))}
              </select>
            )}
            {activeRigInfo && (
              <div
                className={`flex items-center justify-between gap-2 rounded-[6px] border px-2 py-1 text-[10px] ${
                  activeRigInfo.kind === 'humanoid'
                    ? 'border-[#2a4a3a] bg-[#102019] text-[#a8d47b]'
                    : activeRigInfo.kind === 'animal'
                      ? 'border-[#4a3d26] bg-[#1d180e] text-[#e2b86b]'
                      : 'border-[#2f3c46] bg-[#121a20] text-[#9fb4c4]'
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <Bone className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    Rig:{' '}
                    {activeRigInfo.kind === 'humanoid'
                      ? 'Humanoid'
                      : activeRigInfo.kind === 'animal'
                        ? 'Animal'
                        : 'Prop / Scene'}
                  </span>
                </span>
                <span className="shrink-0 font-mono-nums">
                  {activeRigInfo.kind === 'prop'
                    ? 'no character rig'
                    : `${activeRigInfo.humanoidBoneCount}/22 humanoid`}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {activeGlb && (
        <>
          {/* Animation Player */}
          <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold text-[#a7b7a7]">Animation Player</span>
              <span className="font-mono-nums text-[10.5px] text-[#a8d47b]">
                {formatClipDuration(progress.time)} / {formatClipDuration(progress.duration)}
              </span>
            </div>

            <input
              type="range"
              aria-label="Animation timeline"
              min={0}
              max={Math.max(0.01, progress.duration || 1)}
              step={0.01}
              value={Math.min(progress.time, Math.max(0.01, progress.duration || 1))}
              disabled={!hasAnyPlayableClip}
              onChange={(e) => {
                const t = Number(e.target.value);
                onSeekTime(t);
                setProgress((prev) => ({ ...prev, time: t }));
              }}
              className="w-full accent-[#a8d47b] cursor-pointer disabled:opacity-40"
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!hasAnyPlayableClip}
                onClick={onTogglePlay}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[7px] border border-[#4e6656] bg-[#213022] py-1.5 text-[11.5px] font-semibold text-[#e8ffd4] hover:border-[#a8d47b] disabled:opacity-40 cursor-pointer"
              >
                {animPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{animPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeLoopMode(loopMode === 'repeat' ? 'once' : 'repeat')}
                className={`inline-flex items-center gap-1 rounded-[7px] border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                  loopMode === 'repeat'
                    ? 'border-[#5f7f4d] bg-[#2a3d27] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                <span>{loopMode === 'repeat' ? 'Loop' : 'Once'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-[#c8d8c8]">
                  <span>Speed</span>
                  <span className="font-mono-nums text-[#a8d47b]">{playbackSpeed.toFixed(2)}×</span>
                </label>
                <input
                  type="range"
                  min={0.25}
                  max={2.0}
                  step={0.05}
                  value={playbackSpeed}
                  onChange={(e) => onChangeSpeed(Number(e.target.value))}
                  className="w-full accent-[#a8d47b] cursor-pointer"
                />
              </div>
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-[#c8d8c8]">
                  <span>Crossfade</span>
                  <span className="font-mono-nums text-[#a8d47b]">{crossfadeSec.toFixed(2)}s</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={crossfadeSec}
                  onChange={(e) => onChangeCrossfade(Number(e.target.value))}
                  className="w-full accent-[#a8d47b] cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Animation Browser (30+ clips + Stockbase + Shared Skeleton Clips) */}
          <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold text-[#a7b7a7]">
                Animations ({combinedClips.length})
              </span>
              <div className="flex items-center gap-1">
                {activeGlb.animations.length > 0 && (
                  <button
                    type="button"
                    title="Save all animations from this GLB into Animation Stockbase"
                    onClick={() => {
                      const loaded = getCachedCustomGlb(activeGlb.id);
                      if (!loaded) return;
                      void saveBatchToAnimationStock(loaded.animations, activeGlb.name).then(() =>
                        setStockVersion((v) => v + 1),
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-[5px] border border-[#4e6656] bg-[#1d2b22] px-1.5 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    <span>Save All</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={showStockDrawer}
                  onClick={() => setShowStockDrawer((v) => !v)}
                  title="Manage saved Animation Stockbase"
                  className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                    showStockDrawer
                      ? 'border-[#6fd0c8] bg-[#163640] text-[#e6fcff]'
                      : 'border-[#2c3b31] bg-[#162019] text-[#a7b7a7]'
                  }`}
                >
                  <Database className="h-3 w-3" />
                  <span>Saved ({stockClips.length})</span>
                </button>
                <button
                  type="button"
                  disabled={packImporting}
                  onClick={() => packInputRef.current?.click()}
                  title="Import a .GLB animation pack — only animation clips are saved to Stock (mesh ignored)"
                  className="inline-flex items-center gap-1 rounded-[5px] border border-[#5b4a7a] bg-[#1e1a2b] px-1.5 py-0.5 text-[10px] font-medium text-[#d6c8f5] hover:border-[#b79cff] disabled:opacity-50 cursor-pointer"
                >
                  {packImporting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                  <span>{packImporting ? 'Importing…' : 'Pack'}</span>
                </button>
                {compatibleSharedClips.length > 0 && (
                  <button
                    type="button"
                    aria-pressed={includeShared}
                    onClick={() => setIncludeShared((v) => !v)}
                    title="Share compatible animations from other humanoids with matching skeleton"
                    className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                      includeShared
                        ? 'border-[#5f7f4d] bg-[#243627] text-[#e8ffd4]'
                        : 'border-[#2c3b31] bg-[#162019] text-[#8ea092]'
                    }`}
                  >
                    <Share2 className="h-3 w-3" />
                    <span>Shared ({compatibleSharedClips.length})</span>
                  </button>
                )}
              </div>
            </div>

            {showStockDrawer && (
              <div className="space-y-1.5 rounded-[7px] border border-[#2c464a] bg-[#0e191c] p-2">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-[#9de6ef]">
                  <span>Saved Animation Stockbase ({stockClips.length})</span>
                  <span className="text-[9.5px] text-[#789ca2]">Persisted across sessions</span>
                </div>
                {stockClips.length === 0 ? (
                  <div className="py-2 text-center text-[10.5px] text-[#789ca2]">
                    No saved clips yet. Click the bookmark icon on any clip or &ldquo;Save All&rdquo;.
                  </div>
                ) : (
                  <div className="max-h-[140px] space-y-1 overflow-y-auto">
                    {stockClips.map(({ entry, clip }) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-1.5 rounded border border-[#223539] bg-[#122024] px-2 py-1 text-[10.5px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSharedKey(`stock:${entry.id}`);
                            onPlayExternalClip(clip);
                          }}
                          className="min-w-0 flex-1 truncate text-left font-medium text-[#d9fbff] hover:text-[#a8d47b] cursor-pointer"
                          title={`From ${entry.sourceGlbName} · ${entry.duration.toFixed(2)}s`}
                        >
                          {entry.name}
                        </button>
                        <span className="shrink-0 text-[9.5px] text-[#789ca2]">{entry.sourceGlbName}</span>
                        <button
                          type="button"
                          aria-label={`Delete ${entry.name} from stock`}
                          onClick={() => {
                            void deleteFromAnimationStock(entry.id).then(() =>
                              setStockVersion((v) => v + 1),
                            );
                          }}
                          className="shrink-0 text-[#e6a89a] hover:text-[#ff7b7b] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {libraryError ? (
              <div className="rounded-[6px] border border-[#5a3a32] bg-[#24150f] px-2 py-1 text-[10.5px] text-[#f2b8a0]">
                Animation Library failed to load: {libraryError}
              </div>
            ) : !activeIsHumanoid ? (
              <div className="rounded-[6px] border border-[#4a3d26] bg-[#1d180e] px-2 py-1 text-[10.5px] text-[#e6c98f]">
                {activeRigKind === 'animal'
                  ? 'Humanoid animations are disabled on animals & creatures — humanoid library and humanoid stock clips are blocked. This rig plays only its own compatible clips.'
                  : 'Props & scenes have no character skeleton. Humanoid animations and the Animation Library are disabled for this GLB.'}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#2a3d3f] bg-[#102022] px-2 py-1 text-[10px] text-[#9de6ef]">
                <span className="inline-flex items-center gap-1">
                  <Library className="h-3 w-3" />
                  CC0 Animation Library
                </span>
                <span className="font-mono-nums text-[#c8e9ee]">
                  {libraryClips.length > 0 ? `${libraryClips.length} clips · Quaternius UAL` : 'Loading…'}
                </span>
              </div>
            )}

            <input
              ref={packInputRef}
              type="file"
              accept=".glb"
              multiple
              aria-label="Import animation pack GLB"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void handleImportAnimationPacks(e.target.files);
                e.target.value = '';
              }}
            />

            {packReport && (
              <div
                className={`rounded-[6px] border px-2 py-1 text-[10px] ${
                  packReport.ok
                    ? 'border-[#3c5a3f] bg-[#122016] text-[#c9e8b8]'
                    : 'border-[#5a3a32] bg-[#24150f] text-[#f2b8a0]'
                }`}
              >
                {packReport.message}
              </div>
            )}

            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'own', label: 'This GLB' },
                  { id: 'library', label: 'Library' },
                  { id: 'stock', label: 'Stock' },
                  { id: 'shared', label: 'Shared' },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  aria-pressed={sourceFilter === src.id}
                  title={`Filter clips by source: ${src.label}`}
                  onClick={() => setSourceFilter(src.id)}
                  className={`shrink-0 rounded-[5px] border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    sourceFilter === src.id
                      ? 'border-[#6fd0c8] bg-[#163640] text-[#e6fcff]'
                      : 'border-[#2c3b31] bg-[#162019] text-[#94a698]'
                  }`}
                >
                  {src.label} <span className="font-mono-nums opacity-75">{sourceCounts[src.id]}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <input
                type="search"
                aria-label="Search animations"
                placeholder="Search idle, walk, sword, spell, dance..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 rounded-[6px] border border-[#34443a] bg-[#0e1511] px-2 py-1 text-[11.5px] text-[#edf4e9] placeholder-[#6c7f72]"
              />
              <button
                type="button"
                aria-pressed={clipView === 'list'}
                aria-label="List view"
                title="List view"
                onClick={() => setClipView('list')}
                className={`shrink-0 rounded-[5px] border p-1 cursor-pointer ${
                  clipView === 'list'
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#2c3b31] bg-[#162019] text-[#8ea092]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={clipView === 'grid'}
                aria-label="Grid view"
                title="Grid view"
                onClick={() => setClipView('grid')}
                className={`shrink-0 rounded-[5px] border p-1 cursor-pointer ${
                  clipView === 'grid'
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#2c3b31] bg-[#162019] text-[#8ea092]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
              {CATEGORY_LABELS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={category === cat.id}
                  onClick={() => setCategory(cat.id)}
                  className={`shrink-0 rounded-[5px] border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    category === cat.id
                      ? 'border-[#5f7f4d] bg-[#243627] text-[#e8ffd4]'
                      : 'border-[#2c3b31] bg-[#162019] text-[#94a698]'
                  }`}
                >
                  {cat.label} <span className="font-mono-nums opacity-75">{counts[cat.id]}</span>
                </button>
              ))}
            </div>

            <div
              className={
                clipView === 'grid'
                  ? 'grid max-h-[280px] grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5 overflow-x-hidden overflow-y-auto pr-0.5'
                  : 'max-h-[210px] space-y-1 overflow-x-hidden overflow-y-auto pr-0.5'
              }
            >
              {filteredClips.length === 0 ? (
                <div className="col-span-2 py-3 text-center text-[11px] text-[#7f9285]">
                  No animations match this filter.
                </div>
              ) : clipView === 'grid' ? (
                filteredClips.map((item, idx) => {
                  const active =
                    item.ownIndex !== null
                      ? activeSharedKey === null && item.ownIndex === clipIndex
                      : activeSharedKey === item.key;
                  const savedInStock = stockClips.some(
                    (s) => s.entry.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
                  );
                  const loading = item.libraryId !== null && libraryLoadingKey === item.key;
                  return (
                    <div
                      key={item.key}
                      className={`relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-[7px] border p-1.5 text-[11px] transition-colors ${
                        active
                          ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                          : 'border-[#26352b] bg-[#152019] text-[#d0ded0] hover:border-[#425747]'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-1">
                        <button
                          type="button"
                          title={item.sourceLabel ? `From ${item.sourceLabel}` : item.name}
                          disabled={loading}
                          onClick={() => playCombinedClip(item)}
                          className="flex min-w-0 flex-1 items-start gap-1 pr-4 text-left font-medium cursor-pointer disabled:opacity-60"
                        >
                          {loading ? (
                            <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin text-[#9de6ef]" />
                          ) : (
                            <Play className="mt-0.5 h-3 w-3 shrink-0 text-[#8ea092]" />
                          )}
                          <span className="line-clamp-2 break-words">{item.name}</span>
                        </button>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        <span className="shrink-0 font-mono-nums text-[9.5px] text-[#789ca2]">
                          {idx + 1}. {item.durationSec > 0 ? formatClipDuration(item.durationSec) : '—'}
                        </span>
                        {item.sourceBadge && (
                          <span
                            className={`shrink-0 rounded px-1 py-0.5 text-[9px] ${
                              item.sourceBadge === 'Stock'
                                ? 'bg-[#163640] text-[#9de6ef]'
                                : item.sourceBadge === 'Library'
                                  ? 'bg-[#2a2340] text-[#c9b6ff]'
                                  : 'bg-[#1a2c22] text-[#a8d47b]'
                            }`}
                          >
                            {item.sourceBadge}
                          </span>
                        )}
                        <span className="truncate rounded bg-[#0e1511] px-1 py-0.5 text-[9px] uppercase text-[#9fb2a3]">
                          {item.category}
                        </span>
                      </div>
                      {(item.ownIndex !== null || item.libraryId !== null) && (
                        <button
                          type="button"
                          title={savedInStock ? 'Saved in Animation Stock' : 'Save to Animation Stock'}
                          aria-label={`Save ${item.name} to Animation Stock`}
                          onClick={() => {
                            if (item.ownIndex !== null) {
                              const loaded = getCachedCustomGlb(activeGlb.id);
                              const clip = loaded?.animations[item.ownIndex];
                              if (!clip) return;
                              void saveClipToAnimationStock(clip, activeGlb.name).then(() =>
                                setStockVersion((v) => v + 1),
                              );
                            } else if (item.libraryId) {
                              const meta = libraryMetaById.get(item.libraryId);
                              if (meta) void saveLibraryClipMetaToStock(meta);
                            }
                          }}
                          className={`absolute right-1 top-1 rounded bg-[#152019]/80 p-0.5 cursor-pointer ${
                            savedInStock
                              ? 'text-[#9de6ef]'
                              : 'text-[#7f9285] hover:text-[#d8efc4]'
                          }`}
                        >
                          <Bookmark className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              ) : (
                filteredClips.map((item, idx) => {
                  const active =
                    item.ownIndex !== null
                      ? activeSharedKey === null && item.ownIndex === clipIndex
                      : activeSharedKey === item.key;
                  const savedInStock = stockClips.some(
                    (s) => s.entry.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
                  );
                  return (
                    <div
                      key={item.key}
                      className={`flex w-full items-center justify-between gap-1.5 rounded-[6px] border px-2 py-1 text-[11px] transition-colors ${
                        active
                          ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                          : 'border-[#26352b] bg-[#152019] text-[#d0ded0] hover:border-[#425747]'
                      }`}
                    >
                      <button
                        type="button"
                        title={item.sourceLabel ? `From ${item.sourceLabel}` : item.name}
                        disabled={item.libraryId !== null && libraryLoadingKey === item.key}
                        onClick={() => playCombinedClip(item)}
                        className="min-w-0 flex-1 truncate py-0.5 text-left font-medium cursor-pointer disabled:opacity-60"
                      >
                        <span className="mr-1.5 font-mono-nums text-[10px] text-[#8ea092]">
                          {idx + 1}.
                        </span>
                        {item.name}
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.libraryId !== null && libraryLoadingKey === item.key ? (
                          <Loader2 className="h-3 w-3 animate-spin text-[#9de6ef]" />
                        ) : (
                          item.durationSec > 0 && (
                            <span className="font-mono-nums text-[9.5px] text-[#789ca2]">
                              {formatClipDuration(item.durationSec)}
                            </span>
                          )
                        )}
                        {item.sourceBadge && (
                          <span
                            className={`rounded px-1 py-0.5 text-[9px] ${
                              item.sourceBadge === 'Stock'
                                ? 'bg-[#163640] text-[#9de6ef]'
                                : item.sourceBadge === 'Library'
                                  ? 'bg-[#2a2340] text-[#c9b6ff]'
                                  : 'bg-[#1a2c22] text-[#a8d47b]'
                            }`}
                          >
                            {item.sourceBadge}
                          </span>
                        )}
                        <span className="rounded bg-[#0e1511] px-1.5 py-0.5 text-[9.5px] uppercase text-[#9fb2a3]">
                          {item.category}
                        </span>
                        {(item.ownIndex !== null || item.libraryId !== null) && (
                          <button
                            type="button"
                            title={savedInStock ? 'Saved in Animation Stock' : 'Save to Animation Stock'}
                            aria-label={`Save ${item.name} to Animation Stock`}
                            onClick={() => {
                              if (item.ownIndex !== null) {
                                const loaded = getCachedCustomGlb(activeGlb.id);
                                const clip = loaded?.animations[item.ownIndex];
                                if (!clip) return;
                                void saveClipToAnimationStock(clip, activeGlb.name).then(() =>
                                  setStockVersion((v) => v + 1),
                                );
                              } else if (item.libraryId) {
                                const meta = libraryMetaById.get(item.libraryId);
                                if (meta) void saveLibraryClipMetaToStock(meta);
                              }
                            }}
                            className={`rounded p-0.5 cursor-pointer ${
                              savedInStock
                                ? 'text-[#9de6ef]'
                                : 'text-[#7f9285] hover:text-[#d8efc4]'
                            }`}
                          >
                            <Bookmark className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Rig, Bounds & Scale */}
          <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
            <div>
              <label className="mb-0.5 flex justify-between text-[11px] text-[#c8d8c8]">
                <span>Character Scale</span>
                <span className="font-mono-nums text-[#a8d47b]">{glbScale.toFixed(2)}×</span>
              </label>
              <input
                type="range"
                min={0.1}
                max={4.0}
                step={0.05}
                value={glbScale}
                onChange={(e) => onChangeScale(Number(e.target.value))}
                className="w-full accent-[#a8d47b] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={showSkeleton}
                onClick={onToggleSkeleton}
                className={`inline-flex items-center justify-center gap-1 rounded-[6px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  showSkeleton
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                <Bone className="h-3 w-3" />
                <span>Skeleton</span>
              </button>
              <button
                type="button"
                aria-pressed={showCollider}
                onClick={() => setShowCollider((v) => !v)}
                className={`inline-flex items-center justify-center gap-1 rounded-[6px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  showCollider
                    ? 'border-[#6fd0c8] bg-[#163640] text-[#e6fcff]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                <Shield className="h-3 w-3" />
                <span>Collider</span>
              </button>
              <button
                type="button"
                aria-pressed={wireframe}
                onClick={onToggleWireframe}
                className={`rounded-[6px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  wireframe
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Wireframe
              </button>
              <button
                type="button"
                aria-pressed={showBounds}
                onClick={onToggleBounds}
                className={`rounded-[6px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  showBounds
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Bounds
              </button>
            </div>

            {profile && (
              <div className="space-y-2 border-t border-[#243229] pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#a7b7a7]">Profile &amp; Clip Mapping</span>
                  <button
                    type="button"
                    onClick={() => {
                      const suggested = autoSuggestClipMap(combinedClips.map((c) => c.name));
                      const next: CharacterProfile = {
                        ...profile,
                        clipMap: { ...profile.clipMap, ...suggested },
                        defaultClipName: suggested.idle ?? profile.defaultClipName,
                      };
                      setProfile(next);
                      saveCharacterProfile(next);
                    }}
                    className="inline-flex items-center gap-1 rounded-[5px] border border-[#3a4e3f] bg-[#1d2b22] px-1.5 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>Auto-Map</span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {(['humanoid', 'animal', 'npc', 'boss'] as CharacterRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        const next = { ...profile, role: r };
                        setProfile(next);
                        saveCharacterProfile(next);
                      }}
                      className={`rounded-[5px] border py-1 text-[10px] font-semibold uppercase cursor-pointer ${
                        profile.role === r
                          ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                          : 'border-[#2c3b31] bg-[#162019] text-[#8ea092]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 flex justify-between text-[10.5px] text-[#c8d8c8]">
                      <span>Collider R</span>
                      <span className="font-mono-nums text-[#6fd0c8]">
                        {profile.colliderRadius.toFixed(2)}m
                      </span>
                    </label>
                    <input
                      type="range"
                      min={0.2}
                      max={3}
                      step={0.05}
                      value={profile.colliderRadius}
                      onChange={(e) => {
                        const next = { ...profile, colliderRadius: Number(e.target.value) };
                        setProfile(next);
                        saveCharacterProfile(next);
                      }}
                      className="w-full accent-[#6fd0c8] cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 flex justify-between text-[10.5px] text-[#c8d8c8]">
                      <span>Collider H</span>
                      <span className="font-mono-nums text-[#6fd0c8]">
                        {profile.colliderHeight.toFixed(2)}m
                      </span>
                    </label>
                    <input
                      type="range"
                      min={0.6}
                      max={8}
                      step={0.1}
                      value={profile.colliderHeight}
                      onChange={(e) => {
                        const next = { ...profile, colliderHeight: Number(e.target.value) };
                        setProfile(next);
                        saveCharacterProfile(next);
                      }}
                      className="w-full accent-[#6fd0c8] cursor-pointer"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  {CHARACTER_CLIP_ROLES.map(({ id, label }) => {
                    const mappedName = profile.clipMap[id] ?? '';
                    return (
                      <div key={id} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!mappedName}
                          onClick={() => {
                            const found = combinedClips.find((c) => c.name === mappedName);
                            if (found) playCombinedClip(found);
                          }}
                          className="w-16 shrink-0 rounded-[5px] border border-[#34443a] bg-[#18231d] px-1.5 py-1 text-left text-[10px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] disabled:opacity-45 cursor-pointer"
                        >
                          {label}
                        </button>
                        <select
                          aria-label={`${label} animation`}
                          value={mappedName}
                          onChange={(e) => {
                            const val = e.target.value || undefined;
                            const nextClipMap = { ...profile.clipMap };
                            if (val) nextClipMap[id] = val;
                            else delete nextClipMap[id];
                            const next: CharacterProfile = {
                              ...profile,
                              clipMap: nextClipMap,
                              defaultClipName:
                                id === 'idle' ? (val ?? profile.defaultClipName) : profile.defaultClipName,
                            };
                            setProfile(next);
                            saveCharacterProfile(next);
                            if (val) {
                              const found = combinedClips.find((c) => c.name === val);
                              if (found?.libraryId) {
                                const meta = libraryMetaById.get(found.libraryId);
                                if (meta) void saveLibraryClipMetaToStock(meta);
                              }
                            }
                          }}
                          className="min-w-0 flex-1 rounded-[5px] border border-[#2c3b31] bg-[#0e1511] px-1.5 py-1 text-[10.5px] text-[#dbe7d7]"
                        >
                          <option value="">— Unassigned —</option>
                          {combinedClips.map((c) => (
                            <option key={c.key} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSaveToLibrary}
                className="rounded-[7px] border border-[#34443a] bg-[#18231d] py-1.5 text-[11px] font-semibold text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
              >
                Save to Library
              </button>
              <button
                type="button"
                onClick={() => {
                  if (profile) saveCharacterProfile(profile);
                  onPlaceInWorld(activeGlb.id);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#4e6656] bg-[#213022] py-1.5 text-[11px] font-semibold text-[#e8ffd4] hover:border-[#a8d47b] cursor-pointer"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Place in World</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
