/** Typed HTTP client for the FastAPI backend using same-origin cookie authentication. */

import type {
  AuthSession,
  Ingredient,
  PresignResponse,
  ProgressPayload,
  RecipeDetail,
  RecipePayload,
  RecipePhoto,
  RecipeSummary,
  ShoppingListDetail,
  ShoppingListItem,
  ShoppingListItemPayload,
  ShoppingListSummary,
  Utensil,
} from "./types";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail =
      typeof data === "object" && data !== null && "detail" in data
        ? String((data as { detail: unknown }).detail)
        : `Erro HTTP ${response.status}`;
    throw new ApiError(response.status, detail);
  }

  return data as T;
}

export const api = {
  // Auth
  checkSession: () => request<AuthSession>("/api/auth/me"),
  login: (username: string, password: string) =>
    request<AuthSession>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<AuthSession>("/api/auth/logout", { method: "POST" }),

  // Ingredients & Home Pantry
  listIngredients: (q = "", inStock?: boolean) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (typeof inStock === "boolean") params.set("in_stock", String(inStock));
    const qs = params.toString();
    return request<Ingredient[]>(`/api/ingredients${qs ? `?${qs}` : ""}`);
  },
  createIngredient: (payload: {
    name: string;
    default_unit: string;
    category: string;
    in_stock: boolean;
    stock_quantity: string;
    storage_location: string;
    expires_at?: string | null;
  }) =>
    request<Ingredient>("/api/ingredients", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateIngredient: (
    id: number,
    payload: {
      name?: string;
      default_unit?: string;
      category?: string;
      in_stock?: boolean;
      stock_quantity?: string;
      storage_location?: string;
      expires_at?: string | null;
      clear_expires_at?: boolean;
    }
  ) =>
    request<Ingredient>(`/api/ingredients/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteIngredient: (id: number) =>
    request<void>(`/api/ingredients/${id}`, { method: "DELETE" }),

  // Utensils & Kitchen Equipment
  listUtensils: (q = "", owned?: boolean) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (typeof owned === "boolean") params.set("owned", String(owned));
    const qs = params.toString();
    return request<Utensil[]>(`/api/utensils${qs ? `?${qs}` : ""}`);
  },
  createUtensil: (payload: {
    name: string;
    category: string;
    owned: boolean;
    condition: string;
    notes: string;
  }) =>
    request<Utensil>("/api/utensils", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateUtensil: (
    id: number,
    payload: {
      name?: string;
      category?: string;
      owned?: boolean;
      condition?: string;
      notes?: string;
    }
  ) =>
    request<Utensil>(`/api/utensils/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteUtensil: (id: number) =>
    request<void>(`/api/utensils/${id}`, { method: "DELETE" }),

  // Recipes
  listRecipes: (q = "", category = "") => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (category.trim()) params.set("category", category.trim());
    const qs = params.toString();
    return request<RecipeSummary[]>(`/api/recipes${qs ? `?${qs}` : ""}`);
  },
  getRecipe: (id: number) => request<RecipeDetail>(`/api/recipes/${id}`),
  createRecipe: (payload: RecipePayload) =>
    request<RecipeDetail>("/api/recipes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRecipe: (id: number, payload: RecipePayload) =>
    request<RecipeDetail>(`/api/recipes/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteRecipe: (id: number) =>
    request<void>(`/api/recipes/${id}`, { method: "DELETE" }),

  // Cooking progress
  saveProgress: (id: number, payload: ProgressPayload) =>
    request<{ ok: boolean; active_step_id: number | null }>(`/api/recipes/${id}/progress`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  resetProgress: (id: number) =>
    request<RecipeDetail>(`/api/recipes/${id}/reset`, { method: "POST" }),

  // Direct Cloudflare R2 photo uploads
  presignPhoto: (recipeId: number, contentType: string) =>
    request<PresignResponse>(`/api/recipes/${recipeId}/photos/presign`, {
      method: "POST",
      body: JSON.stringify({ content_type: contentType }),
    }),
  confirmPhoto: (recipeId: number, payload: { r2_key: string; caption: string; is_cover: boolean }) =>
    request<RecipePhoto>(`/api/recipes/${recipeId}/photos`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  setCoverPhoto: (recipeId: number, photoId: number) =>
    request<{ ok: boolean }>(`/api/recipes/${recipeId}/photos/${photoId}/cover`, {
      method: "PATCH",
    }),
  deletePhoto: (recipeId: number, photoId: number) =>
    request<void>(`/api/recipes/${recipeId}/photos/${photoId}`, {
      method: "DELETE",
    }),

  // Shopping Lists & Recurring Templates
  listShoppingLists: (isTemplate?: boolean) => {
    const qs = typeof isTemplate === "boolean" ? `?is_template=${String(isTemplate)}` : "";
    return request<ShoppingListSummary[]>(`/api/shopping-lists${qs}`);
  },
  getShoppingList: (id: number) => request<ShoppingListDetail>(`/api/shopping-lists/${id}`),
  createShoppingList: (payload: {
    title: string;
    description?: string;
    is_template: boolean;
    items?: ShoppingListItemPayload[];
  }) =>
    request<ShoppingListDetail>("/api/shopping-lists", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  useShoppingTemplate: (templateId: number, title?: string) =>
    request<ShoppingListDetail>(`/api/shopping-lists/${templateId}/use`, {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    }),
  updateShoppingList: (
    id: number,
    payload: { title?: string; description?: string; is_template?: boolean }
  ) =>
    request<ShoppingListDetail>(`/api/shopping-lists/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteShoppingList: (id: number) =>
    request<void>(`/api/shopping-lists/${id}`, { method: "DELETE" }),
  addShoppingListItem: (listId: number, payload: ShoppingListItemPayload) =>
    request<ShoppingListItem>(`/api/shopping-lists/${listId}/items`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateShoppingListItem: (
    listId: number,
    itemId: number,
    payload: {
      ingredient_id?: number | null;
      clear_ingredient_id?: boolean;
      item_name?: string;
      quantity?: string;
      unit?: string;
      category?: string;
      notes?: string;
      is_checked?: boolean;
    }
  ) =>
    request<ShoppingListItem>(`/api/shopping-lists/${listId}/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteShoppingListItem: (listId: number, itemId: number) =>
    request<void>(`/api/shopping-lists/${listId}/items/${itemId}`, { method: "DELETE" }),
  saveShoppingChecks: (
    listId: number,
    items: Array<{ item_id: number; is_checked: boolean }>
  ) =>
    request<{ ok: boolean }>(`/api/shopping-lists/${listId}/checks`, {
      method: "PATCH",
      body: JSON.stringify({ items }),
    }),
  resetShoppingList: (listId: number) =>
    request<ShoppingListDetail>(`/api/shopping-lists/${listId}/reset`, { method: "POST" }),
  syncShoppingListToStock: (listId: number) =>
    request<{ updated_count: number; updated_items: Array<{ id: number; name: string }> }>(
      `/api/shopping-lists/${listId}/sync-stock`,
      { method: "POST" }
    ),
};
