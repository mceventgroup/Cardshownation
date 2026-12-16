-- CreateTable
CREATE TABLE `User` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` LONGTEXT NULL,
    `email` VARCHAR(320) COLLATE utf8mb4_bin NOT NULL,
    `phone` LONGTEXT NULL,
    `city` LONGTEXT NULL,
    `state` LONGTEXT NULL,
    `passwordHash` LONGTEXT NULL,
    `sessionVersion` INTEGER NOT NULL DEFAULT 1,
    `role` ENUM('FAN', 'MODERATOR', 'ORGANIZER', 'ADMIN') NOT NULL DEFAULT 'FAN',
    `floorplannerAccessGranted` BOOLEAN NOT NULL DEFAULT false,
    `emailVerifiedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `User_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuthIdentity` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `provider` VARCHAR(191) NOT NULL,
    `providerSubject` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `providerEmail` VARCHAR(320) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `lastUsedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AuthIdentity_userId_idx`(`userId`),
    UNIQUE INDEX `AuthIdentity_provider_providerSubject_key`(`provider`, `providerSubject`),
    UNIQUE INDEX `AuthIdentity_provider_userId_key`(`provider`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmailVerificationToken` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `token` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `EmailVerificationToken_token_key`(`token`),
    INDEX `EmailVerificationToken_token_idx`(`token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PasswordResetToken` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `token` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `PasswordResetToken_token_key`(`token`),
    INDEX `PasswordResetToken_token_idx`(`token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `RateLimitBucket` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `key` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `attemptCount` INTEGER NOT NULL DEFAULT 0,
    `windowStart` DATETIME(3) NOT NULL,
    `blockedUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `RateLimitBucket_blockedUntil_idx`(`blockedUntil`),
    UNIQUE INDEX `RateLimitBucket_scope_key_key`(`scope`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `FloorplannerSubscription` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `stripeCustomerId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `stripeSubscriptionId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `stripePriceId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT false,
    `currentPeriodEnd` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `FloorplannerSubscription_userId_key`(`userId`),
    UNIQUE INDEX `FloorplannerSubscription_stripeCustomerId_key`(`stripeCustomerId`),
    UNIQUE INDEX `FloorplannerSubscription_stripeSubscriptionId_key`(`stripeSubscriptionId`),
    INDEX `FloorplannerSubscription_status_currentPeriodEnd_idx`(`status`, `currentPeriodEnd`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `BillingWebhookEvent` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `processedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `BillingWebhookEvent_type_processedAt_idx`(`type`, `processedAt`),
    INDEX `BillingWebhookEvent_userId_processedAt_idx`(`userId`, `processedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EmailSuppression` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `email` VARCHAR(320) NOT NULL,
    `reason` LONGTEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `EmailSuppression_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Organizer` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` LONGTEXT NOT NULL,
    `email` VARCHAR(320) NULL,
    `publicEmail` VARCHAR(320) NULL,
    `publicEmailConsentAt` DATETIME(3) NULL,
    `websiteUrl` LONGTEXT NULL,
    `facebookUrl` LONGTEXT NULL,
    `instagramUrl` LONGTEXT NULL,
    `verified` BOOLEAN NOT NULL DEFAULT false,
    `moderationStatus` ENUM('NEW', 'TRUSTED', 'BLOCKED') NOT NULL DEFAULT 'NEW',
    `floorplanEnabled` BOOLEAN NOT NULL DEFAULT false,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Organizer_userId_key`(`userId`),
    INDEX `Organizer_email_idx`(`email`),
    INDEX `Organizer_moderationStatus_idx`(`moderationStatus`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OrganizerApproval` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `organizerId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `autoApprove` BOOLEAN NOT NULL DEFAULT false,
    `reviewEvery` INTEGER NOT NULL DEFAULT 4,
    `approvedShowCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `OrganizerApproval_state_city_idx`(`state`, `city`),
    UNIQUE INDEX `OrganizerApproval_organizerId_city_state_key`(`organizerId`, `city`, `state`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Venue` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` VARCHAR(350) NOT NULL,
    `address1` LONGTEXT NOT NULL,
    `address2` LONGTEXT NULL,
    `city` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `postalCode` LONGTEXT NULL,
    `latitude` DOUBLE NULL,
    `longitude` DOUBLE NULL,
    `parkingInfo` LONGTEXT NULL,
    `loadInInfo` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Venue_state_idx`(`state`),
    INDEX `Venue_city_state_idx`(`city`, `state`),
    UNIQUE INDEX `Venue_name_city_state_key`(`name`, `city`, `state`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Show` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `title` LONGTEXT NOT NULL,
    `slug` VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
    `dedupeKey` VARCHAR(700) COLLATE utf8mb4_bin NULL,
    `description` LONGTEXT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `sourceType` ENUM('MANUAL', 'SUBMITTED', 'IMPORTED') NOT NULL DEFAULT 'SUBMITTED',
    `timezone` LONGTEXT NOT NULL DEFAULT 'America/Chicago',
    `startDate` DATETIME(3) NOT NULL,
    `endDate` DATETIME(3) NOT NULL,
    `startTimeLabel` LONGTEXT NULL,
    `endTimeLabel` LONGTEXT NULL,
    `city` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `isFree` BOOLEAN NOT NULL DEFAULT false,
    `admissionPrice` LONGTEXT NULL,
    `admissionNotes` LONGTEXT NULL,
    `tableCount` INTEGER NULL,
    `vendorDetails` LONGTEXT NULL,
    `estimatedAttendance` INTEGER NULL,
    `flyerImageUrl` LONGTEXT NULL,
    `websiteUrl` LONGTEXT NULL,
    `facebookUrl` LONGTEXT NULL,
    `ticketUrl` LONGTEXT NULL,
    `parkingInfo` LONGTEXT NULL,
    `loadInInfo` LONGTEXT NULL,
    `venueNotes` LONGTEXT NULL,
    `categories` JSON NOT NULL,
    `lastVerifiedAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NULL,
    `viewCount` INTEGER NOT NULL DEFAULT 0,
    `favoriteCount` INTEGER NOT NULL DEFAULT 0,
    `featuredRank` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `organizerId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `venueId` VARCHAR(191) COLLATE utf8mb4_bin NULL,

    UNIQUE INDEX `Show_slug_key`(`slug`),
    UNIQUE INDEX `Show_dedupeKey_key`(`dedupeKey`),
    INDEX `Show_state_status_startDate_idx`(`state`, `status`, `startDate`),
    INDEX `Show_city_state_status_idx`(`city`, `state`, `status`),
    INDEX `Show_slug_idx`(`slug`),
    INDEX `Show_startDate_status_idx`(`startDate`, `status`),
    INDEX `Show_status_featuredRank_idx`(`status`, `featuredRank`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ShowFloorplan` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `showId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `venueId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `name` VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
    `dataJson` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `tableCount` INTEGER NOT NULL DEFAULT 0,
    `vendorCount` INTEGER NOT NULL DEFAULT 0,
    `createdById` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `updatedById` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ShowFloorplan_showId_updatedAt_idx`(`showId`, `updatedAt`),
    INDEX `ShowFloorplan_venueId_idx`(`venueId`),
    UNIQUE INDEX `ShowFloorplan_showId_name_key`(`showId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `SavedShow` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `showId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `SavedShow_userId_showId_key`(`userId`, `showId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ShowSubmission` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `submitterName` LONGTEXT NOT NULL,
    `submitterEmail` VARCHAR(320) NOT NULL,
    `organizerId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `dedupeKey` VARCHAR(700) COLLATE utf8mb4_bin NULL,
    `payloadJson` JSON NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `notes` LONGTEXT NULL,
    `reviewerId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `reviewerRole` ENUM('FAN', 'MODERATOR', 'ORGANIZER', 'ADMIN') NULL,
    `reviewedShowId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ShowSubmission_organizerId_status_createdAt_idx`(`organizerId`, `status`, `createdAt`),
    INDEX `ShowSubmission_dedupeKey_status_idx`(`dedupeKey`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ModerationDigestDelivery` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `recipientEmail` VARCHAR(320) NOT NULL,
    `slotKey` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `pendingCount` INTEGER NOT NULL,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ModerationDigestDelivery_slotKey_sentAt_idx`(`slotKey`, `sentAt`),
    UNIQUE INDEX `ModerationDigestDelivery_recipientEmail_slotKey_key`(`recipientEmail`, `slotKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ShowReport` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `showId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `reason` LONGTEXT NOT NULL,
    `details` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ShowTag` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `showId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `label` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,

    INDEX `ShowTag_label_idx`(`label`),
    UNIQUE INDEX `ShowTag_showId_label_key`(`showId`, `label`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ImportLog` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `imported` INTEGER NOT NULL,
    `skipped` INTEGER NOT NULL,
    `errors` INTEGER NOT NULL,
    `errorDetails` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ImportLog_source_createdAt_idx`(`source`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ImportCursor` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `cursorKey` VARCHAR(191) NOT NULL,
    `seenExternalIds` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ImportCursor_source_scope_updatedAt_idx`(`source`, `scope`, `updatedAt`),
    UNIQUE INDEX `ImportCursor_source_scope_cursorKey_key`(`source`, `scope`, `cursorKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AutoImportSource` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` LONGTEXT NOT NULL,
    `url` VARCHAR(768) COLLATE utf8mb4_bin NOT NULL,
    `city` LONGTEXT NULL,
    `state` LONGTEXT NULL,
    `organizerName` LONGTEXT NULL,
    `categories` JSON NOT NULL,
    `facebookUrl` LONGTEXT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AutoImportSource_url_key`(`url`),
    INDEX `AutoImportSource_active_createdAt_idx`(`active`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserStateSubscription` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `stateCode` VARCHAR(191) NOT NULL,
    `emailEnabled` BOOLEAN NOT NULL DEFAULT true,
    `textEnabled` BOOLEAN NOT NULL DEFAULT false,
    `pushEnabled` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `UserStateSubscription_stateCode_idx`(`stateCode`),
    UNIQUE INDEX `UserStateSubscription_userId_stateCode_key`(`userId`, `stateCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserFavoriteOrganizer` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `userId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `organizerId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `UserFavoriteOrganizer_organizerId_idx`(`organizerId`),
    UNIQUE INDEX `UserFavoriteOrganizer_userId_organizerId_key`(`userId`, `organizerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `actorId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `actorRole` ENUM('FAN', 'MODERATOR', 'ORGANIZER', 'ADMIN') NULL,
    `action` VARCHAR(191) NOT NULL,
    `targetType` VARCHAR(191) NOT NULL,
    `targetId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `details` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AuditLog_action_createdAt_idx`(`action`, `createdAt`),
    INDEX `AuditLog_targetType_targetId_idx`(`targetType`, `targetId`),
    INDEX `AuditLog_actorId_createdAt_idx`(`actorId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `FacebookRoundupPost` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `pageId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `rangeStart` VARCHAR(191) NOT NULL,
    `rangeEnd` VARCHAR(191) NOT NULL,
    `message` LONGTEXT NOT NULL,
    `status` LONGTEXT NOT NULL DEFAULT 'PUBLISHING',
    `postId` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `error` LONGTEXT NULL,
    `actorId` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `FacebookRoundupPost_pageId_createdAt_idx`(`pageId`, `createdAt`),
    UNIQUE INDEX `FacebookRoundupPost_pageId_state_rangeStart_rangeEnd_key`(`pageId`, `state`, `rangeStart`, `rangeEnd`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `State` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` LONGTEXT NOT NULL,
    `slug` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `seoBlurb` LONGTEXT NULL,

    UNIQUE INDEX `State_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `floorplanner_cloud_layouts` (
    `id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
    `name` TEXT NOT NULL,
    `data` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `table_count` INTEGER NOT NULL DEFAULT 0,
    `vendor_count` INTEGER NOT NULL DEFAULT 0,
    `owner_user_id` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `owner_role` VARCHAR(191) COLLATE utf8mb4_bin NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `saved_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `floorplanner_cloud_layouts_owner_idx`(`owner_user_id`, `owner_role`, `saved_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AuthIdentity` ADD CONSTRAINT `AuthIdentity_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EmailVerificationToken` ADD CONSTRAINT `EmailVerificationToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PasswordResetToken` ADD CONSTRAINT `PasswordResetToken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `FloorplannerSubscription` ADD CONSTRAINT `FloorplannerSubscription_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BillingWebhookEvent` ADD CONSTRAINT `BillingWebhookEvent_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Organizer` ADD CONSTRAINT `Organizer_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OrganizerApproval` ADD CONSTRAINT `OrganizerApproval_organizerId_fkey` FOREIGN KEY (`organizerId`) REFERENCES `Organizer`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Show` ADD CONSTRAINT `Show_organizerId_fkey` FOREIGN KEY (`organizerId`) REFERENCES `Organizer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Show` ADD CONSTRAINT `Show_venueId_fkey` FOREIGN KEY (`venueId`) REFERENCES `Venue`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowFloorplan` ADD CONSTRAINT `ShowFloorplan_showId_fkey` FOREIGN KEY (`showId`) REFERENCES `Show`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowFloorplan` ADD CONSTRAINT `ShowFloorplan_venueId_fkey` FOREIGN KEY (`venueId`) REFERENCES `Venue`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SavedShow` ADD CONSTRAINT `SavedShow_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `SavedShow` ADD CONSTRAINT `SavedShow_showId_fkey` FOREIGN KEY (`showId`) REFERENCES `Show`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowSubmission` ADD CONSTRAINT `ShowSubmission_reviewerId_fkey` FOREIGN KEY (`reviewerId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowSubmission` ADD CONSTRAINT `ShowSubmission_organizerId_fkey` FOREIGN KEY (`organizerId`) REFERENCES `Organizer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowReport` ADD CONSTRAINT `ShowReport_showId_fkey` FOREIGN KEY (`showId`) REFERENCES `Show`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowReport` ADD CONSTRAINT `ShowReport_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ShowTag` ADD CONSTRAINT `ShowTag_showId_fkey` FOREIGN KEY (`showId`) REFERENCES `Show`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserStateSubscription` ADD CONSTRAINT `UserStateSubscription_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserFavoriteOrganizer` ADD CONSTRAINT `UserFavoriteOrganizer_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserFavoriteOrganizer` ADD CONSTRAINT `UserFavoriteOrganizer_organizerId_fkey` FOREIGN KEY (`organizerId`) REFERENCES `Organizer`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AuditLog` ADD CONSTRAINT `AuditLog_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

