-- CreateTable
CREATE TABLE `shop_subscriptions` (
    `id` VARCHAR(191) NOT NULL,
    `shop` VARCHAR(191) NOT NULL,
    `plan_code` ENUM('FREE', 'GROWTH', 'PROFESSIONAL') NOT NULL DEFAULT 'FREE',
    `status` ENUM('ACTIVE', 'CANCELLED', 'DECLINED', 'EXPIRED', 'FROZEN', 'PENDING', 'PENDING_CANCELLATION', 'RESTRICTED') NOT NULL DEFAULT 'RESTRICTED',
    `billing_cycle` ENUM('NONE', 'EVERY_30_DAYS', 'ANNUAL') NOT NULL DEFAULT 'NONE',
    `price_amount` DECIMAL(10, 2) NULL,
    `currency_code` VARCHAR(191) NOT NULL DEFAULT 'USD',
    `shopify_subscription_id` TEXT NULL,
    `subscription_name` VARCHAR(191) NULL,
    `is_test` BOOLEAN NOT NULL DEFAULT false,
    `current_period_end` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `shop_plan_name` VARCHAR(191) NULL,
    `is_development_store` BOOLEAN NOT NULL DEFAULT false,
    `is_shopify_plus` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shop_subscriptions_shop_key`(`shop`),
    INDEX `shop_subscriptions_status_idx`(`status`),
    INDEX `shop_subscriptions_plan_code_idx`(`plan_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
