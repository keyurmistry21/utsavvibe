-- Apply once to an existing database before running the updated API.
ALTER TABLE `Order` ADD COLUMN `pickupReadyAt` DATETIME(3) NULL;
