import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { GOOGLE_CALENDAR_SCOPE, fromGoogleEvent, toGoogleEvent, type GoogleEventDto, type GoogleEventItem } from './google-mapping';
import { openToken, sealToken } from './token-crypto';

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

/** Lo que se guarda (firmado) en la cookie temporal mientras el usuario está en Google. */
export interface PendingCalendarConnect {
  state: string;
  codeVerifier: string;
  /** Usuario de DoTask que pidió conectar (debe ser el mismo al volver). */
  calendarFor: string;
  /** Ruta de la app a la que volver (p. ej. /workspaces/…/calendario). */
  calendarReturn: string;
}

export type GoogleEventsResult =
  | { connected: false; events: [] }
  | { connected: true; events: GoogleEventDto[]; error?: 'reconnect' | 'unavailable' };

/** Error de Google que obliga a volver a conectar (token revocado o caducado). */
class GoogleAuthError extends Error {}
/** El evento ya no existe en Google. */
class GoogleNotFound extends Error {}

/**
 * C5: conexión con Google Calendar. Cada usuario conecta su propia cuenta; DoTask muestra
 * sus eventos (solo lectura) y puede copiar eventos de DoTask allí. El refresh token se
 * guarda cifrado; se usa el mismo cliente OAuth y la misma URL de retorno que el login.
 */
