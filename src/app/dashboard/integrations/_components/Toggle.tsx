'use client';

export function Toggle({ enabled, onChange }: { enabled: boolean; onChange: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={enabled}
      onClick={onChange}
      className={`relative inline-flex h-[22px] w-[40px] flex-shrink-0 items-center rounded-full
        transition-all duration-300 cursor-pointer
        ${enabled ? 'bg-[#005AE3] shadow-[0_0_8px_rgba(0,90,227,0.35)]' : 'bg-zinc-600/70'}`}
    >
      <span className={`pointer-events-none inline-block h-[16px] w-[16px] rounded-full bg-white
        shadow-md transform transition-transform duration-300
        ${enabled ? 'translate-x-[21px]' : 'translate-x-[3px]'}`} />
    </button>
  );
}
