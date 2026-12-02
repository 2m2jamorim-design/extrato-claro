// Os três bonequinhos que explicam a tela, no espírito dos emoticons animados do MSN Messenger:
// pequenos, expressivos, entram com um "pop", somem numa nuvenzinha, voltam, pulam, piscam e mudam de cara conforme o que dizem.
//  - "duvida": mão no queixo, no lugar dos pontos de interrogação; abre a explicação de cada palavra.
//  - "grafico": segura um gráfico; explica os números do gráfico do mês e do período escolhidos.
//  - "dinheiro": com o saco de dinheiro; avalia o custo da simulação (feliz, em dúvida ou preocupado).
// Técnica: desenhos originais em SVG (sem imagem, sem dependência); movimento só com transform e opacity (barato e suave), feito com a
// Web Animations API; nada roda em laço infinito: um "diretor" sorteia, de vez em quando, UM boneco visível para fazer uma gracinha
// curta (nunca todos juntos), pausa com a aba escondida e fica parado se a pessoa pediu "reduzir movimento".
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
const estrela = (cx, cy, r) => s("path", { d: `M${cx} ${cy - r} L${cx + r * 0.3} ${cy - r * 0.3} L${cx + r} ${cy} L${cx + r * 0.3} ${cy + r * 0.3} L${cx} ${cy + r} L${cx - r * 0.3} ${cy + r * 0.3} L${cx - r} ${cy} L${cx - r * 0.3} ${cy - r * 0.3} Z`, class: "estrela" });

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
  corpo.append(
    s("rect", { ...pele, x: C - 11, y: 68, width: 9, height: 22, rx: 4.5 }),
    s("rect", { ...pele, x: C + 2, y: 68, width: 9, height: 22, rx: 4.5 }),
    s("path", { ...pele, d: `M${C - 16} 44 Q${C - 16} 36 ${C - 8} 36 L${C + 8} 36 Q${C + 16} 36 ${C + 16} 44 L${C + 16} 66 Q${C + 16} 72 ${C + 10} 72 L${C - 10} 72 Q${C - 16} 72 ${C - 16} 66 Z` }));

  if (tipo === "grafico") corpo.append(s("path", { d: `M${C} 38 L${C - 3} 43 L${C} 62 L${C + 3} 43 Z`, class: "gravata" }));
  if (tipo === "dinheiro") corpo.append(s("circle", { cx: C, cy: 53, r: 7.5, class: "moeda-peito" }), s("text", { x: C, y: 57, "text-anchor": "middle", class: "cifrao" }, "$"));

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
    corpo.append(
      s("g", { class: "saco" },
        s("ellipse", { cx: 16, cy: 77, rx: 13, ry: 15, fill: `url(#${id}o)`, class: "ouro" }),
        s("path", { d: "M10 63 Q16 55 22 63 L21 67 L11 67 Z", fill: `url(#${id}o)`, class: "ouro" }),
        s("text", { x: 16, y: 82, "text-anchor": "middle", class: "cifrao grande" }, "$")),
      braco(`M${C - 15} 43 L${C - 25} 54 L${C - 28} 63`),
      braco(`M${C + 15} 43 L${C + 26} 50 L${C + 33} 41`, "acena"));
    svg.append(s("g", { class: "moedas" }, [91, 87.5, 84].map((y) => s("ellipse", { cx: 77, cy: y, rx: 9, ry: 3, fill: `url(#${id}o)`, class: "ouro" }))));
  }

  // cabeça e rosto: cada "cara" é um grupo que o CSS liga e desliga conforme o humor
  corpo.append(
    s("circle", { ...pele, cx: C, cy: 22, r: 15 }),
    s("ellipse", { cx: C - 5, cy: 21, rx: 1.9, ry: 2.5, class: "olho" }), s("ellipse", { cx: C + 5, cy: 21, rx: 1.9, ry: 2.5, class: "olho" }),
    s("g", { class: "extra olhos-feliz" }, s("path", { d: `M${C - 8} 22 Q${C - 5} 17 ${C - 2} 22`, fill: "none" }), s("path", { d: `M${C + 2} 22 Q${C + 5} 17 ${C + 8} 22`, fill: "none" })),
    s("g", { class: "extra olhos-cifrao" }, s("text", { x: C - 5, y: 25, "text-anchor": "middle" }, "$"), s("text", { x: C + 5, y: 25, "text-anchor": "middle" }, "$")),
    s("path", { d: `M${C - 4} 27.5 Q${C} 31 ${C + 4} 27.5`, class: "boca boca-fechada", fill: "none" }),
    s("path", { d: `M${C - 4} 30.5 Q${C} 26.5 ${C + 4} 30.5`, class: "extra boca boca-triste", fill: "none" }),
    s("path", { d: `M${C - 3.5} 28.5 L${C + 3.5} 28.5`, class: "extra boca boca-reta", fill: "none" }),
    s("ellipse", { cx: C, cy: 29, rx: 3, ry: 2.4, class: "boca-aberta" }),
    s("path", { d: `M${C + 14} 9 Q${C + 18} 16 ${C + 14} 19 Q${C + 10} 16 ${C + 14} 9 Z`, class: "extra suor" }),
    s("g", { class: "extra lampada" },
      s("circle", { cx: C - 22, cy: 9, r: 6, class: "bulbo" }), s("rect", { x: C - 24.5, y: 14.5, width: 5, height: 3.5, rx: 1, class: "rosca" }),
      s("path", { d: `M${C - 22} -1.5 L${C - 22} -4 M${C - 31} 3 L${C - 33.5} 1.5 M${C - 13} 3 L${C - 10.5} 1.5`, class: "raios", fill: "none" })));
  if (tipo === "duvida") corpo.append(s("text", { x: C + 15, y: 21, class: "interroga" }, "?"));
  svg.append(corpo);
  svg.append(
    s("g", { class: "extra brilho" }, estrela(C - 26, 12, 5), estrela(C + 28, 30, 4), estrela(C - 28, 36, 3.5)),
    s("g", { class: "extra chuva" }, [C - 16, C, C + 16].map((x, i) => s("ellipse", { cx: x, cy: 4 + (i % 2) * 5, rx: 4, ry: 4, class: "ouro chuva-moeda", fill: `url(#${id}o)` }))),
    s("g", { class: "extra fumaca" }, [[C - 12, 48, 9], [C + 12, 46, 8], [C, 36, 10], [C - 8, 66, 8], [C + 10, 68, 9]].map(([x, y, r]) => s("circle", { cx: x, cy: y, r }))));
  registrar(svg);
  return svg;
}

