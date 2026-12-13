-- Archivar proyectos: el proyecto y sus tareas dejan de verse sin borrarse y se pueden reactivar.

ALTER TABLE "projects" ADD COLUMN "archived_at" TIMESTAMPTZ;
ALTER TABLE "projects" ADD COLUMN "archived_by_id" UUID;
ALTER TABLE "projects" ADD CONSTRAINT "projects_archived_by_id_fkey"
  FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "projects_workspace_id_archived_at_idx" ON "projects"("workspace_id", "archived_at");

ALTER TABLE "tasks" ADD COLUMN "archived_at" TIMESTAMPTZ;
