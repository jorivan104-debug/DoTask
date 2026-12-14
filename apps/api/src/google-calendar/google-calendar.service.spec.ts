import { BadRequestException } from '@nestjs/common';
import { GoogleCalendarService } from './google-calendar.service';
import { sealToken } from './token-crypto';
import { safeAppPath } from './google-calendar.controller';

const SECRET = 's'.repeat(48);
const env: Record<string, string> = {
  GOOGLE_CLIENT_ID: 'cid',
  GOOGLE_CLIENT_SECRET: 'csecret',
  GOOGLE_REDIRECT_URI: 'https://api.test/v1/auth/callback',
  SESSION_SECRET: SECRET,
  FRONTEND_URL: 'https://app.test',
};
const config = {
  get: (k: string, d?: string) => env[k] ?? d,
  getOrThrow: (k: string) => env[k],
};

function setup(link: object | null = { userId: 'u1', refreshToken: sealToken(SECRET, 'rt'), googleEmail: 'a@b.c' }) {
  const prisma = {
    googleCalendarLink: { findUnique: jest.fn().mockResolvedValue(link), upsert: jest.fn(), delete: jest.fn() },
    calendarEvent: { findFirst: jest.fn(), update: jest.fn() },
    user: { findUnique: jest.fn().mockResolvedValue({ timezone: 'America/Bogota' }) },
  };
  const service = new GoogleCalendarService(prisma as never, config as never);
  // Sin red: el token de acceso sale de un cliente falso.
  jest.spyOn(service as never, 'client' as never).mockReturnValue({
    setCredentials: jest.fn(),
    getAccessToken: jest.fn().mockResolvedValue({ token: 'at' }),
    revokeToken: jest.fn().mockResolvedValue(undefined),
  } as never);
  return { service, prisma };
}

const json = (status: number, body: unknown) => ({ status, ok: status < 400, json: async () => body }) as Response;

describe('GoogleCalendarService', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as never;
  });

  it('status: disponible y conectado', async () => {
    const { service } = setup();
    await expect(service.status('u1')).resolves.toEqual({ available: true, connected: true, email: 'a@b.c' });
  });

  it('listEvents sin conexión no llama a Google', async () => {
    const { service } = setup(null);
    await expect(service.listEvents('u1', new Date(), new Date())).resolves.toEqual({ connected: false, events: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('listEvents traduce, pagina y guarda en caché', async () => {
    const { service } = setup();
    fetchMock
      .mockResolvedValueOnce(json(200, { items: [{ id: 'a', summary: 'A', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(json(200, { items: [{ id: 'b', status: 'cancelled' }] }));
    const from = new Date('2026-12-14T00:00:00Z');
    const to = new Date('2026-12-21T00:00:00Z');
    const r = await service.listEvents('u1', from, to);
    expect(r).toMatchObject({ connected: true, events: [{ id: 'a', title: 'A', allDay: true }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('pageToken=p2');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer at');
    await service.listEvents('u1', from, to);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('listEvents con token revocado pide reconectar', async () => {
    const { service } = setup();
    fetchMock.mockResolvedValueOnce(json(401, {}));
    await expect(service.listEvents('u1', new Date(0), new Date(1))).resolves.toEqual({ connected: true, events: [], error: 'reconnect' });
  });

  const event = {
    id: 'e1',
    title: 'Reunión',
    description: null,
    location: null,
    startAt: new Date('2026-12-14T15:00:00Z'),
    endAt: new Date('2026-12-14T16:00:00Z'),
    allDay: false,
    timezone: null,
    recurrence: null,
    busy: true,
    reminders: [],
    externalId: null as string | null,
  };

  it('copyEvent crea la copia y guarda su id', async () => {
    const { service, prisma } = setup();
    prisma.calendarEvent.findFirst.mockResolvedValue(event);
    fetchMock.mockResolvedValueOnce(json(200, { id: 'g1', htmlLink: 'https://g/1' }));
    await expect(service.copyEvent('w1', 'u1', 'e1')).resolves.toEqual({ googleEventId: 'g1', htmlLink: 'https://g/1', updated: false });
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).description).toBe('Creado en DoTask: https://app.test/workspaces/w1/calendario');
    expect(prisma.calendarEvent.update).toHaveBeenCalledWith({ where: { id: 'e1' }, data: { externalId: 'g1' } });
  });

  it('copyEvent actualiza la copia existente y la recrea si se borró en Google', async () => {
    const { service, prisma } = setup();
    prisma.calendarEvent.findFirst.mockResolvedValue({ ...event, externalId: 'g1' });
    fetchMock.mockResolvedValueOnce(json(200, { id: 'g1' }));
    await expect(service.copyEvent('w1', 'u1', 'e1')).resolves.toMatchObject({ googleEventId: 'g1', updated: true });
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');

    fetchMock.mockResolvedValueOnce(json(404, {})).mockResolvedValueOnce(json(200, { id: 'g2' }));
    await expect(service.copyEvent('w1', 'u1', 'e1')).resolves.toMatchObject({ googleEventId: 'g2' });
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
  });

  it('copyEvent sin conexión es un error claro', async () => {
    const { service } = setup(null);
    await expect(service.copyEvent('w1', 'u1', 'e1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('finishConnect rechaza un estado ajeno o caducado', async () => {
    const { service } = setup();
    await expect(service.finishConnect('u1', 'code', 'st', null)).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.finishConnect('u1', 'code', 'st', { state: 'st', codeVerifier: 'v', calendarFor: 'otro', calendarReturn: '/' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('safeAppPath', () => {
  it('solo acepta rutas de la app', () => {
    expect(safeAppPath('/workspaces/abc-1/calendario')).toBe('/workspaces/abc-1/calendario');
    expect(safeAppPath('https://malo.com')).toBe('/');
    expect(safeAppPath('//malo.com')).toBe('/');
    expect(safeAppPath('/workspaces/x//malo')).toBe('/');
    expect(safeAppPath(undefined)).toBe('/');
  });
});
