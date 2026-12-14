import { canDeleteProjects, PROJECT_DELETE_FORBIDDEN } from '../trash/trash.rules';
import {
  BadRequestException,
  ForbiddenException,
  Controller,
  Get,
  HttpCode,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  archiveProjectSchema,
  createProjectSchema,
  updateProjectSchema,
  type ArchiveProjectInput,
  type CreateProjectInput,
  type UpdateProjectInput,
} from '@dotask/shared';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthGuard } from '../auth/auth.guard';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ProjectsService } from './projects.service';

const normalizeName = (s: string) => s.trim().toLocaleLowerCase('es');

@Controller('v1/workspaces/:wid/projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(
    private service: ProjectsService,
    private workspaces: WorkspacesService,
  ) {}

  /** `?archived=true` devuelve los proyectos archivados. */
  @Get()
  async findAll(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Query('archived') archived: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.findByWorkspace(wid, archived === 'true');
  }

  @Get(':id/archive-preview')
  async archivePreview(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.archivePreview(id, wid);
  }

  /**
   * Archivar exige repetir el nombre del proyecto (`confirmName`): es la confirmación
   * de seguridad para no archivar el proyecto equivocado.
   */
  @Post(':id/archive')
  @HttpCode(200)
  async archive(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(archiveProjectSchema)) body: ArchiveProjectInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    const project = await this.service.findOneOrFail(id, wid);
    if (normalizeName(body.confirmName) !== normalizeName(project.name)) {
      throw new BadRequestException('El nombre no coincide con el del proyecto');
    }
    return this.service.archive(id, wid, user.id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  async restore(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.restore(id, wid);
  }

  @Get(':id/deletion-summary')
  async deletionSummary(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.deletionSummary(id, wid);
  }

  @Get(':id')
  async findOne(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.findOneOrFail(id, wid);
  }

  @Post()
  async create(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Body(new ZodValidationPipe(createProjectSchema)) body: CreateProjectInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.create(wid, body);
  }

  @Patch(':id')
  async update(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateProjectSchema)) body: UpdateProjectInput,
    @CurrentUser() user: AuthUser,
  ) {
    await this.workspaces.assertMembership(wid, user.id);
    return this.service.update(id, wid, body);
  }

  @Delete(':id')
  async remove(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const member = await this.workspaces.assertMembership(wid, user.id);
    if (!canDeleteProjects(member.role)) throw new ForbiddenException(PROJECT_DELETE_FORBIDDEN);
    return this.service.remove(id, wid, user.id);
  }
}
