import React from 'react';

interface ViewportOverlayProps {
  isDraggingGlb?: boolean;
  toastMessage: string | null;
  contextLost: boolean;
}

export const ViewportOverlay: React.FC<ViewportOverlayProps> = ({
  isDraggingGlb = false,
  toastMessage,
  contextLost,
}) => {
  return (
    <>
      <div
        className={`pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-[8px] bg-[#d8efc4] px-3 py-2 text-[13px] font-medium text-[#142012] transition-opacity duration-200 ${
          toastMessage ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {toastMessage || ''}
      </div>

      {isDraggingGlb && (
        <div className="pointer-events-none absolute inset-4 z-10 flex items-center justify-center rounded-[14px] border-2 border-dashed border-[#a8d47b] bg-[#101913]/85">
          <div className="rounded-[10px] border border-[#34443a] bg-[#18231d] px-5 py-3 text-center">
            <div className="text-[15px] font-bold text-[#e8ffd4]">Drop .GLB / .GLTF to Inspect</div>
            <div className="mt-0.5 text-[12px] text-[#a7b7a7]">
              Imports into GLB Viewer &amp; makes it ready to place on any Island
            </div>
          </div>
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#101713]/95 p-6 text-center">
          <div className="max-w-sm rounded-[10px] border border-[#34443a] bg-[#18231d] p-5">
            <h2 className="mb-2 text-[16px] font-bold text-[#edf4e9]">WebGL Context Interrupted</h2>
            <p className="text-[13px] text-[#a7b7a7]">
              Waiting for GPU context restoration. Reload the viewport if the graphics driver stays suspended.
            </p>
          </div>
        </div>
      )}
    </>
  );
};
