"""FastAPI application for the private personal recipe vault, home inventory, and shopping lists."""

import hmac
from typing import Any, Optional
from fastapi import Depends, FastAPI, HTTPException, Response, status
import psycopg2
from backend.auth import (
    clear_session_cookie,
    require_auth,
    set_session_cookie,
    verify_password,
)
from backend.config import get_settings
from backend.db import execute_non_query, execute_query, fetch_one, get_connection
from backend.r2 import delete_object, generate_presigned_get, generate_presigned_put
from backend.schemas import (
    CloneTemplateRequest,
    IngredientCreate,
    IngredientUpdate,
    LoginRequest,
    PhotoConfirmRequest,
    PhotoPresignRequest,
    RecipeCreateOrUpdate,
    RecipeProgressUpdate,
    ShoppingListChecksBatch,
    ShoppingListCreate,
    ShoppingListItemInput,
    ShoppingListItemUpdate,
    ShoppingListUpdate,
    UtensilCreate,
    UtensilUpdate,
)

app = FastAPI(title="Caderno de Receitas API", docs_url=None, redoc_url=None)


# ---------------------------------------------------------------------------
# Health & Authentication
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Basic health endpoint without exposing private data."""
    return {"status": "ok"}


@app.post("/api/auth/login")
def login(payload: LoginRequest, response: Response) -> dict[str, Any]:
    """Authenticate the single configured admin user and set a signed HttpOnly cookie."""
    settings = get_settings()
    if not settings.admin_username or not settings.admin_password_hash:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication credentials are not configured on the server.",
        )

    username_ok = hmac.compare_digest(payload.username.strip(), settings.admin_username)
    password_ok = verify_password(payload.password, settings.admin_password_hash)
    if not (username_ok and password_ok):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciais inválidas.",
        )

    set_session_cookie(response, settings.admin_username)
    return {"authenticated": True, "username": settings.admin_username}


@app.post("/api/auth/logout")
def logout(response: Response) -> dict[str, bool]:
    """Clear the session cookie."""
    clear_session_cookie(response)
    return {"authenticated": False}


@app.get("/api/auth/me")
def current_session(username: str = Depends(require_auth)) -> dict[str, Any]:
    """Return the authenticated username for session checks."""
    return {"authenticated": True, "username": username}


# ---------------------------------------------------------------------------
# Ingredients & Pantry Inventory Catalog
# ---------------------------------------------------------------------------


@app.get("/api/ingredients")
def list_ingredients(
    q: str = "",
    in_stock: Optional[bool] = None,
    _: str = Depends(require_auth),
) -> list[dict[str, Any]]:
    """List all catalog ingredients with home pantry stock details and recipe usage counts."""
    term = f"%{q.strip()}%"
    return execute_query(
        """
        SELECT
            i.id,
            i.name,
            i.default_unit,
            i.category,
            i.in_stock,
            i.stock_quantity,
            i.storage_location,
            i.expires_at,
            i.created_at,
            COUNT(ri.id)::int AS usage_count
        FROM ingredients i
        LEFT JOIN recipe_ingredients ri ON ri.ingredient_id = i.id
        WHERE (%s = '%%' OR i.name ILIKE %s OR i.category ILIKE %s OR i.storage_location ILIKE %s)
          AND (%s IS NULL OR i.in_stock = %s)
        GROUP BY i.id
        ORDER BY LOWER(i.name) ASC
        """,
        (term, term, term, term, in_stock, in_stock),
    )


@app.post("/api/ingredients", status_code=status.HTTP_201_CREATED)
def create_ingredient(
    payload: IngredientCreate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Create a new ingredient/food product in the master catalog and home inventory."""
    try:
        row = fetch_one(
            """
            INSERT INTO ingredients (
                name, default_unit, category, in_stock, stock_quantity, storage_location, expires_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING id, name, default_unit, category, in_stock, stock_quantity, storage_location, expires_at, created_at
            """,
            (
                payload.name.strip(),
                payload.default_unit.strip() or "g",
                payload.category.strip() or "Geral",
                payload.in_stock,
                payload.stock_quantity.strip(),
                payload.storage_location.strip() or "Despensa",
                payload.expires_at,
            ),
        )
        assert row is not None
        row["usage_count"] = 0
        return row
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um produto alimentício com esse nome no catálogo.",
        )


