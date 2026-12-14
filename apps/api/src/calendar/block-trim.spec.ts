import { trimBlock } from './block-trim';

const block = { startAt: new Date('2026-12-14T14:00:00Z'), endAt: new Date('2026-12-14T16:00:00Z') };

describe('trimBlock (completar una tarea con bloques reservados)', () => {
  it('durante el bloque: lo recorta a la hora de completado', () => {
    const now = new Date('2026-12-14T15:20:00Z');
    expect(trimBlock(block, now)).toEqual({ action: 'trim', endAt: now });
  });

  it('después del bloque: no lo cambia', () => {
    expect(trimBlock(block, new Date('2026-12-14T17:00:00Z'))).toEqual({ action: 'keep' });
    expect(trimBlock(block, block.endAt)).toEqual({ action: 'keep' });
  });

  it('antes de que empiece: lo elimina para liberar el tiempo', () => {
    expect(trimBlock(block, new Date('2026-12-14T09:00:00Z'))).toEqual({ action: 'delete' });
    expect(trimBlock(block, block.startAt)).toEqual({ action: 'delete' });
  });
});
