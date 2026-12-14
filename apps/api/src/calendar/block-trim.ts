import { Prisma } from '@prisma/client';

/** Qué le pasa a un bloque de tarea cuando la tarea se completa en `now` (plan §2.1). */
export type BlockTrim = { action: 'keep' } | { action: 'trim'; endAt: Date } | { action: 'delete' };

export function trimBlock(block: { startAt: Date; endAt: Date }, now: Date): BlockTrim {
  if (now <= block.startAt) return { action: 'delete' }; // el tiempo queda libre
  if (now < block.endAt) return { action: 'trim', endAt: now }; // se usó hasta ahora
  return { action: 'keep' }; // ya había terminado
}

/**
 * Al completar una tarea, sus bloques se ajustan al tiempo usado: el que está en curso se
 * recorta, los futuros se borran y los pasados quedan igual. Va dentro de la misma
 * transacción que completa la tarea. Reabrir la tarea no los alarga de nuevo.
 */
export async function trimBlocksOnComplete(tx: Prisma.TransactionClient, taskId: string, now: Date) {
  const blocks = await tx.calendarEvent.findMany({
    where: { taskId, recurrence: { equals: Prisma.DbNull } },
    select: { id: true, startAt: true, endAt: true },
  });
  for (const block of blocks) {
    const result = trimBlock(block, now);
    if (result.action === 'delete') await tx.calendarEvent.delete({ where: { id: block.id } });
    if (result.action === 'trim') {
      await tx.calendarEvent.update({ where: { id: block.id }, data: { endAt: result.endAt, originalEndAt: block.endAt } });
    }
  }
}
