import { es as chronoEs } from 'chrono-node';
import type { Recurrence, Weekday } from '../hooks/useSmartLists';
import { addDays, startOfDay } from './day';
import { describeRecurrence } from './recurrence';

/**
 * Fechas en lenguaje natural para «Agregar una tarea», en español: «Pagar luz mañana 5pm»,
 * «Informe el viernes», «Regar plantas cada lunes», «Entregar 3 de enero a las 9».
 * Reglas propias para horas, «pasado mañana» y repeticiones, y chrono-node (es) para
 * el resto de fechas. Devuelve el título limpio y lo reconocido, para mostrarlo antes de guardar.
 */
export interface QuickAdd {
  title: string;
  /** Día local de vencimiento (medianoche local). */
  due: Date | null;
  /** Hora del aviso, si se escribió una hora. */
  time: { hour: number; minute: number } | null;
  recurrence: Recurrence | null;
  /** Fragmentos del texto reconocidos (para resaltarlos o explicarlos). */
  matches: string[];
  /** Si se escribió el día («mañana», «el viernes»…), no solo una hora o una repetición. */
  dateGiven?: boolean;
  /** Todo el texto era una fecha («mañana»): no se interpretó nada. */
  onlyDate?: boolean;
  /** Si la hora traía «am/pm» o «de la tarde»: sin eso, «a las 3» es ambiguo. */
  meridiem?: boolean;
}

const L = '[\\p{L}\\d]';
/** Límites de palabra que funcionan con tildes y ñ (\\b no los reconoce). */
const word = (pattern: string) => new RegExp(`(?<!${L})(?:${pattern})(?!${L})`, 'iu');

