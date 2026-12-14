import { describe, expect, it } from 'vitest';
import { describeQuickAdd, parseQuickAdd, quickAddFields } from '../naturalDate';

// Lunes 14 de diciembre de 2026, 10:00 (hora local).
const NOW = new Date(2026, 11, 14, 10, 0);
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

const cases: [string, string, number | null, string | null][] = [
  ['Comprar leche mañana', 'Comprar leche', day(2026, 12, 15), null],
  ['Llamar a Ana mañana 5pm', 'Llamar a Ana', day(2026, 12, 15), '17:00'],
  ['Pagar el viernes', 'Pagar', day(2026, 12, 18), null],
  ['Reunión el próximo lunes a las 9', 'Reunión', day(2026, 12, 21), '9:00'],
  ['Entregar informe 3 de enero', 'Entregar informe', day(2027, 1, 3), null],
  ['Revisar pasado mañana', 'Revisar', day(2026, 12, 16), null],
  ['Enviar hoy a las 17:00', 'Enviar', day(2026, 12, 14), '17:00'],
  ['Cita médica el 15/1', 'Cita médica', day(2027, 1, 15), null],
  ['Informe a las 5 de la tarde', 'Informe', day(2026, 12, 14), '17:00'],
  ['Desayuno a las 8 de la mañana', 'Desayuno', day(2026, 12, 15), '8:00'],
  ['Renovar pasaporte en 3 días', 'Renovar pasaporte', day(2026, 12, 17), null],
  ['Llamar el martes 10am', 'Llamar', day(2026, 12, 15), '10:00'],
  ['Comprar 2 kilos de arroz', 'Comprar 2 kilos de arroz', null, null],
  ['Preparar la tarde de juegos', 'Preparar la tarde de juegos', null, null],
];

describe('parseQuickAdd', () => {
  it.each(cases)('«%s»', (input, title, due, time) => {
    const r = parseQuickAdd(input, NOW);
    expect(r.title).toBe(title);
    expect(r.due?.getTime() ?? null).toBe(due);
    expect(r.time ? `${r.time.hour}:${String(r.time.minute).padStart(2, '0')}` : null).toBe(time);
  });

  it('reconoce repeticiones con el mismo formato que las tareas', () => {
    expect(parseQuickAdd('Regar plantas cada lunes', NOW)).toMatchObject({
      title: 'Regar plantas',
      recurrence: { pattern: { type: 'weekly', interval: 1, daysOfWeek: ['monday'] } },
      due: new Date(2026, 11, 14),
    });
    expect(parseQuickAdd('Gimnasio todos los martes y jueves a las 7pm', NOW)).toMatchObject({
      title: 'Gimnasio',
      recurrence: { pattern: { daysOfWeek: ['tuesday', 'thursday'] } },
      due: new Date(2026, 11, 15),
      time: { hour: 19, minute: 0 },
    });
    expect(parseQuickAdd('Backup cada 2 semanas', NOW).recurrence).toEqual({ pattern: { type: 'weekly', interval: 2 } });
    expect(parseQuickAdd('Standup de lunes a viernes', NOW).recurrence?.pattern.daysOfWeek).toHaveLength(5);
    expect(parseQuickAdd('Pagar arriendo cada mes el 5', NOW)).toMatchObject({
      title: 'Pagar arriendo',
      recurrence: { pattern: { type: 'monthly', interval: 1 } },
      due: new Date(2027, 0, 5),
    });
    expect(parseQuickAdd('Tomar vitaminas cada día', NOW).recurrence).toEqual({ pattern: { type: 'daily', interval: 1 } });
  });

  it('si todo el texto es una fecha, no la interpreta', () => {
    expect(parseQuickAdd('mañana', NOW)).toMatchObject({ title: 'mañana', due: null });
  });

  it('una hora que ya pasó hoy va para mañana', () => {
    expect(parseQuickAdd('Llamar a las 8', NOW).due).toEqual(new Date(2026, 11, 15));
  });
});

describe('campos y vista previa', () => {
  it('vence al final del día y la hora queda como aviso', () => {
    const fields = quickAddFields(parseQuickAdd('Llamar a Ana mañana 5pm', NOW));
    expect(new Date(fields.dueAt!)).toEqual(new Date(2026, 11, 15, 23, 59));
    expect(new Date(fields.remindAt!)).toEqual(new Date(2026, 11, 15, 17, 0));
    expect(quickAddFields(parseQuickAdd('Sin fecha', NOW))).toEqual({});
  });

  it('describe lo reconocido', () => {
    expect(describeQuickAdd(parseQuickAdd('Llamar mañana 5pm', NOW), NOW)).toBe('Vence mañana · aviso 17:00');
    expect(describeQuickAdd(parseQuickAdd('Regar cada lunes', NOW), NOW)).toBe('Vence hoy · se repite: cada semana: lun');
  });
});
