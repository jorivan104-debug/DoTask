import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PushController } from './push.controller';
import { PushService } from './push.service';
import { TaskAlertsService } from './task-alerts.service';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [AuthModule],
  controllers: [PushController, NotificationsController],
  providers: [PushService, NotificationsService, TaskAlertsService],
  exports: [PushService, NotificationsService],
})
export class NotificationsModule {}
