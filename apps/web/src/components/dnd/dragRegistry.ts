import { createContext, useContext, useEffect, useRef } from 'react';

export type ReorderHandler = (ids: string[]) => void;

export interface DragRegistry {
  register: (containerId: string, handler: ReorderHandler) => () => void;
}

export const RegistryContext = createContext<DragRegistry | null>(null);

/** Una lista ordenable registra aquí qué hacer con el orden nuevo. */
export function useReorderHandler(containerId: string | null, handler: ReorderHandler) {
  const registry = useContext(RegistryContext);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!registry || !containerId) return;
    return registry.register(containerId, (ids) => ref.current(ids));
  }, [registry, containerId]);
}
