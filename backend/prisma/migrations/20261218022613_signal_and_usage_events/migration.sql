-- CreateEnum
CREATE TYPE "SignalType" AS ENUM ('call', 'zalo', 'messenger', 'form');

-- CreateEnum
CREATE TYPE "SignalSource" AS ENUM ('organic', 'ads', 'social', 'referral', 'direct');

-- CreateTable
CREATE TABLE "signal_events" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "type" "SignalType" NOT NULL,
    "page_path" TEXT NOT NULL,
    "landing_path" TEXT NOT NULL,
    "source" "SignalSource" NOT NULL,
    "referrer_host" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "session_id" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signal_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_events" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "signal_events_website_id_occurred_at_idx" ON "signal_events"("website_id", "occurred_at");

-- CreateIndex
CREATE INDEX "signal_events_occurred_at_idx" ON "signal_events"("occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "signal_events_website_id_session_id_type_key" ON "signal_events"("website_id", "session_id", "type");

-- CreateIndex
CREATE INDEX "usage_events_user_id_at_idx" ON "usage_events"("user_id", "at");

-- CreateIndex
CREATE INDEX "usage_events_at_idx" ON "usage_events"("at");

-- AddForeignKey
ALTER TABLE "signal_events" ADD CONSTRAINT "signal_events_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
