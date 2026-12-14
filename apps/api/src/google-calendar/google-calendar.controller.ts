import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { calendarRangeSchema, type CalendarRange } from '@dotask/shared';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';
import { OAUTH_COOKIE } from '../auth/auth.controller';
import { SessionService } from '../auth/session.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { GoogleCalendarService, type PendingCalendarConnect } from './google-calendar.service';

const CONNECT_TTL_MS = 10 * 60 * 1000;

/** Solo rutas de la propia app: /workspaces/… (evita redirecciones abiertas). */
export function safeAppPath(value: unknown): string {
  return typeof value === 'string' && /^\/workspaces\/[\w-]+(\/[\w\-/]*)?$/.test(value) && !value.includes('//') ? value : '/';
}

@Controller('v1')
@UseGuards(AuthGuard)
export class GoogleCalendarController {
  constructor(
    private service: GoogleCalendarService,
    private sessions: SessionService,
    private workspaces: WorkspacesService,
    private config: ConfigService,
  ) {}

  @Get('google-calendar')
  status(@CurrentUser() user: AuthUser) {
    return this.service.status(user.id);
  }

  /** Navegación del navegador: lleva al consentimiento de Google con el permiso del calendario. */
  @Get('google-calendar/connect')
  async connect(@Query('returnTo') returnTo: string | undefined, @CurrentUser() user: AuthUser, @Res() res: Response) {
    const back = safeAppPath(returnTo);
    if (!this.service.available()) return res.redirect(`${this.frontendUrl()}${back}?google=no-disponible`);
    const { url, pending } = await this.service.startConnect(user.id, back);
    res.cookie(OAUTH_COOKIE, this.sessions.sealJson(pending, CONNECT_TTL_MS), { ...this.cookieOptions(), maxAge: CONNECT_TTL_MS });
    res.redirect(url);
  }

  /** Google vuelve a la URL del login, que reenvía aquí cuando la cookie es de conexión del calendario. */
  @Get('google-calendar/finish')
  async finish(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const pending = this.sessions.openJson<PendingCalendarConnect>(req.cookies?.[OAUTH_COOKIE]);
    res.clearCookie(OAUTH_COOKIE, this.cookieOptions());
    const back = `${this.frontendUrl()}${safeAppPath(pending?.calendarReturn)}`;
    if (error || !code || !state) return res.redirect(`${back}?google=${error === 'access_denied' ? 'cancelado' : 'error'}`);
    try {
      await this.service.finishConnect(user.id, code, state, pending);
      return res.redirect(`${back}?google=conectado`);
    } catch {
      return res.redirect(`${back}?google=error`);
    }
  }

  @Delete('google-calendar')
  disconnect(@CurrentUser() user: AuthUser) {
    return this.service.disconnect(user.id);
  }

  @Get('google-calendar/events')
  events(@Query(new ZodValidationPipe(calendarRangeSchema)) range: CalendarRange, @CurrentUser() user: AuthUser) {
    return this.service.listEvents(user.id, new Date(range.from), new Date(range.to));
  }

  /** Copiar (o volver a copiar) un evento de DoTask al Google Calendar del usuario. */
  @Post('workspaces/:wid/calendar/events/:id/google')
  async copy(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.copyEvent(wid, user.id, id);
  }

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, secure: this.config.get('NODE_ENV') === 'production', sameSite: 'lax', path: '/' };
  }

  private frontendUrl(): string {
    return this.config.get('FRONTEND_URL', 'http://localhost:5173');
  }
}
