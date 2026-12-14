import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { CalendarEventDto, CalendarRangeDto } from '../lib/calendarEvents';
import { useInvalidateWorkspace } from './useSmartLists';

const ws = (workspaceId: string | undefined) => `/v1/workspaces/${workspaceId}`;

/** Eventos, bloques y tareas con vencimiento del rango visible. */
export function useCalendarRange(workspaceId: string | undefined, from: string | null, to: string | null) {
  return useQuery({
    queryKey: ['workspace', workspaceId, 'calendar', from, to],
    queryFn: () =>
      apiFetch<CalendarRangeDto>(`${ws(workspaceId)}/calendar?${new URLSearchParams({ from: from!, to: to! })}`),
    enabled: !!workspaceId && !!from && !!to,
    placeholderData: (prev) => prev,
  });
}

export interface EventInput {
  calendarId: string;
  title: string;
  startAt: string;
  endAt: string;
  allDay?: boolean;
  description?: string | null;
  location?: string | null;
  reminders?: number[];
}

/** Crear, mover/estirar, editar y borrar eventos; reservar tiempo para una tarea. */
export function useCalendarActions(workspaceId: string | undefined) {
  const invalidate = useInvalidateWorkspace(workspaceId);
  const opts = { onSuccess: () => void invalidate(), onError: () => void invalidate() };
  return {
    create: useMutation({
      mutationFn: (input: EventInput) =>
        apiFetch<CalendarEventDto>(`${ws(workspaceId)}/events`, { method: 'POST', body: JSON.stringify(input) }),
      ...opts,
    }),
    update: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: Partial<EventInput> }) =>
        apiFetch<CalendarEventDto>(`${ws(workspaceId)}/events/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      ...opts,
    }),
    remove: useMutation({
      mutationFn: (id: string) => apiFetch(`${ws(workspaceId)}/events/${id}`, { method: 'DELETE' }),
      ...opts,
    }),
    schedule: useMutation({
      mutationFn: ({ taskId, startAt, endAt }: { taskId: string; startAt: string; endAt: string }) =>
        apiFetch<CalendarEventDto>(`${ws(workspaceId)}/tasks/${taskId}/schedule`, {
          method: 'POST',
          body: JSON.stringify({ startAt, endAt }),
        }),
      ...opts,
    }),
  };
}
