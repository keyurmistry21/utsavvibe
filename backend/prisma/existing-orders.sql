CREATE TABLE IF NOT EXISTS ExistingOrder (
  number VARCHAR(150) PRIMARY KEY,
  name VARCHAR(191) NOT NULL,
  email VARCHAR(191) NOT NULL,
  phone VARCHAR(191) NOT NULL,
  country VARCHAR(191) NOT NULL,
  placed VARCHAR(191) NOT NULL,
  payment VARCHAR(191) NOT NULL,
  fulfillment VARCHAR(191) NOT NULL,
  total VARCHAR(191) NOT NULL,
  currency VARCHAR(191) NOT NULL,
  products MEDIUMTEXT NOT NULL,
  marketing VARCHAR(191) NOT NULL,
  INDEX ExistingOrder_placed_idx (placed)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
