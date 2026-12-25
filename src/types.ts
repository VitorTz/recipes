/** Shared TypeScript interfaces matching the FastAPI backend responses and payloads. */

export interface AuthSession {
  authenticated: boolean;
  username?: string;
}

export interface Ingredient {
  id: number;
  name: string;
  default_unit: string;
  category: string;
  in_stock: boolean;
  stock_quantity: string;
  storage_location: string;
  expires_at: string | null;
  created_at: string;
  usage_count?: number;
}

export interface Utensil {
  id: number;
  name: string;
  category: string;
  owned: boolean;
  condition: string;
  notes: string;
  created_at: string;
  usage_count?: number;
}

export interface RecipeSummary {
  id: number;
  title: string;
  description: string;
  category: string;
  prep_time_min: number | null;
  cook_time_min: number | null;
  servings: number | null;
  active_step_id: number | null;
  updated_at: string;
  ingredient_count: number;
  total_steps: number;
  completed_steps: number;
  cover_url: string | null;
  utensil_names: string[];
}

export interface RecipeIngredient {
  id: number;
  ingredient_id: number;
  ingredient_name: string;
  ingredient_category: string;
  in_stock: boolean;
  quantity: string;
  unit: string;
  notes: string;
  sort_order: number;
}

export interface RecipeUtensil {
  id: number;
  utensil_id: number;
  utensil_name: string;
  utensil_category: string;
  owned: boolean;
  notes: string;
  sort_order: number;
}

export interface RecipeStep {
  id: number;
  step_order: number;
  instruction: string;
  is_completed: boolean;
  completed_at: string | null;
}

export interface RecipePhoto {
  id: number;
  r2_key: string;
  caption: string;
  is_cover: boolean;
  sort_order: number;
  created_at: string;
  url: string;
}

export interface RecipeDetail {
  id: number;
  title: string;
  description: string;
  category: string;
  prep_time_min: number | null;
  cook_time_min: number | null;
  servings: number | null;
  active_step_id: number | null;
  created_at: string;
  updated_at: string;
  ingredients: RecipeIngredient[];
  utensils: RecipeUtensil[];
  steps: RecipeStep[];
  photos: RecipePhoto[];
}

export interface RecipePayload {
  title: string;
  description: string;
  category: string;
  prep_time_min: number | null;
  cook_time_min: number | null;
  servings: number | null;
  ingredients: Array<{
    ingredient_id: number;
    quantity: string;
    unit: string;
    notes: string;
  }>;
  utensils: Array<{
    utensil_id: number;
    notes: string;
  }>;
  steps: Array<{
    instruction: string;
  }>;
}

export interface ProgressPayload {
  active_step_id: number | null;
  steps: Array<{
    step_id: number;
    is_completed: boolean;
  }>;
}

export interface PresignResponse {
  r2_key: string;
  upload_url: string;
  content_type: string;
}

export interface ShoppingListSummary {
  id: number;
  title: string;
  description: string;
  is_template: boolean;
  source_template_id: number | null;
  created_at: string;
  updated_at: string;
  total_items: number;
  checked_items: number;
}

export interface ShoppingListItem {
  id: number;
  list_id: number;
  ingredient_id: number | null;
  item_name: string;
  quantity: string;
  unit: string;
  category: string;
  notes: string;
  is_checked: boolean;
  sort_order: number;
  ingredient_in_stock?: boolean | null;
}

export interface ShoppingListDetail {
  id: number;
  title: string;
  description: string;
  is_template: boolean;
  source_template_id: number | null;
  created_at: string;
  updated_at: string;
  items: ShoppingListItem[];
}

export interface ShoppingListItemPayload {
  ingredient_id?: number | null;
  item_name: string;
  quantity?: string;
  unit?: string;
  category?: string;
  notes?: string;
  is_checked?: boolean;
}
