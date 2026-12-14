import { useEffect, useState } from 'react';
import { dismissUndo, subscribeUndo, type UndoToast } from '../../lib/undo';
import { playSound } from '../../lib/sounds';

/** Pinta los avisos de `showUndo()` abajo al centro, con el botón «Deshacer». */
export default function UndoToaster() {
  const [toasts, setToasts] = useState<UndoToast[]>([]);
  useEffect(() => subscribeUndo(setToasts), []);
  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-lg bg-gray-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          <span className="flex-1">{t.message}</span>
          {t.undo && (
            <button
              type="button"
              onClick={async () => {
                dismissUndo(t.id);
                void playSound('undo');
                await t.undo?.();
              }}
              className="font-semibold text-blue-300 hover:text-blue-200"
            >
              Deshacer
            </button>
          )}
          <button type="button" onClick={() => dismissUndo(t.id)} className="text-gray-400 hover:text-white" aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
