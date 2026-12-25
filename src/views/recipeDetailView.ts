/**
 * Recipe detail & cooking mode view.
 * Features step checkmarks, "Estou aqui" active step marker, 600ms debounced in-place auto-save,
 * Screen Wake Lock toggle, home pantry/utensil availability badges, 1-click missing-items shopping list,
 * and direct mobile camera / gallery photo uploads to Cloudflare R2.
 */

import { api, ApiError } from "../api";
import { uploadRecipePhoto } from "../imageUpload";
import type { RecipeDetail } from "../types";

const SAVE_DEBOUNCE_MS = 600;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function renderRecipeDetailView(
  container: HTMLElement,
  recipeId: number,
  navigate: (path: string) => void
): Promise<() => void> {
  container.innerHTML = `<p class="subtitle">Carregando receita...</p>`;

  let recipe: RecipeDetail;
  try {
    recipe = await api.getRecipe(recipeId);
  } catch (err) {
    container.innerHTML = `
      <div class="notice notice-error">${err instanceof ApiError ? escapeHtml(err.message) : "Receita não encontrada."}</div>
      <button class="btn" id="back-list" type="button">Voltar para receitas</button>
    `;
    container.querySelector("#back-list")!.addEventListener("click", () => navigate("/"));
    return () => {};
  }

  let saveTimer: number | null = null;
  let wakeLockSentinel: WakeLockSentinel | null = null;

  const stepStates = new Map<number, boolean>();
  recipe.steps.forEach((s) => stepStates.set(s.id, s.is_completed));
  let activeStepId: number | null = recipe.active_step_id;

  const totalMin = (recipe.prep_time_min ?? 0) + (recipe.cook_time_min ?? 0);
  const missingIngredients = recipe.ingredients.filter((i) => !i.in_stock);

  container.innerHTML = `
    <div class="detail-top-actions">
      <button id="btn-back" class="btn btn-ghost" type="button">← Voltar às receitas</button>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="btn-edit" class="btn btn-sm" type="button">Editar receita</button>
        <button id="btn-delete" class="btn btn-danger btn-sm" type="button">Excluir</button>
      </div>
    </div>

    <header class="detail-header">
      <div class="recipe-kicker">${escapeHtml(recipe.category)}</div>
      <h1>${escapeHtml(recipe.title)}</h1>
      ${recipe.description ? `<p class="subtitle">${escapeHtml(recipe.description)}</p>` : ""}
      <div class="detail-stats">
        ${recipe.prep_time_min != null ? `<span>Preparo: ${recipe.prep_time_min} min</span>` : ""}
        ${recipe.cook_time_min != null ? `<span>Cocção: ${recipe.cook_time_min} min</span>` : ""}
        ${totalMin > 0 ? `<span>Total: ${totalMin} min</span>` : ""}
        ${recipe.servings != null ? `<span>Rendimento: ${recipe.servings} porções</span>` : ""}
      </div>
    </header>

    <div class="cooking-bar">
      <div class="cooking-status">
        <strong id="progress-summary" class="mono"></strong>
        <span id="save-indicator" class="save-indicator">Sincronizado</span>
      </div>
      <div class="cooking-actions">
        <button id="btn-next-step" class="btn btn-accent btn-sm" type="button">Concluir e avançar →</button>
        <button id="btn-wake-lock" class="btn btn-sm" type="button">Tela acesa: Desligada</button>
        <button id="btn-reset-progress" class="btn btn-sm" type="button">Reiniciar preparo</button>
      </div>
    </div>

    <div class="detail-grid">
      <aside>
        <div class="section-label">Utensílios e Equipamentos</div>
        ${
          recipe.utensils.length > 0
            ? `<ul class="utensil-list">
                ${recipe.utensils
                  .map(
                    (u) => `
                  <li>
                    <div>
                      <strong>${escapeHtml(u.utensil_name)}</strong>
                      <span class="stock-tag ${u.owned ? "is-yes" : "is-no"}">${u.owned ? "Tenho" : "Falta"}</span>
                    </div>
                    ${u.notes ? `<span class="utensil-note">${escapeHtml(u.notes)}</span>` : `<span class="utensil-note">${escapeHtml(u.utensil_category)}</span>`}
                  </li>
                `
                  )
                  .join("")}
              </ul>`
            : `<p class="subtitle" style="margin-bottom:28px;">Nenhum utensílio especificado.</p>`
        }

        <div class="section-label">Ingredientes (${recipe.ingredients.length})</div>
        <ul class="ingredient-list" id="ingredient-checklist">
          ${recipe.ingredients
            .map(
              (ing) => `
            <li>
              <input class="ing-check" type="checkbox" aria-label="Marcar ${escapeHtml(ing.ingredient_name)}" />
              <div class="ing-text">
                ${
                  ing.quantity || ing.unit
                    ? `<span class="ing-qty">${escapeHtml([ing.quantity, ing.unit].filter(Boolean).join(" "))}</span>`
                    : ""
                }
                <span>${escapeHtml(ing.ingredient_name)}</span>
                <span class="stock-tag ${ing.in_stock ? "is-yes" : "is-no"}">${ing.in_stock ? "Em casa" : "Em falta"}</span>
                ${ing.notes ? `<span class="utensil-note"> — ${escapeHtml(ing.notes)}</span>` : ""}
              </div>
            </li>
          `
            )
            .join("")}
        </ul>
        ${
          missingIngredients.length > 0
            ? `<button id="btn-send-missing" class="btn btn-sm" type="button" style="width:100%; margin-bottom:24px;">Criar lista de compras com ${missingIngredients.length} item(ns) em falta</button>`
            : ""
        }
      </aside>

      <section>
        <div class="section-label">Modo de Preparo</div>
        <ol class="steps-list" id="steps-list">
          ${recipe.steps
            .map((step) => {
              const isCompleted = Boolean(stepStates.get(step.id));
              const isActive = activeStepId === step.id;
              const num = String(step.step_order).padStart(2, "0");
              return `
                <li
                  class="step-row ${isCompleted ? "is-completed" : ""} ${isActive ? "is-active" : ""}"
                  data-step-id="${step.id}"
                >
                  <div class="step-top">
                    <label class="step-check-wrap">
                      <input
                        class="step-checkbox"
                        type="checkbox"
                        data-step-check="${step.id}"
                        ${isCompleted ? "checked" : ""}
                      />
                      <span class="step-num">PASSO ${num}</span>
                    </label>
                    <button
                      class="step-here-btn"
                      type="button"
                      data-step-here="${step.id}"
                    >${isActive ? "● Estou aqui" : "Marcar: estou aqui"}</button>
                  </div>
                  <p class="step-instruction">${escapeHtml(step.instruction)}</p>
                </li>
              `;
            })
            .join("")}
        </ol>
      </section>
    </div>

    <section class="photos-section">
      <div class="section-label">Fotos do Prato e do Preparo</div>
      <div id="photo-feedback" class="notice" style="display:none;"></div>
      <div class="photo-upload-bar">
        <label class="btn btn-primary btn-sm" for="camera-input">Tirar foto (Câmera)</label>
        <input id="camera-input" class="hidden-file-input" type="file" accept="image/*" capture="environment" />

        <label class="btn btn-sm" for="gallery-input">Anexar da galeria</label>
        <input id="gallery-input" class="hidden-file-input" type="file" accept="image/*" multiple />
      </div>
      <div id="photo-gallery-wrap"></div>
    </section>
  `;

  const progressSummary = container.querySelector<HTMLElement>("#progress-summary")!;
  const saveIndicator = container.querySelector<HTMLElement>("#save-indicator")!;
  const stepsListEl = container.querySelector<HTMLOListElement>("#steps-list")!;
  const photoFeedback = container.querySelector<HTMLDivElement>("#photo-feedback")!;
  const photoGalleryWrap = container.querySelector<HTMLDivElement>("#photo-gallery-wrap")!;
  const wakeBtn = container.querySelector<HTMLButtonElement>("#btn-wake-lock")!;

  function updateSummaryInPlace(): void {
    const total = recipe.steps.length;
    let done = 0;
    stepStates.forEach((v) => {
      if (v) done += 1;
    });
    const activeIndex = recipe.steps.findIndex((s) => s.id === activeStepId);
    const activeLabel = activeIndex >= 0 ? ` · Passo atual: ${activeIndex + 1}` : "";
    progressSummary.textContent = `${done}/${total} concluídos${activeLabel}`;
  }

  function syncStepDomInPlace(): void {
    stepsListEl.querySelectorAll<HTMLLIElement>(".step-row").forEach((row) => {
      const id = Number(row.dataset.stepId);
      const isCompleted = Boolean(stepStates.get(id));
      const isActive = activeStepId === id;

      row.classList.toggle("is-completed", isCompleted);
      row.classList.toggle("is-active", isActive);

      const cb = row.querySelector<HTMLInputElement>(".step-checkbox");
      if (cb) cb.checked = isCompleted;

      const btn = row.querySelector<HTMLButtonElement>(".step-here-btn");
      if (btn) btn.textContent = isActive ? "● Estou aqui" : "Marcar: estou aqui";
    });
    updateSummaryInPlace();
  }

  function scheduleSave(): void {
    saveIndicator.textContent = "Salvando...";
    saveIndicator.className = "save-indicator is-saving";

    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
    }

    saveTimer = window.setTimeout(async () => {
      saveTimer = null;
      try {
        const stepsPayload = Array.from(stepStates.entries()).map(([step_id, is_completed]) => ({
          step_id,
          is_completed,
        }));
        await api.saveProgress(recipe.id, {
          active_step_id: activeStepId,
          steps: stepsPayload,
        });
        saveIndicator.textContent = "Salvo";
        saveIndicator.className = "save-indicator is-saved";
      } catch {
        saveIndicator.textContent = "Erro ao salvar";
        saveIndicator.className = "save-indicator";
      }
    }, SAVE_DEBOUNCE_MS);
  }

  // Send missing ingredients straight to a new shopping list
  container.querySelector<HTMLButtonElement>("#btn-send-missing")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = "Criando lista...";
    try {
      const created = await api.createShoppingList({
        title: `Faltantes: ${recipe.title}`,
        description: `Gerada automaticamente a partir da receita "${recipe.title}".`,
        is_template: false,
        items: missingIngredients.map((i) => ({
          ingredient_id: i.ingredient_id,
          item_name: i.ingredient_name,
          quantity: i.quantity,
          unit: i.unit,
          category: i.ingredient_category,
          notes: i.notes,
        })),
      });
      navigate(`/shopping/${created.id}`);
    } catch {
      btn.disabled = false;
      btn.textContent = `Criar lista de compras com ${missingIngredients.length} item(ns) em falta`;
    }
  });

  // Local ingredient checkboxes (in-place toggle)
  container.querySelectorAll<HTMLInputElement>("#ingredient-checklist .ing-check").forEach((cb) => {
    cb.addEventListener("change", () => {
      cb.closest("li")?.classList.toggle("is-checked", cb.checked);
    });
  });

  // Step checkboxes
  stepsListEl.querySelectorAll<HTMLInputElement>("[data-step-check]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const id = Number(cb.dataset.stepCheck);
      stepStates.set(id, cb.checked);
      syncStepDomInPlace();
      scheduleSave();
    });
  });

  // "Estou aqui" active step buttons
  stepsListEl.querySelectorAll<HTMLButtonElement>("[data-step-here]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.stepHere);
      activeStepId = activeStepId === id ? null : id;
      syncStepDomInPlace();
      scheduleSave();
    });
  });

  // "Concluir e avançar" button
  container.querySelector("#btn-next-step")!.addEventListener("click", () => {
    if (recipe.steps.length === 0) return;
    let currentIdx = recipe.steps.findIndex((s) => s.id === activeStepId);
    if (currentIdx < 0) {
      currentIdx = recipe.steps.findIndex((s) => !stepStates.get(s.id));
    }
    if (currentIdx < 0) return;

    const currentStep = recipe.steps[currentIdx];
    stepStates.set(currentStep.id, true);

    const nextStep = recipe.steps.slice(currentIdx + 1).find((s) => !stepStates.get(s.id));
    activeStepId = nextStep ? nextStep.id : null;

    syncStepDomInPlace();
    scheduleSave();

    if (nextStep) {
      const nextEl = stepsListEl.querySelector<HTMLElement>(`[data-step-id="${nextStep.id}"]`);
      nextEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });

  // Reset cooking progress
  container.querySelector("#btn-reset-progress")!.addEventListener("click", async () => {
    if (!confirm("Desmarcar todos os passos e voltar ao passo 1?")) return;
    const updated = await api.resetProgress(recipe.id);
    recipe = updated;
    stepStates.clear();
    recipe.steps.forEach((s) => stepStates.set(s.id, s.is_completed));
    activeStepId = recipe.active_step_id;
    syncStepDomInPlace();
    saveIndicator.textContent = "Preparo reiniciado";
    saveIndicator.className = "save-indicator is-saved";
  });

  // Screen Wake Lock toggle
  if (!("wakeLock" in navigator)) {
    wakeBtn.style.display = "none";
  } else {
    wakeBtn.addEventListener("click", async () => {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
        wakeBtn.textContent = "Tela acesa: Desligada";
      } else {
        try {
          wakeLockSentinel = await navigator.wakeLock.request("screen");
          wakeBtn.textContent = "Tela acesa: Ativa";
          wakeLockSentinel.addEventListener("release", () => {
            wakeLockSentinel = null;
            wakeBtn.textContent = "Tela acesa: Desligada";
          });
        } catch {
          wakeBtn.textContent = "Tela acesa indisponível";
        }
      }
    });
  }

  // Photos rendering and direct R2 upload
  function renderPhotos(): void {
    if (recipe.photos.length === 0) {
      photoGalleryWrap.innerHTML = `<div class="empty-state">Nenhuma foto anexada ainda. Use a câmera do celular ou a galeria acima.</div>`;
      return;
    }

    photoGalleryWrap.innerHTML = `
      <div class="photo-grid">
        ${recipe.photos
          .map(
            (photo) => `
          <div class="photo-frame">
            <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.caption || recipe.title)}" loading="lazy" />
            <div class="photo-footer">
              <span>${photo.is_cover ? "Capa" : "Foto"}</span>
              <div style="display:flex; gap:6px;">
                ${
                  !photo.is_cover
                    ? `<button class="btn btn-sm" data-cover-photo="${photo.id}" type="button">Usar capa</button>`
                    : ""
                }
                <button class="btn btn-danger btn-sm" data-delete-photo="${photo.id}" type="button">Excluir</button>
              </div>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    `;

    photoGalleryWrap.querySelectorAll<HTMLButtonElement>("[data-cover-photo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const photoId = Number(btn.dataset.coverPhoto);
        await api.setCoverPhoto(recipe.id, photoId);
        recipe.photos = recipe.photos.map((p) => ({ ...p, is_cover: p.id === photoId }));
        renderPhotos();
      });
    });

    photoGalleryWrap.querySelectorAll<HTMLButtonElement>("[data-delete-photo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const photoId = Number(btn.dataset.deletePhoto);
        if (!confirm("Remover esta foto permanentemente do R2?")) return;
        await api.deletePhoto(recipe.id, photoId);
        recipe.photos = recipe.photos.filter((p) => p.id !== photoId);
        renderPhotos();
      });
    });
  }

  async function handleFilesSelected(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    photoFeedback.className = "notice";
    photoFeedback.textContent = `Enviando ${files.length} foto(s) para o Cloudflare R2...`;
    photoFeedback.style.display = "block";

    try {
      for (const file of Array.from(files)) {
        const created = await uploadRecipePhoto(recipe.id, file);
        recipe.photos.push(created);
      }
      renderPhotos();
      photoFeedback.className = "notice notice-done";
      photoFeedback.textContent = "Foto(s) enviada(s) com sucesso.";
    } catch (err) {
      photoFeedback.className = "notice notice-error";
      photoFeedback.textContent = err instanceof Error ? err.message : "Erro ao enviar foto.";
    }
  }

  const cameraInput = container.querySelector<HTMLInputElement>("#camera-input")!;
  const galleryInput = container.querySelector<HTMLInputElement>("#gallery-input")!;
  cameraInput.addEventListener("change", () => {
    void handleFilesSelected(cameraInput.files);
    cameraInput.value = "";
  });
  galleryInput.addEventListener("change", () => {
    void handleFilesSelected(galleryInput.files);
    galleryInput.value = "";
  });

  // Navigation & Delete
  container.querySelector("#btn-back")!.addEventListener("click", () => navigate("/"));
  container.querySelector("#btn-edit")!.addEventListener("click", () => navigate(`/recipes/${recipe.id}/edit`));
  container.querySelector("#btn-delete")!.addEventListener("click", async () => {
    if (!confirm(`Excluir permanentemente a receita "${recipe.title}" e todas as suas fotos?`)) return;
    await api.deleteRecipe(recipe.id);
    navigate("/");
  });

  updateSummaryInPlace();
  renderPhotos();

  return () => {
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    if (wakeLockSentinel) void wakeLockSentinel.release();
  };
}
