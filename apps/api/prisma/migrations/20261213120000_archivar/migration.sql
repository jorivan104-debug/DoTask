-- Archivar y cancelar tareas, y archivar proyectos (migración unificada de PR #10 y
-- feat/archivar-eliminar). Aditiva: solo agrega columnas e índices, no toca datos.

ALTER TABLE "projects" ADD COLUMN "archived_at" TIMESTAMPTZ;
ALTER TABLE "projects" ADD COLUMN "archived_by_id" UUID;
ALTER TABLE "projects" ADD CONSTRAINT "projects_archived_by_id_fkey"
  FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "projects_workspace_id_archived_at_idx" ON "projects"("workspace_id", "archived_at");

-- archive_reason: archived | cancelled | project (archivada junto con su proyecto).
ALTER TABLE "tasks" ADD COLUMN "archived_at" TIMESTAMPTZ;
ALTER TABLE "tasks" ADD COLUMN "archive_reason" TEXT;
CREATE INDEX "tasks_archived_at_idx" ON "tasks"("archived_at");
