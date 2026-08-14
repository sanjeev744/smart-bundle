-- AlterTable
ALTER TABLE `bundle_groups`
  ADD COLUMN `assignment_method` VARCHAR(20) NOT NULL DEFAULT 'metafield',
  ADD COLUMN `display_enabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `display_priority` INTEGER NOT NULL DEFAULT 100;

-- CreateTable
CREATE TABLE `bundle_display_products` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `bundle_group_id` VARCHAR(191) NOT NULL,
    `shopify_product_id` VARCHAR(191) NOT NULL,
    `product_title` VARCHAR(191) NULL,
    `product_handle` VARCHAR(191) NULL,
    `product_image` TEXT NULL,
    `priority` INTEGER NOT NULL DEFAULT 100,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `bundle_display_products_bundle_group_id_shopify_product_id_key`(`bundle_group_id`, `shopify_product_id`),
    INDEX `bundle_display_products_shop_idx`(`shop`),
    INDEX `bundle_display_products_shop_shopify_product_id_idx`(`shop`, `shopify_product_id`),
    INDEX `bundle_display_products_bundle_group_id_idx`(`bundle_group_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `bundle_display_products` ADD CONSTRAINT `bundle_display_products_bundle_group_id_fkey` FOREIGN KEY (`bundle_group_id`) REFERENCES `bundle_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX `bundle_groups_shop_assignment_method_idx` ON `bundle_groups`(`shop`, `assignment_method`);