@app.patch("/api/ingredients/{ingredient_id}")
def update_ingredient(
    ingredient_id: int,
    payload: IngredientUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Update an existing ingredient or its home pantry stock state."""
    existing = fetch_one("SELECT * FROM ingredients WHERE id = %s", (ingredient_id,))
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingrediente não encontrado.")

    name = payload.name.strip() if payload.name is not None else existing["name"]
    default_unit = payload.default_unit.strip() if payload.default_unit is not None else existing["default_unit"]
    category = payload.category.strip() if payload.category is not None else existing["category"]
    in_stock = payload.in_stock if payload.in_stock is not None else existing["in_stock"]
    stock_quantity = payload.stock_quantity.strip() if payload.stock_quantity is not None else existing["stock_quantity"]
    storage_location = (
        payload.storage_location.strip() if payload.storage_location is not None else existing["storage_location"]
    )
    if payload.clear_expires_at:
        expires_at = None
    elif payload.expires_at is not None:
        expires_at = payload.expires_at
    else:
        expires_at = existing["expires_at"]

    try:
        row = fetch_one(
            """
            UPDATE ingredients
            SET name = %s,
                default_unit = %s,
                category = %s,
                in_stock = %s,
                stock_quantity = %s,
                storage_location = %s,
                expires_at = %s
            WHERE id = %s
            RETURNING id, name, default_unit, category, in_stock, stock_quantity, storage_location, expires_at, created_at
            """,
            (name, default_unit, category, in_stock, stock_quantity, storage_location, expires_at, ingredient_id),
        )
        assert row is not None
        usage = fetch_one(
            "SELECT COUNT(*)::int AS total FROM recipe_ingredients WHERE ingredient_id = %s",
            (ingredient_id,),
        )
        row["usage_count"] = (usage or {}).get("total", 0)
        return row
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe outro produto alimentício com esse nome.",
        )


@app.delete("/api/ingredients/{ingredient_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ingredient(
    ingredient_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Delete a catalog ingredient if not referenced by any recipe."""
    try:
        affected = execute_non_query("DELETE FROM ingredients WHERE id = %s", (ingredient_id,))
    except psycopg2.errors.ForeignKeyViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este ingrediente está vinculado a uma ou mais receitas e não pode ser removido.",
        )
    if affected == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingrediente não encontrado.")


# ---------------------------------------------------------------------------
# Utensils & Kitchen Equipment Inventory Catalog
# ---------------------------------------------------------------------------


@app.get("/api/utensils")
def list_utensils(
    q: str = "",
    owned: Optional[bool] = None,
    _: str = Depends(require_auth),
) -> list[dict[str, Any]]:
    """List all catalog utensils and appliances with ownership and condition details."""
    term = f"%{q.strip()}%"
    return execute_query(
        """
        SELECT
            u.id,
            u.name,
            u.category,
            u.owned,
            u.condition,
            u.notes,
            u.created_at,
            COUNT(ru.id)::int AS usage_count
        FROM utensils u
        LEFT JOIN recipe_utensils ru ON ru.utensil_id = u.id
        WHERE (%s = '%%' OR u.name ILIKE %s OR u.category ILIKE %s OR u.notes ILIKE %s)
          AND (%s IS NULL OR u.owned = %s)
        GROUP BY u.id
        ORDER BY LOWER(u.name) ASC
        """,
        (term, term, term, term, owned, owned),
    )


@app.post("/api/utensils", status_code=status.HTTP_201_CREATED)
def create_utensil(
    payload: UtensilCreate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Create a new utensil or appliance in the kitchen inventory."""
    try:
        row = fetch_one(
            """
            INSERT INTO utensils (name, category, owned, condition, notes)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, name, category, owned, condition, notes, created_at
            """,
            (
                payload.name.strip(),
                payload.category.strip() or "Eletrodoméstico",
                payload.owned,
                payload.condition.strip() or "Bom",
                payload.notes.strip(),
            ),
        )
        assert row is not None
        row["usage_count"] = 0
        return row
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um utensílio com esse nome no catálogo.",
        )


@app.patch("/api/utensils/{utensil_id}")
def update_utensil(
    utensil_id: int,
    payload: UtensilUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Update an existing kitchen utensil or its ownership/condition status."""
    existing = fetch_one("SELECT * FROM utensils WHERE id = %s", (utensil_id,))
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Utensílio não encontrado.")

    name = payload.name.strip() if payload.name is not None else existing["name"]
    category = payload.category.strip() if payload.category is not None else existing["category"]
    owned = payload.owned if payload.owned is not None else existing["owned"]
    condition = payload.condition.strip() if payload.condition is not None else existing["condition"]
    notes = payload.notes.strip() if payload.notes is not None else existing["notes"]

    try:
        row = fetch_one(
            """
            UPDATE utensils
            SET name = %s, category = %s, owned = %s, condition = %s, notes = %s
            WHERE id = %s
            RETURNING id, name, category, owned, condition, notes, created_at
            """,
            (name, category, owned, condition, notes, utensil_id),
        )
        assert row is not None
        usage = fetch_one(
            "SELECT COUNT(*)::int AS total FROM recipe_utensils WHERE utensil_id = %s",
            (utensil_id,),
        )
        row["usage_count"] = (usage or {}).get("total", 0)
        return row
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe outro utensílio com esse nome.",
        )


