import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useMatch, useParams, useSearchParams } from 'react-router-dom';
import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { readStored, writeStored } from '../../lib/storage';
import { DESKTOP_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import AppSidebar from '../sidebar/AppSidebar';
import TaskDetailPanel from '../task-detail/TaskDetailPanel';
import NotificationBell from '../notifications/NotificationBell';
import { useSyncTimezone } from '../../hooks/useNotifications';
import { useAppSounds } from '../../hooks/useAppSounds';
import UndoToaster from '../common/UndoToaster';
import Logo from '../brand/Logo';
import CelebrationHost from '../feedback/CelebrationHost';
import { TASK_PARAM } from '../tasks/TaskRow';
import DragProvider, { type MoveTask } from '../dnd/DragProvider';
import { useUpdateTask } from '../../hooks/useSmartLists';
import { showUndo } from '../../lib/undo';

const COLLAPSED_KEY = 'dotask.sidebar.collapsed';

export default function WorkspaceLayout() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const projectMatch = useMatch('/workspaces/:workspaceId/p/:projectId/*');
  const projectId = projectMatch?.params.projectId;
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const openTaskId = params.get(TASK_PARAM);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  useSyncTimezone();
  useAppSounds();
  const updateTask = useUpdateTask(workspaceId);
  /** Tarea soltada sobre otra lista de la barra lateral. */
  const moveTask = ({ taskId, title, fromListId, toListId, toListName }: MoveTask) => {
    updateTask.mutate(
      { taskId, patch: { listId: toListId } },
      {
        onSuccess: () =>
          showUndo(`«${title}» se movió a ${toListName}`, () =>
            updateTask.mutateAsync({ taskId, patch: { listId: fromListId } }),
          ),
        onError: () => showUndo(`No se pudo mover «${title}».`),
      },
    );
  };
  const closeTask = () => {
    const next = new URLSearchParams(params);
    next.delete(TASK_PARAM);
    setParams(next);
  };

  /** Escritorio: barra fija que se puede ocultar. Móvil: panel deslizable. */
  const [collapsed, setCollapsed] = useState(() => readStored(COLLAPSED_KEY, false));
  // El panel móvil recuerda en qué ruta se abrió: al navegar se cierra solo.
  const [mobileOpenAt, setMobileOpenAt] = useState<string | null>(null);
  const mobileOpen = mobileOpenAt === pathname;
  const setMobileOpen = (open: boolean) => setMobileOpenAt(open ? pathname : null);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpenAt(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  if (!workspaceId) return null;

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      writeStored(COLLAPSED_KEY, !v);
      return !v;
    });
  };

  return (
    <div className="flex h-dvh flex-col bg-gray-50">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-white px-3 md:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-2 text-gray-600 hover:bg-gray-100 md:hidden"
            aria-label="Abrir menú"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={toggleCollapsed}
            className="hidden rounded-md p-2 text-gray-600 hover:bg-gray-100 md:block"
            aria-label={collapsed ? 'Mostrar barra lateral' : 'Ocultar barra lateral'}
            title={collapsed ? 'Mostrar barra lateral' : 'Ocultar barra lateral'}
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <Link to="/" className="shrink-0 hover:opacity-80" aria-label="DoTask, inicio">
            <Logo size={28} compact />
          </Link>
          <span className="text-gray-300" aria-hidden>
            /
          </span>
          <WorkspaceSwitcher currentWorkspaceId={workspaceId} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <NotificationBell />
          <button type="button" onClick={logout} className="shrink-0 px-2 text-sm text-gray-500 hover:text-gray-700">
            Cerrar sesión
          </button>
        </div>
      </header>

      <DragProvider onMoveTask={moveTask}>
      <div className="flex min-h-0 flex-1">
        {!collapsed && (
          <aside className="hidden w-72 shrink-0 border-r border-gray-200 md:block">
            <AppSidebar workspaceId={workspaceId} selectedProjectId={projectId} />
          </aside>
        )}

        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menú">
            <button
              type="button"
              className="absolute inset-0 bg-black/40"
              onClick={() => setMobileOpen(false)}
              aria-label="Cerrar menú"
            />
            <aside className="absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col shadow-xl">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="absolute right-2 top-2 z-10 rounded-md p-1.5 text-gray-500 hover:bg-gray-100"
                aria-label="Cerrar menú"
              >
                <X className="h-5 w-5" />
              </button>
              <AppSidebar
                workspaceId={workspaceId}
                selectedProjectId={projectId}
                onNavigate={() => setMobileOpen(false)}
              />
            </aside>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </div>

        {openTaskId && (
          // Escritorio: panel a la derecha. Móvil: pantalla completa.
          <div className={isDesktop ? 'w-[360px] shrink-0 border-l border-gray-200' : 'fixed inset-0 z-40'}>
            <TaskDetailPanel key={openTaskId} workspaceId={workspaceId} taskId={openTaskId} onClose={closeTask} />
          </div>
        )}
      </div>
      </DragProvider>
      <UndoToaster />
      <CelebrationHost />
    </div>
  );
}
