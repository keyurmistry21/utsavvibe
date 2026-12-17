CREATE TABLE IF NOT EXISTS `RestockRequest` (
  `id` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `variantId` VARCHAR(191) NOT NULL,
  `productName` TEXT NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `phone` VARCHAR(40) NOT NULL,
  `market` VARCHAR(191) NOT NULL,
  `locationId` VARCHAR(191) NULL,
  `locationName` VARCHAR(191) NULL,
  `country` VARCHAR(191) NOT NULL,
  `city` VARCHAR(191) NOT NULL,
  `region` VARCHAR(191) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `RestockRequest_createdAt_idx` (`createdAt`),
  INDEX `RestockRequest_market_locationId_createdAt_idx` (`market`,`locationId`,`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
