CREATE TYPE "TopicPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

CREATE TYPE "TopicLibraryStatus" AS ENUM (
    'PENDING',
    'QUEUED',
    'SCRIPT_GENERATED',
    'VIDEO_GENERATED',
    'UPLOADED',
    'FAILED',
    'SKIPPED'
);

CREATE TABLE "TopicImportBatch" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TopicImportBatch_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Topic"
ADD COLUMN "libraryStatus" "TopicLibraryStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "priority" "TopicPriority" NOT NULL DEFAULT 'MEDIUM',
ADD COLUMN "importBatchId" TEXT,
ADD COLUMN "importPosition" INTEGER,
ADD COLUMN "errorMessage" TEXT,
ADD COLUMN "queuedAt" TIMESTAMP(3),
ADD COLUMN "allowRegeneration" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Topic_libraryStatus_priority_createdAt_idx"
ON "Topic"("libraryStatus", "priority", "createdAt");

CREATE INDEX "Topic_category_idx" ON "Topic"("category");

CREATE INDEX "Topic_importBatchId_importPosition_idx"
ON "Topic"("importBatchId", "importPosition");

ALTER TABLE "Topic"
ADD CONSTRAINT "Topic_importBatchId_fkey"
FOREIGN KEY ("importBatchId") REFERENCES "TopicImportBatch"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TYPE "ContentStatus" ADD VALUE 'QUEUED';

