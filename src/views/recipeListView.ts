/** Editorial recipe archive view with search, category filter, and progress overview. */

import { api } from "../api";
import type { RecipeSummary } from "../types";

const CATEGORIES = ["", "Café da Manhã", "Almoço", "Jantar", "Lanche", "Sobremesa", "Acompanhamento"];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(prep: number | null, cook: number | null): string {
  const total = (prep ?? 0) + (cook ?? 0);
  if (total <= 0) return "";
  return `${total} min`;
}

export async function renderRecipeListView(
  container: HTMLElement,
  navigate: (path: string) => void
): Promise<void> {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Minhas Receitas</h1>
        <p class="subtitle">Acervo pessoal com ingredientes, utensílios, fotos e acompanhamento passo a passo.</p>
      </div>
      <button id="btn-new-recipe" class="btn btn-accent" type="button">+ Nova receita</button>
    </div>

    <div class="toolbar">
      <input id="recipe-search" class="input" type="search" placeholder="Buscar por título ou descrição..." />
      <select id="recipe-category" class="select">
        ${CATEGORIES.map((c) => `<option value="${c}">${c || "Todas as categorias"}</option>`).join("")}
      </select>
    </div>

    <div id="recipe-grid-wrap">Carregando receitas...</div>
  `;

  container.querySelector("#btn-new-recipe")!.addEventListener("click", () => {
    navigate("/recipes/new");
  });

  const searchInput = container.querySelector<HTMLInputElement>("#recipe-search")!;
  const categorySelect = container.querySelector<HTMLSelectElement>("#recipe-category")!;
  const gridWrap = container.querySelector<HTMLDivElement>("#recipe-grid-wrap")!;

  let recipes: RecipeSummary[] = [];

  function renderGrid(): void {
    const q = searchInput.value.trim().toLowerCase();
    const cat = categorySelect.value;

    const filtered = recipes.filter((r) => {
      const matchesQ =
        !q || r.title.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
      const matchesCat = !cat || r.category === cat;
      return matchesQ && matchesCat;
    });

    if (filtered.length === 0) {
      gridWrap.innerHTML = `
        <div class="empty-state">
          <p>Nenhuma receita encontrada.</p>
          <p style="font-size:14px; margin-top:6px;">Cadastre seus ingredientes e utensílios primeiro e crie sua primeira receita.</p>
        </div>
      `;
      return;
    }

    gridWrap.innerHTML = `
      <div class="recipe-grid">
        ${filtered
          .map((recipe) => {
            const timeStr = formatTime(recipe.prep_time_min, recipe.cook_time_min);
            const utensilsStr =
              recipe.utensil_names.length > 0 ? recipe.utensil_names.slice(0, 3).join(", ") : "";
            const progressStr =
              recipe.total_steps > 0
                ? `${recipe.completed_steps}/${recipe.total_steps} passos`
                : "";

            return `
              <article class="recipe-item" data-recipe-id="${recipe.id}">
                <div class="recipe-thumb">
                  ${
                    recipe.cover_url
                      ? `<img src="${escapeHtml(recipe.cover_url)}" alt="${escapeHtml(recipe.title)}" loading="lazy" />`
                      : `<span>Sem foto anexada</span>`
                  }
                </div>
                <div class="recipe-kicker">${escapeHtml(recipe.category)}</div>
                <h3>${escapeHtml(recipe.title)}</h3>
                ${
                  recipe.description
                    ? `<p class="recipe-desc">${escapeHtml(recipe.description)}</p>`
                    : ""
                }
                <div class="recipe-meta-line">
                  ${timeStr ? `<span>${timeStr}</span>` : ""}
                  <span>${recipe.ingredient_count} ingr.</span>
                  ${
                    progressStr
                      ? `<span class="${recipe.completed_steps > 0 ? "progress-inline" : ""}">${progressStr}</span>`
                      : ""
                  }
                </div>
                ${
                  utensilsStr
                    ? `<div class="recipe-meta-line" style="margin-top:6px;"><span>Equipamentos: ${escapeHtml(utensilsStr)}</span></div>`
                    : ""
                }
              </article>
            `;
          })
          .join("")}
      </div>
    `;

    gridWrap.querySelectorAll<HTMLElement>("[data-recipe-id]").forEach((card) => {
      card.addEventListener("click", () => {
        navigate(`/recipes/${card.dataset.recipeId}`);
      });
    });
  }

  searchInput.addEventListener("input", renderGrid);
  categorySelect.addEventListener("change", renderGrid);

  recipes = await api.listRecipes();
  renderGrid();
}
