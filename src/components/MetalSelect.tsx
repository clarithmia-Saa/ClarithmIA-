import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export type MetalSelectOption = { value: string; label: string };
type Props = {
  value: string;
  options: MetalSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
};

export default function MetalSelect({ value, options, onChange, ariaLabel, className = '', disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 180, placement: 'bottom' as 'bottom' | 'top' });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, [open]);

  const toggle = () => {
    if (disabled) return;
    if (!open) {
      const rect = rootRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.max(rect.width, 180);
        const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
        const estimatedHeight = Math.min(options.length * 42 + 10, 260);
        const below = window.innerHeight - rect.bottom - 14;
        const placement = below < Math.min(estimatedHeight, 150) && rect.top > below ? 'top' : 'bottom';
        const top = placement === 'bottom'
          ? Math.min(rect.bottom + 7, window.innerHeight - estimatedHeight - 12)
          : Math.max(12, rect.top - estimatedHeight - 7);
        setPosition({ top, left, width, placement });
      }
    }
    setOpen((current) => !current);
  };

  const choose = (next: string) => { onChange(next); setOpen(false); };

  return (
    <div className={`metal-select ${className}`} ref={rootRef}>
      <button type="button" className="metal-select-trigger" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={toggle}>
        <span>{selected?.label ?? value}</span>
        <ChevronDown size={14} className={open ? 'metal-select-chevron open' : 'metal-select-chevron'} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          className={`metal-select-menu ${position.placement}`}
          style={{ position: 'fixed', top: position.top, left: position.left, width: position.width }}
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((option, index) => (
            <button
              type="button"
              role="option"
              aria-selected={value === option.value}
              className={value === option.value ? 'metal-select-option selected' : 'metal-select-option'}
              key={option.value}
              onClick={() => choose(option.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') { event.preventDefault(); menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[Math.min(index + 1, options.length - 1)]?.focus(); }
                if (event.key === 'ArrowUp') { event.preventDefault(); menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[Math.max(index - 1, 0)]?.focus(); }
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(option.value); }
              }}
            >
              <span>{option.label}</span>
              {value === option.value && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}
