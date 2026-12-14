-- Calendario estilo Google (fase C1): calendarios, eventos, bloques de tarea, excepciones y avisos. Aditiva.
-- CreateTable
CREATE TABLE "calendars" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "owner_user_id" UUID,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'blue',
    "source" TEXT NOT NULL DEFAULT 'dotask',
    "external_id" TEXT,
    "sync_token" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "calendar_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "start_at" TIMESTAMPTZ NOT NULL,
    "end_at" TIMESTAMPTZ NOT NULL,
    "original_end_at" TIMESTAMPTZ,
    "all_day" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT,
    "recurrence" JSONB,
    "color" TEXT,
    "busy" BOOLEAN NOT NULL DEFAULT true,
    "reminders" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "task_id" UUID,
    "created_by_id" UUID,
    "source" TEXT NOT NULL DEFAULT 'user',
    "external_id" TEXT,
    "etag" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_event_exceptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "original_start" TIMESTAMPTZ NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "start_at" TIMESTAMPTZ,
    "end_at" TIMESTAMPTZ,
    "title" TEXT,

    CONSTRAINT "calendar_event_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_event_notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "occurrence_start" TIMESTAMPTZ NOT NULL,
    "minutes_before" INTEGER NOT NULL,
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_event_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendars_workspace_id_owner_user_id_idx" ON "calendars"("workspace_id", "owner_user_id");

-- CreateIndex
CREATE INDEX "calendar_events_calendar_id_start_at_idx" ON "calendar_events"("calendar_id", "start_at");

-- CreateIndex
CREATE INDEX "calendar_events_task_id_idx" ON "calendar_events"("task_id");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_exceptions_event_id_original_start_key" ON "calendar_event_exceptions"("event_id", "original_start");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_notifications_event_id_occurrence_start_minu_key" ON "calendar_event_notifications"("event_id", "occurrence_start", "minutes_before");

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event_exceptions" ADD CONSTRAINT "calendar_event_exceptions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event_notifications" ADD CONSTRAINT "calendar_event_notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

