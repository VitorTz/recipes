/** Single-user private login view. */

import { api, ApiError } from "../api";

export function renderLoginView(
  container: HTMLElement,
  onSuccess: () => void
): void {
  container.innerHTML = `
    <div class="login-shell">
      <div class="login-panel">
        <h1>Caderno de Receitas</h1>
        <p class="subtitle">Acesso privado. Entre com suas credenciais para abrir suas receitas e catálogos.</p>
        <div id="login-error" class="notice notice-error" style="display:none; margin-top:16px; margin-bottom:0;"></div>
        <form id="login-form" class="login-form">
          <div class="field">
            <label for="login-username">Usuário</label>
            <input id="login-username" name="username" class="input" type="text" autocomplete="username" required />
          </div>
          <div class="field">
            <label for="login-password">Senha</label>
            <input id="login-password" name="password" class="input" type="password" autocomplete="current-password" required />
          </div>
          <button id="login-submit" class="btn btn-primary" type="submit">Entrar no caderno</button>
        </form>
      </div>
    </div>
  `;

  const form = container.querySelector<HTMLFormElement>("#login-form")!;
  const usernameInput = container.querySelector<HTMLInputElement>("#login-username")!;
  const passwordInput = container.querySelector<HTMLInputElement>("#login-password")!;
  const submitBtn = container.querySelector<HTMLButtonElement>("#login-submit")!;
  const errorBox = container.querySelector<HTMLDivElement>("#login-error")!;

  usernameInput.focus();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.style.display = "none";
    submitBtn.disabled = true;
    submitBtn.textContent = "Verificando...";

    try {
      await api.login(usernameInput.value.trim(), passwordInput.value);
      onSuccess();
    } catch (err) {
      errorBox.textContent =
        err instanceof ApiError ? err.message : "Não foi possível conectar ao servidor.";
      errorBox.style.display = "block";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Entrar no caderno";
    }
  });
}
