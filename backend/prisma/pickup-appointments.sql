CREATE TABLE `PickupSlot` (
    `id` VARCHAR(191) NOT NULL,
    `locationId` VARCHAR(191) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `timeZone` VARCHAR(80) NOT NULL,
    `closedAt` DATETIME(3) NULL,
    INDEX `PickupSlot_locationId_startsAt_idx` (`locationId`, `startsAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `PickupSlot_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `PickupAppointment` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `locationId` VARCHAR(191) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `slotId` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL DEFAULT '',
    `email` VARCHAR(191) NOT NULL DEFAULT '',
    `phone` VARCHAR(191) NOT NULL DEFAULT '',
    `startsAt` DATETIME(3) NULL,
    `endsAt` DATETIME(3) NULL,
    `timeZone` VARCHAR(80) NULL,
    `address` TEXT NOT NULL,
    `cancelledAt` DATETIME(3) NULL,
    UNIQUE INDEX `PickupAppointment_orderId_key` (`orderId`),
    UNIQUE INDEX `PickupAppointment_tokenHash_key` (`tokenHash`),
    UNIQUE INDEX `PickupAppointment_slotId_key` (`slotId`),
    INDEX `PickupAppointment_locationId_startsAt_idx` (`locationId`, `startsAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `PickupAppointment_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `PickupAppointment_slotId_fkey` FOREIGN KEY (`slotId`) REFERENCES `PickupSlot` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