// ---------- movimento (Web Animations API) ----------
const calmo = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const pode = (el) => typeof el.animate === "function" && !calmo();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const EASE_POP = "cubic-bezier(.3,1.5,.5,1)";

/** Nuvenzinha que aparece quando o boneco some ou volta (como nos emoticons do MSN). */
function nuvem(svg) {
  const g = svg.querySelector(".fumaca"); if (!g || !pode(g)) return;
  g.animate([{ opacity: 0 }, { opacity: 0.95, offset: 0.2 }, { opacity: 0 }], { duration: 520, easing: "ease-out" });
  [...g.children].forEach((c, i) => c.animate([{ transform: "scale(.2)" }, { transform: "scale(1.5)" }], { duration: 520, delay: i * 25, easing: "ease-out", fill: "backwards" }));
}
const quadros = {
  pop: [{ transform: "scale(0) translateY(14px)", opacity: 0 }, { transform: "scale(1.22,.82)", opacity: 1, offset: 0.5 }, { transform: "scale(.93,1.1)", offset: 0.72 }, { transform: "scale(1)", opacity: 1 }],
  some: [{ transform: "scale(1) rotate(0)", opacity: 1 }, { transform: "scale(1.15,.85) rotate(-8deg)", opacity: 1, offset: 0.25 }, { transform: "scale(.05) rotate(200deg)", opacity: 0 }],
  pulo: [{ transform: "translateY(0) scale(1,1)" }, { transform: "translateY(0) scale(1.14,.84)", offset: 0.18 }, { transform: "translateY(-15px) scale(.9,1.14)", offset: 0.5 }, { transform: "translateY(0) scale(1.1,.9)", offset: 0.82 }, { transform: "translateY(0) scale(1)" }],
  gira: [{ transform: "rotate(0) scale(1)" }, { transform: "rotate(180deg) scale(1.15)", offset: 0.5 }, { transform: "rotate(360deg) scale(1)" }],
  afunda: [{ transform: "translateY(0) scale(1)" }, { transform: "translateY(5px) scale(1.08,.88)", offset: 0.4 }, { transform: "translateY(3px) scale(1.04,.94)" }],
  balanca: [{ transform: "rotate(0)" }, { transform: "rotate(-7deg)", offset: 0.25 }, { transform: "rotate(7deg)", offset: 0.6 }, { transform: "rotate(0)" }],
};
function roda(svg, nome, opcoes = {}) {
  if (!pode(svg)) return null;
  return svg.animate(quadros[nome], { duration: 600, easing: "ease-in-out", ...opcoes });
}
/** Para tudo o que estiver se mexendo neste boneco (por exemplo, quando a pessoa toca nele). */
function parar(svg) {
  if (typeof svg.getAnimations !== "function") return;
  svg.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  svg.classList.remove("fala");
  svg.style.opacity = "";
}
/** As gracinhas. Cada uma devolve uma promessa que termina quando acaba. */
export async function tocar(svg, nome) {
  if (!pode(svg) || !svg.isConnected) return;
  svg._ocupado = true;
  try {
    if (nome === "aparecer") {
      nuvem(svg);
      const a = roda(svg, "pop", { duration: 520, easing: EASE_POP, fill: "backwards" }); svg.style.opacity = "";
      if (a) await a.finished;
    } else if (nome === "puff") {
      const a = roda(svg, "some", { duration: 380, easing: "ease-in", fill: "forwards" }); nuvem(svg);
      if (a) await a.finished;
      await espera(900);
      if (!svg.isConnected) return;
      nuvem(svg);
      const b = roda(svg, "pop", { duration: 520, easing: EASE_POP }); a?.cancel();
      if (b) await b.finished;
    } else if (nome === "pisca") {
      const olhos = [...svg.querySelectorAll(".olho")];
      await Promise.all(olhos.map((o) => o.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.08)" }, { transform: "scaleY(1)" }], { duration: 240 }).finished));
    } else if (nome === "fala") {
      svg.classList.add("fala"); await espera(1500); svg.classList.remove("fala");
    } else if (quadros[nome]) {
      const a = roda(svg, nome, nome === "pulo" ? { duration: 640, iterations: 2 } : {}); if (a) await a.finished;
    }
  } catch { /* animação cancelada (a pessoa tocou no boneco): tudo bem */ }
  finally { svg._ocupado = false; if (!svg.getAnimations?.().length) svg.style.opacity = ""; }
}
const GRACINHAS = {
  duvida: ["pisca", "pulo", "puff", "balanca", "fala"],
  grafico: ["fala", "pulo", "puff", "pisca", "gira"],
  dinheiro: ["fala", "pulo", "gira", "puff", "pisca"],
};

// ---------- o diretor: um boneco de cada vez, só os que estão na tela ----------
const visiveis = new Set();
let io = null;
function registrar(svg) {
  if (typeof IntersectionObserver !== "function") return;
  io ||= new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      const sv = e.target;
      if (!e.isIntersecting) { visiveis.delete(sv); continue; }
      visiveis.add(sv);
      if (!sv.dataset.visto) {
        sv.dataset.visto = "1";
        const n = Math.min(visiveis.size, 6);
        setTimeout(() => tocar(sv, "aparecer"), n * 110); // entram em sequência, não todos de uma vez
        if (sv.closest(".boneco-btn.grande")) setTimeout(() => tocar(sv, "pulo"), 1100 + n * 110);
      }
    }
  }, { threshold: 0.6 });
  if (!calmo()) svg.style.opacity = "0"; // evita piscar antes do "pop" de entrada
  io.observe(svg);
  // se o observador não avisar (aba em segundo plano, por exemplo), o boneco aparece sozinho
  setTimeout(() => { if (!svg.dataset.visto && svg.style.opacity === "0") svg.style.opacity = ""; }, 4000);
}
function sorteio() {
  for (const sv of [...visiveis]) if (!sv.isConnected) { visiveis.delete(sv); io?.unobserve(sv); }
  const livres = [...visiveis].filter((sv) => !sv._ocupado && !sv.closest('.boneco-btn[aria-expanded="true"]'));
  if (livres.length && !document.hidden && !calmo()) {
    const grandes = livres.filter((sv) => sv.closest(".boneco-btn.grande"));
    const lote = grandes.length && Math.random() < 0.6 ? grandes : livres;
    const sv = lote[Math.floor(Math.random() * lote.length)];
    const tipo = [...sv.classList].find((c) => c.startsWith("boneco-"))?.slice(7) || "duvida";
    const lista = GRACINHAS[tipo] || GRACINHAS.duvida;
    tocar(sv, lista[Math.floor(Math.random() * lista.length)]);
  }
  setTimeout(sorteio, 4500 + Math.random() * 4000);
}
setTimeout(sorteio, 5000);

