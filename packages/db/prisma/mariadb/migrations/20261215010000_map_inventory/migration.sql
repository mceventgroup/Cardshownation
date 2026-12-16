-- CreateTable
CREATE TABLE `MapListing` (
    `id` CHAR(64) NOT NULL,
    `layoutId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `vendorKey` CHAR(20) NOT NULL,
    `email` VARCHAR(320) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `details` JSON NULL,
    `confirmedAt` DATETIME(3) NULL,

    INDEX `MapListing_layoutId_active_vendorKey_idx`(`layoutId`, `active`, `vendorKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MapResponse` (
    `listingId` CHAR(64) NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `verdict` VARCHAR(12) NOT NULL,
    `answeredAt` DATETIME(3) NOT NULL,

    INDEX `MapResponse_userId_idx`(`userId`),
    PRIMARY KEY (`listingId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `MapListing` ADD CONSTRAINT `MapListing_layoutId_fkey` FOREIGN KEY (`layoutId`) REFERENCES `floorplanner_cloud_layouts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MapResponse` ADD CONSTRAINT `MapResponse_listingId_fkey` FOREIGN KEY (`listingId`) REFERENCES `MapListing`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MapResponse` ADD CONSTRAINT `MapResponse_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

