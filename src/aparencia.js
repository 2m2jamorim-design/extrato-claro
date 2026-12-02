// Barra "Aparência": modo dia/noite e botões A− / A+ para o tamanho da letra. A escolha fica guardada neste aparelho (e só nele).
import { h } from "./dom.js";

export const ESCALAS = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
const raiz = document.documentElement;

const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento: vale só até fechar a página */ } };
export const temaAtual = () => (raiz.getAttribute("data-tema") === "escuro" ? "escuro" : "claro");
export function escalaAtual() {
  const v = parseFloat(raiz.style.getPropertyValue("--escala"));
  return ESCALAS.includes(v) ? v : 1;
}
export function aplicarTema(t) { raiz.setAttribute("data-tema", t); guardar("saldo_tema", t); }
export function aplicarEscala(v) { raiz.style.setProperty("--escala", String(v)); guardar("saldo_escala", String(v)); }

/** Monta a barra dentro de `lugar`. Nada de HTML: só texto e botões. */
export function iniciarAparencia(lugar) {
  const btnTema = h("button", { type: "button", class: "ajuste", id: "btn-tema" });
  const menos = h("button", { type: "button", class: "ajuste", id: "btn-letra-menos", "aria-label": "Diminuir a letra" }, h("span", { "aria-hidden": "true" }, "A−"));
  const mais = h("button", { type: "button", class: "ajuste", id: "btn-letra-mais", "aria-label": "Aumentar a letra" }, h("span", { "aria-hidden": "true" }, "A+"));
  const nivel = h("span", { class: "nivel-letra", id: "nivel-letra", role: "status" });
  function pintar() {
    const escuro = temaAtual() === "escuro";
    btnTema.replaceChildren(h("span", { "aria-hidden": "true" }, escuro ? "☀ " : "☾ "), escuro ? "Modo dia" : "Modo noite");
    btnTema.setAttribute("aria-label", escuro ? "Mudar para o modo dia (fundo claro)" : "Mudar para o modo noite (fundo escuro)");
    const i = ESCALAS.indexOf(escalaAtual());
    menos.disabled = i <= 0; mais.disabled = i >= ESCALAS.length - 1;
    nivel.textContent = `Letra ${Math.round(escalaAtual() * 100)}%`;
  }
  btnTema.addEventListener("click", () => { aplicarTema(temaAtual() === "escuro" ? "claro" : "escuro"); pintar(); });
  const passo = (d) => { const i = Math.min(ESCALAS.length - 1, Math.max(0, ESCALAS.indexOf(escalaAtual()) + d)); aplicarEscala(ESCALAS[i]); pintar(); };
  menos.addEventListener("click", () => passo(-1));
  mais.addEventListener("click", () => passo(1));
  lugar.replaceChildren(btnTema, h("span", { class: "grupo-letra", role: "group", "aria-label": "Tamanho da letra" }, menos, nivel, mais));
  pintar();
}
