CREATE TABLE `PickupAvailability` (
  `id` VARCHAR(191) NOT NULL,
  `locationId` VARCHAR(191) NOT NULL,
  `date` CHAR(10) NOT NULL,
  `opensAt` CHAR(5) NOT NULL,
  `closesAt` CHAR(5) NOT NULL,
  `timeZone` VARCHAR(80) NOT NULL,
  `interval` INTEGER NOT NULL,
  `capacity` INTEGER NOT NULL,
  UNIQUE INDEX `PickupAvailability_locationId_date_key` (`locationId`, `date`),
  PRIMARY KEY (`id`),
  CONSTRAINT `PickupAvailability_locationId_fkey` FOREIGN KEY (`locationId`) REFERENCES `Location` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `PickupSlot`
  ADD COLUMN `availabilityId` VARCHAR(191) NULL,
  ADD COLUMN `capacity` INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT `PickupSlot_availabilityId_fkey` FOREIGN KEY (`availabilityId`) REFERENCES `PickupAvailability` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `PickupAppointment`
  MODIFY `locationId` VARCHAR(191) NULL,
  ADD INDEX `PickupAppointment_slotId_idx` (`slotId`);

ALTER TABLE `PickupAppointment` DROP INDEX `PickupAppointment_slotId_key`;