@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger(GoogleCalendarService.name);
  private readonly cache = new Map<string, { at: number; events: GoogleEventDto[] }>();

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  available(): boolean {
    return !!(this.config.get('GOOGLE_CLIENT_ID') && this.config.get('GOOGLE_CLIENT_SECRET') && this.config.get('GOOGLE_REDIRECT_URI'));
  }

  async status(userId: string) {
    const link = await this.prisma.googleCalendarLink.findUnique({ where: { userId }, select: { googleEmail: true } });
    return { available: this.available(), connected: !!link, email: link?.googleEmail ?? null };
  }

  async startConnect(userId: string, returnTo: string): Promise<{ url: string; pending: PendingCalendarConnect }> {
    if (!this.available()) throw new BadRequestException('Google Calendar no está configurado en este servidor');
    const client = this.client();
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const state = randomBytes(24).toString('base64url');
    const url = client.generateAuthUrl({
      scope: ['openid', 'email', GOOGLE_CALENDAR_SCOPE],
      state,
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      access_type: 'offline',
      // Pedir consentimiento siempre garantiza un refresh token nuevo.
      prompt: 'consent',
      include_granted_scopes: true,
    });
    return { url, pending: { state, codeVerifier, calendarFor: userId, calendarReturn: returnTo } };
  }

  async finishConnect(userId: string, code: string, state: string, pending: PendingCalendarConnect | null) {
    if (!pending || pending.calendarFor !== userId || !sameString(state, pending.state)) {
      throw new BadRequestException('Estado de conexión inválido o caducado');
    }
    const client = this.client();
    const { tokens } = await client.getToken({ code, codeVerifier: pending.codeVerifier });
    const scope = tokens.scope ?? '';
    if (!scope.split(' ').includes(GOOGLE_CALENDAR_SCOPE)) throw new BadRequestException('Falta el permiso del calendario');
    if (!tokens.refresh_token) throw new BadRequestException('Google no entregó un token de acceso permanente');
    let googleEmail: string | null = null;
    if (tokens.id_token) {
      const ticket = await client
        .verifyIdToken({ idToken: tokens.id_token, audience: this.config.getOrThrow<string>('GOOGLE_CLIENT_ID') })
        .catch(() => null);
      googleEmail = ticket?.getPayload()?.email ?? null;
    }
    const refreshToken = sealToken(this.secret(), tokens.refresh_token);
    await this.prisma.googleCalendarLink.upsert({
      where: { userId },
      create: { userId, googleEmail, refreshToken, scope },
      update: { googleEmail, refreshToken, scope },
    });
    this.dropCache(userId);
  }

  async disconnect(userId: string) {
    const link = await this.prisma.googleCalendarLink.findUnique({ where: { userId } });
    if (!link) return { connected: false };
    const token = openToken(this.secret(), link.refreshToken);
    if (token) await this.client().revokeToken(token).catch(() => undefined);
    await this.prisma.googleCalendarLink.delete({ where: { userId } });
    this.dropCache(userId);
    return { connected: false };
  }

  /** Eventos del calendario principal de Google en [from, to). Un minuto de caché. */
  async listEvents(userId: string, from: Date, to: Date): Promise<GoogleEventsResult> {
    const link = await this.prisma.googleCalendarLink.findUnique({ where: { userId } });
    if (!link) return { connected: false, events: [] };
    const key = `${userId}|${from.toISOString()}|${to.toISOString()}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return { connected: true, events: hit.events };
    try {
      const events: GoogleEventDto[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 4; page++) {
        const query = new URLSearchParams({
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: '250',
          ...(pageToken ? { pageToken } : {}),
        });
        const body = await this.call<{ items?: GoogleEventItem[]; nextPageToken?: string }>(link.refreshToken, `${API}?${query}`);
        for (const item of body.items ?? []) {
          const dto = fromGoogleEvent(item);
          if (dto) events.push(dto);
        }
        pageToken = body.nextPageToken;
        if (!pageToken) break;
      }
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(key, { at: Date.now(), events });
      return { connected: true, events };
    } catch (err) {
      if (err instanceof GoogleAuthError) return { connected: true, events: [], error: 'reconnect' };
      this.logger.warn(`Google Calendar no respondió: ${(err as Error).message}`);
      return { connected: true, events: [], error: 'unavailable' };
    }
  }

  /**
   * Copia un evento de DoTask al Google Calendar del usuario. Si ya se copió antes,
   * actualiza esa copia. Se guarda el id de Google en `external_id`.
   */
  async copyEvent(workspaceId: string, userId: string, eventId: string) {
    const link = await this.prisma.googleCalendarLink.findUnique({ where: { userId } });
    if (!link) throw new BadRequestException('Conecta primero tu Google Calendar');
    const event = await this.prisma.calendarEvent.findFirst({
      where: { id: eventId, calendar: { workspaceId, OR: [{ ownerUserId: null }, { ownerUserId: userId }] } },
      select: {
        id: true,
        title: true,
        description: true,
        location: true,
        startAt: true,
        endAt: true,
        allDay: true,
        timezone: true,
        recurrence: true,
        busy: true,
        reminders: true,
        externalId: true,
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    const frontend = this.config.get<string>('FRONTEND_URL', 'http://localhost:5173');
    const body = toGoogleEvent(event, user?.timezone || 'UTC', `${frontend}/workspaces/${workspaceId}/calendario`);
    try {
      let saved: { id: string; htmlLink?: string } | null = null;
      if (event.externalId) {
        saved = await this.call<{ id: string; htmlLink?: string }>(link.refreshToken, `${API}/${encodeURIComponent(event.externalId)}`, {
          method: 'PATCH',
          body,
        }).catch((err) => {
          // La copia se borró en Google: se crea otra.
          if (err instanceof GoogleNotFound) return null;
          throw err;
        });
      }
      saved ??= await this.call<{ id: string; htmlLink?: string }>(link.refreshToken, API, { method: 'POST', body });
      await this.prisma.calendarEvent.update({ where: { id: event.id }, data: { externalId: saved.id } });
      this.dropCache(userId);
      return { googleEventId: saved.id, htmlLink: saved.htmlLink ?? null, updated: !!event.externalId };
    } catch (err) {
      if (err instanceof GoogleAuthError) throw new BadRequestException('Vuelve a conectar tu Google Calendar');
      throw new BadRequestException('Google Calendar no aceptó el evento');
    }
  }

  private async call<T>(sealedToken: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const refreshToken = openToken(this.secret(), sealedToken);
    if (!refreshToken) throw new GoogleAuthError('token ilegible');
    const client = this.client();
    client.setCredentials({ refresh_token: refreshToken });
    const access = await client.getAccessToken().catch(() => {
      throw new GoogleAuthError('refresh rechazado');
    });
    if (!access.token) throw new GoogleAuthError('sin token de acceso');
    const res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${access.token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 || res.status === 403) throw new GoogleAuthError(`HTTP ${res.status}`);
    if (res.status === 404 || res.status === 410) throw new GoogleNotFound(`HTTP ${res.status}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  private dropCache(userId: string) {
    for (const key of this.cache.keys()) if (key.startsWith(`${userId}|`)) this.cache.delete(key);
  }

  private secret() {
    return this.config.getOrThrow<string>('SESSION_SECRET');
  }

  private client(): OAuth2Client {
    return new OAuth2Client({
      clientId: this.config.getOrThrow<string>('GOOGLE_CLIENT_ID'),
      clientSecret: this.config.getOrThrow<string>('GOOGLE_CLIENT_SECRET'),
      redirectUri: this.config.getOrThrow<string>('GOOGLE_REDIRECT_URI'),
    });
  }
}


function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
