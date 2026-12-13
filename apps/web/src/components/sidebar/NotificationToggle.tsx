import { Bell, BellOff, BellRing, Smartphone } from 'lucide-react';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { isDesktopApp, useNotificationPreferences, useUpdateNotificationPreferences } from '../../hooks/useNotifications';

const MESSAGES: Record<string, string> = {
  unsupported: 'Este navegador no admite notificaciones.',
  'needs-install':
    'En iPhone: toca Compartir → “Agregar a inicio”, abre DoTask desde ese ícono y activa aquí las alertas.',
  'server-disabled': 'Las notificaciones aún no están configuradas en el servidor.',
  denied: 'Bloqueaste las notificaciones. Actívalas en los ajustes del navegador o del celular.',
};

/** Activa las alertas push (recordatorios y tareas vencidas) en este dispositivo. */
export default function NotificationToggle() {
  const { status, busy, error, enable, disable, sendTest } = usePushNotifications();
  const desktop = isDesktopApp();

  if (desktop) {
    return (
      <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 shrink-0 text-blue-600" aria-hidden />
          <span className="flex-1 font-medium text-gray-800">Notificaciones de Windows activas</span>
        </div>
        <p className="text-gray-500">DoTask sigue en la bandeja del sistema y te avisa aunque cierres la ventana.</p>
        <DigestSetting />
      </div>
    );
  }

  if (status === 'loading') return null;

  const on = status === 'on';
  const Icon = on ? BellRing : status === 'off' ? Bell : status === 'needs-install' ? Smartphone : BellOff;

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs">
      <div className="flex items-center gap-2">
        <Icon className={`h-4 w-4 shrink-0 ${on ? 'text-blue-600' : 'text-gray-500'}`} aria-hidden />
        <span className="flex-1 font-medium text-gray-800">
          {on ? 'Alertas activas en este dispositivo' : 'Alertas en este dispositivo'}
        </span>
        {(status === 'on' || status === 'off') && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="Notificaciones push"
            disabled={busy}
            onClick={() => void (on ? disable() : enable())}
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              on ? 'bg-blue-600' : 'bg-gray-300'
            }`}
          >
            <span
              className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                on ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        )}
      </div>
      {status === 'off' && (
        <p className="mt-1.5 text-gray-500">Recibe recordatorios y avisos de tareas vencidas.</p>
      )}
      {MESSAGES[status] && <p className="mt-1.5 text-gray-500">{MESSAGES[status]}</p>}
      {on && (
        <button
          type="button"
          onClick={() => void sendTest()}
          disabled={busy}
          className="mt-1.5 text-blue-700 hover:underline disabled:opacity-50"
        >
          Enviar notificación de prueba
        </button>
      )}
      {error && <p className="mt-1.5 text-red-600">{error}</p>}
      <div className="mt-2 border-t border-gray-200 pt-2">
        <DigestSetting />
      </div>
    </div>
  );
}

const DIGEST_HOURS = [5, 6, 7, 8, 9, 10];

/** Hora del resumen de la mañana ("Buenos días: tienes 3 tareas para hoy…"). */
function DigestSetting() {
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  if (!prefs.data) return null;
  const value = prefs.data.digestHour === null ? 'off' : String(prefs.data.digestHour);
  return (
    <label className="flex items-center gap-2 text-gray-700">
      <span className="flex-1">Resumen de la mañana</span>
      <select
        value={value}
        disabled={update.isPending}
        onChange={(e) => update.mutate({ digestHour: e.target.value === 'off' ? null : Number(e.target.value) })}
        className="rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs focus:border-blue-500 focus:outline-none"
      >
        <option value="off">Desactivado</option>
        {DIGEST_HOURS.map((h) => (
          <option key={h} value={h}>
            {h}:00
          </option>
        ))}
      </select>
    </label>
  );
}
