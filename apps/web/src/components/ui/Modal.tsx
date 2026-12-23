import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  maxWidthClass?: string;
  children: ReactNode;
  closeLabel?: string;
  hideCloseButton?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  maxWidthClass = 'max-w-md',
  children,
  closeLabel = 'Fechar',
  hideCloseButton = false,
}: ModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCloseRef.current) {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && containerRef.current) {
        const focusables = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-4 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onCloseRef.current) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal-enter w-full ${maxWidthClass} max-w-full rounded-2xl glass-panel border border-rose-500/35 p-5 sm:p-6 shadow-2xl relative my-auto max-h-[92vh] overflow-y-auto`}
      >
        <div className="absolute top-0 left-0 right-0 h-1 rounded-t-2xl bg-gradient-to-r from-transparent via-crimson-400 to-transparent" />
        {(title || (onClose && !hideCloseButton)) && (
          <div className="flex items-center justify-between gap-3 mb-4">
            {title ? (
              <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
                {title}
              </h2>
            ) : (
              <span />
            )}
            {onClose && !hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="p-1.5 rounded-lg bg-obsidian-950 border border-slate-700 text-slate-400 hover:text-white transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
