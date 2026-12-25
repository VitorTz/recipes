/**
 * Home food inventory (Despensa & Alimentos) and Kitchen Utensils/Appliances management views.
 * Supports full CRUD (create, read, inline edit, stock/ownership toggle, delete) and stock filters.
 */

import { api, ApiError } from "../api";
import type { Ingredient, Utensil } from "../types";

const INGREDIENT_CATEGORIES = [
  "Hortifruti",
  "Proteínas",
  "Grãos e Massas",
  "Laticínios",
  "Temperos e Molhos",
  "Padaria",
  "Congelados",
  "Bebidas",
  "Geral",
];

const STORAGE_LOCATIONS = ["Despensa", "Geladeira", "Freezer", "Bancada", "Armário"];

const UTENSIL_CATEGORIES = [
  "Eletrodoméstico",
  "Panela e Frigideira",
  "Forma e Assadeira",
  "Utensílio Manual",
  "Medidor e Balança",
  "Outro",
];

const UTENSIL_CONDITIONS = ["Ótimo", "Bom", "Desgastado", "Precisa trocar"];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDateBr(isoDate: string | null): string {
  if (!isoDate) return "—";
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export async function renderIngredientsView(container: HTMLElement): Promise<void> {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Alimentos em Casa (Despensa)</h1>
        <p class="subtitle">Gerencie seus produtos alimentícios, o que você tem em casa, local de armazenamento e validade. Todos os ingredientes das receitas vêm deste catálogo.</p>
      </div>
    </div>

    <div id="ing-feedback" class="notice" style="display:none;"></div>

    <form id="ing-form" class="inventory-form">
      <div class="field span-2">
        <label for="ing-name">Produto alimentício / Ingrediente</label>
        <input id="ing-name" class="input" type="text" placeholder="Ex: Batata-baroa, Azeite, Arroz integral..." required />
      </div>
      <div class="field">
        <label for="ing-category">Categoria</label>
        <select id="ing-category" class="select">
          ${INGREDIENT_CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="ing-unit">Unidade padrão</label>
        <input id="ing-unit" class="input" type="text" value="g" placeholder="g, ml, un, kg..." required />
      </div>

      <div class="field">
        <label for="ing-stock-qty">Quantidade em casa</label>
        <input id="ing-stock-qty" class="input mono" type="text" placeholder="Ex: 500 g, 2 un" />
      </div>
      <div class="field">
        <label for="ing-location">Onde fica</label>
        <select id="ing-location" class="select">
          ${STORAGE_LOCATIONS.map((loc) => `<option value="${loc}">${loc}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="ing-expires">Validade (opcional)</label>
        <input id="ing-expires" class="input mono" type="date" />
      </div>
      <div class="field" style="display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:10px;">
        <label class="checkbox-inline" style="margin:0;">
          <input id="ing-in-stock" type="checkbox" checked />
          Tenho em casa
        </label>
        <button class="btn btn-primary" type="submit">Adicionar</button>
      </div>
    </form>

    <div id="ing-stats" class="stats-bar"></div>

    <div class="filter-tabs" id="ing-tabs">
      <button class="tab-btn is-active" data-filter="all" type="button">Todos</button>
      <button class="tab-btn" data-filter="in_stock" type="button">Tenho em casa</button>
      <button class="tab-btn" data-filter="out_of_stock" type="button">Em falta</button>
    </div>

    <div class="toolbar">
      <input id="ing-search" class="input" type="search" placeholder="Buscar por nome, categoria ou local (Geladeira, Despensa, Freezer)..." />
    </div>

    <div id="ing-table-container">Carregando despensa...</div>
  `;

  const feedback = container.querySelector<HTMLDivElement>("#ing-feedback")!;
  const form = container.querySelector<HTMLFormElement>("#ing-form")!;
  const nameInput = container.querySelector<HTMLInputElement>("#ing-name")!;
  const unitInput = container.querySelector<HTMLInputElement>("#ing-unit")!;
  const categorySelect = container.querySelector<HTMLSelectElement>("#ing-category")!;
  const stockQtyInput = container.querySelector<HTMLInputElement>("#ing-stock-qty")!;
  const locationSelect = container.querySelector<HTMLSelectElement>("#ing-location")!;
  const expiresInput = container.querySelector<HTMLInputElement>("#ing-expires")!;
  const inStockCheck = container.querySelector<HTMLInputElement>("#ing-in-stock")!;
  const searchInput = container.querySelector<HTMLInputElement>("#ing-search")!;
  const statsBar = container.querySelector<HTMLDivElement>("#ing-stats")!;
  const tableContainer = container.querySelector<HTMLDivElement>("#ing-table-container")!;

  let allItems: Ingredient[] = [];
  let stockFilter: "all" | "in_stock" | "out_of_stock" = "all";
  let editingId: number | null = null;

  function showNotice(message: string, kind: "done" | "error" = "done"): void {
    feedback.className = `notice ${kind === "error" ? "notice-error" : "notice-done"}`;
    feedback.textContent = message;
    feedback.style.display = "block";
  }

  function updateStats(): void {
    const total = allItems.length;
    const inStock = allItems.filter((i) => i.in_stock).length;
    const outOfStock = total - inStock;
    statsBar.innerHTML = `
      <span>Total cadastrado: <strong>${total}</strong></span>
      <span>Em casa: <strong style="color:var(--done);">${inStock}</strong></span>
      <span>Em falta: <strong style="color:var(--accent);">${outOfStock}</strong></span>
    `;
  }

  function renderTable(): void {
    updateStats();
    const query = searchInput.value.trim().toLowerCase();
    const filtered = allItems.filter((item) => {
      if (stockFilter === "in_stock" && !item.in_stock) return false;
      if (stockFilter === "out_of_stock" && item.in_stock) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.storage_location.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      tableContainer.innerHTML = `<div class="empty-state">Nenhum produto encontrado com este filtro.</div>`;
      return;
    }

    tableContainer.innerHTML = `
      <div class="table-wrap">
        <table class="editorial-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>Produto</th>
              <th>Qtd em casa</th>
              <th>Local</th>
              <th>Validade</th>
              <th>Receitas</th>
              <th style="text-align:right;">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((item) => {
                const editRow =
                  editingId === item.id
                    ? `
                  <tr>
                    <td colspan="7">
                      <form class="inline-edit-panel" data-edit-ing-form="${item.id}">
                        <div class="inline-edit-grid">
                          <div class="field">
                            <label>Nome</label>
                            <input class="input" name="name" value="${escapeHtml(item.name)}" required />
                          </div>
                          <div class="field">
                            <label>Categoria</label>
                            <select class="select" name="category">
                              ${INGREDIENT_CATEGORIES.map(
                                (c) => `<option value="${c}" ${item.category === c ? "selected" : ""}>${c}</option>`
                              ).join("")}
                            </select>
                          </div>
                          <div class="field">
                            <label>Unidade padrão</label>
                            <input class="input mono" name="default_unit" value="${escapeHtml(item.default_unit)}" required />
                          </div>
                          <div class="field">
                            <label>Quantidade em casa</label>
                            <input class="input mono" name="stock_quantity" value="${escapeHtml(item.stock_quantity)}" placeholder="Ex: 500 g" />
                          </div>
                          <div class="field">
                            <label>Local</label>
                            <select class="select" name="storage_location">
                              ${STORAGE_LOCATIONS.map(
                                (loc) =>
                                  `<option value="${loc}" ${item.storage_location === loc ? "selected" : ""}>${loc}</option>`
                              ).join("")}
                            </select>
                          </div>
                          <div class="field">
                            <label>Validade</label>
                            <input class="input mono" type="date" name="expires_at" value="${item.expires_at ? item.expires_at.slice(0, 10) : ""}" />
                          </div>
                          <div class="field">
                            <label class="checkbox-inline">
                              <input type="checkbox" name="in_stock" ${item.in_stock ? "checked" : ""} />
                              Tenho em casa
                            </label>
                          </div>
                          <div class="row-actions">
                            <button class="btn btn-primary btn-sm" type="submit">Salvar</button>
                            <button class="btn btn-sm" type="button" data-cancel-edit>Cancelar</button>
                          </div>
                        </div>
                      </form>
                    </td>
                  </tr>
                `
                    : "";

                return `
                  <tr>
                    <td>
                      <button
                        class="status-toggle ${item.in_stock ? "is-yes" : "is-no"}"
                        data-toggle-stock="${item.id}"
                        type="button"
                        title="Clique para alternar entre Em casa e Em falta"
                      >${item.in_stock ? "● Em casa" : "○ Em falta"}</button>
                    </td>
                    <td>
                      <strong>${escapeHtml(item.name)}</strong>
                      <div style="font-size:12.5px; color:var(--mute);">${escapeHtml(item.category)} · padrão: <span class="mono">${escapeHtml(item.default_unit)}</span></div>
                    </td>
                    <td class="mono">${escapeHtml(item.stock_quantity || "—")}</td>
                    <td>${escapeHtml(item.storage_location || "Despensa")}</td>
                    <td class="mono">${formatDateBr(item.expires_at)}</td>
                    <td class="mono">${item.usage_count ?? 0}</td>
                    <td>
                      <div class="row-actions">
                        <button class="btn btn-sm" data-edit-ing="${item.id}" type="button">Editar</button>
                        <button class="btn btn-danger btn-sm" data-delete-ing="${item.id}" type="button">Excluir</button>
                      </div>
                    </td>
                  </tr>
                  ${editRow}
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    // Quick in-place stock toggle
    tableContainer.querySelectorAll<HTMLButtonElement>("[data-toggle-stock]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.toggleStock);
        const current = allItems.find((i) => i.id === id);
        if (!current) return;
        const nextStock = !current.in_stock;
        btn.disabled = true;
        try {
          const updated = await api.updateIngredient(id, { in_stock: nextStock });
          const idx = allItems.findIndex((i) => i.id === id);
          if (idx >= 0) allItems[idx] = updated;
          if (stockFilter === "all") {
            btn.className = `status-toggle ${updated.in_stock ? "is-yes" : "is-no"}`;
            btn.textContent = updated.in_stock ? "● Em casa" : "○ Em falta";
            updateStats();
          } else {
            renderTable();
          }
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao atualizar estoque.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-edit-ing]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.editIng);
        editingId = editingId === id ? null : id;
        renderTable();
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-cancel-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingId = null;
        renderTable();
      });
    });

    tableContainer.querySelectorAll<HTMLFormElement>("[data-edit-ing-form]").forEach((editForm) => {
      editForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const id = Number(editForm.dataset.editIngForm);
        const fd = new FormData(editForm);
        const expiresVal = String(fd.get("expires_at") ?? "").trim();

        try {
          const updated = await api.updateIngredient(id, {
            name: String(fd.get("name") ?? "").trim(),
            category: String(fd.get("category") ?? "Geral"),
            default_unit: String(fd.get("default_unit") ?? "g").trim() || "g",
            stock_quantity: String(fd.get("stock_quantity") ?? "").trim(),
            storage_location: String(fd.get("storage_location") ?? "Despensa"),
            in_stock: fd.get("in_stock") === "on",
            expires_at: expiresVal || null,
            clear_expires_at: !expiresVal,
          });
          const idx = allItems.findIndex((i) => i.id === id);
          if (idx >= 0) allItems[idx] = updated;
          allItems.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
          editingId = null;
          renderTable();
          showNotice(`"${updated.name}" atualizado.`);
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao salvar alterações.", "error");
        }
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-delete-ing]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.deleteIng);
        if (!confirm("Remover este produto do catálogo?")) return;
        try {
          await api.deleteIngredient(id);
          allItems = allItems.filter((i) => i.id !== id);
          if (editingId === id) editingId = null;
          renderTable();
          showNotice("Produto removido do catálogo.");
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao remover.", "error");
        }
      });
    });
  }

  container.querySelectorAll<HTMLButtonElement>("#ing-tabs .tab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      stockFilter = tab.dataset.filter as "all" | "in_stock" | "out_of_stock";
      container.querySelectorAll("#ing-tabs .tab-btn").forEach((b) => b.classList.remove("is-active"));
      tab.classList.add("is-active");
      renderTable();
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback.style.display = "none";
    try {
      const created = await api.createIngredient({
        name: nameInput.value.trim(),
        default_unit: unitInput.value.trim() || "g",
        category: categorySelect.value,
        in_stock: inStockCheck.checked,
        stock_quantity: stockQtyInput.value.trim(),
        storage_location: locationSelect.value,
        expires_at: expiresInput.value.trim() || null,
      });
      allItems.push(created);
      allItems.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      nameInput.value = "";
      stockQtyInput.value = "";
      expiresInput.value = "";
      nameInput.focus();
      renderTable();
      showNotice(`"${created.name}" adicionado à despensa.`);
    } catch (err) {
      showNotice(err instanceof ApiError ? err.message : "Erro ao salvar produto.", "error");
    }
  });

  searchInput.addEventListener("input", renderTable);
  allItems = await api.listIngredients();
  renderTable();
}

