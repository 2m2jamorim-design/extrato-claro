// Os três bonequinhos que explicam a tela. Desenhos originais em SVG (sem imagem externa, sem dependência), texto sempre por textContent.
//  - "duvida": mão no queixo, no lugar dos pontos de interrogação; abre a explicação de cada palavra.
//  - "grafico": segura um gráfico; explica os números do gráfico do mês e do período escolhidos.
//  - "dinheiro": com o saco de dinheiro; avalia o custo da simulação.
// Regra de layout: a fala é um bloco NO FLUXO da página (nunca flutua sobre outro conteúdo). Só uma fala fica aberta de cada vez.
import { h } from "./dom.js";

const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...filhos) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const f of filhos.flat()) if (f != null) el.append(f.nodeType ? f : document.createTextNode(String(f)));
  return el;
}

let seq = 0;
const C = 45; // eixo do corpo (viewBox 90 × 100)

/** Braço: contorno + preenchimento, para parecer um boneco de massinha branca. */
function braco(d, classe = "") {
  return s("g", { class: "braco " + classe },
    s("path", { d, class: "braco-borda", fill: "none" }),
    s("path", { d, class: "braco-miolo", fill: "none" }));
}

/** Desenha um boneco. tipo: "duvida" | "grafico" | "dinheiro". */
export function boneco(tipo) {
  const id = `bg${++seq}`;
  const svg = s("svg", { class: `boneco boneco-${tipo}`, viewBox: "0 0 90 100", "aria-hidden": "true", focusable: "false" });
  svg.append(s("defs", {},
    s("radialGradient", { id, cx: "0.35", cy: "0.3", r: "0.9" },
      s("stop", { offset: "0", "stop-color": "#ffffff" }), s("stop", { offset: "0.6", "stop-color": "#eceff3" }), s("stop", { offset: "1", "stop-color": "#c7cfd8" })),
    s("radialGradient", { id: id + "o", cx: "0.35", cy: "0.3", r: "0.9" },
      s("stop", { offset: "0", "stop-color": "#f4dca3" }), s("stop", { offset: "1", "stop-color": "#c4963f" }))));
  svg.append(s("ellipse", { class: "sombra", cx: C, cy: 96, rx: 22, ry: 3.6 }));

  const corpo = s("g", { class: "corpo" });
  const pele = { fill: `url(#${id})`, class: "massa" };
  // pernas, tronco, cabeça
  corpo.append(
    s("rect", { ...pele, x: C - 11, y: 68, width: 9, height: 22, rx: 4.5 }),
    s("rect", { ...pele, x: C + 2, y: 68, width: 9, height: 22, rx: 4.5 }),
    s("path", { ...pele, d: `M${C - 16} 44 Q${C - 16} 36 ${C - 8} 36 L${C + 8} 36 Q${C + 16} 36 ${C + 16} 44 L${C + 16} 66 Q${C + 16} 72 ${C + 10} 72 L${C - 10} 72 Q${C - 16} 72 ${C - 16} 66 Z` }));

  if (tipo === "grafico") {
    // gravata
    corpo.append(s("path", { d: `M${C} 38 L${C - 3} 43 L${C} 62 L${C + 3} 43 Z`, class: "gravata" }));
  }
  if (tipo === "dinheiro") {
    corpo.append(s("circle", { cx: C, cy: 53, r: 7.5, class: "moeda-peito" }), s("text", { x: C, y: 57, "text-anchor": "middle", class: "cifrao" }, "$"));
  }

  // braços e adereços, de acordo com o personagem
  if (tipo === "duvida") {
    corpo.append(braco(`M${C - 15} 43 L${C - 19} 58 L${C + 1} 57`), braco(`M${C + 15} 43 L${C + 22} 57 L${C + 3} 31`, "pensa"));
  } else if (tipo === "grafico") {
    const barras = s("g", { class: "barras" });
    barras.append(s("rect", { x: 28, y: 52, width: 34, height: 21, class: "prancheta", rx: 3 }));
    [[31, 8], [38, 12], [45, 16]].forEach(([x, alt]) => barras.append(s("rect", { x, y: 70 - alt, width: 5.5, height: alt, class: "barra", rx: 1 })));
    barras.append(s("rect", { x: 52, y: 70 - 21, width: 5.5, height: 21, class: "barra verde", rx: 1 }));
    corpo.append(braco(`M${C - 15} 43 L${C - 21} 58 L${C - 15} 69`), braco(`M${C + 15} 43 L${C + 21} 58 L${C + 15} 69`), barras,
      s("g", { class: "seta" }, s("polyline", { points: "30,67 37,62 44,57 50,60 58,47", fill: "none" }), s("polygon", { points: "62,42 54,46 60,52" })));
  } else {
    // saco de dinheiro à esquerda, moedas à direita
    corpo.append(
      s("g", { class: "saco" },
        s("ellipse", { cx: 16, cy: 77, rx: 13, ry: 15, fill: `url(#${id}o)`, class: "ouro" }),
        s("path", { d: "M10 63 Q16 55 22 63 L21 67 L11 67 Z", fill: `url(#${id}o)`, class: "ouro" }),
        s("text", { x: 16, y: 82, "text-anchor": "middle", class: "cifrao grande" }, "$")),
      braco(`M${C - 15} 43 L${C - 25} 54 L${C - 28} 63`),
      braco(`M${C + 15} 43 L${C + 26} 50 L${C + 33} 41`, "acena"));
    svg.append(s("g", { class: "moedas" }, [91, 87.5, 84].map((y) => s("ellipse", { cx: 77, cy: y, rx: 9, ry: 3, fill: `url(#${id}o)`, class: "ouro" }))));
  }

  corpo.append(
    s("circle", { ...pele, cx: C, cy: 22, r: 15 }),
    s("ellipse", { cx: C - 5, cy: 21, rx: 1.9, ry: 2.5, class: "olho" }), s("ellipse", { cx: C + 5, cy: 21, rx: 1.9, ry: 2.5, class: "olho" }),
    s("path", { d: `M${C - 4} 27.5 Q${C} 31 ${C + 4} 27.5`, class: "boca boca-fechada", fill: "none" }),
    s("ellipse", { cx: C, cy: 29, rx: 3, ry: 2.4, class: "boca-aberta" }));
  if (tipo === "duvida") corpo.append(s("text", { x: C + 15, y: 21, class: "interroga" }, "?"));
  svg.append(corpo);
  if (tipo === "dinheiro") { const m = svg.querySelector(".moedas"); svg.append(m); }
  return svg;
}

