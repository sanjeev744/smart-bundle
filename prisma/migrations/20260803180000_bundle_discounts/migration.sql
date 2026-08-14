-- Bundle Group discount configuration
ALTER TABLE `bundle_groups`
  ADD COLUMN `discount_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `discount_type` VARCHAR(20) NOT NULL DEFAULT 'percentage',
  ADD COLUMN `discount_value` DECIMAL(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `discount_min_products` INTEGER NULL,
  ADD COLUMN `discount_max_amount` DECIMAL(10, 2) NULL,
  ADD COLUMN `show_savings_badge` BOOLEAN NOT NULL DEFAULT true;
