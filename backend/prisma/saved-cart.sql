CREATE TABLE IF NOT EXISTS SavedCart (
  id VARCHAR(191) NOT NULL PRIMARY KEY,
  owner VARCHAR(64) NOT NULL UNIQUE,
  market VARCHAR(191) NOT NULL,
  locationId VARCHAR(191),
  customerId VARCHAR(191),
  name VARCHAR(191) NOT NULL,
  email VARCHAR(254),
  phone VARCHAR(191),
  currency VARCHAR(191) NOT NULL,
  items MEDIUMTEXT NOT NULL,
  updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  emailAt DATETIME(3),
  whatsappAt DATETIME(3),
  INDEX SavedCart_updatedAt_idx (updatedAt),
  INDEX SavedCart_email_idx (email)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
