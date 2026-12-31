import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="backdrop-fade-in fixed inset-0 bg-black/65"
      />

      {/* Sheet */}
      <div className="sheet-slide-up relative z-10 w-full max-h-[85dvh] rounded-t-3xl border-t border-[#243248] bg-[#09101E] text-[#E7ECF2] shadow-2xl flex flex-col overflow-hidden">
        {/* Handle bar */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-[#33465E]" aria-hidden="true" />
        </div>

        {/* Sheet header */}
        <div className="px-4 pb-3 flex items-start justify-between gap-3 border-b border-[#1A2538] shrink-0">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-medium text-[#F5EFE0] leading-tight truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#8EA2BF] mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-full text-[#9BB0CB] hover:text-white active:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain commons-scroll px-4 py-4 space-y-4">
          {children}
        </div>

        {/* Optional pinned footer */}
        {footer && (
          <div className="shrink-0 border-t border-[#1A2538] bg-[#070C17] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
        {!footer && <div className="shrink-0 pb-safe" />}
      </div>
    </div>
  );
};