// ---------- falas ----------
const abertos = () => [...document.querySelectorAll('.boneco-btn[aria-expanded="true"]')];
function fechar(btn) {
  btn.setAttribute("aria-expanded", "false");
  const painel = document.getElementById(btn.getAttribute("aria-controls"));
  if (painel) painel.hidden = true;
}
/** Liga um botão a uma fala (painel). Abrir uma fala fecha as outras: nunca fica uma sobre a outra. */
export function ligarFala(btn, painel, { aoAbrir } = {}) {
  btn.classList.add("boneco-btn");
  btn.addEventListener("click", () => {
    const abre = btn.getAttribute("aria-expanded") !== "true";
    if (!abre) { fechar(btn); return; }
    for (const outro of abertos()) if (outro !== btn) fechar(outro);
    if (aoAbrir) painel.replaceChildren(...[aoAbrir()].flat().filter(Boolean));
    btn.setAttribute("aria-expanded", "true");
    painel.hidden = false;
    const sv = btn.querySelector(".boneco");
    if (sv) { sv.classList.remove("fala"); void sv.getBoundingClientRect(); sv.classList.add("fala"); setTimeout(() => sv.classList.remove("fala"), 1800); }
  });
}
export function fecharTodas() { for (const b of abertos()) fechar(b); }

/** Linha com um boneco grande + frase de convite, e a fala logo abaixo. conteudo() devolve os nós da fala. */
export function linhaDoBoneco({ tipo, convite, rotulo, conteudo, convida = false }) {
  const idPainel = "fala-" + ++seq;
  const sv = boneco(tipo);
  if (convida) sv.classList.add("convida");
  const btn = h("button", { type: "button", class: "boneco-btn grande", "aria-expanded": "false", "aria-controls": idPainel, "aria-label": rotulo }, sv);
  const painel = h("div", { id: idPainel, class: "balao", role: "region", "aria-label": rotulo, hidden: true });
  ligarFala(btn, painel, { aoAbrir: conteudo });
  return h("div", { class: "fala-bloco" },
    h("div", { class: "fala-linha" }, btn, h("p", { class: "fala-convite" }, convite)),
    painel);
}
