import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, FolderOpen, ListTodo, Trash2 } from 'lucide-react';
import { useProject, useUpdateProject } from '../hooks/useWorkspaceResources';
import { useNavigation } from '../hooks/useSmartLists';
import { useProjectLifecycle, useProjectLists } from '../hooks/useArchive';
import { useTrash, useTrashActions } from '../hooks/useTrash';
import { archivePath, listPath } from '../lib/workspacePaths';
import ProjectListsSection from '../components/project/ProjectListsSection';
import ProjectLinksSection from '../components/project/ProjectLinksSection';
import ActionMenu from '../components/common/ActionMenu';
import ArchiveProjectDialog from '../components/archive/ArchiveProjectDialog';
import ArchivedBanner from '../components/archive/ArchivedBanner';
import { showUndo } from '../lib/undo';

/** Proyecto: nombre, descripción, listas y enlaces. Archivado, se ve en modo solo lectura. */
export default function ProjectDetailPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const projectQ = useProject(workspaceId, projectId);
  const navQ = useNavigation(workspaceId);
  const updateProject = useUpdateProject(workspaceId, projectId);
  const lifecycle = useProjectLifecycle(workspaceId);
  const trashQ = useTrash(workspaceId);
  const trash = useTrashActions(workspaceId);
  const canDelete = !!trashQ.data?.canDeleteProjects;
  const [desc, setDesc] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const navigate = useNavigate();

  const project = projectQ.data;
  const archived = !!project?.archivedAt;
  const lists = navQ.data?.find((p) => p.id === projectId)?.lists ?? [];
  const archivedListsQ = useProjectLists(workspaceId, projectId, archived);

  if (!workspaceId || !projectId) return null;
  if (projectQ.isPending) return <p className="p-8 text-sm text-gray-500">Cargando proyecto…</p>;
  if (projectQ.isError || !project) return <p className="p-8 text-sm text-red-600">No se pudo cargar el proyecto.</p>;

  const saveName = async () => {
    const value = (name ?? '').trim();
    if (value && value !== project.name) await updateProject.mutateAsync({ name: value });
    setName(null);
  };

  const saveDesc = async () => {
    const value = (desc ?? '').trim() || null;
    if (desc !== null && value !== project.description) await updateProject.mutateAsync({ description: value });
    setDesc(null);
  };

  if (archived) {
    // Solo un proyecto archivado se puede eliminar (así nadie borra uno activo de un clic),
    // y solo lo hace el dueño del espacio. Va a la Papelera durante 30 días.
    const archivedActions = [
      {
        label: 'Mover a la Papelera',
        icon: Trash2,
        danger: true,
        hidden: !canDelete,
        confirm: `¿Mover «${project.name}» a la Papelera con todas sus listas y tareas? Se podrá restaurar durante 30 días.`,
        onSelect: async () => {
          await lifecycle.remove.mutateAsync(project.id);
          navigate(archivePath(workspaceId));
          showUndo(`«${project.name}» se movió a la Papelera`, () => trash.restore.mutateAsync({ kind: 'project', id: project.id }));
        },
      },
    ];
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
        <ArchivedBanner workspaceId={workspaceId} projectId={projectId} archivedAt={project.archivedAt!} by={project.archivedBy?.displayName} />
        <header className="mt-4 flex items-center gap-3">
          <Archive className="h-7 w-7 shrink-0 text-gray-400" aria-hidden />
          <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold text-gray-700">{project.name}</h1>
          {canDelete && <ActionMenu label={`Acciones del proyecto ${project.name}`} items={archivedActions} />}
        </header>
        {trashQ.data && !canDelete && (
          <p className="mt-2 text-xs text-gray-500">Solo el dueño del espacio puede eliminar este proyecto.</p>
        )}
        {project.description && <p className="mt-4 whitespace-pre-wrap text-sm text-gray-600">{project.description}</p>}
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Listas (solo lectura)</h2>
          <ul className="space-y-1.5">
            {(archivedListsQ.data ?? []).map((l) => (
              <li key={l.id}>
                <Link to={listPath(workspaceId, l.id)} className="flex items-center gap-3 rounded-md bg-white px-3 py-2 text-sm text-gray-700 ring-1 ring-gray-200 hover:text-blue-700">
                  <ListTodo className="h-[18px] w-[18px] text-gray-400" aria-hidden />
                  {l.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  const projectActions = [{ label: 'Archivar proyecto', icon: Archive, onSelect: () => setArchiving(true) }];

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
      {archiving && (
        <ArchiveProjectDialog
          workspaceId={workspaceId}
          projectId={projectId}
          projectName={project.name}
          onClose={() => setArchiving(false)}
          onArchived={() => navigate(archivePath(workspaceId))}
        />
      )}
      <header className="flex items-center gap-3">
        <FolderOpen className="h-7 w-7 shrink-0 text-blue-500" aria-hidden />
        <input
          value={name ?? project.name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void saveName()}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Nombre del proyecto"
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 text-2xl font-semibold text-gray-900 hover:bg-white focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <ActionMenu label={`Acciones del proyecto ${project.name}`} items={projectActions} />
      </header>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Descripción</h2>
        <textarea
          value={desc ?? project.description ?? ''}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => void saveDesc()}
          rows={3}
          placeholder="Añade una descripción al proyecto…"
          className="w-full resize-y rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </section>

      <ProjectListsSection workspaceId={workspaceId} projectId={projectId} lists={lists} />
      <ProjectLinksSection workspaceId={workspaceId} projectId={projectId} />
    </div>
  );
}
