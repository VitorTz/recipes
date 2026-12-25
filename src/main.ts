/** Application bootstrap, authentication gate, PWA install handler, and client-side SPA router. */

import "./styles.css";
import { api } from "./api";
import { renderIngredientsView, renderUtensilsView } from "./views/catalogView";
import { renderLoginView } from "./views/loginView";
import { renderRecipeDetailView } from "./views/recipeDetailView";
import { renderRecipeFormView } from "./views/recipeFormView";
import { renderRecipeListView } from "./views/recipeListView";
import { renderShoppingDetailView, renderShoppingHubView } from "./views/shoppingListView";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const appRoot = document.querySelector<HTMLDivElement>("#app")!;
let currentCleanup: (() => void) | null = null;
let authenticated = false;
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

function registerServiceWorker(): void {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    });
  }
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event as BeforeInstallPromptEvent;
  const installBtn = document.querySelector<HTMLButtonElement>("#nav-install");
  if (installBtn) {
    installBtn.style.display = "inline-flex";
  }
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  const installBtn = document.querySelector<HTMLButtonElement>("#nav-install");
  if (installBtn) {
    installBtn.style.display = "none";
  }
});

function getCurrentPath(): string {
  return window.location.pathname || "/";
}

function navigate(path: string): void {
  if (window.location.pathname !== path) {
    window.history.pushState({}, "", path);
  }
  void renderRoute();
}

function renderShell(
  activeSection: "recipes" | "ingredients" | "utensils" | "shopping"
): HTMLElement {
  const showInstall = deferredInstallPrompt !== null;
  appRoot.innerHTML = `
    <header class="site-header">
      <div class="header-inner">
        <button class="brand" id="nav-brand" type="button">Caderno de Receitas</button>
        <nav class="nav-links" aria-label="Navegação principal">
          <button class="nav-btn ${activeSection === "recipes" ? "is-active" : ""}" data-nav="/" type="button">Receitas</button>
          <button class="nav-btn ${activeSection === "ingredients" ? "is-active" : ""}" data-nav="/ingredients" type="button">Despensa</button>
          <button class="nav-btn ${activeSection === "utensils" ? "is-active" : ""}" data-nav="/utensils" type="button">Utensílios</button>
          <button class="nav-btn ${activeSection === "shopping" ? "is-active" : ""}" data-nav="/shopping" type="button">Compras</button>
          <button class="btn btn-sm btn-accent" id="nav-install" type="button" style="display:${showInstall ? "inline-flex" : "none"}; margin-left:6px;">Instalar app</button>
          <button class="nav-btn nav-logout" id="nav-logout" type="button">Sair</button>
        </nav>
      </div>
    </header>
    <main class="page-wrap" id="page-content"></main>
  `;

  appRoot.querySelector("#nav-brand")!.addEventListener("click", () => navigate("/"));
  appRoot.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.nav || "/"));
  });

  const installBtn = appRoot.querySelector<HTMLButtonElement>("#nav-install")!;
  installBtn.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === "accepted") {
      deferredInstallPrompt = null;
      installBtn.style.display = "none";
    }
  });

  appRoot.querySelector("#nav-logout")!.addEventListener("click", async () => {
    await api.logout();
    authenticated = false;
    navigate("/");
  });

  return appRoot.querySelector<HTMLElement>("#page-content")!;
}

async function renderRoute(): Promise<void> {
  if (currentCleanup) {
    currentCleanup();
    currentCleanup = null;
  }

  if (!authenticated) {
    renderLoginView(appRoot, () => {
      authenticated = true;
      void renderRoute();
    });
    return;
  }

  const path = getCurrentPath();

  if (path === "/ingredients") {
    const content = renderShell("ingredients");
    await renderIngredientsView(content);
    return;
  }

  if (path === "/utensils") {
    const content = renderShell("utensils");
    await renderUtensilsView(content);
    return;
  }

  if (path === "/shopping") {
    const content = renderShell("shopping");
    await renderShoppingHubView(content, navigate);
    return;
  }

  const shoppingDetailMatch = path.match(/^\/shopping\/(\d+)$/);
  if (shoppingDetailMatch) {
    const content = renderShell("shopping");
    currentCleanup = await renderShoppingDetailView(
      content,
      Number(shoppingDetailMatch[1]),
      navigate
    );
    return;
  }

  if (path === "/recipes/new") {
    const content = renderShell("recipes");
    await renderRecipeFormView(content, null, navigate);
    return;
  }

  const editMatch = path.match(/^\/recipes\/(\d+)\/edit$/);
  if (editMatch) {
    const content = renderShell("recipes");
    await renderRecipeFormView(content, Number(editMatch[1]), navigate);
    return;
  }

  const detailMatch = path.match(/^\/recipes\/(\d+)$/);
  if (detailMatch) {
    const content = renderShell("recipes");
    currentCleanup = await renderRecipeDetailView(content, Number(detailMatch[1]), navigate);
    return;
  }

  const content = renderShell("recipes");
  await renderRecipeListView(content, navigate);
}

async function bootstrap(): Promise<void> {
  registerServiceWorker();
  appRoot.innerHTML = `<div class="login-shell"><p class="subtitle">Verificando sessão...</p></div>`;
  try {
    const session = await api.checkSession();
    authenticated = Boolean(session.authenticated);
  } catch {
    authenticated = false;
  }
  await renderRoute();
}

window.addEventListener("popstate", () => {
  void renderRoute();
});

void bootstrap();