/** Faz um boneco mexer de vez em quando, sozinho, enquanto ele estiver na página (usado na tela Início, onde os três aparecem em destaque). Para quando a tela é trocada. */
export function dandoVida(svg, tipo, [min, max] = [2600, 5200]) {
  const volta = () => {
    if (svg.isConnected) svg._vivo = true; else if (svg._vivo) return; // a tela foi trocada: encerra
    const btn = svg.closest(".boneco-btn");
    if (!document.hidden && !svg._ocupado && btn?.getAttribute("aria-expanded") !== "true") {
      const lista = GRACINHAS[tipo] || GRACINHAS.duvida;
      tocar(svg, lista[Math.floor(Math.random() * lista.length)]);
    }
    setTimeout(volta, min + Math.random() * (max - min));
  };
  setTimeout(volta, 900 + Math.random() * min);
}

// ---------- falas ----------
const abertos = () => [...document.querySelectorAll('.boneco-btn[aria-expanded="true"]')];
function acalmar(btn) { const sv = btn.querySelector(".boneco"); if (sv) for (const c of [...sv.classList]) if (c.startsWith("humor-")) sv.classList.remove(c); }
function fechar(btn) {
  btn.setAttribute("aria-expanded", "false");
  const painel = document.getElementById(btn.getAttribute("aria-controls"));
  if (painel) painel.hidden = true;
  acalmar(btn);
}
const REACOES = { feliz: ["pulo", "fala"], medio: ["balanca"], triste: ["afunda"], duvida: ["pulo"] };
/** Liga um botão a uma fala. Abrir uma fala fecha as outras. humor(): "feliz" | "medio" | "triste" | "duvida" muda a cara do boneco enquanto a fala está aberta. */
export function ligarFala(btn, painel, { aoAbrir, humor } = {}) {
  btn.classList.add("boneco-btn");
  btn.addEventListener("click", () => {
    const abre = btn.getAttribute("aria-expanded") !== "true";
    if (!abre) { fechar(btn); return; }
    for (const outro of abertos()) if (outro !== btn) fechar(outro);
    if (aoAbrir) painel.replaceChildren(...[aoAbrir()].flat().filter(Boolean));
    btn.setAttribute("aria-expanded", "true");
    painel.hidden = false;
    const sv = btn.querySelector(".boneco");
    if (!sv) return;
    parar(sv); acalmar(btn);
    const estado = humor ? humor() : "duvida";
    sv.classList.add("humor-" + estado);
    sv.dataset.visto = "1";
    for (const g of REACOES[estado] || []) tocar(sv, g);
  });
}
export function fecharTodas() { for (const b of abertos()) fechar(b); }

/** Linha com um boneco grande + frase de convite, e a fala logo abaixo. conteudo() devolve os nós da fala; humor() a cara do boneco. */
export function linhaDoBoneco({ tipo, convite, rotulo, conteudo, humor }) {
  const idPainel = "fala-" + ++seq;
  const sv = boneco(tipo);
  const btn = h("button", { type: "button", class: "boneco-btn grande", "aria-expanded": "false", "aria-controls": idPainel, "aria-label": rotulo }, sv);
  const painel = h("div", { id: idPainel, class: "balao", role: "region", "aria-label": rotulo, hidden: true });
  ligarFala(btn, painel, { aoAbrir: conteudo, humor });
  return h("div", { class: "fala-bloco" },
    h("div", { class: "fala-linha" }, btn, h("p", { class: "fala-convite" }, convite)),
    painel);
}
