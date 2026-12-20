import { useToasts } from '../../store/RoomContext';

export function ToastStack() {
  const { toasts } = useToasts();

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
            ? 'border-red-500/60 text-red-100'
            : toast.tone === 'warning'
              ? 'border-sky-400/50 text-sky-100'
              : 'border-rose-500/50 text-rose-100';
        const dotClass =
          toast.tone === 'error'
            ? 'bg-red-400'
            : toast.tone === 'warning'
              ? 'bg-sky-300'
              : 'bg-crimson-400';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl bg-obsidian-800/95 backdrop-blur-sm border ${toneClasses} text-xs sm:text-sm font-medium shadow-2xl`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
            <span className="break-words">{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
}
