import { useCallback, useEffect, useState } from 'react';
import Celebration from './Celebration';
import { subscribeCelebration, type CelebrationEvent } from '../../lib/celebrate';

/** Muestra la celebración que se pida con `celebrate()`. */
export default function CelebrationHost() {
  const [event, setEvent] = useState<CelebrationEvent | null>(null);
  useEffect(() => subscribeCelebration(setEvent), []);
  const close = useCallback(() => setEvent(null), []);
  if (!event) return null;
  return <Celebration title={event.title} message={event.message} onClose={close} />;
}
