import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlarmClock, Bell, BellRing, CalendarClock, CalendarX, CheckCheck, Sun } from 'lucide-react';
import { type AppNotification, useMarkNotificationsRead, useNotificationInbox } from '../../hooks/useNotifications';
import { formatShortDate } from '../../lib/day';

const ICONS = { reminder: AlarmClock, overdue: CalendarX, digest: Sun, event: CalendarClock, test: BellRing } as const;

/** Campana del encabezado con las alertas de DoTask. */
export default function NotificationBell() {
  const inbox = useNotificationInbox();
  const markRead = useMarkNotificationsRead();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = inbox.data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate([n.id]);
    setOpen(false);
    navigate(n.url);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread ? `Alertas: ${unread} sin leer` : 'Alertas'}
        aria-expanded={open}
        className="relative rounded-md p-2 text-gray-600 hover:bg-gray-100"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
            <p className="text-sm font-semibold text-gray-900">Alertas</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markRead.mutate(undefined)}
                className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Marcar todo como leído
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {inbox.data?.items.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-gray-500">No tienes alertas.</li>
            )}
            {inbox.data?.items.map((n) => {
              const Icon = ICONS[n.kind] ?? Bell;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openItem(n)}
                    className={`flex w-full gap-3 px-3 py-2.5 text-left hover:bg-gray-50 ${n.readAt ? '' : 'bg-blue-50/60'}`}
                  >
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${n.kind === 'overdue' ? 'text-red-600' : n.kind === 'digest' ? 'text-amber-500' : 'text-blue-600'}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-gray-900">{n.title}</span>
                      <span className="block text-xs text-gray-600">{n.body}</span>
                      <span className="block text-[11px] text-gray-400">{formatShortDate(n.createdAt, true)}</span>
                    </span>
                    {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label="Sin leer" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