export async function renderUtensilsView(container: HTMLElement): Promise<void> {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Utensílios e Equipamentos de Cozinha</h1>
        <p class="subtitle">Controle tudo o que você possui na cozinha — Air Fryer, fogão, forno, panelas, formas e utensílios manuais.</p>
      </div>
    </div>

    <div id="ut-feedback" class="notice" style="display:none;"></div>

    <form id="ut-form" class="inventory-form">
      <div class="field span-2">
        <label for="ut-name">Nome do utensílio ou eletrodoméstico</label>
        <input id="ut-name" class="input" type="text" placeholder="Ex: Air Fryer, Fogão 4 bocas, Frigideira antiaderente..." required />
      </div>
      <div class="field">
        <label for="ut-category">Categoria</label>
        <select id="ut-category" class="select">
          ${UTENSIL_CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="ut-condition">Estado</label>
        <select id="ut-condition" class="select">
          ${UTENSIL_CONDITIONS.map((c) => `<option value="${c}">${c}</option>`).join("")}
        </select>
      </div>

      <div class="field span-2">
        <label for="ut-notes">Observações (opcional)</label>
        <input id="ut-notes" class="input" type="text" placeholder="Ex: Cesto 5L 220V, guarda no armário inferior..." />
      </div>
      <div class="field span-2" style="display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:10px;">
        <label class="checkbox-inline" style="margin:0;">
          <input id="ut-owned" type="checkbox" checked />
          Tenho na cozinha
        </label>
        <button class="btn btn-primary" type="submit">Adicionar</button>
      </div>
    </form>

    <div id="ut-stats" class="stats-bar"></div>

    <div class="filter-tabs" id="ut-tabs">
      <button class="tab-btn is-active" data-filter="all" type="button">Todos</button>
      <button class="tab-btn" data-filter="owned" type="button">Tenho na cozinha</button>
      <button class="tab-btn" data-filter="missing" type="button">Não tenho / Quero comprar</button>
    </div>

    <div class="toolbar">
      <input id="ut-search" class="input" type="search" placeholder="Filtrar utensílios, categorias ou observações..." />
    </div>

    <div id="ut-table-container">Carregando utensílios...</div>
  `;

  const feedback = container.querySelector<HTMLDivElement>("#ut-feedback")!;
  const form = container.querySelector<HTMLFormElement>("#ut-form")!;
  const nameInput = container.querySelector<HTMLInputElement>("#ut-name")!;
  const categorySelect = container.querySelector<HTMLSelectElement>("#ut-category")!;
  const conditionSelect = container.querySelector<HTMLSelectElement>("#ut-condition")!;
  const notesInput = container.querySelector<HTMLInputElement>("#ut-notes")!;
  const ownedCheck = container.querySelector<HTMLInputElement>("#ut-owned")!;
  const searchInput = container.querySelector<HTMLInputElement>("#ut-search")!;
  const statsBar = container.querySelector<HTMLDivElement>("#ut-stats")!;
  const tableContainer = container.querySelector<HTMLDivElement>("#ut-table-container")!;

  let allItems: Utensil[] = [];
  let ownedFilter: "all" | "owned" | "missing" = "all";
  let editingId: number | null = null;

  function showNotice(message: string, kind: "done" | "error" = "done"): void {
    feedback.className = `notice ${kind === "error" ? "notice-error" : "notice-done"}`;
    feedback.textContent = message;
    feedback.style.display = "block";
  }

  function updateStats(): void {
    const total = allItems.length;
    const ownedCount = allItems.filter((u) => u.owned).length;
    const missingCount = total - ownedCount;
    statsBar.innerHTML = `
      <span>Total: <strong>${total}</strong></span>
      <span>Na cozinha: <strong style="color:var(--done);">${ownedCount}</strong></span>
      <span>Faltando: <strong style="color:var(--accent);">${missingCount}</strong></span>
    `;
  }

  function renderTable(): void {
    updateStats();
    const query = searchInput.value.trim().toLowerCase();
    const filtered = allItems.filter((item) => {
      if (ownedFilter === "owned" && !item.owned) return false;
      if (ownedFilter === "missing" && item.owned) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.notes.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      tableContainer.innerHTML = `<div class="empty-state">Nenhum utensílio encontrado.</div>`;
      return;
    }

    tableContainer.innerHTML = `
      <div class="table-wrap">
        <table class="editorial-table">
          <thead>
            <tr>
              <th>Posse</th>
              <th>Utensílio / Equipamento</th>
              <th>Estado</th>
              <th>Observações</th>
              <th>Receitas</th>
              <th style="text-align:right;">Ações</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((item) => {
                const editRow =
                  editingId === item.id
                    ? `
                  <tr>
                    <td colspan="6">
                      <form class="inline-edit-panel" data-edit-ut-form="${item.id}">
                        <div class="inline-edit-grid">
                          <div class="field">
                            <label>Nome</label>
                            <input class="input" name="name" value="${escapeHtml(item.name)}" required />
                          </div>
                          <div class="field">
                            <label>Categoria</label>
                            <select class="select" name="category">
                              ${UTENSIL_CATEGORIES.map(
                                (c) => `<option value="${c}" ${item.category === c ? "selected" : ""}>${c}</option>`
                              ).join("")}
                            </select>
                          </div>
                          <div class="field">
                            <label>Estado</label>
                            <select class="select" name="condition">
                              ${UTENSIL_CONDITIONS.map(
                                (c) => `<option value="${c}" ${item.condition === c ? "selected" : ""}>${c}</option>`
                              ).join("")}
                            </select>
                          </div>
                          <div class="field">
                            <label>Observações</label>
                            <input class="input" name="notes" value="${escapeHtml(item.notes)}" />
                          </div>
                          <div class="field">
                            <label class="checkbox-inline">
                              <input type="checkbox" name="owned" ${item.owned ? "checked" : ""} />
                              Tenho na cozinha
                            </label>
                          </div>
                          <div class="row-actions" style="grid-column: span 3;">
                            <button class="btn btn-primary btn-sm" type="submit">Salvar</button>
                            <button class="btn btn-sm" type="button" data-cancel-ut-edit>Cancelar</button>
                          </div>
                        </div>
                      </form>
                    </td>
                  </tr>
                `
                    : "";

                return `
                  <tr>
                    <td>
                      <button
                        class="status-toggle ${item.owned ? "is-yes" : "is-no"}"
                        data-toggle-owned="${item.id}"
                        type="button"
                      >${item.owned ? "● Tenho" : "○ Não tenho"}</button>
                    </td>
                    <td>
                      <strong>${escapeHtml(item.name)}</strong>
                      <div style="font-size:12.5px; color:var(--mute);">${escapeHtml(item.category)}</div>
                    </td>
                    <td>${escapeHtml(item.condition || "Bom")}</td>
                    <td>${escapeHtml(item.notes || "—")}</td>
                    <td class="mono">${item.usage_count ?? 0}</td>
                    <td>
                      <div class="row-actions">
                        <button class="btn btn-sm" data-edit-ut="${item.id}" type="button">Editar</button>
                        <button class="btn btn-danger btn-sm" data-delete-ut="${item.id}" type="button">Excluir</button>
                      </div>
                    </td>
                  </tr>
                  ${editRow}
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-toggle-owned]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.toggleOwned);
        const current = allItems.find((u) => u.id === id);
        if (!current) return;
        btn.disabled = true;
        try {
          const updated = await api.updateUtensil(id, { owned: !current.owned });
          const idx = allItems.findIndex((u) => u.id === id);
          if (idx >= 0) allItems[idx] = updated;
          if (ownedFilter === "all") {
            btn.className = `status-toggle ${updated.owned ? "is-yes" : "is-no"}`;
            btn.textContent = updated.owned ? "● Tenho" : "○ Não tenho";
            updateStats();
          } else {
            renderTable();
          }
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao atualizar status.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-edit-ut]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.editUt);
        editingId = editingId === id ? null : id;
        renderTable();
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-cancel-ut-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingId = null;
        renderTable();
      });
    });

    tableContainer.querySelectorAll<HTMLFormElement>("[data-edit-ut-form]").forEach((editForm) => {
      editForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const id = Number(editForm.dataset.editUtForm);
        const fd = new FormData(editForm);
        try {
          const updated = await api.updateUtensil(id, {
            name: String(fd.get("name") ?? "").trim(),
            category: String(fd.get("category") ?? "Eletrodoméstico"),
            condition: String(fd.get("condition") ?? "Bom"),
            notes: String(fd.get("notes") ?? "").trim(),
            owned: fd.get("owned") === "on",
          });
          const idx = allItems.findIndex((u) => u.id === id);
          if (idx >= 0) allItems[idx] = updated;
          allItems.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
          editingId = null;
          renderTable();
          showNotice(`"${updated.name}" atualizado.`);
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao salvar alterações.", "error");
        }
      });
    });

    tableContainer.querySelectorAll<HTMLButtonElement>("[data-delete-ut]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.deleteUt);
        if (!confirm("Remover este utensílio do catálogo?")) return;
        try {
          await api.deleteUtensil(id);
          allItems = allItems.filter((u) => u.id !== id);
          if (editingId === id) editingId = null;
          renderTable();
          showNotice("Utensílio removido do catálogo.");
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao remover.", "error");
        }
      });
    });
  }

  container.querySelectorAll<HTMLButtonElement>("#ut-tabs .tab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      ownedFilter = tab.dataset.filter as "all" | "owned" | "missing";
      container.querySelectorAll("#ut-tabs .tab-btn").forEach((b) => b.classList.remove("is-active"));
      tab.classList.add("is-active");
      renderTable();
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback.style.display = "none";
    try {
      const created = await api.createUtensil({
        name: nameInput.value.trim(),
        category: categorySelect.value,
        owned: ownedCheck.checked,
        condition: conditionSelect.value,
        notes: notesInput.value.trim(),
      });
      allItems.push(created);
      allItems.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      nameInput.value = "";
      notesInput.value = "";
      nameInput.focus();
      renderTable();
      showNotice(`"${created.name}" adicionado ao inventário da cozinha.`);
    } catch (err) {
      showNotice(err instanceof ApiError ? err.message : "Erro ao salvar utensílio.", "error");
    }
  });

  searchInput.addEventListener("input", renderTable);
  allItems = await api.listUtensils();
  renderTable();
}
