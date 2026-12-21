-- CreateTable
CREATE TABLE "hosting_storage_daily" (
    "id" TEXT NOT NULL,
    "hosting_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "used_mb" DOUBLE PRECISION,
    "limit_mb" DOUBLE PRECISION,
    "site_mb" DOUBLE PRECISION,
    "inodes_used" INTEGER,
    "inodes_limit" INTEGER,
    "error" TEXT,
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hosting_storage_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hosting_storage_daily_hosting_id_date_key" ON "hosting_storage_daily"("hosting_id", "date");

-- AddForeignKey
ALTER TABLE "hosting_storage_daily" ADD CONSTRAINT "hosting_storage_daily_hosting_id_fkey" FOREIGN KEY ("hosting_id") REFERENCES "hosting_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
