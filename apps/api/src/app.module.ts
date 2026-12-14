import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { ProjectsModule } from './projects/projects.module';
import { TaskListsModule } from './task-lists/task-lists.module';
import { TasksModule } from './tasks/tasks.module';
import { CommentsModule } from './comments/comments.module';
import { InvitationsModule } from './invitations/invitations.module';
import { ProjectLinksModule } from './project-links/project-links.module';
import { OAuthModule } from './oauth/oauth.module';
import { McpModule } from './mcp/mcp.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { CategoriesModule } from './categories/categories.module';
import { SmartListsModule } from './smart-lists/smart-lists.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CalendarModule } from './calendar/calendar.module';
import { TrashModule } from './trash/trash.module';
import { GoogleCalendarModule } from './google-calendar/google-calendar.module';
import { DEFAULT_THROTTLE } from './common/throttle';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([DEFAULT_THROTTLE]),
    PrismaModule,
    AuthModule,
    WorkspacesModule,
    ProjectsModule,
    TaskListsModule,
    TasksModule,
    CommentsModule,
    InvitationsModule,
    ProjectLinksModule,
    OAuthModule,
    McpModule,
    SmartListsModule,
    CategoriesModule,
    IntegrationsModule,
    NotificationsModule,
    CalendarModule,
    TrashModule,
    GoogleCalendarModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
