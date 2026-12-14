export function listPath(workspaceId: string, listId: string) {
  return `/workspaces/${workspaceId}/l/${listId}`;
}

export function projectDetailPath(workspaceId: string, projectId: string) {
  return `/workspaces/${workspaceId}/p/${projectId}`;
}

export function workspaceRootPath(workspaceId: string) {
  return `/workspaces/${workspaceId}`;
}

export function smartListPath(workspaceId: string, slug: string) {
  return `/workspaces/${workspaceId}/${slug}`;
}

/** «Archivo»: tareas archivadas o canceladas y proyectos archivados. */
export function archivePath(workspaceId: string) {
  return `/workspaces/${workspaceId}/archivo`;
}
