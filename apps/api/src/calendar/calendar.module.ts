import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { EventAlertsService } from './event-alerts.service';

@Module({
  imports: [AuthModule, WorkspacesModule, NotificationsModule],
  controllers: [CalendarController],
  providers: [CalendarService, EventAlertsService],
  exports: [CalendarService],
})
export class CalendarModule {}
