import { useEffect, type ReactNode } from 'react';

interface ModalProps {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
}

export default function Modal({ title, eyebrow, onClose, children }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-end justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:items-center"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="viewfinder max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-panel p-5 shadow-2xl shadow-black/60"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className="vf-b" />
        {eyebrow && (
          <p className="font-mono text-[10px] tracking-[0.25em] text-gold">{eyebrow}</p>
        )}
        <h2 className="mb-4 mt-0.5 text-lg font-medium text-chalk">{title}</h2>
        {children}
      </div>
    </div>
  );
}
