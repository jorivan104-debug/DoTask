import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export interface AppNotification {
  id: string;
  kind: 'reminder' | 'overdue' | 'digest' | 'event' | 'test';
  title: string;
  body: string;
  url: string;
  taskId: string | null;
  createdAt: string;
  readAt: string | null;
}

const KEY = ['notifications'];

/** Bandeja de alertas (recordatorios, vencidas, resumen de la mañana). */
export function useNotificationInbox() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch<{ items: AppNotification[]; unread: number }>('/v1/notifications?limit=30'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) =>
      apiFetch('/v1/notifications/read', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export interface NotificationPreferences {
  timezone: string | null;
  digestHour: number | null;
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => apiFetch<NotificationPreferences>('/v1/notifications/preferences'),
    staleTime: 10 * 60_000,
  });
}

export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<NotificationPreferences>) =>
      apiFetch<NotificationPreferences>('/v1/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: (data) => qc.setQueryData(['notification-preferences'], data),
  });
}

/** Informa al servidor la zona horaria del dispositivo, necesaria para el resumen de la mañana. */
export function useSyncTimezone() {
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const { mutate } = update;
  const current = prefs.data?.timezone;
  const loaded = prefs.isSuccess;

  useEffect(() => {
    if (!loaded) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== current) mutate({ timezone: tz });
  }, [loaded, current, mutate]);
}

/** La app de escritorio (Electron) avisa con notificaciones nativas, no con Web Push. */
export const isDesktopApp = () => typeof navigator !== 'undefined' && navigator.userAgent.includes('DoTaskDesktop');
