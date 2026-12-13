import { buildZipBytes, crc32Bytes, readZipEntries, type ZipInputFile } from '../core/ZipArchive';
import { WORLD_FORMAT_VERSION, WORLD_PROJECT_FORMAT, type WorldProject } from '../types/world';
import { ensureWorldLayers } from '../world/WorldLayers';

export const NATIVE_ARCHIVE_FORMAT = 'island-world-native-archive-v1' as const;
export const NATIVE_JSON_BUNDLE_FORMAT = 'island-world-native-json-v1' as const;

export interface NativeArchiveChunkEntry {
  key: string;
  file: string;
  byteLength: number;
  crc32: number;
}

export interface NativeArchiveManifest {
  format: typeof NATIVE_ARCHIVE_FORMAT;
  projectFormat: typeof WORLD_PROJECT_FORMAT;
  formatVersion: typeof WORLD_FORMAT_VERSION;
  projectId: string;
  projectName: string;
  exportedAt: string;
  chunkCount: number;
  totalChunkBytes: number;
  chunks: NativeArchiveChunkEntry[];
}

export interface NativeProjectExportResult {
  filename: string;
  manifest: NativeArchiveManifest;
  files: ZipInputFile[];
  zipBytes: Uint8Array;
}

export interface NativeProjectImportResult {
  project: WorldProject;
  chunkBuffers: Record<string, ArrayBuffer>;
  manifest?: NativeArchiveManifest;
}

export interface NativeProjectJsonBundle {
  format: typeof NATIVE_JSON_BUNDLE_FORMAT;
  exportedAt: string;
  project: WorldProject;
  chunksBase64: Record<string, string>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function sanitizeExportSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'island-world';
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out.buffer;
}

function assertValidWorldProject(raw: unknown): WorldProject {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid WorldProject payload: expected JSON object.');
  }
  const candidate = raw as Partial<WorldProject>;
  if (candidate.format !== WORLD_PROJECT_FORMAT || candidate.formatVersion !== WORLD_FORMAT_VERSION) {
    throw new Error(
      `Unsupported project format "${String(candidate.format)}" v${String(candidate.formatVersion)}. Expected "${WORLD_PROJECT_FORMAT}" v${WORLD_FORMAT_VERSION}.`,
    );
  }
  if (!candidate.metadata || typeof candidate.metadata.id !== 'string' || !candidate.metadata.id.trim()) {
    throw new Error('Invalid WorldProject: missing metadata.id.');
  }
  if (
    !candidate.settings ||
    !Number.isFinite(candidate.settings.width) ||
    !Number.isFinite(candidate.settings.length) ||
    !Number.isFinite(candidate.settings.cellSize) ||
    !Number.isFinite(candidate.settings.chunkSize)
  ) {
    throw new Error('Invalid WorldProject: corrupted world settings.');
  }
  if (!candidate.terrain || !Array.isArray(candidate.terrain.chunks)) {
    throw new Error('Invalid WorldProject: missing terrain.chunks metadata.');
  }
  if (!Array.isArray(candidate.islands) || !Array.isArray(candidate.placements)) {
    throw new Error('Invalid WorldProject: missing islands or placements arrays.');
  }
  const cloned = JSON.parse(JSON.stringify(candidate)) as WorldProject;
  cloned.layers = ensureWorldLayers(cloned.layers);
  return cloned;
}

/**
 * Exports a complete editable V8 WorldProject plus lossless binary chunk height buffers
 * into a standalone ZIP archive (`.iwproj.zip`). Zero Three.js or UI dependencies.
 */
export function exportNativeProjectArchive(
  project: WorldProject,
  chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
  options?: { exportedAt?: string },
): NativeProjectExportResult {
  const clonedProject = JSON.parse(JSON.stringify(project)) as WorldProject;
  clonedProject.layers = ensureWorldLayers(clonedProject.layers);
  const exportedAt = options?.exportedAt ?? new Date().toISOString();

  const sortedChunkKeys = Object.keys(chunkBuffers).sort((a, b) => a.localeCompare(b));
  const files: ZipInputFile[] = [];
  const chunkEntries: NativeArchiveChunkEntry[] = [];
  let totalChunkBytes = 0;

  for (const key of sortedChunkKeys) {
    const buf = chunkBuffers[key];
    if (!(buf instanceof ArrayBuffer)) continue;
    const rawBytes = new Uint8Array(buf.slice(0));
    const filePath = `terrain/chunks/${key}.bin`;
    const crc32 = crc32Bytes(rawBytes);
    chunkEntries.push({
      key,
      file: filePath,
      byteLength: rawBytes.byteLength,
      crc32,
    });
    totalChunkBytes += rawBytes.byteLength;
    files.push({
      name: filePath,
      data: rawBytes,
    });
  }

  const manifest: NativeArchiveManifest = {
    format: NATIVE_ARCHIVE_FORMAT,
    projectFormat: WORLD_PROJECT_FORMAT,
    formatVersion: WORLD_FORMAT_VERSION,
    projectId: clonedProject.metadata.id,
    projectName: clonedProject.metadata.name,
    exportedAt,
    chunkCount: chunkEntries.length,
    totalChunkBytes,
    chunks: chunkEntries,
  };

  files.unshift(
    {
      name: 'native-manifest.json',
      data: encoder.encode(JSON.stringify(manifest, null, 2)),
    },
    {
      name: 'project.json',
      data: encoder.encode(JSON.stringify(clonedProject, null, 2)),
    },
  );

  const zipBytes = buildZipBytes(files);
  const slug = sanitizeExportSlug(clonedProject.metadata.name);

  return {
    filename: `${slug}.iwproj.zip`,
    manifest,
    files,
    zipBytes,
  };
}

