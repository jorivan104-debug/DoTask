import { describe, expect, it } from 'vitest';
import { applyOrder, moveId } from '../reorder';

describe('moveId', () => {
  it('mueve hacia abajo y hacia arriba', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
  });

  it('sin cambio o con ids desconocidas devuelve null', () => {
    expect(moveId(['a', 'b'], 'a', 'a')).toBeNull();
    expect(moveId(['a', 'b'], 'x', 'a')).toBeNull();
  });
});

describe('applyOrder', () => {
  it('reordena solo los elementos dados y deja el resto en su sitio', () => {
    const items = [{ id: 'a' }, { id: 'done' }, { id: 'b' }, { id: 'c' }];
    expect(applyOrder(items, ['c', 'a', 'b']).map((i) => i.id)).toEqual(['c', 'done', 'a', 'b']);
  });
});
