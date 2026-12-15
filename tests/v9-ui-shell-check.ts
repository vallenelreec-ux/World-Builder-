import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EDITOR_LAYOUT,
  EDITOR_LAYOUT_LIMITS,
  EDITOR_LAYOUT_PRESETS,
  EDITOR_LAYOUT_STORAGE_KEY,
  getEditorLayoutPreset,
  sanitizeEditorLayout,
} from '../src/editor/shell/editorLayout';
import {
  detectShortcutConflicts,
  filterCommands,
  normalizeShortcut,
  type EditorCommand,
} from '../src/editor/shell/commandRegistry';
import {
  clearDiagnosticLogs,
  getDiagnosticLogs,
  pushDiagnosticLog,
  subscribeDiagnosticLogs,
} from '../src/editor/shell/editorDiagnosticsLog';
import { getSceneSelectionTypeLabel } from '../src/editor/shell/selectionModel';

const t0 = performance.now();

// 1. Storage key & layout sanitization
assert.equal(EDITOR_LAYOUT_STORAGE_KEY, 'iwstudio-v9-editor-layout-v1');
const sanitizedBad = sanitizeEditorLayout({
  leftDockWidth: 99999,
  rightDockWidth: -50,
  bottomDockHeight: 9999,
  bottomDockTab: 'nonexistent',
  leftDockView: 'assets',
  rightDockTab: 'invalid',
});
assert.equal(sanitizedBad.leftDockWidth, EDITOR_LAYOUT_LIMITS.leftDockWidth.max);
assert.equal(sanitizedBad.rightDockWidth, EDITOR_LAYOUT_LIMITS.rightDockWidth.min);
assert.equal(sanitizedBad.bottomDockHeight, EDITOR_LAYOUT_LIMITS.bottomDockHeight.max);
assert.equal(sanitizedBad.bottomDockTab, DEFAULT_EDITOR_LAYOUT.bottomDockTab);
assert.equal(sanitizedBad.leftDockView, 'assets');
assert.equal(sanitizedBad.rightDockTab, DEFAULT_EDITOR_LAYOUT.rightDockTab);

for (const tab of ['performance', 'console', 'history', 'jobs', 'assets', 'world', 'shortcuts'] as const) {
  assert.equal(sanitizeEditorLayout({ bottomDockTab: tab }).bottomDockTab, tab);
}

assert.equal(EDITOR_LAYOUT_PRESETS.length, 5);
assert.equal(getEditorLayoutPreset('asset-work').leftDockView, 'assets');

// 2. Command registry filtering & conflict detection
const noop = () => {};
const sampleCommands: EditorCommand[] = [
  { id: 'a', label: 'Save World', category: 'File', shortcut: 'Ctrl+S', run: noop },
  { id: 'b', label: 'Undo World', category: 'Edit', shortcut: 'Ctrl + Z', run: noop },
  { id: 'c', label: 'Dup Undo', category: 'Edit', shortcut: 'ctrl+z', run: noop },
];
assert.equal(normalizeShortcut('Ctrl + Z'), 'mod+z');
const conflicts = detectShortcutConflicts(sampleCommands);
assert.equal(conflicts.size, 1);
assert.deepEqual(conflicts.get('mod+z'), ['b', 'c']);
assert.equal(filterCommands(sampleCommands, 'save').length, 1);
assert.equal(filterCommands(sampleCommands, 'edit').length, 2);

// 3. Diagnostics ring buffer
clearDiagnosticLogs();
let notifyCount = 0;
const unsub = subscribeDiagnosticLogs(() => {
  notifyCount += 1;
});
for (let i = 0; i < 210; i += 1) {
  pushDiagnosticLog('info', 'test', `msg-${i}`);
}
unsub();
const logs = getDiagnosticLogs();
assert.equal(logs.length, 200);
assert.equal(logs[0]?.message, 'msg-10');
assert.equal(notifyCount, 210);
clearDiagnosticLogs();
assert.equal(getDiagnosticLogs().length, 0);

// 4. Selection labels & Single WebGLRenderer invariant
assert.equal(getSceneSelectionTypeLabel('world-island'), 'World island');
const srcRoot = path.resolve(process.cwd(), 'src');
const rendererFiles: string[] = [];
const walk = (dir: string) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes('new THREE.WebGLRenderer')) {
        rendererFiles.push(path.relative(process.cwd(), full));
      }
    }
  }
};
walk(srcRoot);
assert.deepEqual(rendererFiles, ['src/engine/LabViewportController.ts']);

const elapsedMs = (performance.now() - t0).toFixed(2);
console.log(
  JSON.stringify(
    {
      status: 'PASS',
      elapsedMs,
      layoutPresets: EDITOR_LAYOUT_PRESETS.length,
      rendererFiles,
      diagnosticsMaxEntries: 200,
    },
    null,
    2,
  ),
);
