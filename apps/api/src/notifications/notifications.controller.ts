import { Body, Controller, Get, HttpCode, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  markNotificationsReadSchema,
  notificationPreferencesSchema,
  type MarkNotificationsReadInput,
  type NotificationPreferencesInput,
} from '@dotask/shared';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { NotificationsService } from './notifications.service';

/** Bandeja de alertas del usuario y sus preferencias (resumen de la mañana). */
@Controller('v1/notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private service: NotificationsService) {}

  /** `?after=ISO` devuelve solo las nuevas: así sondea la app de escritorio. */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query('after') after?: string, @Query('limit') limit?: string) {
    const afterDate = after && !Number.isNaN(Date.parse(after)) ? new Date(after) : undefined;
    return this.service.list(user.id, afterDate, limit ? Number(limit) || 30 : 30);
  }

  @Post('read')
  @HttpCode(200)
  markRead(
    @Body(new ZodValidationPipe(markNotificationsReadSchema)) body: MarkNotificationsReadInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.markRead(user.id, body.ids);
  }

  @Get('preferences')
  preferences(@CurrentUser() user: AuthUser) {
    return this.service.getPreferences(user.id);
  }

  @Patch('preferences')
  updatePreferences(
    @Body(new ZodValidationPipe(notificationPreferencesSchema)) body: NotificationPreferencesInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.updatePreferences(user.id, body);
  }
}
