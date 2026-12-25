/**
 * Catalog-first recipe creation and editing view.
 * Enforces selecting only pre-registered Ingredients and Utensils.
 */

import { api, ApiError } from "../api";
import type { Ingredient, RecipeDetail, RecipePayload, Utensil } from "../types";

const CATEGORIES = ["Café da Manhã", "Almoço", "Jantar", "Lanche", "Sobremesa", "Acompanhamento"];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface IngredientRowDraft {
  ingredient_id: number;
  quantity: string;
  unit: string;
  notes: string;
}

interface UtensilRowDraft {
  utensil_id: number;
  notes: string;
}

export async function renderRecipeFormView(
  container: HTMLElement,
  editingId: number | null,
  navigate: (path: string) => void
): Promise<void> {
  container.innerHTML = `<p class="subtitle">Carregando catálogos...</p>`;

  const [ingredientsCatalog, utensilsCatalog, existing] = await Promise.all([
    api.listIngredients(),
    api.listUtensils(),
    editingId ? api.getRecipe(editingId) : Promise.resolve<RecipeDetail | null>(null),
  ]);

  // Enforce catalog-first rule before creating a recipe
  if (ingredientsCatalog.length === 0) {
    container.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Nova Receita</h1>
          <p class="subtitle">Antes de criar uma receita, todos os ingredientes e utensílios devem existir nos catálogos.</p>
        </div>
      </div>
      <div class="notice">
        <strong>Catálogo de ingredientes vazio.</strong> Cadastre primeiro os ingredientes (e os utensílios como Air Fryer, fogão, etc.) para poder montar sua receita.
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button id="go-ing" class="btn btn-primary" type="button">Ir para Ingredientes</button>
        <button id="go-ut" class="btn" type="button">Ir para Utensílios</button>
      </div>
    `;
    container.querySelector("#go-ing")!.addEventListener("click", () => navigate("/ingredients"));
    container.querySelector("#go-ut")!.addEventListener("click", () => navigate("/utensils"));
    return;
  }

  const ingRows: IngredientRowDraft[] = existing
    ? existing.ingredients.map((i) => ({
        ingredient_id: i.ingredient_id,
        quantity: i.quantity,
        unit: i.unit,
        notes: i.notes,
      }))
    : [
        {
          ingredient_id: ingredientsCatalog[0].id,
          quantity: "",
          unit: ingredientsCatalog[0].default_unit,
          notes: "",
        },
      ];

  const utensilRows: UtensilRowDraft[] = existing
    ? existing.utensils.map((u) => ({
        utensil_id: u.utensil_id,
        notes: u.notes,
      }))
    : [];

  const stepRows: string[] = existing ? existing.steps.map((s) => s.instruction) : [""];

  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>${existing ? "Editar Receita" : "Nova Receita"}</h1>
        <p class="subtitle">Selecione ingredientes e utensílios previamente cadastrados e ordene os passos do preparo.</p>
      </div>
      <button id="btn-cancel" class="btn btn-ghost" type="button">Cancelar</button>
    </div>

    ${
      utensilsCatalog.length === 0
        ? `<div class="notice">Nenhum utensílio cadastrado ainda. <a href="#/utensils" id="link-ut" style="text-decoration:underline; font-weight:600;">Cadastre Air Fryer, fogão ou panelas</a> caso esta receita precise deles.</div>`
        : ""
    }

    <div id="form-error" class="notice notice-error" style="display:none;"></div>

    <form id="recipe-form">
      <div class="form-section">
        <div class="form-grid-2">
          <div class="field">
            <label for="r-title">Título da receita</label>
            <input id="r-title" class="input" type="text" required value="${escapeHtml(existing?.title ?? "")}" placeholder="Ex: Frango crocante na Air Fryer" />
          </div>
          <div class="field">
            <label for="r-category">Categoria</label>
            <select id="r-category" class="select">
              ${CATEGORIES.map(
                (c) => `<option value="${c}" ${existing?.category === c ? "selected" : ""}>${c}</option>`
              ).join("")}
            </select>
          </div>
        </div>

        <div class="field" style="margin-top:16px;">
          <label for="r-desc">Descrição curta (opcional)</label>
          <textarea id="r-desc" class="textarea" placeholder="Notas gerais, rendimento ou observações...">${escapeHtml(existing?.description ?? "")}</textarea>
        </div>

        <div class="form-grid-4" style="margin-top:16px;">
          <div class="field">
            <label for="r-prep">Preparo (min)</label>
            <input id="r-prep" class="input mono" type="number" min="0" value="${existing?.prep_time_min ?? ""}" />
          </div>
          <div class="field">
            <label for="r-cook">Cocção (min)</label>
            <input id="r-cook" class="input mono" type="number" min="0" value="${existing?.cook_time_min ?? ""}" />
          </div>
          <div class="field">
            <label for="r-servings">Porções</label>
            <input id="r-servings" class="input mono" type="number" min="1" value="${existing?.servings ?? ""}" />
          </div>
        </div>
      </div>

      <div class="form-section">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <h2>Ingredientes</h2>
          <button id="btn-add-ing" class="btn btn-sm" type="button">+ Adicionar ingrediente</button>
        </div>
        <div id="ing-rows" class="dynamic-rows"></div>
      </div>

      <div class="form-section">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <h2>Utensílios e Equipamentos</h2>
          <button id="btn-add-ut" class="btn btn-sm" type="button" ${utensilsCatalog.length === 0 ? "disabled" : ""}>+ Adicionar equipamento</button>
        </div>
        <div id="ut-rows" class="dynamic-rows"></div>
      </div>

      <div class="form-section">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <h2>Modo de Preparo (Passos)</h2>
          <button id="btn-add-step" class="btn btn-sm" type="button">+ Adicionar passo</button>
        </div>
        <div id="step-rows" class="dynamic-rows"></div>
      </div>

      <div style="margin-top:24px; display:flex; gap:12px; justify-content:flex-end;">
        <button id="btn-submit-recipe" class="btn btn-primary" type="submit">
          ${existing ? "Salvar alterações" : "Criar receita"}
        </button>
      </div>
    </form>
  `;

  container.querySelector("#link-ut")?.addEventListener("click", (e) => {
    e.preventDefault();
    navigate("/utensils");
  });

  container.querySelector("#btn-cancel")!.addEventListener("click", () => {
    navigate(existing ? `/recipes/${existing.id}` : "/");
  });

  const errorBox = container.querySelector<HTMLDivElement>("#form-error")!;
  const ingRowsWrap = container.querySelector<HTMLDivElement>("#ing-rows")!;
  const utRowsWrap = container.querySelector<HTMLDivElement>("#ut-rows")!;
  const stepRowsWrap = container.querySelector<HTMLDivElement>("#step-rows")!;

  function renderIngredientRows(): void {
    ingRowsWrap.innerHTML = ingRows
      .map(
        (row, idx) => `
      <div class="ing-row-edit" data-ing-idx="${idx}">
        <select class="select" data-ing-select="${idx}">
          ${ingredientsCatalog
            .map(
              (item: Ingredient) =>
                `<option value="${item.id}" ${item.id === row.ingredient_id ? "selected" : ""}>${escapeHtml(item.name)}</option>`
            )
            .join("")}
        </select>
        <input class="input mono" type="text" data-ing-qty="${idx}" placeholder="Qtd (ex: 300)" value="${escapeHtml(row.quantity)}" />
        <input class="input mono" type="text" data-ing-unit="${idx}" placeholder="Un (g, ml)" value="${escapeHtml(row.unit)}" />
        <input class="input" type="text" data-ing-notes="${idx}" placeholder="Obs (ex: picado)" value="${escapeHtml(row.notes)}" />
        <button class="btn btn-danger btn-sm" type="button" data-remove-ing="${idx}" ${ingRows.length === 1 ? "disabled" : ""}>×</button>
      </div>
    `
      )
      .join("");

    ingRowsWrap.querySelectorAll<HTMLSelectElement>("[data-ing-select]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.dataset.ingSelect);
        const selectedId = Number(el.value);
        ingRows[idx].ingredient_id = selectedId;
        const found = ingredientsCatalog.find((i) => i.id === selectedId);
        if (found && !ingRows[idx].unit) {
          ingRows[idx].unit = found.default_unit;
          const unitInput = ingRowsWrap.querySelector<HTMLInputElement>(`[data-ing-unit="${idx}"]`);
          if (unitInput) unitInput.value = found.default_unit;
        }
      });
    });

    ingRowsWrap.querySelectorAll<HTMLInputElement>("[data-ing-qty]").forEach((el) => {
      el.addEventListener("input", () => {
        ingRows[Number(el.dataset.ingQty)].quantity = el.value;
      });
    });

    ingRowsWrap.querySelectorAll<HTMLInputElement>("[data-ing-unit]").forEach((el) => {
      el.addEventListener("input", () => {
        ingRows[Number(el.dataset.ingUnit)].unit = el.value;
      });
    });

    ingRowsWrap.querySelectorAll<HTMLInputElement>("[data-ing-notes]").forEach((el) => {
      el.addEventListener("input", () => {
        ingRows[Number(el.dataset.ingNotes)].notes = el.value;
      });
    });

    ingRowsWrap.querySelectorAll<HTMLButtonElement>("[data-remove-ing]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ingRows.splice(Number(btn.dataset.removeIng), 1);
        renderIngredientRows();
      });
    });
  }

  function renderUtensilRows(): void {
    if (utensilRows.length === 0) {
      utRowsWrap.innerHTML = `<p class="subtitle">Nenhum equipamento adicionado ainda. Clique em "+ Adicionar equipamento" se usar Air Fryer, fogão, panelas, etc.</p>`;
      return;
    }

    utRowsWrap.innerHTML = utensilRows
      .map(
        (row, idx) => `
      <div class="utensil-row-edit">
        <select class="select" data-ut-select="${idx}">
          ${utensilsCatalog
            .map(
              (item: Utensil) =>
                `<option value="${item.id}" ${item.id === row.utensil_id ? "selected" : ""}>${escapeHtml(item.name)} (${escapeHtml(item.category)})</option>`
            )
            .join("")}
        </select>
        <input class="input" type="text" data-ut-notes="${idx}" placeholder="Obs (ex: Pré-aquecer a 200°C)" value="${escapeHtml(row.notes)}" />
        <button class="btn btn-danger btn-sm" type="button" data-remove-ut="${idx}">×</button>
      </div>
    `
      )
      .join("");

    utRowsWrap.querySelectorAll<HTMLSelectElement>("[data-ut-select]").forEach((el) => {
      el.addEventListener("change", () => {
        utensilRows[Number(el.dataset.utSelect)].utensil_id = Number(el.value);
      });
    });

    utRowsWrap.querySelectorAll<HTMLInputElement>("[data-ut-notes]").forEach((el) => {
      el.addEventListener("input", () => {
        utensilRows[Number(el.dataset.utNotes)].notes = el.value;
      });
    });

    utRowsWrap.querySelectorAll<HTMLButtonElement>("[data-remove-ut]").forEach((btn) => {
      btn.addEventListener("click", () => {
        utensilRows.splice(Number(btn.dataset.removeUt), 1);
        renderUtensilRows();
      });
    });
  }

  function renderStepRows(): void {
    stepRowsWrap.innerHTML = stepRows
      .map(
        (instruction, idx) => `
      <div class="step-row-edit">
        <div class="step-order-badge">${String(idx + 1).padStart(2, "0")}</div>
        <textarea class="textarea" data-step-text="${idx}" placeholder="Descreva o passo ${idx + 1}..." required>${escapeHtml(instruction)}</textarea>
        <button class="btn btn-danger btn-sm" type="button" data-remove-step="${idx}" ${stepRows.length === 1 ? "disabled" : ""}>×</button>
      </div>
    `
      )
      .join("");

    stepRowsWrap.querySelectorAll<HTMLTextAreaElement>("[data-step-text]").forEach((el) => {
      el.addEventListener("input", () => {
        stepRows[Number(el.dataset.stepText)] = el.value;
      });
    });

    stepRowsWrap.querySelectorAll<HTMLButtonElement>("[data-remove-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stepRows.splice(Number(btn.dataset.removeStep), 1);
        renderStepRows();
      });
    });
  }

  container.querySelector("#btn-add-ing")!.addEventListener("click", () => {
    const first = ingredientsCatalog[0];
    ingRows.push({ ingredient_id: first.id, quantity: "", unit: first.default_unit, notes: "" });
    renderIngredientRows();
  });

  container.querySelector("#btn-add-ut")!.addEventListener("click", () => {
    if (utensilsCatalog.length === 0) return;
    utensilRows.push({ utensil_id: utensilsCatalog[0].id, notes: "" });
    renderUtensilRows();
  });

  container.querySelector("#btn-add-step")!.addEventListener("click", () => {
    stepRows.push("");
    renderStepRows();
  });

  const form = container.querySelector<HTMLFormElement>("#recipe-form")!;
  const submitBtn = container.querySelector<HTMLButtonElement>("#btn-submit-recipe")!;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.style.display = "none";

    const cleanSteps = stepRows.map((s) => s.trim()).filter(Boolean);
    if (cleanSteps.length === 0) {
      errorBox.textContent = "Adicione pelo menos um passo no modo de preparo.";
      errorBox.style.display = "block";
      return;
    }

    const prepRaw = container.querySelector<HTMLInputElement>("#r-prep")!.value.trim();
    const cookRaw = container.querySelector<HTMLInputElement>("#r-cook")!.value.trim();
    const servRaw = container.querySelector<HTMLInputElement>("#r-servings")!.value.trim();

    const payload: RecipePayload = {
      title: container.querySelector<HTMLInputElement>("#r-title")!.value.trim(),
      description: container.querySelector<HTMLTextAreaElement>("#r-desc")!.value.trim(),
      category: container.querySelector<HTMLSelectElement>("#r-category")!.value,
      prep_time_min: prepRaw ? Number(prepRaw) : null,
      cook_time_min: cookRaw ? Number(cookRaw) : null,
      servings: servRaw ? Number(servRaw) : null,
      ingredients: ingRows,
      utensils: utensilRows,
      steps: cleanSteps.map((instruction) => ({ instruction })),
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "Salvando...";

    try {
      const saved = existing
        ? await api.updateRecipe(existing.id, payload)
        : await api.createRecipe(payload);
      navigate(`/recipes/${saved.id}`);
    } catch (err) {
      errorBox.textContent = err instanceof ApiError ? err.message : "Erro ao salvar receita.";
      errorBox.style.display = "block";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = existing ? "Salvar alterações" : "Criar receita";
    }
  });

  renderIngredientRows();
  renderUtensilRows();
  renderStepRows();
}
