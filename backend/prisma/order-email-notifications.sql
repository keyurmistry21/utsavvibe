-- Apply once to databases that already have the pre-notification schema.
ALTER TABLE `EmailLog`
    ADD COLUMN `attachments` JSON NULL,
    ADD COLUMN `htmlBody` LONGTEXT NULL,
    ADD COLUMN `products` JSON NULL,
    ADD COLUMN `sendKey` VARCHAR(191) NULL,
    ADD COLUMN `sentAt` DATETIME(3) NULL,
    ADD COLUMN `templateName` VARCHAR(191) NULL,
    ADD COLUMN `textBody` LONGTEXT NULL,
    ADD UNIQUE INDEX `EmailLog_sendKey_key` (`sendKey`),
    ADD INDEX `EmailLog_orderId_createdAt_id_idx` (`orderId`, `createdAt`, `id`);

CREATE TABLE `OrderEmailTemplate` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `subject` TEXT NOT NULL,
    `body` TEXT NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