@app.delete("/api/utensils/{utensil_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_utensil(
    utensil_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Delete a catalog utensil if not referenced by any recipe."""
    try:
        affected = execute_non_query("DELETE FROM utensils WHERE id = %s", (utensil_id,))
    except psycopg2.errors.ForeignKeyViolation:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este utensílio está vinculado a uma ou mais receitas e não pode ser removido.",
        )
    if affected == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Utensílio não encontrado.")


# ---------------------------------------------------------------------------
# Recipes CRUD & Cooking Mode Progress
# ---------------------------------------------------------------------------


def _attach_photo_urls(photos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Generate short-lived private R2 GET URLs for each photo row."""
    result: list[dict[str, Any]] = []
    for photo in photos:
        item = dict(photo)
        item["url"] = generate_presigned_get(item["r2_key"])
        result.append(item)
    return result


def _load_recipe_detail(recipe_id: int, conn: Any = None) -> dict[str, Any]:
    """Load a complete recipe with ingredients, utensils, stock status, steps, and signed photos."""
    recipe = fetch_one("SELECT * FROM recipes WHERE id = %s", (recipe_id,), conn=conn)
    if not recipe:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

    ingredients = execute_query(
        """
        SELECT
            ri.id,
            ri.ingredient_id,
            i.name AS ingredient_name,
            i.category AS ingredient_category,
            i.in_stock AS in_stock,
            ri.quantity,
            ri.unit,
            ri.notes,
            ri.sort_order
        FROM recipe_ingredients ri
        JOIN ingredients i ON i.id = ri.ingredient_id
        WHERE ri.recipe_id = %s
        ORDER BY ri.sort_order ASC, ri.id ASC
        """,
        (recipe_id,),
        conn=conn,
    )

    utensils = execute_query(
        """
        SELECT
            ru.id,
            ru.utensil_id,
            u.name AS utensil_name,
            u.category AS utensil_category,
            u.owned AS owned,
            ru.notes,
            ru.sort_order
        FROM recipe_utensils ru
        JOIN utensils u ON u.id = ru.utensil_id
        WHERE ru.recipe_id = %s
        ORDER BY ru.sort_order ASC, ru.id ASC
        """,
        (recipe_id,),
        conn=conn,
    )

    steps = execute_query(
        """
        SELECT id, step_order, instruction, is_completed, completed_at
        FROM recipe_steps
        WHERE recipe_id = %s
        ORDER BY step_order ASC, id ASC
        """,
        (recipe_id,),
        conn=conn,
    )

    photos = execute_query(
        """
        SELECT id, r2_key, caption, is_cover, sort_order, created_at
        FROM recipe_photos
        WHERE recipe_id = %s
        ORDER BY is_cover DESC, sort_order ASC, id ASC
        """,
        (recipe_id,),
        conn=conn,
    )

    recipe["ingredients"] = ingredients
    recipe["utensils"] = utensils
    recipe["steps"] = steps
    recipe["photos"] = _attach_photo_urls(photos)
    return recipe


@app.get("/api/recipes")
def list_recipes(
    q: str = "",
    category: str = "",
    _: str = Depends(require_auth),
) -> list[dict[str, Any]]:
    """List recipes with summary counts, progress, utensils, and signed cover photo URL."""
    term = f"%{q.strip()}%"
    cat = category.strip()

    rows = execute_query(
        """
        SELECT
            r.id,
            r.title,
            r.description,
            r.category,
            r.prep_time_min,
            r.cook_time_min,
            r.servings,
            r.active_step_id,
            r.updated_at,
            (SELECT COUNT(*)::int FROM recipe_ingredients ri WHERE ri.recipe_id = r.id) AS ingredient_count,
            (SELECT COUNT(*)::int FROM recipe_steps rs WHERE rs.recipe_id = r.id) AS total_steps,
            (SELECT COUNT(*)::int FROM recipe_steps rs WHERE rs.recipe_id = r.id AND rs.is_completed = TRUE) AS completed_steps,
            (
                SELECT rp.r2_key
                FROM recipe_photos rp
                WHERE rp.recipe_id = r.id
                ORDER BY rp.is_cover DESC, rp.sort_order ASC, rp.id ASC
                LIMIT 1
            ) AS cover_r2_key,
            (
                SELECT COALESCE(ARRAY_AGG(u.name ORDER BY ru.sort_order, ru.id), ARRAY[]::text[])
                FROM recipe_utensils ru
                JOIN utensils u ON u.id = ru.utensil_id
                WHERE ru.recipe_id = r.id
            ) AS utensil_names
        FROM recipes r
        WHERE (%s = '%%' OR r.title ILIKE %s OR r.description ILIKE %s)
          AND (%s = '' OR r.category = %s)
        ORDER BY r.updated_at DESC, r.id DESC
        """,
        (term, term, term, cat, cat),
    )

    for row in rows:
        key = row.pop("cover_r2_key", None)
        row["cover_url"] = generate_presigned_get(key) if key else None
    return rows


@app.get("/api/recipes/{recipe_id}")
def get_recipe(
    recipe_id: int,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Retrieve full recipe details for viewing and cooking mode."""
    return _load_recipe_detail(recipe_id)


@app.post("/api/recipes", status_code=status.HTTP_201_CREATED)
def create_recipe(
    payload: RecipeCreateOrUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Create a recipe linked strictly to pre-existing catalog ingredients and utensils."""
    try:
        with get_connection() as conn:
            recipe = fetch_one(
                """
                INSERT INTO recipes (title, description, category, prep_time_min, cook_time_min, servings)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    payload.title.strip(),
                    payload.description.strip(),
                    payload.category.strip() or "Almoço",
                    payload.prep_time_min,
                    payload.cook_time_min,
                    payload.servings,
                ),
                conn=conn,
            )
            assert recipe is not None
            recipe_id = int(recipe["id"])

            for idx, item in enumerate(payload.ingredients):
                execute_non_query(
                    """
                    INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit, notes, sort_order)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (
                        recipe_id,
                        item.ingredient_id,
                        item.quantity.strip(),
                        item.unit.strip(),
                        item.notes.strip(),
                        idx,
                    ),
                    conn=conn,
                )

            for idx, item in enumerate(payload.utensils):
                execute_non_query(
                    """
                    INSERT INTO recipe_utensils (recipe_id, utensil_id, notes, sort_order)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (recipe_id, item.utensil_id, item.notes.strip(), idx),
                    conn=conn,
                )

            first_step_id = None
            for idx, step in enumerate(payload.steps, start=1):
                created_step = fetch_one(
                    """
                    INSERT INTO recipe_steps (recipe_id, step_order, instruction)
                    VALUES (%s, %s, %s)
                    RETURNING id
                    """,
                    (recipe_id, idx, step.instruction.strip()),
                    conn=conn,
                )
                if idx == 1 and created_step:
                    first_step_id = int(created_step["id"])

            if first_step_id is not None:
                execute_non_query(
                    "UPDATE recipes SET active_step_id = %s WHERE id = %s",
                    (first_step_id, recipe_id),
                    conn=conn,
                )

            return _load_recipe_detail(recipe_id, conn=conn)
    except psycopg2.errors.ForeignKeyViolation:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Todos os ingredientes e utensílios devem ser cadastrados previamente no catálogo.",
        )


@app.put("/api/recipes/{recipe_id}")
def update_recipe(
    recipe_id: int,
    payload: RecipeCreateOrUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Update a recipe's metadata, ingredients, utensils, and ordered steps."""
    try:
        with get_connection() as conn:
            existing = fetch_one("SELECT id FROM recipes WHERE id = %s", (recipe_id,), conn=conn)
            if not existing:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

            execute_non_query(
                """
                UPDATE recipes
                SET title = %s,
                    description = %s,
                    category = %s,
                    prep_time_min = %s,
                    cook_time_min = %s,
                    servings = %s,
                    updated_at = NOW()
                WHERE id = %s
                """,
                (
                    payload.title.strip(),
                    payload.description.strip(),
                    payload.category.strip() or "Almoço",
                    payload.prep_time_min,
                    payload.cook_time_min,
                    payload.servings,
                    recipe_id,
                ),
                conn=conn,
            )

            execute_non_query("DELETE FROM recipe_ingredients WHERE recipe_id = %s", (recipe_id,), conn=conn)
            for idx, item in enumerate(payload.ingredients):
                execute_non_query(
                    """
                    INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit, notes, sort_order)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (
                        recipe_id,
                        item.ingredient_id,
                        item.quantity.strip(),
                        item.unit.strip(),
                        item.notes.strip(),
                        idx,
                    ),
                    conn=conn,
                )

            execute_non_query("DELETE FROM recipe_utensils WHERE recipe_id = %s", (recipe_id,), conn=conn)
            for idx, item in enumerate(payload.utensils):
                execute_non_query(
                    """
                    INSERT INTO recipe_utensils (recipe_id, utensil_id, notes, sort_order)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (recipe_id, item.utensil_id, item.notes.strip(), idx),
                    conn=conn,
                )

            execute_non_query("DELETE FROM recipe_steps WHERE recipe_id = %s", (recipe_id,), conn=conn)
            first_step_id = None
            for idx, step in enumerate(payload.steps, start=1):
                created_step = fetch_one(
                    """
                    INSERT INTO recipe_steps (recipe_id, step_order, instruction)
                    VALUES (%s, %s, %s)
                    RETURNING id
                    """,
                    (recipe_id, idx, step.instruction.strip()),
                    conn=conn,
                )
                if idx == 1 and created_step:
                    first_step_id = int(created_step["id"])

            execute_non_query(
                "UPDATE recipes SET active_step_id = %s WHERE id = %s",
                (first_step_id, recipe_id),
                conn=conn,
            )

            return _load_recipe_detail(recipe_id, conn=conn)
    except psycopg2.errors.ForeignKeyViolation:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Todos os ingredientes e utensílios devem existir previamente no catálogo.",
        )


@app.delete("/api/recipes/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe(
    recipe_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Delete a recipe and remove its associated photos from Cloudflare R2."""
    photos = execute_query(
        "SELECT r2_key FROM recipe_photos WHERE recipe_id = %s",
        (recipe_id,),
    )
    affected = execute_non_query("DELETE FROM recipes WHERE id = %s", (recipe_id,))
    if affected == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

    for photo in photos:
        try:
            delete_object(photo["r2_key"])
        except Exception:
            pass


@app.patch("/api/recipes/{recipe_id}/progress")
def update_recipe_progress(
    recipe_id: int,
    payload: RecipeProgressUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Persist step checkmarks and the current active step marker ('Estou aqui')."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM recipes WHERE id = %s", (recipe_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

        for step in payload.steps:
            execute_non_query(
                """
                UPDATE recipe_steps
                SET is_completed = %s,
                    completed_at = CASE WHEN %s THEN NOW() ELSE NULL END
                WHERE id = %s AND recipe_id = %s
                """,
                (step.is_completed, step.is_completed, step.step_id, recipe_id),
                conn=conn,
            )

        if payload.active_step_id is not None:
            valid_step = fetch_one(
                "SELECT id FROM recipe_steps WHERE id = %s AND recipe_id = %s",
                (payload.active_step_id, recipe_id),
                conn=conn,
            )
            if not valid_step:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Passo ativo inválido para esta receita.",
                )

        execute_non_query(
            "UPDATE recipes SET active_step_id = %s, updated_at = NOW() WHERE id = %s",
            (payload.active_step_id, recipe_id),
            conn=conn,
        )

    return {"ok": True, "active_step_id": payload.active_step_id}


@app.post("/api/recipes/{recipe_id}/reset")
def reset_recipe_progress(
    recipe_id: int,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Reset all step checkmarks and set active_step_id back to the first step."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM recipes WHERE id = %s", (recipe_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

        execute_non_query(
            """
            UPDATE recipe_steps
            SET is_completed = FALSE, completed_at = NULL
            WHERE recipe_id = %s
            """,
            (recipe_id,),
            conn=conn,
        )

        first_step = fetch_one(
            "SELECT id FROM recipe_steps WHERE recipe_id = %s ORDER BY step_order ASC, id ASC LIMIT 1",
            (recipe_id,),
            conn=conn,
        )
        first_id = int(first_step["id"]) if first_step else None
        execute_non_query(
            "UPDATE recipes SET active_step_id = %s, updated_at = NOW() WHERE id = %s",
            (first_id, recipe_id),
            conn=conn,
        )
        return _load_recipe_detail(recipe_id, conn=conn)


# ---------------------------------------------------------------------------
# Recipe Photos (Direct Cloudflare R2 Presigned Upload & Private Reads)
# ---------------------------------------------------------------------------


@app.post("/api/recipes/{recipe_id}/photos/presign")
def presign_recipe_photo(
    recipe_id: int,
    payload: PhotoPresignRequest,
    _: str = Depends(require_auth),
) -> dict[str, str]:
    """Issue a short-lived Cloudflare R2 presigned PUT URL for direct mobile/desktop upload."""
    existing = fetch_one("SELECT id FROM recipes WHERE id = %s", (recipe_id,))
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

    try:
        return generate_presigned_put(recipe_id, payload.content_type)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@app.post("/api/recipes/{recipe_id}/photos", status_code=status.HTTP_201_CREATED)
def confirm_recipe_photo(
    recipe_id: int,
    payload: PhotoConfirmRequest,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Save confirmed R2 photo metadata in NeonDB and return a signed preview URL."""
    expected_prefix = f"recipes/{recipe_id}/"
    if not payload.r2_key.startswith(expected_prefix):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Chave R2 inválida para esta receita.")

    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM recipes WHERE id = %s", (recipe_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receita não encontrada.")

        existing_count_row = fetch_one(
            "SELECT COUNT(*)::int AS total FROM recipe_photos WHERE recipe_id = %s",
            (recipe_id,),
            conn=conn,
        )
        is_first = (existing_count_row or {}).get("total", 0) == 0
        is_cover = payload.is_cover or is_first

        if is_cover:
            execute_non_query(
                "UPDATE recipe_photos SET is_cover = FALSE WHERE recipe_id = %s",
                (recipe_id,),
                conn=conn,
            )

        photo = fetch_one(
            """
            INSERT INTO recipe_photos (recipe_id, r2_key, caption, is_cover, sort_order)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, r2_key, caption, is_cover, sort_order, created_at
            """,
            (
                recipe_id,
                payload.r2_key,
                payload.caption.strip(),
                is_cover,
                (existing_count_row or {}).get("total", 0),
            ),
            conn=conn,
        )
        assert photo is not None
        photo["url"] = generate_presigned_get(photo["r2_key"])
        return photo


@app.patch("/api/recipes/{recipe_id}/photos/{photo_id}/cover")
def set_cover_photo(
    recipe_id: int,
    photo_id: int,
    _: str = Depends(require_auth),
) -> dict[str, bool]:
    """Promote an existing photo to be the recipe cover image."""
    with get_connection() as conn:
        photo = fetch_one(
            "SELECT id FROM recipe_photos WHERE id = %s AND recipe_id = %s",
            (photo_id, recipe_id),
            conn=conn,
        )
        if not photo:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Foto não encontrada.")

        execute_non_query(
            "UPDATE recipe_photos SET is_cover = FALSE WHERE recipe_id = %s",
            (recipe_id,),
            conn=conn,
        )
        execute_non_query(
            "UPDATE recipe_photos SET is_cover = TRUE WHERE id = %s",
            (photo_id,),
            conn=conn,
        )
    return {"ok": True}


@app.delete("/api/recipes/{recipe_id}/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe_photo(
    recipe_id: int,
    photo_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Remove a photo from both NeonDB and Cloudflare R2."""
    photo = fetch_one(
        "SELECT id, r2_key FROM recipe_photos WHERE id = %s AND recipe_id = %s",
        (photo_id, recipe_id),
    )
    if not photo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Foto não encontrada.")

    execute_non_query("DELETE FROM recipe_photos WHERE id = %s", (photo_id,))
    try:
        delete_object(photo["r2_key"])
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Shopping Lists & Recurring Templates
# ---------------------------------------------------------------------------


def _load_shopping_list_detail(list_id: int, conn: Any = None) -> dict[str, Any]:
    """Load a shopping list or recurring template along with its ordered items."""
    shopping_list = fetch_one("SELECT * FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
    if not shopping_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista de compras não encontrada.")

    items = execute_query(
        """
        SELECT
            sli.id,
            sli.list_id,
            sli.ingredient_id,
            sli.item_name,
            sli.quantity,
            sli.unit,
            sli.category,
            sli.notes,
            sli.is_checked,
            sli.sort_order,
            i.in_stock AS ingredient_in_stock
        FROM shopping_list_items sli
        LEFT JOIN ingredients i ON i.id = sli.ingredient_id
        WHERE sli.list_id = %s
        ORDER BY sli.sort_order ASC, sli.id ASC
        """,
        (list_id,),
        conn=conn,
    )
    shopping_list["items"] = items
    return shopping_list


@app.get("/api/shopping-lists")
def list_shopping_lists(
    is_template: Optional[bool] = None,
    _: str = Depends(require_auth),
) -> list[dict[str, Any]]:
    """List active shopping lists and/or recurring templates with item counts."""
    return execute_query(
        """
        SELECT
            sl.id,
            sl.title,
            sl.description,
            sl.is_template,
            sl.source_template_id,
            sl.created_at,
            sl.updated_at,
            COUNT(sli.id)::int AS total_items,
            COUNT(sli.id) FILTER (WHERE sli.is_checked = TRUE)::int AS checked_items
        FROM shopping_lists sl
        LEFT JOIN shopping_list_items sli ON sli.list_id = sl.id
        WHERE (%s IS NULL OR sl.is_template = %s)
        GROUP BY sl.id
        ORDER BY sl.is_template ASC, sl.updated_at DESC, sl.id DESC
        """,
        (is_template, is_template),
    )


@app.get("/api/shopping-lists/{list_id}")
def get_shopping_list(
    list_id: int,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Retrieve a single shopping list or recurring template with all items."""
    return _load_shopping_list_detail(list_id)


@app.post("/api/shopping-lists", status_code=status.HTTP_201_CREATED)
def create_shopping_list(
    payload: ShoppingListCreate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Create a new active shopping list or recurring template from scratch."""
    with get_connection() as conn:
        created = fetch_one(
            """
            INSERT INTO shopping_lists (title, description, is_template)
            VALUES (%s, %s, %s)
            RETURNING id
            """,
            (payload.title.strip(), payload.description.strip(), payload.is_template),
            conn=conn,
        )
        assert created is not None
        list_id = int(created["id"])

        for idx, item in enumerate(payload.items):
            execute_non_query(
                """
                INSERT INTO shopping_list_items (
                    list_id, ingredient_id, item_name, quantity, unit, category, notes, is_checked, sort_order
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    list_id,
                    item.ingredient_id,
                    item.item_name.strip(),
                    item.quantity.strip(),
                    item.unit.strip(),
                    item.category.strip() or "Geral",
                    item.notes.strip(),
                    False if payload.is_template else item.is_checked,
                    idx,
                ),
                conn=conn,
            )

        return _load_shopping_list_detail(list_id, conn=conn)


@app.post("/api/shopping-lists/{template_id}/use", status_code=status.HTTP_201_CREATED)
def clone_template_to_active_list(
    template_id: int,
    payload: CloneTemplateRequest,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Instantiate a reusable template (or any existing list) into a fresh active shopping list."""
    with get_connection() as conn:
        source = fetch_one("SELECT * FROM shopping_lists WHERE id = %s", (template_id,), conn=conn)
        if not source:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Modelo de lista não encontrado.")

        new_title = payload.title.strip() if payload.title else source["title"]
        created = fetch_one(
            """
            INSERT INTO shopping_lists (title, description, is_template, source_template_id)
            VALUES (%s, %s, FALSE, %s)
            RETURNING id
            """,
            (new_title, source["description"], template_id),
            conn=conn,
        )
        assert created is not None
        new_list_id = int(created["id"])

        source_items = execute_query(
            """
            SELECT ingredient_id, item_name, quantity, unit, category, notes, sort_order
            FROM shopping_list_items
            WHERE list_id = %s
            ORDER BY sort_order ASC, id ASC
            """,
            (template_id,),
            conn=conn,
        )

        for idx, item in enumerate(source_items):
            execute_non_query(
                """
                INSERT INTO shopping_list_items (
                    list_id, ingredient_id, item_name, quantity, unit, category, notes, is_checked, sort_order
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, FALSE, %s)
                """,
                (
                    new_list_id,
                    item["ingredient_id"],
                    item["item_name"],
                    item["quantity"],
                    item["unit"],
                    item["category"],
                    item["notes"],
                    idx,
                ),
                conn=conn,
            )

        return _load_shopping_list_detail(new_list_id, conn=conn)


@app.patch("/api/shopping-lists/{list_id}")
def update_shopping_list_metadata(
    list_id: int,
    payload: ShoppingListUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Update title, description, or template flag on any shopping list or recurring template."""
    with get_connection() as conn:
        existing = fetch_one("SELECT * FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")

        title = payload.title.strip() if payload.title is not None else existing["title"]
        description = payload.description.strip() if payload.description is not None else existing["description"]
        is_template = payload.is_template if payload.is_template is not None else existing["is_template"]

        execute_non_query(
            """
            UPDATE shopping_lists
            SET title = %s, description = %s, is_template = %s, updated_at = NOW()
            WHERE id = %s
            """,
            (title, description, is_template, list_id),
            conn=conn,
        )
        return _load_shopping_list_detail(list_id, conn=conn)


@app.delete("/api/shopping-lists/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shopping_list(
    list_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Delete any active shopping list or recurring template."""
    affected = execute_non_query("DELETE FROM shopping_lists WHERE id = %s", (list_id,))
    if affected == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")


@app.post("/api/shopping-lists/{list_id}/items", status_code=status.HTTP_201_CREATED)
def add_shopping_list_item(
    list_id: int,
    payload: ShoppingListItemInput,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Add a new item to any active shopping list or recurring template."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")

        count_row = fetch_one(
            "SELECT COALESCE(MAX(sort_order), -1)::int AS max_order FROM shopping_list_items WHERE list_id = %s",
            (list_id,),
            conn=conn,
        )
        next_order = (count_row or {}).get("max_order", -1) + 1

        row = fetch_one(
            """
            INSERT INTO shopping_list_items (
                list_id, ingredient_id, item_name, quantity, unit, category, notes, is_checked, sort_order
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id, list_id, ingredient_id, item_name, quantity, unit, category, notes, is_checked, sort_order
            """,
            (
                list_id,
                payload.ingredient_id,
                payload.item_name.strip(),
                payload.quantity.strip(),
                payload.unit.strip(),
                payload.category.strip() or "Geral",
                payload.notes.strip(),
                payload.is_checked,
                next_order,
            ),
            conn=conn,
        )
        execute_non_query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = %s", (list_id,), conn=conn)
        assert row is not None
        return row


@app.patch("/api/shopping-lists/{list_id}/items/{item_id}")
def update_shopping_list_item(
    list_id: int,
    item_id: int,
    payload: ShoppingListItemUpdate,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Edit an item inside any shopping list or recurring template."""
    with get_connection() as conn:
        existing = fetch_one(
            "SELECT * FROM shopping_list_items WHERE id = %s AND list_id = %s",
            (item_id, list_id),
            conn=conn,
        )
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item não encontrado.")

        if payload.clear_ingredient_id:
            ingredient_id = None
        elif payload.ingredient_id is not None:
            ingredient_id = payload.ingredient_id
        else:
            ingredient_id = existing["ingredient_id"]

        item_name = payload.item_name.strip() if payload.item_name is not None else existing["item_name"]
        quantity = payload.quantity.strip() if payload.quantity is not None else existing["quantity"]
        unit = payload.unit.strip() if payload.unit is not None else existing["unit"]
        category = payload.category.strip() if payload.category is not None else existing["category"]
        notes = payload.notes.strip() if payload.notes is not None else existing["notes"]
        is_checked = payload.is_checked if payload.is_checked is not None else existing["is_checked"]

        row = fetch_one(
            """
            UPDATE shopping_list_items
            SET ingredient_id = %s,
                item_name = %s,
                quantity = %s,
                unit = %s,
                category = %s,
                notes = %s,
                is_checked = %s
            WHERE id = %s AND list_id = %s
            RETURNING id, list_id, ingredient_id, item_name, quantity, unit, category, notes, is_checked, sort_order
            """,
            (ingredient_id, item_name, quantity, unit, category, notes, is_checked, item_id, list_id),
            conn=conn,
        )
        execute_non_query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = %s", (list_id,), conn=conn)
        assert row is not None
        return row


@app.delete("/api/shopping-lists/{list_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shopping_list_item(
    list_id: int,
    item_id: int,
    _: str = Depends(require_auth),
) -> None:
    """Remove an item from any shopping list or recurring template."""
    with get_connection() as conn:
        affected = execute_non_query(
            "DELETE FROM shopping_list_items WHERE id = %s AND list_id = %s",
            (item_id, list_id),
            conn=conn,
        )
        if affected == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item não encontrado.")
        execute_non_query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = %s", (list_id,), conn=conn)


@app.patch("/api/shopping-lists/{list_id}/checks")
def batch_update_shopping_checks(
    list_id: int,
    payload: ShoppingListChecksBatch,
    _: str = Depends(require_auth),
) -> dict[str, bool]:
    """Persist debounced checkbox changes while shopping at the market."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")

        for item in payload.items:
            execute_non_query(
                "UPDATE shopping_list_items SET is_checked = %s WHERE id = %s AND list_id = %s",
                (item.is_checked, item.item_id, list_id),
                conn=conn,
            )
        execute_non_query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = %s", (list_id,), conn=conn)
    return {"ok": True}


@app.post("/api/shopping-lists/{list_id}/reset")
def reset_shopping_list_checks(
    list_id: int,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Uncheck all items in a shopping list so it can be reused."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")

        execute_non_query(
            "UPDATE shopping_list_items SET is_checked = FALSE WHERE list_id = %s",
            (list_id,),
            conn=conn,
        )
        execute_non_query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = %s", (list_id,), conn=conn)
        return _load_shopping_list_detail(list_id, conn=conn)


@app.post("/api/shopping-lists/{list_id}/sync-stock")
def sync_checked_items_to_pantry(
    list_id: int,
    _: str = Depends(require_auth),
) -> dict[str, Any]:
    """Mark all checked items linked to catalog ingredients as in_stock = TRUE in the home pantry."""
    with get_connection() as conn:
        existing = fetch_one("SELECT id FROM shopping_lists WHERE id = %s", (list_id,), conn=conn)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lista não encontrada.")

        updated_rows = execute_query(
            """
            UPDATE ingredients i
            SET in_stock = TRUE,
                stock_quantity = CASE
                    WHEN TRIM(sli.quantity) <> '' THEN TRIM(sli.quantity || ' ' || sli.unit)
                    ELSE i.stock_quantity
                END
            FROM shopping_list_items sli
            WHERE sli.list_id = %s
              AND sli.is_checked = TRUE
              AND sli.ingredient_id = i.id
            RETURNING i.id, i.name
            """,
            (list_id,),
            conn=conn,
        )
    return {"updated_count": len(updated_rows), "updated_items": updated_rows}
