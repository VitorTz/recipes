-- PostgreSQL schema for Caderno de Receitas (NeonDB)
-- Safe to re-run via backend/init_db.py on existing databases.

CREATE TABLE IF NOT EXISTS ingredients (
    id SERIAL PRIMARY KEY,
    name VARCHAR(140) NOT NULL,
    default_unit VARCHAR(40) NOT NULL DEFAULT 'g',
    category VARCHAR(80) NOT NULL DEFAULT 'Geral',
    in_stock BOOLEAN NOT NULL DEFAULT FALSE,
    stock_quantity VARCHAR(60) NOT NULL DEFAULT '',
    storage_location VARCHAR(80) NOT NULL DEFAULT 'Despensa',
    expires_at DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS in_stock BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS stock_quantity VARCHAR(60) NOT NULL DEFAULT '';
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS storage_location VARCHAR(80) NOT NULL DEFAULT 'Despensa';
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS expires_at DATE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ingredients_name_lower
    ON ingredients (LOWER(TRIM(name)));

CREATE TABLE IF NOT EXISTS utensils (
    id SERIAL PRIMARY KEY,
    name VARCHAR(140) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'Eletrodoméstico',
    owned BOOLEAN NOT NULL DEFAULT TRUE,
    condition VARCHAR(60) NOT NULL DEFAULT 'Bom',
    notes VARCHAR(200) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE utensils ADD COLUMN IF NOT EXISTS owned BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE utensils ADD COLUMN IF NOT EXISTS condition VARCHAR(60) NOT NULL DEFAULT 'Bom';
ALTER TABLE utensils ADD COLUMN IF NOT EXISTS notes VARCHAR(200) NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_utensils_name_lower
    ON utensils (LOWER(TRIM(name)));

CREATE TABLE IF NOT EXISTS recipes (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category VARCHAR(80) NOT NULL DEFAULT 'Almoço',
    prep_time_min INTEGER,
    cook_time_min INTEGER,
    servings INTEGER,
    active_step_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
    id SERIAL PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    quantity VARCHAR(60) NOT NULL DEFAULT '',
    unit VARCHAR(40) NOT NULL DEFAULT '',
    notes VARCHAR(200) NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe
    ON recipe_ingredients (recipe_id, sort_order);

CREATE TABLE IF NOT EXISTS recipe_utensils (
    id SERIAL PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    utensil_id INTEGER NOT NULL REFERENCES utensils(id) ON DELETE RESTRICT,
    notes VARCHAR(200) NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_recipe_utensils_recipe
    ON recipe_utensils (recipe_id, sort_order);

CREATE TABLE IF NOT EXISTS recipe_steps (
    id SERIAL PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL,
    instruction TEXT NOT NULL,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_recipe_steps_recipe
    ON recipe_steps (recipe_id, step_order);

CREATE TABLE IF NOT EXISTS recipe_photos (
    id SERIAL PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    r2_key VARCHAR(500) NOT NULL,
    caption VARCHAR(240) NOT NULL DEFAULT '',
    is_cover BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recipe_photos_recipe
    ON recipe_photos (recipe_id, sort_order);

-- Shopping lists (supports both one-off active lists and reusable recurring templates)
CREATE TABLE IF NOT EXISTS shopping_lists (
    id SERIAL PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_template BOOLEAN NOT NULL DEFAULT FALSE,
    source_template_id INTEGER REFERENCES shopping_lists(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shopping_lists_template
    ON shopping_lists (is_template, updated_at DESC);

CREATE TABLE IF NOT EXISTS shopping_list_items (
    id SERIAL PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
    ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
    item_name VARCHAR(160) NOT NULL,
    quantity VARCHAR(60) NOT NULL DEFAULT '',
    unit VARCHAR(40) NOT NULL DEFAULT '',
    category VARCHAR(80) NOT NULL DEFAULT 'Geral',
    notes VARCHAR(200) NOT NULL DEFAULT '',
    is_checked BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_shopping_list_items_list
    ON shopping_list_items (list_id, sort_order, id);
