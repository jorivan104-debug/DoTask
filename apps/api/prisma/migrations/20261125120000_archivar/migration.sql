-- Archivar proyectos y tareas (y cancelar tareas). Migración aditiva: no borra datos.
ALTER TABLE "projects" ADD COLUMN "archived_at" TIMESTAMPTZ;
CREATE INDEX "projects_workspace_id_archived_at_idx" ON "projects"("workspace_id", "archived_at");

ALTER TABLE "tasks" ADD COLUMN "archived_at" TIMESTAMPTZ;
ALTER TABLE "tasks" ADD COLUMN "archive_reason" TEXT;
CREATE INDEX "tasks_archived_at_idx" ON "tasks"("archived_at");
