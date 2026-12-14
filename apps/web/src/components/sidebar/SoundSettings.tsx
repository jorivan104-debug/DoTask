import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { getSoundPrefs, playSound, setSoundPrefs } from '../../lib/sounds';
import { getTapEnabled, setTapEnabled } from '../../lib/taskSounds';

/** Sonidos de la app en este dispositivo: activar, volumen y toque al abrir paneles. */
export default function SoundSettings() {
  const [prefs, setPrefs] = useState(getSoundPrefs);
  const [tap, setTap] = useState(getTapEnabled);

  const update = (p: Partial<typeof prefs>) => {
    setSoundPrefs(p);
    setPrefs(getSoundPrefs());
  };
  const Icon = prefs.enabled ? Volume2 : VolumeX;

  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs">
      <div className="flex items-center gap-2">
        <Icon className={`h-4 w-4 shrink-0 ${prefs.enabled ? 'text-blue-600' : 'text-gray-500'}`} aria-hidden />
        <span className="flex-1 font-medium text-gray-800">Sonidos de la app</span>
        <Switch label="Sonidos de la app" on={prefs.enabled} onChange={(enabled) => update({ enabled })} />
      </div>
      {prefs.enabled && (
        <div className="mt-2 space-y-2">
          <label className="flex items-center gap-2 text-gray-700">
            <span className="w-14">Volumen</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.volume * 100)}
              onChange={(e) => update({ volume: Number(e.target.value) / 100 })}
              aria-label="Volumen de los sonidos"
              className="min-w-0 flex-1 accent-blue-600"
            />
            <button type="button" onClick={() => void playSound('task-complete')} className="text-blue-700 hover:underline">
              Probar
            </button>
          </label>
          <div className="flex items-center gap-2 text-gray-700">
            <span className="flex-1">Sonido al abrir paneles</span>
            <Switch
              label="Sonido al abrir paneles"
              on={tap}
              onChange={(on) => {
                setTapEnabled(on);
                setTap(on);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-blue-600' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
          on ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}
