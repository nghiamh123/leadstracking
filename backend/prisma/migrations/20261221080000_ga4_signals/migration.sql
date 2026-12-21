-- CreateEnum
CREATE TYPE "SignalType" AS ENUM ('call', 'zalo', 'messenger', 'form');

-- CreateEnum
CREATE TYPE "SignalSource" AS ENUM ('organic', 'ads', 'social', 'referral', 'direct');

-- AlterEnum
ALTER TYPE "SyncScope" ADD VALUE 'signals';

-- CreateTable
CREATE TABLE "ga4_signal_daily" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "type" "SignalType" NOT NULL,
    "source" "SignalSource" NOT NULL,
    "landing_path" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "ga4_signal_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ga4_signal_daily_date_idx" ON "ga4_signal_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ga4_signal_daily_website_id_date_type_source_landing_path_key" ON "ga4_signal_daily"("website_id", "date", "type", "source", "landing_path");

-- AddForeignKey
ALTER TABLE "ga4_signal_daily" ADD CONSTRAINT "ga4_signal_daily_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites"("id") ON DELETE CASCADE ON UPDATE CASCADE;
