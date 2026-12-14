// DoTask — kit de sonidos.
// Copia la carpeta mp3/ (y ogg/ si quieres) a  web/public/sounds/  y usa:
//   import { playSound } from '@/lib/sounds';
//   playSound('task-complete');

export type SoundName =
  | 'task-complete' | 'task-uncomplete' | 'task-create' | 'step-toggle'
  | 'task-important' | 'my-day-add' | 'task-delete' | 'task-archive' | 'undo'
  | 'reminder' | 'task-overdue' | 'error' | 'claude-action' | 'all-done' | 'tap';

const BASE = '/sounds';
const PREFS_KEY = 'dotask.sound';

type Prefs = { enabled: boolean; volume: number }; // volume 0..1

export function getSoundPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { enabled: true, volume: 0.7, ...JSON.parse(raw) };
  } catch { /* SSR o almacenamiento bloqueado */ }
  return { enabled: true, volume: 0.7 };
}

export function setSoundPrefs(p: Partial<Prefs>) {
  const next = { ...getSoundPrefs(), ...p };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* almacenamiento bloqueado */ }
}

let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
const buffers = new Map<SoundName, Promise<AudioBuffer>>();

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    gain = ctx.createGain();
    gain.connect(ctx.destination);
  }
  return ctx;
}

function load(name: SoundName) {
  let p = buffers.get(name);
  if (!p) {
    p = fetch(`${BASE}/${name}.mp3`)
      .then(r => r.arrayBuffer())
      .then(b => audio().decodeAudioData(b));
    buffers.set(name, p);
  }
  return p;
}

/** Precarga los sonidos más usados (llámalo tras la primera interacción). */
export function preloadSounds(names: SoundName[] = ['task-complete', 'task-create', 'step-toggle', 'tap']) {
  names.forEach(n => load(n).catch(() => {}));
}

const lastPlayed = new Map<SoundName, number>();

export async function playSound(name: SoundName) {
  const prefs = getSoundPrefs();
  if (!prefs.enabled || prefs.volume <= 0) return;
  if (typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches &&
      name === 'tap') return;

  // Evita metralla al marcar muchas cosas seguidas.
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? 0) < 60) return;
  lastPlayed.set(name, now);

  try {
    const c = audio();
    if (c.state === 'suspended') await c.resume();
    const buf = await load(name);
    const src = c.createBufferSource();
    src.buffer = buf;
    gain!.gain.value = prefs.volume;
    src.connect(gain!);
    src.start();
  } catch { /* el navegador bloqueó el audio: se ignora */ }
}
