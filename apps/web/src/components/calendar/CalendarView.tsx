import { forwardRef } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin, { type EventReceiveArg, type EventResizeDoneArg } from '@fullcalendar/interaction';
import esLocale from '@fullcalendar/core/locales/es';
import type {
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventDropArg,
} from '@fullcalendar/core';
import { Check, ExternalLink, Repeat } from 'lucide-react';
import type { CalendarItem } from '../../lib/calendarEvents';

type Props = {
  items: CalendarItem[];
  initialView: string;
  onRangeChange: (from: string, to: string) => void;
  onSelect: (arg: DateSelectArg) => void;
  onEventClick: (arg: EventClickArg) => void;
  onEventChange: (arg: EventDropArg | EventResizeDoneArg) => void;
  onTaskDrop: (arg: EventReceiveArg) => void;
  onToggleTask: (taskId: string, completed: boolean) => void;
  /** Botón «Crear» (y atajo C): abre la ventana de evento nuevo. */
  onCreate: () => void;
};

/** Calendario estilo Google: Día, 4 días, Semana, Mes y Agenda, con arrastrar y estirar. */
const CalendarView = forwardRef<FullCalendar, Props>(function CalendarView(
  { items, initialView, onRangeChange, onSelect, onEventClick, onEventChange, onTaskDrop, onToggleTask, onCreate },
  ref,
) {
  const renderContent = (arg: EventContentArg) => {
    const { kind, taskId, completed, recurring } = arg.event.extendedProps as CalendarItem['extendedProps'];
    if (kind === 'google') {
      return (
        <div className="min-w-0 overflow-hidden px-1 leading-tight" title="Evento de Google Calendar">
          <ExternalLink className="mr-0.5 inline h-3 w-3 align-[-2px]" aria-label="De Google" />
          <span className="font-medium">{arg.event.title}</span>
          {arg.timeText && <span className="ml-1 opacity-80">{arg.timeText}</span>}
        </div>
      );
    }
    if (kind === 'event') {
      return (
        <div className="min-w-0 overflow-hidden px-1 leading-tight">
          {recurring && <Repeat className="mr-0.5 inline h-3 w-3 align-[-2px]" aria-label="Se repite" />}
          <span className="font-semibold">{arg.event.title}</span>
          {arg.timeText && <span className="ml-1 opacity-80">{arg.timeText}</span>}
        </div>
      );
    }
    return (
      <div className="flex min-w-0 items-start gap-1 overflow-hidden px-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (taskId) onToggleTask(taskId, completed);
          }}
          aria-label={completed ? 'Desmarcar tarea' : 'Completar tarea'}
          className={`mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${
            completed ? 'border-current bg-current' : 'border-current'
          }`}
        >
          {completed && <Check className="h-2.5 w-2.5 text-white" />}
        </button>
        <span className="min-w-0 flex-1 truncate">
          {arg.timeText && <span className="mr-1 opacity-80">{arg.timeText}</span>}
          <span className={completed ? 'line-through' : ''}>{arg.event.title}</span>
        </span>
      </div>
    );
  };

  return (
    <FullCalendar
      ref={ref}
      plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
      locale={esLocale}
      initialView={initialView}
      customButtons={{ create: { text: '+ Crear', hint: 'Crear evento (C)', click: onCreate } }}
      headerToolbar={{ left: 'create today prev,next title', center: '', right: 'timeGridDay,timeGridFourDay,timeGridWeek,dayGridMonth,listWeek' }}
      views={{ timeGridFourDay: { type: 'timeGrid', duration: { days: 4 }, buttonText: '4 días' }, listWeek: { buttonText: 'Agenda' } }}
      height="100%"
      nowIndicator
      editable
      selectable
      selectMirror
      droppable
      dayMaxEvents
      allDayText="Todo el día"
      scrollTime="07:00:00"
      slotDuration="00:30:00"
      snapDuration="00:15:00"
      events={items}
      datesSet={(arg: DatesSetArg) => onRangeChange(arg.start.toISOString(), arg.end.toISOString())}
      select={onSelect}
      eventClick={onEventClick}
      eventDrop={onEventChange}
      eventResize={onEventChange}
      eventReceive={onTaskDrop}
      eventContent={renderContent}
    />
  );
});

export default CalendarView;