const DAY_WORDS: Record<string, Weekday> = {
  domingo: 'sunday',
  lunes: 'monday',
  martes: 'tuesday',
  miercoles: 'wednesday',
  jueves: 'thursday',
  viernes: 'friday',
  sabado: 'saturday',
};
const WEEKDAY_INDEX: Weekday[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WORKDAYS: Weekday[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const DAY_NAME = 'lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?';
const UNITS: Record<string, Recurrence['pattern']['type']> = { dia: 'daily', semana: 'weekly', mes: 'monthly', ano: 'yearly' };

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Las tres primeras letras distinguen los días («lun», «mie», «sab»…), en singular o plural. */
const weekdayOf = (name: string): Weekday => {
  const prefix = plain(name).slice(0, 3);
  return Object.entries(DAY_WORDS).find(([key]) => key.startsWith(prefix))![1];
};

/** Quita un fragmento del texto, con la preposición que lo introducía («el», «para el», «a las»…). */
function cut(text: string, index: number, length: number) {
  let left = text.slice(0, index);
  const right = text.slice(index + length);
  left = left.replace(/(?:(?<![\p{L}\d])(?:para|el|la|las|los|de|del|a|al|en|este|esta|desde|hasta)\s+)+$/iu, '');
  return `${left} ${right}`;
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/[\s,;:-]+$/u, '').trim();

function parseRecurrence(text: string): { recurrence: Recurrence; match: RegExpExecArray; monthDay?: number } | null {
  const rules: [RegExp, (m: RegExpExecArray) => { recurrence: Recurrence; monthDay?: number }][] = [
    [
      word('cada mes el (\\d{1,2})|el (\\d{1,2}) de cada mes'),
      (m) => ({ recurrence: { pattern: { type: 'monthly', interval: 1 } }, monthDay: Number(m[1] ?? m[2]) }),
    ],
    [word('(?:de lunes a viernes|entre semana|(?:los |en )?d[ií]as (?:laborables|h[aá]biles))'), () => ({ recurrence: { pattern: { type: 'weekly', interval: 1, daysOfWeek: WORKDAYS } } })],
    [
      word(`(?:cada|todos los|todas las) (${DAY_NAME})((?:\\s*(?:,|y)\\s*(?:${DAY_NAME}))*)`),
      (m) => {
        const names = [m[1]!, ...(m[2] ?? '').split(/\s*(?:,|y)\s*/).filter(Boolean)];
        const days = [...new Set(names.map(weekdayOf))];
        return { recurrence: { pattern: { type: 'weekly', interval: 1, daysOfWeek: days } } };
      },
    ],
    [
      word('cada (\\d{1,3}) (d[ií]as|semanas|meses|a[nñ]os)'),
      (m) => {
        const unit = plain(m[2]!).replace(/s$/, '').replace(/e$/, '').replace('anos', 'ano');
        const type = UNITS[unit === 'mes' || unit === 'me' ? 'mes' : unit] ?? 'daily';
        return { recurrence: { pattern: { type, interval: Math.max(1, Number(m[1])) } } };
      },
    ],
    [word('cada d[ií]a|todos los d[ií]as|diariamente|a diario'), () => ({ recurrence: { pattern: { type: 'daily', interval: 1 } } })],
    [word('cada semana|todas las semanas|semanalmente'), () => ({ recurrence: { pattern: { type: 'weekly', interval: 1 } } })],
    [word('cada mes|todos los meses|mensualmente'), () => ({ recurrence: { pattern: { type: 'monthly', interval: 1 } } })],
    [word('cada a[nñ]o|todos los a[nñ]os|anualmente'), () => ({ recurrence: { pattern: { type: 'yearly', interval: 1 } } })],
  ];
  for (const [regex, build] of rules) {
    const match = regex.exec(text);
    if (match) return { ...build(match), match };
  }
  return null;
}

function parseTime(text: string): { hour: number; minute: number; match: RegExpExecArray } | null {
  const rules = [
    // «a las 5 de la tarde», «a las 9:30 de la mañana», «a las 8 de la noche»
    word('(?:a las |a la )?(\\d{1,2})(?::(\\d{2}))? de la (mañana|tarde|noche|madrugada)'),
    // «5pm», «10:30 am», «a las 5 p. m.»
    word('(?:a las |a la )?(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?\\s?m\\.?|p\\.?\\s?m\\.?)(?!\\p{L})'),
    // «a las 17:00», «a las 9», «17:30»
    word('a las (\\d{1,2})(?::(\\d{2}))?|a la (1)(?::(\\d{2}))?|(\\d{1,2}):(\\d{2})'),
  ];
  for (const [i, regex] of rules.entries()) {
    const m = regex.exec(text);
    if (!m) continue;
    let hour = Number(m[1] ?? m[3] ?? m[5]);
    const minute = Number((i === 2 ? (m[2] ?? m[4] ?? m[6]) : m[2]) ?? 0);
    if (i === 0) {
      const part = plain(m[3]!);
      if ((part === 'tarde' || part === 'noche') && hour < 12) hour += 12;
      if (part === 'manana' && hour === 12) hour = 0;
    }
    if (i === 1) {
      const pm = /^p/i.test(m[3]!);
      if (pm && hour < 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
    }
    if (hour > 23 || minute > 59) continue;
    return { hour, minute, match: m };
  }
  return null;
}

/** Primer día (desde hoy) que cumple la repetición. */
function firstOccurrence(recurrence: Recurrence, today: Date, monthDay?: number): Date {
  const days = recurrence.pattern.daysOfWeek;
  if (recurrence.pattern.type === 'weekly' && days?.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      if (days.includes(WEEKDAY_INDEX[d.getDay()]!)) return d;
    }
  }
  if (recurrence.pattern.type === 'monthly' && monthDay) {
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), monthDay);
    return thisMonth >= today ? thisMonth : new Date(today.getFullYear(), today.getMonth() + 1, monthDay);
  }
  return today;
}

/** Fragmentos que chrono reconoce pero que en un título casi nunca son fechas. */
const AMBIGUOUS = /^(?:tarde|noche|ma[ñn]ana|ahora|hoy en d[ií]a)$/iu;

export function parseQuickAdd(input: string, now = new Date()): QuickAdd {
  let text = input;
  const matches: string[] = [];
  const today = startOfDay(now);
  let due: Date | null = null;
  let time: QuickAdd['time'] = null;
  let recurrence: Recurrence | null = null;
  let monthDay: number | undefined;

  const rec = parseRecurrence(text);
  if (rec) {
    recurrence = rec.recurrence;
    monthDay = rec.monthDay;
    matches.push(rec.match[0]);
    text = cut(text, rec.match.index, rec.match[0].length);
  }

  const t = parseTime(text);
  let meridiem = false;
  if (t) {
    time = { hour: t.hour, minute: t.minute };
    meridiem = /[ap]\.?\s?m|de la/iu.test(t.match[0]);
    matches.push(t.match[0]);
    text = cut(text, t.match.index, t.match[0].length);
  }

  const relative = word('pasado mañana|pasado manana|hoy|mañana|manana').exec(text);
  if (relative) {
    const key = plain(relative[0]);
    due = addDays(today, key.startsWith('pasado') ? 2 : key === 'hoy' ? 0 : 1);
    matches.push(relative[0]);
    text = cut(text, relative.index, relative[0].length);
  } else {
    const found = chronoEs.parse(text, now, { forwardDate: true }).find((r) => !AMBIGUOUS.test(r.text.trim()));
    if (found) {
      const date = found.start.date();
      due = startOfDay(date);
      if (!time && found.start.isCertain('hour')) time = { hour: date.getHours(), minute: date.getMinutes() };
      matches.push(found.text);
      text = cut(text, found.index, found.text.length);
    }
  }

  const dateGiven = !!due;
  if (recurrence && !due) due = firstOccurrence(recurrence, today, monthDay);
  // Solo una hora: hoy si aún no pasó; si no, mañana.
  if (time && !due) {
    const atToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), time.hour, time.minute);
    due = atToday > now ? today : addDays(today, 1);
  }

  const title = tidy(text);
  // Si todo era fecha («mañana»), mejor no interpretar nada: el título no puede quedar vacío.
  if (!title) return { title: input.trim(), due: null, time: null, recurrence: null, matches: [], onlyDate: true };
  return { title, due, time, recurrence, matches, dateGiven, meridiem };
}

