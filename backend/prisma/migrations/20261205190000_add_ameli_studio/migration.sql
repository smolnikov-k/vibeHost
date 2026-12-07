-- CreateTable
CREATE TABLE "ameli_sessions" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Новый диалог',
    "model" TEXT NOT NULL DEFAULT 'capy-flash',
    "status" TEXT NOT NULL DEFAULT 'IDLE',
    "has_draft_changes" BOOLEAN NOT NULL DEFAULT false,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ameli_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ameli_messages" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tool_calls" JSONB,
    "changed_files" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "credits_charged" INTEGER NOT NULL DEFAULT 0,
    "model_used" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ameli_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ameli_sessions_project_id_updated_at_idx" ON "ameli_sessions"("project_id", "updated_at");

-- CreateIndex
CREATE INDEX "ameli_sessions_user_id_idx" ON "ameli_sessions"("user_id");

-- CreateIndex
CREATE INDEX "ameli_messages_session_id_created_at_idx" ON "ameli_messages"("session_id", "created_at");

-- AddForeignKey
ALTER TABLE "ameli_sessions" ADD CONSTRAINT "ameli_sessions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ameli_sessions" ADD CONSTRAINT "ameli_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ameli_messages" ADD CONSTRAINT "ameli_messages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "ameli_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
