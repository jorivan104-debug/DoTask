import { useEffect } from 'react';
import { playSound, preloadSounds } from '../lib/sounds';
import { soundForPushKind } from '../lib/taskSounds';

/**
 * Prepara los sonidos tras la primera interacción (los navegadores bloquean el audio
 * hasta entonces) y suena los avisos push que llegan con la app abierta.
 */
export function useAppSounds() {
  useEffect(() => {
    const warmUp = () => preloadSounds();
    window.addEventListener('pointerdown', warmUp, { once: true });
    window.addEventListener('keydown', warmUp, { once: true });

    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'dotask-push') return;
      // Con varias pestañas abiertas, solo suena la visible.
      if (document.visibilityState !== 'visible') return;
      const sound = soundForPushKind(e.data.kind);
      if (sound) void playSound(sound);
    };
    sw?.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('pointerdown', warmUp);
      window.removeEventListener('keydown', warmUp);
      sw?.removeEventListener('message', onMessage);
    };
  }, []);
}
