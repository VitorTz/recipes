/**
 * Shopping Lists & Recurring Templates management views.
 * Supports creating lists from scratch, creating reusable recurring templates,
 * instantiating any template into a fresh market list, and viewing/editing/updating/deleting any list.
 */

import { api, ApiError } from "../api";
import type { Ingredient, ShoppingListDetail, ShoppingListSummary } from "../types";

const ITEM_CATEGORIES = [
  "Hortifruti",
  "Açougue e Proteínas",
  "Mercearia",
  "Laticínios",
  "Padaria",
  "Congelados",
  "Limpeza e Casa",
  "Geral",
];

const CHECK_DEBOUNCE_MS = 600;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function renderShoppingHubView(
  container: HTMLElement,
  navigate: (path: string) => void
): Promise<void> {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Listas de Compras</h1>
        <p class="subtitle">Crie listas avulsas do zero ou salve modelos recorrentes para reutilizar sempre que for ao mercado. Você pode ver, editar, atualizar ou apagar qualquer lista.</p>
      </div>
    </div>

    <div id="shop-feedback" class="notice" style="display:none;"></div>

    <form id="new-list-form" class="inventory-form" style="grid-template-columns: 2fr 2fr 1.2fr auto;">
      <div class="field">
        <label for="new-list-title">Nome da nova lista ou modelo</label>
        <input id="new-list-title" class="input" type="text" placeholder="Ex: Feira Semanal, Mercado do Mês, Churrasco..." required />
      </div>
      <div class="field">
        <label for="new-list-desc">Descrição (opcional)</label>
        <input id="new-list-desc" class="input" type="text" placeholder="Ex: Itens básicos para toda segunda-feira" />
      </div>
      <div class="field">
        <label for="new-list-type">Tipo</label>
        <select id="new-list-type" class="select">
          <option value="active">Lista avulsa (para usar agora)</option>
          <option value="template">Modelo recorrente (reutilizável)</option>
        </select>
      </div>
      <button class="btn btn-accent" type="submit">+ Criar</button>
    </form>

    <div class="section-label">Listas Ativas / Avulsas</div>
    <div id="active-lists-wrap">Carregando listas...</div>

    <div class="section-label" style="margin-top:32px;">Modelos Recorrentes (Reutilizáveis)</div>
    <div id="template-lists-wrap">Carregando modelos...</div>
  `;

  const feedback = container.querySelector<HTMLDivElement>("#shop-feedback")!;
  const form = container.querySelector<HTMLFormElement>("#new-list-form")!;
  const titleInput = container.querySelector<HTMLInputElement>("#new-list-title")!;
  const descInput = container.querySelector<HTMLInputElement>("#new-list-desc")!;
  const typeSelect = container.querySelector<HTMLSelectElement>("#new-list-type")!;
  const activeWrap = container.querySelector<HTMLDivElement>("#active-lists-wrap")!;
  const templateWrap = container.querySelector<HTMLDivElement>("#template-lists-wrap")!;

  let lists: ShoppingListSummary[] = [];

  function showNotice(message: string, kind: "done" | "error" = "done"): void {
    feedback.className = `notice ${kind === "error" ? "notice-error" : "notice-done"}`;
    feedback.textContent = message;
    feedback.style.display = "block";
  }

  function renderCards(): void {
    const activeLists = lists.filter((l) => !l.is_template);
    const templates = lists.filter((l) => l.is_template);

    if (activeLists.length === 0) {
      activeWrap.innerHTML = `<div class="empty-state" style="margin-bottom:24px;">Nenhuma lista ativa no momento. Crie uma do zero acima ou clique em "Usar modelo" abaixo.</div>`;
    } else {
      activeWrap.innerHTML = `
        <div class="shopping-grid">
          ${activeLists
            .map(
              (list) => `
            <article class="shopping-card">
              <div class="recipe-kicker">Lista ativa</div>
              <h3>${escapeHtml(list.title)}</h3>
              ${list.description ? `<p class="recipe-desc">${escapeHtml(list.description)}</p>` : ""}
              <div class="recipe-meta-line">
                <span>${list.checked_items}/${list.total_items} no carrinho</span>
              </div>
              <div class="shopping-card-actions">
                <button class="btn btn-primary btn-sm" data-open-list="${list.id}" type="button">Abrir / Editar</button>
                <button class="btn btn-danger btn-sm" data-delete-list="${list.id}" type="button">Apagar</button>
              </div>
            </article>
          `
            )
            .join("")}
        </div>
      `;
    }

    if (templates.length === 0) {
      templateWrap.innerHTML = `<div class="empty-state">Nenhum modelo recorrente salvo ainda. Selecione "Modelo recorrente" ao criar uma lista para reutilizá-la toda semana ou mês.</div>`;
    } else {
      templateWrap.innerHTML = `
        <div class="shopping-grid">
          ${templates
            .map(
              (tpl) => `
            <article class="shopping-card is-template">
              <div class="recipe-kicker">Modelo recorrente</div>
              <h3>${escapeHtml(tpl.title)}</h3>
              ${tpl.description ? `<p class="recipe-desc">${escapeHtml(tpl.description)}</p>` : ""}
              <div class="recipe-meta-line">
                <span>${tpl.total_items} itens salvos</span>
              </div>
              <div class="shopping-card-actions">
                <button class="btn btn-accent btn-sm" data-use-template="${tpl.id}" type="button">Usar modelo</button>
                <button class="btn btn-sm" data-open-list="${tpl.id}" type="button">Ver / Editar</button>
                <button class="btn btn-danger btn-sm" data-delete-list="${tpl.id}" type="button">Apagar</button>
              </div>
            </article>
          `
            )
            .join("")}
        </div>
      `;
    }

    container.querySelectorAll<HTMLButtonElement>("[data-open-list]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(`/shopping/${btn.dataset.openList}`));
    });

    container.querySelectorAll<HTMLButtonElement>("[data-use-template]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const templateId = Number(btn.dataset.useTemplate);
        const tpl = lists.find((l) => l.id === templateId);
        const today = new Date().toLocaleDateString("pt-BR");
        const suggested = tpl ? `${tpl.title} (${today})` : `Compras (${today})`;
        btn.disabled = true;
        try {
          const created = await api.useShoppingTemplate(templateId, suggested);
          navigate(`/shopping/${created.id}`);
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao gerar lista a partir do modelo.", "error");
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-delete-list]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.deleteList);
        const target = lists.find((l) => l.id === id);
        if (!confirm(`Apagar permanentemente "${target?.title ?? "esta lista"}"?`)) return;
        try {
          await api.deleteShoppingList(id);
          lists = lists.filter((l) => l.id !== id);
          renderCards();
          showNotice("Lista apagada.");
        } catch (err) {
          showNotice(err instanceof ApiError ? err.message : "Erro ao apagar lista.", "error");
        }
      });
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback.style.display = "none";
    try {
      const created = await api.createShoppingList({
        title: titleInput.value.trim(),
        description: descInput.value.trim(),
        is_template: typeSelect.value === "template",
      });
      navigate(`/shopping/${created.id}`);
    } catch (err) {
      showNotice(err instanceof ApiError ? err.message : "Erro ao criar lista.", "error");
    }
  });

  lists = await api.listShoppingLists();
  renderCards();
}

export async function renderShoppingDetailView(
  container: HTMLElement,
  listId: number,
  navigate: (path: string) => void
): Promise<() => void> {
  container.innerHTML = `<p class="subtitle">Carregando lista de compras...</p>`;

  let list: ShoppingListDetail;
  let ingredientsCatalog: Ingredient[];
  try {
    [list, ingredientsCatalog] = await Promise.all([
      api.getShoppingList(listId),
      api.listIngredients(),
    ]);
  } catch (err) {
    container.innerHTML = `
      <div class="notice notice-error">${err instanceof ApiError ? escapeHtml(err.message) : "Lista não encontrada."}</div>
      <button class="btn" id="back-shop" type="button">Voltar para Listas de Compras</button>
    `;
    container.querySelector("#back-shop")!.addEventListener("click", () => navigate("/shopping"));
    return () => {};
  }

  let checkTimer: number | null = null;
  let editingItemId: number | null = null;
  const checkStates = new Map<number, boolean>();
  list.items.forEach((item) => checkStates.set(item.id, item.is_checked));

  function renderPage(): void {
    container.innerHTML = `
      <div class="detail-top-actions">
        <button id="btn-back-shop" class="btn btn-ghost" type="button">← Voltar às listas</button>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            list.is_template
              ? `<button id="btn-clone-here" class="btn btn-accent btn-sm" type="button">Usar este modelo agora</button>`
              : `<button id="btn-sync-stock" class="btn btn-done btn-sm" type="button">Enviar marcados para a despensa</button>`
          }
          <button id="btn-reset-checks" class="btn btn-sm" type="button">Desmarcar todos</button>
          <button id="btn-delete-this-list" class="btn btn-danger btn-sm" type="button">Apagar lista</button>
        </div>
      </div>

      <div id="detail-shop-feedback" class="notice" style="display:none;"></div>

      <form id="list-meta-form" class="inline-edit-panel" style="margin-bottom:24px;">
        <div class="inline-edit-grid">
          <div class="field">
            <label for="meta-title">Título da lista</label>
            <input id="meta-title" class="input" type="text" value="${escapeHtml(list.title)}" required />
          </div>
          <div class="field">
            <label for="meta-desc">Descrição</label>
            <input id="meta-desc" class="input" type="text" value="${escapeHtml(list.description)}" />
          </div>
          <div class="field">
            <label for="meta-type">Tipo de lista</label>
            <select id="meta-type" class="select">
              <option value="active" ${!list.is_template ? "selected" : ""}>Lista avulsa</option>
              <option value="template" ${list.is_template ? "selected" : ""}>Modelo recorrente</option>
            </select>
          </div>
          <div class="row-actions">
            <button class="btn btn-primary btn-sm" type="submit">Atualizar dados</button>
          </div>
        </div>
      </form>

      <div class="cooking-bar" style="top:63px;">
        <div class="cooking-status">
          <strong id="shop-progress" class="mono"></strong>
          <span id="shop-save-indicator" class="save-indicator">Sincronizado</span>
        </div>
        <div style="font-size:13px; color:var(--mute);">
          ${list.is_template ? "Editando modelo recorrente — todas as alterações ficam salvas para próximos usos." : "Toque nos itens conforme coloca no carrinho."}
        </div>
      </div>

      <form id="add-item-form" class="shopping-add-bar">
        <div class="field">
          <label for="add-item-name">Item (digite ou escolha da despensa)</label>
          <input id="add-item-name" class="input" list="pantry-datalist" placeholder="Ex: Batata-baroa, Leite, Papel-toalha..." required />
          <datalist id="pantry-datalist">
            ${ingredientsCatalog.map((i) => `<option value="${escapeHtml(i.name)}"></option>`).join("")}
          </datalist>
        </div>
        <div class="field">
          <label for="add-item-qty">Qtd</label>
          <input id="add-item-qty" class="input mono" type="text" placeholder="Ex: 2" />
        </div>
        <div class="field">
          <label for="add-item-unit">Unidade</label>
          <input id="add-item-unit" class="input mono" type="text" placeholder="kg, un, L" />
        </div>
        <div class="field">
          <label for="add-item-cat">Categoria</label>
          <select id="add-item-cat" class="select">
            ${ITEM_CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join("")}
          </select>
        </div>
        <button class="btn btn-primary" type="submit">+ Item</button>
      </form>

      <div id="shop-items-wrap"></div>
    `;

    bindEvents();
    renderItemsList();
  }

  function showFeedback(message: string, kind: "done" | "error" = "done"): void {
    const box = container.querySelector<HTMLDivElement>("#detail-shop-feedback");
    if (!box) return;
    box.className = `notice ${kind === "error" ? "notice-error" : "notice-done"}`;
    box.textContent = message;
    box.style.display = "block";
  }

  function updateProgressInPlace(): void {
    const el = container.querySelector<HTMLElement>("#shop-progress");
    if (!el) return;
    const total = list.items.length;
    let checked = 0;
    checkStates.forEach((v) => {
      if (v) checked += 1;
    });
    el.textContent = list.is_template
      ? `${total} item(ns) no modelo`
      : `${checked}/${total} no carrinho`;
  }

  function scheduleCheckSave(): void {
    const indicator = container.querySelector<HTMLElement>("#shop-save-indicator");
    if (indicator) {
      indicator.textContent = "Salvando...";
      indicator.className = "save-indicator is-saving";
    }
    if (checkTimer !== null) window.clearTimeout(checkTimer);

    checkTimer = window.setTimeout(async () => {
      checkTimer = null;
      try {
        const payload = Array.from(checkStates.entries()).map(([item_id, is_checked]) => ({
          item_id,
          is_checked,
        }));
        await api.saveShoppingChecks(list.id, payload);
        if (indicator) {
          indicator.textContent = "Salvo";
          indicator.className = "save-indicator is-saved";
        }
      } catch {
        if (indicator) {
          indicator.textContent = "Erro ao salvar";
          indicator.className = "save-indicator";
        }
      }
    }, CHECK_DEBOUNCE_MS);
  }

  function renderItemsList(): void {
    updateProgressInPlace();
    const wrap = container.querySelector<HTMLDivElement>("#shop-items-wrap")!;
    if (list.items.length === 0) {
      wrap.innerHTML = `<div class="empty-state">Lista vazia. Adicione itens usando o formulário acima.</div>`;
      return;
    }

    wrap.innerHTML = `
      <ul class="shopping-items-list">
        ${list.items
          .map((item) => {
            const isChecked = Boolean(checkStates.get(item.id));
            const qtyStr = [item.quantity, item.unit].filter(Boolean).join(" ");

            if (editingItemId === item.id) {
              return `
                <li>
                  <form class="inline-edit-panel" data-edit-item-form="${item.id}">
                    <div class="inline-edit-grid">
                      <div class="field">
                        <label>Item</label>
                        <input class="input" name="item_name" value="${escapeHtml(item.item_name)}" required />
                      </div>
                      <div class="field">
                        <label>Quantidade</label>
                        <input class="input mono" name="quantity" value="${escapeHtml(item.quantity)}" />
                      </div>
                      <div class="field">
                        <label>Unidade</label>
                        <input class="input mono" name="unit" value="${escapeHtml(item.unit)}" />
                      </div>
                      <div class="field">
                        <label>Categoria</label>
                        <select class="select" name="category">
                          ${ITEM_CATEGORIES.map(
                            (c) => `<option value="${c}" ${item.category === c ? "selected" : ""}>${c}</option>`
                          ).join("")}
                        </select>
                      </div>
                      <div class="field" style="grid-column: span 2;">
                        <label>Observações</label>
                        <input class="input" name="notes" value="${escapeHtml(item.notes)}" placeholder="Marca, preferência..." />
                      </div>
                      <div class="row-actions" style="grid-column: span 2;">
                        <button class="btn btn-primary btn-sm" type="submit">Salvar item</button>
                        <button class="btn btn-sm" type="button" data-cancel-item-edit>Cancelar</button>
                      </div>
                    </div>
                  </form>
                </li>
              `;
            }

            return `
              <li class="shopping-item-row ${isChecked ? "is-checked" : ""}" data-item-row="${item.id}">
                <label class="shopping-item-main" style="cursor:pointer;">
                  <input class="ing-check" type="checkbox" data-item-check="${item.id}" ${isChecked ? "checked" : ""} />
                  <div>
                    <div class="shopping-item-title">
                      ${qtyStr ? `<span class="ing-qty">${escapeHtml(qtyStr)}</span>` : ""}
                      <strong>${escapeHtml(item.item_name)}</strong>
                      ${
                        item.ingredient_id
                          ? `<span class="stock-tag ${item.ingredient_in_stock ? "is-yes" : "is-no"}">${item.ingredient_in_stock ? "Em casa" : "Em falta"}</span>`
                          : ""
                      }
                    </div>
                    <div style="font-size:12.5px; color:var(--mute);">
                      ${escapeHtml(item.category)}${item.notes ? ` · ${escapeHtml(item.notes)}` : ""}
                    </div>
                  </div>
                </label>
                <div class="row-actions">
                  <button class="btn btn-sm" data-edit-item="${item.id}" type="button">Editar</button>
                  <button class="btn btn-danger btn-sm" data-delete-item="${item.id}" type="button">×</button>
                </div>
              </li>
            `;
          })
          .join("")}
      </ul>
    `;

    wrap.querySelectorAll<HTMLInputElement>("[data-item-check]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = Number(cb.dataset.itemCheck);
        checkStates.set(id, cb.checked);
        cb.closest("li")?.classList.toggle("is-checked", cb.checked);
        updateProgressInPlace();
        scheduleCheckSave();
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>("[data-edit-item]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingItemId = Number(btn.dataset.editItem);
        renderItemsList();
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>("[data-cancel-item-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingItemId = null;
        renderItemsList();
      });
    });

    wrap.querySelectorAll<HTMLFormElement>("[data-edit-item-form]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const itemId = Number(form.dataset.editItemForm);
        const fd = new FormData(form);
        try {
          const updated = await api.updateShoppingListItem(list.id, itemId, {
            item_name: String(fd.get("item_name") ?? "").trim(),
            quantity: String(fd.get("quantity") ?? "").trim(),
            unit: String(fd.get("unit") ?? "").trim(),
            category: String(fd.get("category") ?? "Geral"),
            notes: String(fd.get("notes") ?? "").trim(),
          });
          const idx = list.items.findIndex((i) => i.id === itemId);
          if (idx >= 0) list.items[idx] = { ...list.items[idx], ...updated };
          editingItemId = null;
          renderItemsList();
          showFeedback("Item atualizado.");
        } catch (err) {
          showFeedback(err instanceof ApiError ? err.message : "Erro ao atualizar item.", "error");
        }
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>("[data-delete-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const itemId = Number(btn.dataset.deleteItem);
        try {
          await api.deleteShoppingListItem(list.id, itemId);
          list.items = list.items.filter((i) => i.id !== itemId);
          checkStates.delete(itemId);
          renderItemsList();
        } catch (err) {
          showFeedback(err instanceof ApiError ? err.message : "Erro ao remover item.", "error");
        }
      });
    });
  }

  function bindEvents(): void {
    container.querySelector("#btn-back-shop")!.addEventListener("click", () => navigate("/shopping"));

    container.querySelector("#btn-delete-this-list")!.addEventListener("click", async () => {
      if (!confirm(`Apagar permanentemente "${list.title}"?`)) return;
      await api.deleteShoppingList(list.id);
      navigate("/shopping");
    });

    container.querySelector("#btn-reset-checks")!.addEventListener("click", async () => {
      list = await api.resetShoppingList(list.id);
      checkStates.clear();
      list.items.forEach((i) => checkStates.set(i.id, i.is_checked));
      renderItemsList();
      showFeedback("Todos os itens foram desmarcados.");
    });

    container.querySelector("#btn-clone-here")?.addEventListener("click", async () => {
      const today = new Date().toLocaleDateString("pt-BR");
      const created = await api.useShoppingTemplate(list.id, `${list.title} (${today})`);
      navigate(`/shopping/${created.id}`);
    });

    container.querySelector("#btn-sync-stock")?.addEventListener("click", async () => {
      try {
        const res = await api.syncShoppingListToStock(list.id);
        if (res.updated_count === 0) {
          showFeedback("Nenhum item marcado está vinculado ao catálogo de alimentos da despensa.", "error");
        } else {
          list = await api.getShoppingList(list.id);
          renderItemsList();
          showFeedback(`${res.updated_count} produto(s) marcado(s) como "Em casa" na sua despensa.`);
        }
      } catch (err) {
        showFeedback(err instanceof ApiError ? err.message : "Erro ao sincronizar despensa.", "error");
      }
    });

    // Update list title / description / template mode
    container.querySelector<HTMLFormElement>("#list-meta-form")!.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = container.querySelector<HTMLInputElement>("#meta-title")!.value.trim();
      const description = container.querySelector<HTMLInputElement>("#meta-desc")!.value.trim();
      const isTemplate = container.querySelector<HTMLSelectElement>("#meta-type")!.value === "template";
      try {
        list = await api.updateShoppingList(list.id, {
          title,
          description,
          is_template: isTemplate,
        });
        renderPage();
        showFeedback("Lista atualizada com sucesso.");
      } catch (err) {
        showFeedback(err instanceof ApiError ? err.message : "Erro ao atualizar lista.", "error");
      }
    });

    // Add item to list (auto-links to catalog ingredient if name matches)
    const addForm = container.querySelector<HTMLFormElement>("#add-item-form")!;
    const nameInput = container.querySelector<HTMLInputElement>("#add-item-name")!;
    const qtyInput = container.querySelector<HTMLInputElement>("#add-item-qty")!;
    const unitInput = container.querySelector<HTMLInputElement>("#add-item-unit")!;
    const catSelect = container.querySelector<HTMLSelectElement>("#add-item-cat")!;

    nameInput.addEventListener("change", () => {
      const match = ingredientsCatalog.find(
        (i) => i.name.toLowerCase() === nameInput.value.trim().toLowerCase()
      );
      if (match && !unitInput.value.trim()) {
        unitInput.value = match.default_unit;
      }
    });

    addForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const rawName = nameInput.value.trim();
      if (!rawName) return;
      const matchedIngredient = ingredientsCatalog.find(
        (i) => i.name.toLowerCase() === rawName.toLowerCase()
      );
      try {
        const added = await api.addShoppingListItem(list.id, {
          ingredient_id: matchedIngredient ? matchedIngredient.id : null,
          item_name: rawName,
          quantity: qtyInput.value.trim(),
          unit: unitInput.value.trim() || (matchedIngredient?.default_unit ?? ""),
          category: catSelect.value,
        });
        list.items.push({
          ...added,
          ingredient_in_stock: matchedIngredient ? matchedIngredient.in_stock : null,
        });
        checkStates.set(added.id, added.is_checked);
        nameInput.value = "";
        qtyInput.value = "";
        unitInput.value = "";
        nameInput.focus();
        renderItemsList();
      } catch (err) {
        showFeedback(err instanceof ApiError ? err.message : "Erro ao adicionar item.", "error");
      }
    });
  }

  renderPage();

  return () => {
    if (checkTimer !== null) window.clearTimeout(checkTimer);
  };
}
