export interface EditorCommand {
  id: string;
  label: string;
  category: 'File' | 'Edit' | 'View' | 'Workspace' | 'Dock' | 'Camera' | 'World';
  shortcut?: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
}

export function normalizeShortcut(shortcut: string | undefined): string {
  if (!shortcut) return '';
  return shortcut
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace('cmd/ctrl', 'mod')
    .replace('ctrl/cmd', 'mod')
    .replace('ctrl', 'mod')
    .replace('cmd', 'mod');
}

export function detectShortcutConflicts(
  commands: readonly EditorCommand[],
): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const cmd of commands) {
    const norm = normalizeShortcut(cmd.shortcut);
    if (!norm) continue;
    const list = byKey.get(norm);
    if (list) {
      list.push(cmd.id);
    } else {
      byKey.set(norm, [cmd.id]);
    }
  }
  const conflicts = new Map<string, string[]>();
  for (const [key, ids] of byKey.entries()) {
    if (ids.length > 1) {
      conflicts.set(key, ids);
    }
  }
  return conflicts;
}

export function filterCommands(
  commands: readonly EditorCommand[],
  query: string,
): EditorCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  return commands.filter((cmd) => {
    if (cmd.label.toLowerCase().includes(q)) return true;
    if (cmd.category.toLowerCase().includes(q)) return true;
    if (cmd.shortcut && cmd.shortcut.toLowerCase().includes(q)) return true;
    if (cmd.keywords?.some((kw) => kw.toLowerCase().includes(q))) return true;
    return false;
  });
}
