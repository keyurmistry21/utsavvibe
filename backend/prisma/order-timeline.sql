-- Apply once to an existing database before starting the updated API.
ALTER TABLE `AuditLog` ADD COLUMN `orderId` VARCHAR(191) NULL;
CREATE INDEX `AuditLog_orderId_at_id_idx` ON `AuditLog`(`orderId`, `at`, `id`);

CREATE TABLE `OrderComment` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `author` VARCHAR(191) NOT NULL,
    `text` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `OrderComment_orderId_createdAt_id_idx`(`orderId`, `createdAt`, `id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `OrderComment_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
