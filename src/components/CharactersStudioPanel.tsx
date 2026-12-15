import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bone, Pause, Play, Repeat, Share2, Upload } from 'lucide-react';
import * as THREE from 'three';
import {
  buildCategorizedAnimationList,
  categorizeAnimationName,
  filterCategorizedAnimations,
  formatClipDuration,
  type AnimationCategory,
} from '../characters/animationCatalog';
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
  onSaveToLibrary,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AnimationCategory>('all');
  const [includeShared, setIncludeShared] = useState(true);
  const [activeSharedKey, setActiveSharedKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ time: number; duration: number }>({ time: 0, duration: 0 });

  const activeGlb = customGlbs.find((g) => g.id === activeGlbId) ?? null;

  useEffect(() => {
    setActiveSharedKey(null);
  }, [activeGlbId]);

  const compatibleSharedClips = useMemo<SharedAnimationEntry[]>(() => {
    if (!activeGlbId) return [];
    const activeLoaded = getCachedCustomGlb(activeGlbId);
    if (!activeLoaded) return [];
    const targetNodes = collectSkeletonNodeNames(activeLoaded.scene);
    const seenNames = new Set<string>(
      (activeGlb?.animations ?? []).map((n) => n.trim().toLowerCase()),
    );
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
        if (isClipCompatibleWithSkeleton(targetNodes, clip)) {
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
  }, [activeGlbId, activeGlb, customGlbs]);

  const hasAnyPlayableClip =
    (activeGlb?.animations.length ?? 0) > 0 || (includeShared && compatibleSharedClips.length > 0);

  useEffect(() => {
    setProgress(getAnimationProgress());
    if (!animPlaying || !activeGlb || !hasAnyPlayableClip) return;
    let raf = 0;
    const step = () => {
      setProgress(getAnimationProgress());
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
    const own = categorized.map((c) => ({
      key: `own:${c.index}`,
      ownIndex: c.index as number | null,
      name: c.name,
      category: c.category,
      sharedFrom: null as string | null,
      clip: null as THREE.AnimationClip | null,
    }));
    if (!includeShared) return own;
    const extra = compatibleSharedClips.map((s) => ({
      key: s.key,
      ownIndex: null as number | null,
      name: s.name,
      category: categorizeAnimationName(s.name),
      sharedFrom: s.sourceGlbName,
      clip: s.clip,
    }));
    return [...own, ...extra];
  }, [categorized, includeShared, compatibleSharedClips]);

  const counts = useMemo(() => {
    const map: Record<AnimationCategory, number> = {
      all: combinedClips.length,
      locomotion: 0,
      combat: 0,
      magic: 0,
      reaction: 0,
      emote: 0,
      other: 0,
    };
    for (const item of combinedClips) {
      map[item.category] += 1;
    }
    return map;
  }, [combinedClips]);

  const filteredClips = useMemo(
    () =>
      filterCategorizedAnimations(
        combinedClips.map((c, idx) => ({ index: idx, name: c.name, category: c.category })),
        query,
        category,
      ).map((item) => combinedClips[item.index]),
    [combinedClips, query, category],
  );

  return (
    <div className="space-y-3 text-[12px]">
      {/* Character GLB Import & Picker */}
      <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9fb2a3]">
            Characters &amp; Animals
          </span>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-[6px] border border-[#4e6656] bg-[#213022] px-2 py-1 text-[11px] font-semibold text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
          >
            <Upload className="h-3 w-3" />
            <span>Import .GLB</span>
          </button>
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
        </div>

        {customGlbs.length === 0 ? (
          <div className="rounded-[7px] border border-dashed border-[#2c3b31] bg-[#152019] p-3 text-center text-[11.5px] text-[#8ea092]">
            Import a character or animal <span className="text-[#cde3bd]">.GLB</span> to inspect its rig and animations.
          </div>
        ) : (
          <select
            aria-label="Active character GLB"
            value={activeGlbId ?? ''}
            onChange={(e) => onSelectGlb(e.target.value)}
            className="w-full rounded-[6px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[11.5px] font-medium text-[#edf4e9] cursor-pointer"
          >
            {customGlbs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.animations.length} anims · {g.triangles.toLocaleString()} tris)
              </option>
            ))}
          </select>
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

          {/* Animation Browser (30+ clips + Shared Skeleton Clips) */}
          <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#a7b7a7]">
                Animations ({combinedClips.length})
              </span>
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

            <input
              type="search"
              aria-label="Search animations"
              placeholder="Search idle, walk, attack, cast..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-[6px] border border-[#34443a] bg-[#0e1511] px-2 py-1 text-[11.5px] text-[#edf4e9] placeholder-[#6c7f72]"
            />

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

            <div className="max-h-[210px] space-y-1 overflow-y-auto pr-0.5">
              {filteredClips.length === 0 ? (
                <div className="py-3 text-center text-[11px] text-[#7f9285]">
                  No animations match this filter.
                </div>
              ) : (
                filteredClips.map((item, idx) => {
                  const active =
                    item.ownIndex !== null
                      ? activeSharedKey === null && item.ownIndex === clipIndex
                      : activeSharedKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.sharedFrom ? `Shared from ${item.sharedFrom}` : item.name}
                      onClick={() => {
                        if (item.ownIndex !== null) {
                          setActiveSharedKey(null);
                          onChangeClipIndex(item.ownIndex);
                        } else if (item.clip) {
                          setActiveSharedKey(item.key);
                          onPlayExternalClip(item.clip);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-[6px] border px-2 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                          : 'border-[#26352b] bg-[#152019] text-[#d0ded0] hover:border-[#425747]'
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium">
                        <span className="mr-1.5 font-mono-nums text-[10px] text-[#8ea092]">
                          {idx + 1}.
                        </span>
                        {item.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.sharedFrom && (
                          <span className="rounded bg-[#1a2c22] px-1 py-0.5 text-[9px] text-[#a8d47b]">
                            Shared
                          </span>
                        )}
                        <span className="rounded bg-[#0e1511] px-1.5 py-0.5 text-[9.5px] uppercase text-[#9fb2a3]">
                          {item.category}
                        </span>
                      </div>
                    </button>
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

            <div className="grid grid-cols-3 gap-1.5">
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
                aria-pressed={wireframe}
                onClick={onToggleWireframe}
                className={`rounded-[6px] border py-1.5 text-[11px] font-medium cursor-pointer ${
                  wireframe
                    ? 'border-[#a8d47b] bg-[#243827] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Wire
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

            <button
              type="button"
              onClick={onSaveToLibrary}
              className="w-full rounded-[7px] border border-[#4e6656] bg-[#213022] py-1.5 text-[11.5px] font-semibold text-[#e8ffd4] hover:border-[#a8d47b] cursor-pointer"
            >
              Save Character to Library
            </button>
          </div>
        </>
      )}
    </div>
  );
};
