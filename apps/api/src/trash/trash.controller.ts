import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards, BadRequestException } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser, AuthUser } from '../auth/current-user.decorator';
import { TrashService, type TrashKind } from './trash.service';

const KINDS: Record<string, TrashKind> = { tasks: 'task', lists: 'list', projects: 'project' };

const kindOf = (segment: string): TrashKind => {
  const kind = KINDS[segment];
  if (!kind) throw new BadRequestException('Tipo no válido');
  return kind;
};

@Controller('v1/workspaces/:wid/trash')
@UseGuards(AuthGuard)
export class TrashController {
  constructor(private service: TrashService) {}

  @Get()
  list(@Param('wid', ParseUUIDPipe) wid: string, @CurrentUser() user: AuthUser) {
    return this.service.list(wid, user.id);
  }

  @Delete()
  empty(@Param('wid', ParseUUIDPipe) wid: string, @CurrentUser() user: AuthUser) {
    return this.service.empty(wid, user.id);
  }

  /** `kind`: tasks | lists | projects. */
  @Post(':kind/:id/restore')
  restore(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.restore(wid, user.id, kindOf(kind), id);
  }

  /** Eliminar definitivamente. */
  @Delete(':kind/:id')
  purge(
    @Param('wid', ParseUUIDPipe) wid: string,
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.purge(wid, user.id, kindOf(kind), id);
  }
}
