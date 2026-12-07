ALTER TABLE "subscriptions"
ADD COLUMN "yookassa_payment_method_id" TEXT,
ADD COLUMN "auto_renew" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "renewal_consent_at" TIMESTAMP(3),
ADD COLUMN "renewal_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "next_renewal_attempt_at" TIMESTAMP(3),
ADD COLUMN "renewal_idempotency_key" TEXT,
ADD COLUMN "renewal_payment_id" TEXT,
ADD COLUMN "last_renewal_error" TEXT,
ADD COLUMN "renewal_reminder_sent_at" TIMESTAMP(3);

ALTER TABLE "payment_events" ALTER COLUMN "provider" SET DEFAULT 'yookassa';

CREATE INDEX "subscriptions_auto_renew_current_period_end_idx" ON "subscriptions"("auto_renew", "current_period_end");
