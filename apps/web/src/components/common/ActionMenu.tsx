import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface ActionItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void | Promise<unknown>;
  /** Rojo y con confirmación (p. ej. eliminar). */
  danger?: boolean;
  /** Texto de la confirmación; si existe, la acción pide «¿Seguro?» antes de ejecutarse. */
  confirm?: string;
  hidden?: boolean;
}

type Props = {
  label: string;
  items: ActionItem[];
  /** Clases del botón «⋯» (para mostrarlo solo al pasar el ratón en escritorio, etc.). */
  buttonClassName?: string;
  align?: 'left' | 'right';
  /** Hacia dónde se abre (al pie de un panel conviene hacia arriba). */
  direction?: 'down' | 'up';
};

/** Menú «⋯» con acciones; las peligrosas piden confirmación dentro del propio menú. */
export default function ActionMenu({ label, items, buttonClassName = '', align = 'right', direction = 'down' }: Props) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<ActionItem | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setConfirming(null);
  };

  const run = async (item: ActionItem) => {
    if (item.confirm && confirming !== item) {
      setConfirming(item);
      return;
    }
    setBusy(true);
    try {
      await item.onSelect();
      close();
    } finally {
      setBusy(false);
    }
  };

  const visible = items.filter((i) => !i.hidden);

  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`rounded p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 ${buttonClassName}`}
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-50 w-60 rounded-lg bg-white p-1.5 shadow-lg ring-1 ring-gray-200 ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${direction === 'up' ? 'bottom-9' : 'top-9'}`}
        >
          {confirming ? (
            <div className="p-2">
              <p className="text-sm text-gray-800">{confirming.confirm}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(confirming)}
                  className="flex-1 rounded-md bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {busy ? 'Un momento…' : confirming.label}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            visible.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void run(item)}
                  className={`flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm ${
                    item.danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-800 hover:bg-gray-100'
                  }`}
                >
                  {Icon && <Icon className="h-4 w-4 shrink-0" />}
                  {item.label}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