export function exportNativeProjectJsonBundle(
  project: WorldProject,
  chunkBuffers: Readonly<Record<string, ArrayBuffer>>,
  options?: { exportedAt?: string },
): { filename: string; bundle: NativeProjectJsonBundle; json: string } {
  const clonedProject = JSON.parse(JSON.stringify(project)) as WorldProject;
  clonedProject.layers = ensureWorldLayers(clonedProject.layers);
  const chunksBase64: Record<string, string> = {};
  for (const key of Object.keys(chunkBuffers).sort((a, b) => a.localeCompare(b))) {
    const buf = chunkBuffers[key];
    if (buf instanceof ArrayBuffer) {
      chunksBase64[key] = uint8ToBase64(new Uint8Array(buf));
    }
  }
  const bundle: NativeProjectJsonBundle = {
    format: NATIVE_JSON_BUNDLE_FORMAT,
    exportedAt: options?.exportedAt ?? new Date().toISOString(),
    project: clonedProject,
    chunksBase64,
  };
  const slug = sanitizeExportSlug(clonedProject.metadata.name);
  return {
    filename: `${slug}.iwproj.json`,
    bundle,
    json: JSON.stringify(bundle, null, 2),
  };
}

export function importNativeProjectArchive(input: ArrayBuffer | Uint8Array): NativeProjectImportResult {
  const entries = readZipEntries(input);
  const manifestBytes = entries.get('native-manifest.json');
  const projectBytes = entries.get('project.json');
  if (!manifestBytes || !projectBytes) {
    throw new Error('Invalid native archive: missing native-manifest.json or project.json.');
  }

  const manifest = JSON.parse(decoder.decode(manifestBytes)) as NativeArchiveManifest;
  if (manifest.format !== NATIVE_ARCHIVE_FORMAT) {
    throw new Error(`Unsupported native archive format "${String(manifest.format)}".`);
  }

  const project = assertValidWorldProject(JSON.parse(decoder.decode(projectBytes)));
  const chunkBuffers: Record<string, ArrayBuffer> = {};

  for (const chunkEntry of manifest.chunks || []) {
    const bin = entries.get(chunkEntry.file);
    if (!bin) {
      throw new Error(`Missing terrain chunk binary "${chunkEntry.file}" in native archive.`);
    }
    if (bin.byteLength !== chunkEntry.byteLength) {
      throw new Error(
        `Chunk "${chunkEntry.key}" byte length mismatch (expected ${chunkEntry.byteLength}, got ${bin.byteLength}).`,
      );
    }
    const actualCrc = crc32Bytes(bin);
    if (actualCrc !== chunkEntry.crc32) {
      throw new Error(`Chunk "${chunkEntry.key}" checksum mismatch.`);
    }
    const copy = new Uint8Array(bin.byteLength);
    copy.set(bin);
    chunkBuffers[chunkEntry.key] = copy.buffer;
  }

  return { project, chunkBuffers, manifest };
}

export function importNativeProjectFromBytesOrText(
  raw: ArrayBuffer | Uint8Array | string,
): NativeProjectImportResult {
  if (typeof raw === 'string') {
    return importNativeProjectJsonText(raw);
  }
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  // Check PK\x03\x04 ZIP magic header
  if (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return importNativeProjectArchive(bytes);
  }
  return importNativeProjectJsonText(decoder.decode(bytes));
}

export function importNativeProjectJsonText(text: string): NativeProjectImportResult {
  const parsed = JSON.parse(text) as unknown;
  if (parsed && typeof parsed === 'object' && (parsed as Partial<NativeProjectJsonBundle>).format === NATIVE_JSON_BUNDLE_FORMAT) {
    const bundle = parsed as NativeProjectJsonBundle;
    const project = assertValidWorldProject(bundle.project);
    const chunkBuffers: Record<string, ArrayBuffer> = {};
    for (const [key, b64] of Object.entries(bundle.chunksBase64 || {})) {
      if (typeof b64 === 'string') {
        chunkBuffers[key] = base64ToArrayBuffer(b64);
      }
    }
    return { project, chunkBuffers };
  }
  const project = assertValidWorldProject(parsed);
  return { project, chunkBuffers: {} };
}
