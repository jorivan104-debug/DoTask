import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, API_URL } from '../lib/api';
import type { GoogleEventDto } from '../lib/calendarEvents';

export interface GoogleCalendarStatus {
  available: boolean;
  connected: boolean;
  email: string | null;
}

export type GoogleEventsResult = { connected: boolean; events: GoogleEventDto[]; error?: 'reconnect' | 'unavailable' };

const STATUS_KEY = ['google-calendar', 'status'];

export function useGoogleCalendarStatus() {
  return useQuery({ queryKey: STATUS_KEY, queryFn: () => apiFetch<GoogleCalendarStatus>('/v1/google-calendar'), staleTime: 60_000 });
}

/** Eventos de Google del rango visible (solo si está conectado y visible). */
export function useGoogleEvents(from: string | null, to: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['google-calendar', 'events', from, to],
    queryFn: () => apiFetch<GoogleEventsResult>(`/v1/google-calendar/events?${new URLSearchParams({ from: from!, to: to! })}`),
    enabled: enabled && !!from && !!to,
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  });
}

/** El navegador va al API, que lleva a Google y vuelve a esta misma pantalla. */
export function googleConnectUrl(returnTo: string) {
  return `${API_URL}/v1/google-calendar/connect?${new URLSearchParams({ returnTo })}`;
}

export function useGoogleCalendarActions(workspaceId: string | undefined) {
  const qc = useQueryClient();
  const disconnect = useMutation({
    mutationFn: () => apiFetch('/v1/google-calendar', { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['google-calendar'] }),
  });
  const copy = useMutation({
    mutationFn: (eventId: string) =>
      apiFetch<{ googleEventId: string; htmlLink: string | null; updated: boolean }>(
        `/v1/workspaces/${workspaceId}/calendar/events/${eventId}/google`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['google-calendar', 'events'] });
      void qc.invalidateQueries({ queryKey: ['workspace', workspaceId, 'calendar'] });
    },
  });
  return { disconnect, copy };
}
