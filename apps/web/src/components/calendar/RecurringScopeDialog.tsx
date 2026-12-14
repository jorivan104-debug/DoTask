import { useState } from 'react';
import { scopeOptionsFor, type EventScope } from '../../lib/calendarEvents';

type Props = {
  action: 'edit' | 'delete';
  /** Si se cambió la regla de repetición: entonces no se ofrece «Este evento». */
  recurrenceChanged?: boolean;
  busy?: boolean;
  onConfirm: (scope: EventScope) => void;
  onCancel: () => void;
};

/** «¿Editar evento periódico?»: este evento, este y los siguientes, o todos. Como en Google. */
export default function RecurringScopeDialog({ action, recurrenceChanged = false, busy, onConfirm, onCancel }: Props) {
  const options = scopeOptionsFor(recurrenceChanged);
  const [scope, setScope] = useState<EventScope>(options[0]!.value);
  const title = action === 'edit' ? 'Editar evento periódico' : 'Eliminar evento periódico';

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(scope);
        }}
        className="w-full max-w-xs space-y-3 rounded-xl bg-white p-4 shadow-xl"
      >
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        <div className="space-y-2" role="radiogroup">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm text-gray-800">
              <input type="radio" name="scope" value={o.value} checked={scope === o.value} onChange={() => setScope(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
            Cancelar
          </button>
          <button
            type="submit"
            autoFocus
            disabled={busy}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50 ${
              action === 'delete' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            Aceptar
          </button>
        </div>
      </form>
    </div>
  );
}
