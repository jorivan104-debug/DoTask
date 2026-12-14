-- C5: conexión con Google Calendar (una por usuario).
CREATE TABLE "google_calendar_links" (
    "user_id" UUID NOT NULL,
    "google_email" TEXT,
    "refresh_token" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "google_calendar_links_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "google_calendar_links" ADD CONSTRAINT "google_calendar_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
