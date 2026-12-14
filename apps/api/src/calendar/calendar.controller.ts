import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  calendarRangeSchema,
  createCalendarEventSchema,
  createCalendarSchema,
  deleteCalendarEventSchema,
  scheduleTaskSchema,
  updateCalendarEventSchema,
  type CalendarRange,
  type CreateCalendarEventInput,
  type CreateCalendarInput,
  type DeleteCalendarEventInput,
  type ScheduleTaskInput,
  type UpdateCalendarEventInput,
} from '@dotask/shared';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CalendarService } from './calendar.service';

@Controller('v1/workspaces/:wid')
@UseGuards(AuthGuard)
export class CalendarController {
  constructor(
    private service: CalendarService,
    private workspaces: WorkspacesService,
  ) {}

  /** Eventos, bloques de tarea y tareas con vencimiento del rango [from, to). */
  @Get('calendar')
  async range(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Query(new ZodValidationPipe(calendarRangeSchema)) range: CalendarRange,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.range(wid, user.id, range);
  }

  @Get('calendars')
  async calendars(@Param('wid', ParseUUIDPipe) wid: string, @CurrentUser() user: AuthUser) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.calendarsFor(wid, user.id);
  }

  @Post('calendars')
  async createCalendar(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Body(new ZodValidationPipe(createCalendarSchema)) body: CreateCalendarInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.createCalendar(wid, user.id, body);
  }

  @Post('events')
  async createEvent(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Body(new ZodValidationPipe(createCalendarEventSchema)) body: CreateCalendarEventInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.createEvent(wid, user.id, body);
  }

  @Patch('events/:id')
  async updateEvent(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCalendarEventSchema)) body: UpdateCalendarEventInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.updateEvent(wid, user.id, id, body);
  }

  @Delete('events/:id')
  @HttpCode(204)
  async removeEvent(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(deleteCalendarEventSchema)) options: DeleteCalendarEventInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    await this.service.removeEvent(wid, user.id, id, options);
  }

  /** Reservar tiempo para una tarea (bloque de tarea). */
  @Post('tasks/:id/schedule')
  async schedule(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(scheduleTaskSchema)) body: ScheduleTaskInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.scheduleTask(wid, user.id, id, body);
  }
}
