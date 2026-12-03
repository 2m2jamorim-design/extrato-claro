// Barra "Aparência": modo dia/noite e botões A− / A+ para o tamanho da letra. A escolha fica guardada neste aparelho (e só nele).
import { h } from "./dom.js";
import { idiomaAtual, definirIdioma, IDIOMAS } from "./i18n.js";

const NS = "http://www.w3.org/2000/svg";
const svg = (d) => { const e = document.createElementNS(NS, "svg"); e.setAttribute("viewBox", "0 0 24 24"); e.setAttribute("aria-hidden", "true"); e.setAttribute("class", "ico"); for (const [tag, at] of d) { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) x.setAttribute(k, v); e.append(x); } return e; };
// Desenhos próprios, simples: sol (círculo com raios) e lua (crescente).
const SOL = () => svg([["circle", { cx: 12, cy: 12, r: 4.2 }], ...[0, 45, 90, 135, 180, 225, 270, 315].map((g) => ["line", { x1: 12, y1: 2.6, x2: 12, y2: 5.4, transform: `rotate(${g} 12 12)` }])]);
const LUA = () => svg([["path", { d: "M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8z" }]]);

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
  // Dia/noite no formato de pílula (sol | lua), como no site oficial do Hacklab. Continua sendo UM botão que alterna.
  const solEl = h("span", { class: "pilula-op op-sol" }, SOL()), luaEl = h("span", { class: "pilula-op op-lua" }, LUA());
  const rotTema = h("span", { class: "so-leitor" });
  const btnTema = h("button", { type: "button", class: "pilula pilula-tema", id: "btn-tema" }, solEl, luaEl, rotTema);
  // Idioma: BR | US. Trocar recarrega a página no idioma escolhido.
  const lang = h("div", { class: "pilula pilula-idioma", role: "group", "aria-label": "Idioma / Language" },
    Object.entries(IDIOMAS).map(([k, rot]) => {
      const b = h("button", { type: "button", class: "pilula-op", id: "lang-" + k, lang: k === "en" ? "en" : "pt-BR", "aria-pressed": String(idiomaAtual() === k), "aria-label": k === "en" ? "English" : "Português (Brasil)" }, rot);
      b.addEventListener("click", () => { if (idiomaAtual() !== k) definirIdioma(k); });
      return b;
    }));
  const menos = h("button", { type: "button", class: "ajuste", id: "btn-letra-menos", "aria-label": "Diminuir a letra" }, h("span", { "aria-hidden": "true" }, "A−"));
  const mais = h("button", { type: "button", class: "ajuste", id: "btn-letra-mais", "aria-label": "Aumentar a letra" }, h("span", { "aria-hidden": "true" }, "A+"));
  const nivel = h("span", { class: "nivel-letra", id: "nivel-letra", role: "status" });
  let temaPintado = null; // só reescreve os textos do botão de tema quando o tema muda (o tradutor da tela não precisa refazer)
  function pintar() {
    const escuro = temaAtual() === "escuro";
    solEl.classList.toggle("ativo", !escuro); luaEl.classList.toggle("ativo", escuro);
    if (temaPintado !== escuro) {
    temaPintado = escuro;
    rotTema.textContent = escuro ? "Modo dia" : "Modo noite";
    btnTema.setAttribute("aria-label", escuro ? "Mudar para o modo dia (fundo claro)" : "Mudar para o modo noite (fundo escuro)");
    btnTema.setAttribute("title", escuro ? "Modo dia" : "Modo noite");
    }
    const i = ESCALAS.indexOf(escalaAtual());
    menos.disabled = i <= 0; mais.disabled = i >= ESCALAS.length - 1;
    nivel.textContent = `Letra ${Math.round(escalaAtual() * 100)}%`;
  }
  btnTema.addEventListener("click", () => { aplicarTema(temaAtual() === "escuro" ? "claro" : "escuro"); pintar(); });
  const passo = (d) => { const i = Math.min(ESCALAS.length - 1, Math.max(0, ESCALAS.indexOf(escalaAtual()) + d)); aplicarEscala(ESCALAS[i]); pintar(); };
  menos.addEventListener("click", () => passo(-1));
  mais.addEventListener("click", () => passo(1));
  lugar.replaceChildren(lang, btnTema, h("span", { class: "grupo-letra", role: "group", "aria-label": "Tamanho da letra" }, menos, nivel, mais));
  pintar();
}
