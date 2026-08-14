-- Display location flags for homepage / custom page / product page
ALTER TABLE `bundle_groups`
  ADD COLUMN `show_on_product_page` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `show_on_homepage` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `show_on_custom_page` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `homepage_sort_order` INTEGER NOT NULL DEFAULT 100;

CREATE INDEX `bundle_groups_shop_show_on_homepage_idx` ON `bundle_groups`(`shop`, `show_on_homepage`);
