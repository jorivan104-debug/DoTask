import { useLocation } from 'react-router-dom';
import { AlertTriangle, Link2, Unlink } from 'lucide-react';
import { googleConnectUrl, type GoogleCalendarStatus } from '../../hooks/useGoogleCalendar';

type Props = {
  status: GoogleCalendarStatus;
  visible: boolean;
  onToggle: () => void;
  /** Google rechazó el permiso guardado: hay que volver a conectar. */
  needsReconnect: boolean;
  onDisconnect: () => void;
  disconnecting: boolean;
};

/** «Google Calendar» en la columna del calendario: conectar, mostrar u ocultar y desconectar. */
export default function GoogleCalendarSection({ status, visible, onToggle, needsReconnect, onDisconnect, disconnecting }: Props) {
  const { pathname } = useLocation();
  if (!status.available) return null;
  const connectUrl = googleConnectUrl(pathname);

  return (
    <section aria-labelledby="google-calendar" className="space-y-2">
      <h2 id="google-calendar" className="px-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Google Calendar
      </h2>
      {!status.connected ? (
        <div className="space-y-2 px-1">
          <p className="text-xs text-gray-500">Ve tus eventos de Google junto a los de DoTask y copia eventos de DoTask a Google.</p>
          <a
            href={connectUrl}
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-sm font-medium text-gray-800 shadow-sm ring-1 ring-gray-300 hover:bg-gray-50"
          >
            <Link2 className="h-4 w-4 text-blue-600" aria-hidden />
            Conectar Google Calendar
          </a>
        </div>
      ) : (
        <div className="space-y-1">
          <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm text-gray-700 hover:bg-gray-100">
            <input type="checkbox" checked={visible} onChange={onToggle} className="h-4 w-4 rounded" style={{ accentColor: '#1a73e8' }} />
            <span className="min-w-0 truncate">{status.email ?? 'Mi Google Calendar'}</span>
          </label>
          {needsReconnect && (
            <p className="flex items-start gap-1.5 px-1 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                Google ya no da acceso.{' '}
                <a href={connectUrl} className="font-medium underline">
                  Volver a conectar
                </a>
              </span>
            </p>
          )}
          <button
            type="button"
            onClick={onDisconnect}
            disabled={disconnecting}
            className="flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500 hover:text-red-700 disabled:opacity-50"
          >
            <Unlink className="h-3.5 w-3.5" aria-hidden />
            Desconectar
          </button>
        </div>
      )}
    </section>
  );
}