/** Los campos de la tarea: vence al final del día; la hora, si la hay, es el aviso. */
export function quickAddFields(parsed: QuickAdd): { dueAt?: string; remindAt?: string; recurrence?: Recurrence } {
  if (!parsed.due) return {};
  const due = parsed.due;
  const end = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 23, 59);
  const remind = parsed.time ? new Date(due.getFullYear(), due.getMonth(), due.getDate(), parsed.time.hour, parsed.time.minute) : null;
  return {
    dueAt: end.toISOString(),
    ...(remind ? { remindAt: remind.toISOString() } : {}),
    ...(parsed.recurrence ? { recurrence: parsed.recurrence } : {}),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «Vence mar 15 dic · Aviso 17:00 · Se repite: Semanalmente: lun». */
export function describeQuickAdd(parsed: QuickAdd, now = new Date()): string | null {
  if (!parsed.due) return null;
  const today = startOfDay(now);
  const diff = Math.round((parsed.due.getTime() - today.getTime()) / 86_400_000);
  const day =
    diff === 0
      ? 'hoy'
      : diff === 1
        ? 'mañana'
        : parsed.due.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  const parts = [`Vence ${day}`];
  if (parsed.time) parts.push(`aviso ${pad(parsed.time.hour)}:${pad(parsed.time.minute)}`);
  if (parsed.recurrence) parts.push(`se repite: ${describeRecurrence(parsed.recurrence).toLowerCase()}`);
  return parts.join(' · ');
}


/* ---------------------------------------------------------------------------------------
 * «Crear evento» del calendario: «Reunión mañana de 3 a 4pm», «Almuerzo el viernes a la 1»,
 * «Yoga cada lunes 7am». Usa el mismo intérprete y añade rangos de horas.
 * ------------------------------------------------------------------------------------- */

export interface EventQuickAdd {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  recurrence: Recurrence | null;
  matches: string[];
}

/** El hueco donde se abrió la ventana: da el día y la duración si el texto no los dice. */
export interface EventSlot {
  start: Date;
  end: Date;
  allDay: boolean;
}

const MERIDIEM = '(a\\.?\\s?m\\.?|p\\.?\\s?m\\.?|de la (?:mañana|manana|tarde|noche|madrugada))';
const HM = '(\\d{1,2})(?::(\\d{2}))?';

function withMeridiem(hour: number, meridiem: string): number {
  const m = plain(meridiem);
  const pm = /^p/.test(m) || m.includes('tarde') || m.includes('noche');
  if (pm && hour < 12) return hour + 12;
  if (!pm && hour === 12) return 0;
  return hour;
}

/** Sin «am/pm», una hora de 1 a 6 casi siempre es de la tarde para una cita («de 3 a 4»). */
const guessPm = (hour: number) => (hour >= 1 && hour < 7 ? hour + 12 : hour);

function parseTimeRange(text: string): { start: number; end: number; match: RegExpExecArray } | null {
  const rules = [
    word(`(?:de|desde) (?:las |la )?${HM}\\s*${MERIDIEM}? (?:a|hasta) (?:las |la )?${HM}\\s*${MERIDIEM}?`),
    word(`${HM}\\s*${MERIDIEM}?\\s*[-–]\\s*${HM}\\s*${MERIDIEM}?`),
  ];
  for (const [i, regex] of rules.entries()) {
    const m = regex.exec(text);
    if (!m) continue;
    const [h1, m1, mer1, h2, m2, mer2] = [Number(m[1]), Number(m[2] ?? 0), m[3], Number(m[4]), Number(m[5] ?? 0), m[6]];
    // «3-4» suelto puede ser cualquier cosa: con guion se exige «:» o «am/pm».
    if (i === 1 && !m[2] && !m[5] && !mer1 && !mer2) continue;
    if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) continue;
    let end = mer2 ? withMeridiem(h2, mer2) : h2;
    let start: number;
    if (mer1) start = withMeridiem(h1, mer1);
    else if (mer2) {
      // «de 3 a 4pm» → 15:00; «de 11 a 1pm» → 11:00.
      const same = withMeridiem(h1, mer2);
      start = same * 60 + m1 < end * 60 + m2 ? same : h1;
    } else {
      start = guessPm(h1);
      if (end * 60 + m2 <= start * 60 + m1 && end < 12) end += 12;
    }
    return { start: start * 60 + m1, end: end * 60 + m2, match: m };
  }
  return null;
}

