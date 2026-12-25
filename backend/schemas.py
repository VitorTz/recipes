"""Pydantic v2 request and response schemas for the recipe vault, inventory, and shopping lists API."""

from datetime import date
from typing import Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=256)


class IngredientCreate(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    default_unit: str = Field(default="g", max_length=40)
    category: str = Field(default="Geral", max_length=80)
    in_stock: bool = False
    stock_quantity: str = Field(default="", max_length=60)
    storage_location: str = Field(default="Despensa", max_length=80)
    expires_at: Optional[date] = None


class IngredientUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=140)
    default_unit: Optional[str] = Field(default=None, max_length=40)
    category: Optional[str] = Field(default=None, max_length=80)
    in_stock: Optional[bool] = None
    stock_quantity: Optional[str] = Field(default=None, max_length=60)
    storage_location: Optional[str] = Field(default=None, max_length=80)
    expires_at: Optional[date] = None
    clear_expires_at: bool = False


class UtensilCreate(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    category: str = Field(default="Eletrodoméstico", max_length=80)
    owned: bool = True
    condition: str = Field(default="Bom", max_length=60)
    notes: str = Field(default="", max_length=200)


class UtensilUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=140)
    category: Optional[str] = Field(default=None, max_length=80)
    owned: Optional[bool] = None
    condition: Optional[str] = Field(default=None, max_length=60)
    notes: Optional[str] = Field(default=None, max_length=200)


class RecipeIngredientInput(BaseModel):
    ingredient_id: int = Field(gt=0)
    quantity: str = Field(default="", max_length=60)
    unit: str = Field(default="", max_length=40)
    notes: str = Field(default="", max_length=200)


class RecipeUtensilInput(BaseModel):
    utensil_id: int = Field(gt=0)
    notes: str = Field(default="", max_length=200)


class RecipeStepInput(BaseModel):
    instruction: str = Field(min_length=1, max_length=2000)


class RecipeCreateOrUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)
    category: str = Field(default="Almoço", max_length=80)
    prep_time_min: Optional[int] = Field(default=None, ge=0, le=10000)
    cook_time_min: Optional[int] = Field(default=None, ge=0, le=10000)
    servings: Optional[int] = Field(default=None, ge=1, le=500)
    ingredients: list[RecipeIngredientInput] = Field(min_length=1)
    utensils: list[RecipeUtensilInput] = Field(default_factory=list)
    steps: list[RecipeStepInput] = Field(min_length=1)


class StepProgressItem(BaseModel):
    step_id: int = Field(gt=0)
    is_completed: bool


class RecipeProgressUpdate(BaseModel):
    active_step_id: Optional[int] = Field(default=None)
    steps: list[StepProgressItem] = Field(default_factory=list)


class PhotoPresignRequest(BaseModel):
    content_type: str = Field(pattern=r"^image/(webp|jpeg|png)$")


class PhotoConfirmRequest(BaseModel):
    r2_key: str = Field(min_length=5, max_length=500)
    caption: str = Field(default="", max_length=240)
    is_cover: bool = False


# Shopping Lists & Recurring Templates
class ShoppingListItemInput(BaseModel):
    ingredient_id: Optional[int] = Field(default=None, gt=0)
    item_name: str = Field(min_length=1, max_length=160)
    quantity: str = Field(default="", max_length=60)
    unit: str = Field(default="", max_length=40)
    category: str = Field(default="Geral", max_length=80)
    notes: str = Field(default="", max_length=200)
    is_checked: bool = False


class ShoppingListItemUpdate(BaseModel):
    ingredient_id: Optional[int] = Field(default=None, gt=0)
    clear_ingredient_id: bool = False
    item_name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    quantity: Optional[str] = Field(default=None, max_length=60)
    unit: Optional[str] = Field(default=None, max_length=40)
    category: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=200)
    is_checked: Optional[bool] = None


class ShoppingListCreate(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=1000)
    is_template: bool = False
    items: list[ShoppingListItemInput] = Field(default_factory=list)


class ShoppingListUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=180)
    description: Optional[str] = Field(default=None, max_length=1000)
    is_template: Optional[bool] = None


class ShoppingListCheckItem(BaseModel):
    item_id: int = Field(gt=0)
    is_checked: bool


class ShoppingListChecksBatch(BaseModel):
    items: list[ShoppingListCheckItem] = Field(default_factory=list)


class CloneTemplateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=180)
