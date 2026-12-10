import { useRoom } from '../../store/RoomContext';

export function ToastStack() {
  const { toasts } = useRoom();

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const toneClasses =
          toast.tone === 'error'
            ? 'border-red-500/50 text-red-200'
            : toast.tone === 'warning'
              ? 'border-amber-400/50 text-amber-200'
              : 'border-emerald-500/45 text-emerald-200';
        const dotClass =
          toast.tone === 'error'
            ? 'bg-red-400'
            : toast.tone === 'warning'
              ? 'bg-amber-400'
              : 'bg-doom-400';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl bg-obsidian-800/95 backdrop-blur-md border ${toneClasses} text-xs sm:text-sm font-medium shadow-2xl`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
            <span className="break-words">{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
}
