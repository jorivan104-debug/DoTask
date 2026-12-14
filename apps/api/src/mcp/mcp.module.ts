import { Module } from '@nestjs/common';
import { OAuthModule } from '../oauth/oauth.module';
import { McpController } from './mcp.controller';
import { McpServerFactory } from './mcp-server.factory';
import { McpTasksService } from './mcp-tasks.service';
import { McpWriteService } from './mcp-write.service';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ProjectsModule } from '../projects/projects.module';
import { TaskListsModule } from '../task-lists/task-lists.module';
import { TasksModule } from '../tasks/tasks.module';
import { CalendarModule } from '../calendar/calendar.module';
import { TrashModule } from '../trash/trash.module';
import { McpCalendarService } from './mcp-calendar.service';

@Module({
  imports: [OAuthModule, WorkspacesModule, ProjectsModule, TaskListsModule, TasksModule, CalendarModule, TrashModule],
  controllers: [McpController],
  providers: [McpServerFactory, McpTasksService, McpWriteService, McpCalendarService],
})
export class McpModule {}
