import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  detectShortcutConflicts,
  filterCommands,
  normalizeShortcut,
  type EditorCommand,
} from './commandRegistry';

export interface CommandPaletteProps {
  open: boolean;
  commands: readonly EditorCommand[];
  onClose: () => void;
}

export const CommandPalette = ({ open, commands, onClose }: CommandPaletteProps) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const conflicts = useMemo(() => detectShortcutConflicts(commands), [commands]);
  const filtered = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIndex]);

  if (!open) return null;

  const execute = (cmd: EditorCommand | undefined) => {
    if (!cmd || cmd.disabled) return;
    onClose();
    cmd.run();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      execute(filtered[selectedIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="flex max-h-[68vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[12px] border border-[#3c5142] bg-[#131d17] shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-center gap-2 border-b border-[#2c3b31] px-3 py-2.5">
          <input
            ref={inputRef}
            type="search"
            aria-label="Search commands"
            placeholder="Type a command or workspace…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            className="w-full bg-transparent text-[13px] text-[#edf4e9] placeholder-[#6e8275] focus:outline-none"
          />
          {conflicts.size > 0 && (
            <span
              title="Duplicate shortcut detected in registry"
              className="shrink-0 rounded-[4px] border border-[#6e5525] bg-[#292112] px-1.5 py-0.5 text-[10px] font-medium text-[#f0c96a]"
            >
              {conflicts.size} conflict{conflicts.size > 1 ? 's' : ''}
            </span>
          )}
          <kbd className="shrink-0 rounded-[4px] border border-[#34443a] bg-[#0e1511] px-1.5 py-0.5 font-mono-nums text-[10px] text-[#8fa093]">
            Esc
          </kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-[12px] text-[#7f9285]">
              No matching commands.
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              const norm = normalizeShortcut(cmd.shortcut);
              const hasConflict = norm ? conflicts.has(norm) : false;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={cmd.disabled}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(cmd)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left text-[12px] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                    isSelected
                      ? 'bg-[#263829] text-[#e8ffd4]'
                      : 'text-[#dbe7d7] hover:bg-[#1a261e]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded-[4px] border border-[#2c3b31] bg-[#0e1511] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#8ea092]">
                      {cmd.category}
                    </span>
                    <span className="truncate font-medium">{cmd.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {hasConflict && (
                      <span className="text-[10px] text-[#f0c96a]" title="Shortcut conflict">
                        !
                      </span>
                    )}
                    {cmd.shortcut && (
                      <kbd className="rounded-[4px] border border-[#34443a] bg-[#0e1511] px-1.5 py-0.5 font-mono-nums text-[10px] text-[#9fb2a3]">
                        {cmd.shortcut}
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
