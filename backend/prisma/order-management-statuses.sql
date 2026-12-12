-- Apply once to an existing database before running the updated API.
ALTER TABLE `Order`
    ADD COLUMN `archivedAt` DATETIME(3) NULL,
    ADD COLUMN `fulfillmentStage` VARCHAR(191) NULL,
    ADD COLUMN `fulfillmentScheduledAt` DATETIME(3) NULL,
    ADD COLUMN `paymentDueAt` DATETIME(3) NULL,
    ADD COLUMN `paymentExpiredAt` DATETIME(3) NULL,
    ADD COLUMN `manualPaidAmount` INTEGER NOT NULL DEFAULT 0;
ALTER TABLE `OrderItem` ADD COLUMN `fulfilledQuantity` INTEGER NOT NULL DEFAULT 0;
