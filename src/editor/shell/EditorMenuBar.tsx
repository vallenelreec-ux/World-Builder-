import { useEffect, useRef, useState } from 'react';

export interface EditorMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect?: () => void;
}

export interface EditorMenuGroup {
  id: string;
  label: string;
  items: EditorMenuItem[];
}

export interface EditorMenuBarProps {
  menus: EditorMenuGroup[];
  projectName: string;
  saveLabel: string;
  isDirty: boolean;
}

const menuButtonBase =
  'rounded-[6px] px-2.5 py-1 text-[12px] font-medium text-[#cddcc9] transition-colors hover:bg-[#223026] hover:text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b] cursor-pointer';

export const EditorMenuBar = ({ menus, projectName, saveLabel, isDirty }: EditorMenuBarProps) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openId) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpenId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openId]);

  return (
    <div
      ref={rootRef}
      className="flex h-9 shrink-0 items-center gap-1 border-b border-[#34443a] bg-[#0d1410] px-2"
    >
      <div className="mr-2 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[#a8d47b] text-[11px] font-black text-[#142012]">
          IW
        </span>
        <span className="hidden text-[12px] font-semibold tracking-tight text-[#edf4e9] sm:block">
          Island World Studio
        </span>
      </div>

      {menus.map((menu) => {
        const isOpen = openId === menu.id;
        return (
          <div key={menu.id} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpenId((current) => (current === menu.id ? null : menu.id))}
              onMouseEnter={() => {
                if (openId) setOpenId(menu.id);
              }}
              className={`${menuButtonBase} ${isOpen ? 'bg-[#223026] text-[#edf4e9]' : ''}`}
            >
              {menu.label}
            </button>
            {isOpen && (
              <div
                role="menu"
                aria-label={menu.label}
                className="absolute left-0 top-[calc(100%+4px)] z-50 min-w-[236px] rounded-[8px] border border-[#3c5142] bg-[#18231d] p-1 shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
              >
                {menu.items.map((item) => (
                  <div key={item.id}>
                    {item.separatorBefore && <div className="my-1 h-px bg-[#2a3a30]" />}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        if (item.disabled) return;
                        setOpenId(null);
                        item.onSelect?.();
                      }}
                      className="flex w-full items-center justify-between gap-6 rounded-[5px] px-2.5 py-1.5 text-left text-[12px] text-[#dbe7d7] transition-colors hover:bg-[#25352a] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      <span className="w-3 shrink-0 text-[#a8d47b]">{item.checked ? '✓' : ''}</span>
                      <span className="flex-1">{item.label}</span>
                      {item.shortcut && (
                        <span className="font-mono-nums text-[10.5px] text-[#8fa093]">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="ml-auto flex min-w-0 items-center gap-2 pl-2">
        <span className="hidden max-w-[280px] truncate text-[11.5px] text-[#a7b7a7] md:block">
          {projectName}
        </span>
      </div>
    </div>
  );
};
