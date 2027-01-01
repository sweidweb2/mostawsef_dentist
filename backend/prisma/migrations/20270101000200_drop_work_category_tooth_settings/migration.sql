-- Every work can now take teeth, and a work's quantity is always typed. The per-category tooth
-- settings (teeth on the chart, quantity per tooth, chart colour) are gone.
-- No data is lost: items keep their stored quantity, chart and teeth (work_items /
-- work_item_teeth are untouched); only the categories' settings are dropped.

-- The checks reference the columns: drop them first.
ALTER TABLE "work_categories" DROP CONSTRAINT IF EXISTS "work_categories_quantity_mode_check";
ALTER TABLE "work_categories" DROP CONSTRAINT IF EXISTS "work_categories_chart_color_check";

-- AlterTable
ALTER TABLE "work_categories" DROP COLUMN IF EXISTS "toothSelection",
DROP COLUMN IF EXISTS "quantityMode",
DROP COLUMN IF EXISTS "chartColor";

-- DropEnum
DROP TYPE IF EXISTS "ToothSelection";
DROP TYPE IF EXISTS "QuantityMode";