const atMinutes = (day: Date, minutes: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60);

/**
 * Interpreta el título de un evento nuevo. Devuelve null si no reconoce nada.
 * Sin día escrito se usa el del hueco; sin fin, la duración del hueco (1 h si era «Todo el día»).
 */
export function parseEventQuickAdd(input: string, slot: EventSlot, now = new Date()): EventQuickAdd | null {
  let text = input;
  const range = parseTimeRange(text);
  if (range) text = cut(text, range.match.index, range.match[0].length);
  const parsed = parseQuickAdd(text, now);
  const nothing = !range && !parsed.due && !parsed.time && !parsed.recurrence;
  if (nothing || parsed.onlyDate || !tidy(text)) return null;

  const matches = [...(range ? [range.match[0]] : []), ...parsed.matches];
  // Día: el escrito, el primero de la repetición o el del hueco.
  let day = parsed.dateGiven || parsed.recurrence ? parsed.due! : startOfDay(slot.start);
  // «mañana … cada lunes»: la serie empieza el primer lunes desde ese día.
  const weekdays = parsed.recurrence?.pattern.daysOfWeek;
  if (weekdays?.length) for (let i = 0; i < 7 && !weekdays.includes(WEEKDAY_INDEX[day.getDay()]!); i++) day = addDays(day, 1);
  const slotMinutes = Math.max(15, Math.round((slot.end.getTime() - slot.start.getTime()) / 60_000));
  const duration = slot.allDay ? 60 : slotMinutes;

  if (range) {
    const start = atMinutes(day, range.start);
    let end = atMinutes(day, range.end);
    if (end <= start) end = atMinutes(addDays(day, 1), range.end); // «de 10pm a 2am»
    return { title: parsed.title, start, end, allDay: false, recurrence: parsed.recurrence, matches };
  }
  if (parsed.time) {
    const hour = parsed.meridiem ? parsed.time.hour : guessPm(parsed.time.hour);
    const start = atMinutes(day, hour * 60 + parsed.time.minute);
    return { title: parsed.title, start, end: new Date(start.getTime() + duration * 60_000), allDay: false, recurrence: parsed.recurrence, matches };
  }
  // Solo el día: se conserva la hora del hueco (o «Todo el día»).
  if (slot.allDay) {
    const days = Math.max(1, Math.round((startOfDay(slot.end).getTime() - startOfDay(slot.start).getTime()) / 86_400_000));
    return { title: parsed.title, start: day, end: addDays(day, days), allDay: true, recurrence: parsed.recurrence, matches };
  }
  const start = atMinutes(day, slot.start.getHours() * 60 + slot.start.getMinutes());
  return { title: parsed.title, start, end: new Date(start.getTime() + duration * 60_000), allDay: false, recurrence: parsed.recurrence, matches };
}

/** «mañana · 15:00–16:00 · se repite: cada semana: lun». */
export function describeEventQuickAdd(parsed: EventQuickAdd, now = new Date()): string {
  const today = startOfDay(now);
  const diff = Math.round((startOfDay(parsed.start).getTime() - today.getTime()) / 86_400_000);
  const day =
    diff === 0
      ? 'hoy'
      : diff === 1
        ? 'mañana'
        : parsed.start.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const parts = [day, parsed.allDay ? 'todo el día' : `${hm(parsed.start)}–${hm(parsed.end)}`];
  if (parsed.recurrence) parts.push(`se repite: ${describeRecurrence(parsed.recurrence).toLowerCase()}`);
  return parts.join(' · ');
}
