import { CALENDAR_HEX, DUE_TASKS_CALENDAR, type CalendarDto } from '../../lib/calendarEvents';

type Props = {
  calendars: CalendarDto[];
  hidden: ReadonlySet<string>;
  onToggle: (id: string) => void;
};

/** Calendarios con casillas para mostrar u ocultar, como en Google. */
export default function CalendarList({ calendars, hidden, onToggle }: Props) {
  const rows = [
    ...calendars.map((c) => ({ id: c.id, name: c.personal ? c.name : `${c.name} (del espacio)`, color: CALENDAR_HEX[c.color]?.text ?? '#1e40af' })),
    { id: DUE_TASKS_CALENDAR, name: 'Tareas con vencimiento', color: '#6b7280' },
  ];
  return (
    <section aria-labelledby="calendar-list">
      <h2 id="calendar-list" className="px-1 pb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Mis calendarios
      </h2>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm text-gray-700 hover:bg-gray-100">
              <input
                type="checkbox"
                checked={!hidden.has(r.id)}
                onChange={() => onToggle(r.id)}
                className="h-4 w-4 rounded"
                style={{ accentColor: r.color }}
              />
              <span className="truncate">{r.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
