-- CreateTable
CREATE TABLE `Session` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `isOnline` BOOLEAN NOT NULL DEFAULT false,
    `scope` TEXT NULL,
    `expires` DATETIME(3) NULL,
    `accessToken` TEXT NOT NULL,
    `userId` BIGINT NULL,
    `firstName` VARCHAR(191) NULL,
    `lastName` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `accountOwner` BOOLEAN NOT NULL DEFAULT false,
    `locale` VARCHAR(191) NULL,
    `collaborator` BOOLEAN NULL DEFAULT false,
    `emailVerified` BOOLEAN NULL DEFAULT false,
    `refreshToken` TEXT NULL,
    `refreshTokenExpires` DATETIME(3) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bundle_groups` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('Active', 'Disabled') NOT NULL DEFAULT 'Active',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `bundle_groups_shop_idx`(`shop`),
    INDEX `bundle_groups_shop_status_idx`(`shop`, `status`),
    INDEX `bundle_groups_shop_title_idx`(`shop`, `title`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bundle_products` (
    `id` VARCHAR(191) NOT NULL,
    `bundle_group_id` VARCHAR(191) NOT NULL,
    `shopify_product_id` VARCHAR(191) NOT NULL,
    `shopify_variant_id` VARCHAR(191) NOT NULL,
    `product_title` VARCHAR(191) NULL,
    `variant_title` VARCHAR(191) NULL,
    `product_image` TEXT NULL,
    `price` VARCHAR(191) NULL,
    `compare_at_price` VARCHAR(191) NULL,
    `inventory_quantity` INTEGER NULL,
    `default_quantity` INTEGER NOT NULL DEFAULT 1,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `bundle_products_bundle_group_id_idx`(`bundle_group_id`),
    UNIQUE INDEX `bundle_products_bundle_group_id_shopify_product_id_shopify_v_key`(`bundle_group_id`, `shopify_product_id`, `shopify_variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `bundle_products` ADD CONSTRAINT `bundle_products_bundle_group_id_fkey` FOREIGN KEY (`bundle_group_id`) REFERENCES `bundle_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
