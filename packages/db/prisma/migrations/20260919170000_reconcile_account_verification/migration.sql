-- Some existing databases received this column through the former db-push setup.
-- Fresh databases must receive it through the normal migration history too.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);

ALTER TABLE "AutoImportSource" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "ImportCursor" ALTER COLUMN "seenExternalIds" DROP DEFAULT;
