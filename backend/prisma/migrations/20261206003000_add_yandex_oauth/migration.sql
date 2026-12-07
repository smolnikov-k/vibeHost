ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "yandex_id" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "users_yandex_id_key" ON "users"("yandex_id");
