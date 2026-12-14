import { describe, expect, it } from 'vitest';
import { soundForTaskPatch } from '../taskSounds';
import type { TaskPatch } from '../../hooks/useSmartLists';

const open = { id: 't1', status: 'not_started' as const, importance: 'normal' as const, inMyDay: false };

describe('soundForTaskPatch', () => {
  it('completar suena task-complete', () => {
    expect(soundForTaskPatch({ status: 'completed' }, open, [])).toBe('task-complete');
  });

  it('completar la última pendiente de Mi día suena all-done en lugar de task-complete', () => {
    const task = { ...open, inMyDay: true };
    const myDay = [task, { id: 't2', status: 'completed' as const }];
    expect(soundForTaskPatch({ status: 'completed' }, task, myDay)).toBe('all-done');
  });

  it('si quedan pendientes en Mi día, suena task-complete', () => {
    const task = { ...open, inMyDay: true };
    const myDay = [task, { id: 't2', status: 'in_progress' as const }];
    expect(soundForTaskPatch({ status: 'completed' }, task, myDay)).toBe('task-complete');
  });

  it('desmarcar una completada suena task-uncomplete', () => {
    expect(soundForTaskPatch({ status: 'not_started' }, { ...open, status: 'completed' }, [])).toBe('task-uncomplete');
  });

  it('cambiar de estado sin pasar por completada no suena', () => {
    expect(soundForTaskPatch({ status: 'in_progress' }, open, [])).toBeNull();
  });

  it('la estrella suena solo al marcarla', () => {
    expect(soundForTaskPatch({ importance: 'high' }, open, [])).toBe('task-important');
    expect(soundForTaskPatch({ importance: 'normal' }, { ...open, importance: 'high' }, [])).toBeNull();
  });

  it('editar otros campos no suena', () => {
    expect(soundForTaskPatch({ title: 'Nuevo' } as TaskPatch, open, [])).toBeNull();
    expect(soundForTaskPatch({ dueAt: null } as TaskPatch, undefined, [])).toBeNull();
  });

  it('completar sin conocer el estado anterior suena task-complete', () => {
    expect(soundForTaskPatch({ status: 'completed' }, undefined, [])).toBe('task-complete');
  });
});

describe('soundForPushKind', () => {
  it('elige el sonido según el tipo de aviso', async () => {
    const { soundForPushKind } = await import('../taskSounds');
    expect(soundForPushKind('reminder')).toBe('reminder');
    expect(soundForPushKind('overdue')).toBe('task-overdue');
    expect(soundForPushKind('event')).toBe('reminder');
    expect(soundForPushKind('claude')).toBe('claude-action');
    expect(soundForPushKind('otra')).toBeNull();
  });
});
