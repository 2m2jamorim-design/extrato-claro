// Tela "Análise por período": dia, semana, quinzena, mês e ano, com bonecos que ensinam a ler cada um e um quadro para comparar dois períodos.
// Toda conta vem de periodos.js (que fecha ao u e é conferido contra um gabarito independente). Aqui só se escolhe, se mostra e se explica.
// Regras: texto sempre por textContent (h()), sem estilo inline (CSP), nada de recomendação e nada de % de retorno: só reais.
import { h } from "./dom.js";
import { fmtCentavosBRL, fmtUSD, fmtCambio, nomeMes, nCotas } from "./engine.js";
import { VISOES, janelaDaVisao, calcularPeriodos, analisarIntervalo, compararPeriodos } from "./periodos.js";
import { linhaDoBoneco } from "./bonecos.js";

const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...filhos) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const f of filhos.flat()) if (f != null) el.append(f.nodeType ? f : document.createTextNode(String(f)));
  return el;
}
const brl = (c, o) => fmtCentavosBRL(c, o);
const sinalClasse = (v) => (v > 0 ? "positivo" : v < 0 ? "negativo" : "");

export const VISOES_VALIDAS = VISOES.map(([k]) => k);
const NOME = { dia: "dia", semana: "semana", quinzena: "quinzena", mes: "mês", ano: "ano" };
const NOME_PL = { dia: "dias", semana: "semanas", quinzena: "quinzenas", mes: "meses", ano: "meses" };

// ---------- o que o gráfico pode mostrar ----------
const SERIES_P = {
  resultado: { rot: "Resultado líquido", v: (p) => p.exibicao.resultadoLiquido, fmt: (v) => brl(v, { sinal: true }), aditivo: true,
    como: "Cada barra é o que aquele período deu depois dos custos. Barra para cima: ganho. Barra para baixo: perda. O dinheiro que você colocou ou retirou não entra aqui." },
  saldo: { rot: "Saldo no fim do período", v: (p) => p.exibicao.saldoFinal, fmt: (v) => brl(v), aditivo: false,
    como: "Cada barra é quanto você tinha no último dia do período. Ela sobe quando você coloca dinheiro ou quando a cota e o dólar sobem, e cai quando você retira ou quando eles caem." },
  colocou: { rot: "O que você colocou", v: (p) => p.exibicao.entradas, fmt: (v) => brl(v), aditivo: true,
    como: "Cada barra é o dinheiro que saiu do seu bolso naquele período para comprar cotas, com os custos pagos junto. Sem barra: você não colocou nada." },
  retirou: { rot: "O que você retirou", v: (p) => p.exibicao.saidas, fmt: (v) => brl(v), aditivo: true,
    como: "Cada barra é o que você retirou naquele período, já sem a tarifa de saída. Sem barra: nenhuma retirada." },
  custos: { rot: "Custos pagos", v: (p) => p.exibicao.custos, fmt: (v) => brl(v), aditivo: true,
    como: "Cada barra é o que você pagou em taxas e tarifas naquele período. Sem barra: nenhum custo." },
};

// ---------- o passo a passo de cada visão (o boneco "ensina") ----------
const GUIAS = {
  dia: {
    oque: "Um dia é uma foto bem de perto: mostra o que aconteceu naquele dia, e só nele.",
    passos: ["Olhe as barras: as maiores, para cima ou para baixo, são os dias em que mais coisa mexeu.", "Toque num dia (ou escolha na lista) para ver a conta dele: o que você tinha, o que colocou ou retirou, e o que o mercado fez.", "Dia em que você comprou ou vendeu mostra custos. Dia comum só mostra o mercado mexendo."],
    cuidado: "Um dia sozinho balança muito para cima e para baixo. Não tire conclusão de um dia só: para ver a tendência, use a semana ou a quinzena.",
  },
  semana: {
    oque: "Aqui, uma semana é um bloco de 7 dias do mês: dias 1 a 7, 8 a 14, 15 a 21, 22 a 28 e, quando o mês tem mais dias, 29 até o fim.",
    passos: ["Veja quais blocos foram para cima e quais foram para baixo.", "Toque numa semana e leia a conta dela.", "Para saber qual foi melhor, compare duas semanas no quadro lá embaixo."],
    cuidado: "Estas semanas não são as do calendário (domingo a sábado): são blocos do mês. O último bloco pode ter só 1 a 3 dias, então ele quase sempre tem menos movimento. O aviso da comparação diz quando os dias são diferentes.",
  },
  quinzena: {
    oque: "Quinzena é meio mês: do dia 1 ao dia 15 e do dia 16 até o último dia. O gráfico mostra as quinzenas dos últimos 6 meses, até o mês escolhido (menos, se o extrato ainda não tem 6 meses).",
    passos: ["Procure as barras mais altas: foram as melhores quinzenas.", "Toque numa quinzena para ver a conta dela.", "Para saber ONDE foi melhor, escolha duas no quadro de comparação, ou aperte “Comparar a melhor com a pior”."],
    cuidado: "A 1ª quinzena tem sempre 15 dias; a 2ª tem de 13 a 16. Quando isso pesa, o aviso da comparação conta.",
  },
  mes: {
    oque: "Mês é o retrato de sempre: do dia 1 ao último dia. O gráfico mostra todos os meses do extrato.",
    passos: ["Veja a barra de cada mês e conte quantos foram para cima.", "Toque num mês: todo o extrato lá em cima passa a mostrar aquele mês.", "Compare dois meses no quadro lá embaixo."],
    cuidado: "Se num mês você colocou ou retirou dinheiro, o saldo muda, mas isso não é resultado. Por isso comparamos o resultado líquido, e não o saldo.",
  },
  ano: {
    oque: "O ano junta tudo: do começo do primeiro mês ao fim do último. As barras mostram cada mês dentro do ano.",
    passos: ["Compare o saldo do começo com o do fim.", "Separe duas coisas: quanto foi dinheiro que VOCÊ colocou ou retirou, e quanto foi resultado.", "Conte quantos meses foram para cima e quantos para baixo."],
    cuidado: "O total do ano é a soma dos meses para resultado, colocou, retirou e custos. Já a divisão “cota × dólar” do ano não é a soma da divisão de cada mês, porque cada período mede a partir do seu próprio começo.",
  },
};

function falaGuia(visao) {
  const g = GUIAS[visao];
  return [
    h("p", {}, h("strong", {}, `Como analisar por ${NOME[visao]}. `), g.oque),
    h("p", {}, h("strong", {}, "Passo a passo:")),
    h("ol", { class: "passos-boneco" }, g.passos.map((x) => h("li", {}, x))),
    h("p", {}, h("strong", {}, "Cuidado: "), g.cuidado),
    h("p", { class: "pequeno suave" }, "Eu só explico como ler os números. Não digo o que você deve fazer com o seu dinheiro."),
  ];
}

// ---------- gráfico de períodos ----------
function graficoPeriodos(lista, S, visao, selId, aoEscolher) {
  const estreito = window.innerWidth < 600;
  const L = estreito ? 340 : 720, A = estreito ? 250 : 280, mE = estreito ? 68 : 56, mD = 12, mT = 22, mB = 38;
  const valores = lista.map(S.v);
  const max = Math.max(0, ...valores), min = Math.min(0, ...valores);
  const faixa = max - min || 1;
  const y = (v) => mT + ((max - v) / faixa) * (A - mT - mB);
  const largura = (L - mE - mD) / lista.length;
  const dia = visao === "dia";
  const g = s("svg", { class: "grafico", viewBox: `0 0 ${L} ${A}`, role: "group", "aria-label": `${S.rot} por ${NOME[visao]}. ${dia ? "Escolha o dia na lista logo acima do gráfico." : "Cada coluna é um botão: ative para ver a conta daquele período."} Os valores exatos estão no quadro logo abaixo.` });
  g.append(s("title", {}, `${S.rot} por ${NOME[visao]}`));
  for (const t of [max, 0, min].filter((v, i, a) => a.indexOf(v) === i)) {
    g.append(s("line", { class: "eixo", x1: mE, x2: L - mD, y1: y(t), y2: y(t) }));
    g.append(s("text", { x: mE - 6, y: y(t) + 4, "text-anchor": "end" }, brl(t).replace("R$ ", "")));
  }
  lista.forEach((p, i) => {
    const v = valores[i], sel = p.id === selId;
    const x = mE + i * largura + largura * 0.15, w = largura * 0.7;
    const top = Math.min(y(v), y(0)), alt = Math.max(Math.abs(y(v) - y(0)), 1);
    const cls = S === SERIES_P.resultado ? (v < 0 ? "barra-neg" : "barra-pos") : "barra-neutra";
    g.append(s("rect", { class: cls + (sel ? " selecionado" : ""), x, y: top, width: w, height: alt }));
    const mostra = !dia || i === 0 || (i + 1) % 5 === 0;
    if (mostra) g.append(s("text", { x: x + w / 2, y: A - 20, "text-anchor": "middle", class: sel ? "mes-sel" : "" }, p.curto));
    if (p.grupo && (i === 0 || lista[i - 1].grupo !== p.grupo)) g.append(s("text", { x: x + w / 2 + (largura * 0.5), y: A - 7, "text-anchor": "middle" }, p.grupo));
    const rot = `${p.rotulo}: ${S.fmt(v)}`;
    const hit = s("rect", { class: "hit", id: `per-${p.id}`, x: mE + i * largura, y: mT - 6, width: largura, height: A - mT - mB + 6 + 30 }, s("title", {}, rot));
    if (!dia) {
      hit.setAttribute("tabindex", "0"); hit.setAttribute("role", "button"); hit.setAttribute("aria-pressed", String(sel)); hit.setAttribute("aria-label", `${rot}. Ver a conta deste período`);
      hit.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); aoEscolher(p.id); } });
    } else hit.setAttribute("aria-hidden", "true");
    hit.addEventListener("click", () => aoEscolher(p.id));
    g.append(hit);
  });
  return g;
}

// ---------- o que o boneco do gráfico diz (números sempre da própria lista desenhada) ----------
function explicarAnalise(ctx, lista, S, visao, total) {
  const valores = lista.map((p) => ({ p, v: S.v(p) }));
  const maior = valores.reduce((a, b) => (b.v > a.v ? b : a)), menor = valores.reduce((a, b) => (b.v < a.v ? b : a));
  const partes = [h("p", {}, h("strong", {}, `${S.rot} por ${NOME[visao]}. `), S.como)];
  if (maior.v === menor.v) partes.push(h("p", {}, `Neste gráfico o valor é sempre ${S.fmt(maior.v)}.`));
  else partes.push(h("p", {}, `O maior valor foi em ${maior.p.rotulo} (${S.fmt(maior.v)}) e o menor em ${menor.p.rotulo} (${S.fmt(menor.v)}).`));
  if (S === SERIES_P.resultado) {
    const pos = valores.filter((x) => x.v > 0).length, neg = valores.filter((x) => x.v < 0).length;
    partes.push(h("p", {}, `${pos} de ${valores.length} ${NOME_PL[visao]} ${pos === 1 ? "deu" : "deram"} ganho, ${neg} ${neg === 1 ? "deu" : "deram"} perda${valores.length - pos - neg ? ` e ${valores.length - pos - neg} ${valores.length - pos - neg === 1 ? "ficou" : "ficaram"} sem resultado` : ""}.`));
  }
  if (total) {
    if (S.aditivo) partes.push(h("p", {}, `Somando tudo o que o gráfico mostra (de ${total.ini.split("-").reverse().join("/")} a ${total.fim.split("-").reverse().join("/")}): ${S.fmt(S.v(total))}.`));
    else partes.push(h("p", {}, `No começo você tinha ${brl(total.exibicao.saldoInicial)} e no fim ${brl(total.exibicao.saldoFinal)}.`));
  }
  const sel = lista.find((p) => p.id === ctx.estado.pSel);
  if (sel) partes.push(h("p", {}, `Marcado agora: ${sel.rotulo}, com ${S.fmt(S.v(sel))}.`));
  partes.push(h("p", { class: "pequeno suave" }, "Trocou o período ou o gráfico? Toque em mim de novo e eu explico com os números novos."));
  return partes;
}

// ---------- a conta de um período ----------
function contaDoPeriodo(p) {
  const e = p.exibicao;
  const ano = p.ini.slice(0, 4);
  const linha = (rot, v, classe = "") => h("tr", { class: classe }, h("td", {}, rot), h("td", {}, v));
  const subs = (rot, v) => h("tr", { class: "sub-linha" }, h("td", {}, h("span", { class: "recuo" }, rot)), h("td", { class: sinalClasse(v) }, brl(v, { sinal: true })));
  return h("div", { id: "conta-periodo" },
    h("h3", { id: "h-conta-per", tabindex: "-1" }, `A conta de ${p.rotulo}${/\d{4}/.test(p.rotulo) ? "" : ` de ${ano}`}`),
    p.semMovimentos ? h("p", { class: "pequeno suave" }, "Neste período você não colocou nem retirou nada: só o mercado mexeu.") : null,
    h("table", { class: "recon" },
      h("caption", {}, `Reconciliação de ${p.rotulo} (em reais)`),
      h("tbody", {},
        linha("Saldo no início", brl(e.saldoInicial)),
        linha("+ O que você colocou", brl(e.entradas)),
        linha("− O que você retirou", brl(e.saidas)),
        linha("± Resultado líquido", brl(e.resultadoLiquido, { sinal: true })),
        subs("da cota", e.efeitoAtivo), subs("do dólar", e.efeitoCambio), subs("custos", -e.custos),
        e.ajuste !== 0 ? linha("± Ajuste de arredondamento", brl(e.ajuste, { sinal: true })) : null,
        linha("= Saldo no fim", brl(e.saldoFinal), "total"))),
    h("p", { class: "selo-ok", role: "status" }, "✓ A conta fecha", e.ajuste !== 0 ? ` (com ${brl(Math.abs(e.ajuste))} de ajuste de arredondamento, mostrado acima)` : " ao centavo"),
    h("p", { class: "pequeno suave" }, `Mercado neste período: a cota foi de ${fmtUSD(p.precoIni)} para ${fmtUSD(p.precoFim)} e o dólar de R$ ${fmtCambio(p.cambioIni)} para R$ ${fmtCambio(p.cambioFim)}. Você tinha ${nCotas(p.qtdInicial)} no começo e ${p.qtdFinal} no fim. O começo é medido na cotação do dia anterior ao primeiro dia do período.`),
    h("p", { class: "pequeno suave" }, "Resultado, colocou, retirou e custos somam de um período para o outro. A divisão “da cota / do dólar” vale só para este período, porque cada um mede a partir do seu próprio começo."));
}

// ---------- comparação ----------
function frasesComparacao(a, b, c) {
  const ea = a.exibicao, eb = b.exibicao;
  const causa = { cota: "da cota", dolar: "do dólar", custos: "dos custos" }[c.maiorCausa];
  const abs = Math.abs(c.dif);
  const fr = [];
  if (c.melhor === "igual") fr.push(`Os dois períodos deram o mesmo resultado líquido: ${brl(ea.resultadoLiquido, { sinal: true })}.`);
  else {
    const [melhor, pior, em, pi] = c.melhor === "a" ? [a, b, ea, eb] : [b, a, eb, ea];
    fr.push(`${c.melhor === "a" ? "A" : "B"} foi melhor: deu ${brl(em.resultadoLiquido, { sinal: true })}, e ${c.melhor === "a" ? "B" : "A"} deu ${brl(pi.resultadoLiquido, { sinal: true })}. A diferença é de ${brl(abs)}.`);
    if (c.partes[c.maiorCausa] !== 0) fr.push(`Essa diferença veio principalmente ${causa}.`);
    void melhor; void pior;
  }
  return fr;
}

function quadroComparacao(a, b, c) {
  const ea = a.exibicao, eb = b.exibicao;
  const d = (v) => brl(v, { sinal: true });
  const linha = (rot, va, vb, dif, { forte = false, sub = false } = {}) => h("tr", { class: forte ? "total" : sub ? "sub-linha" : "" },
    h("th", { scope: "row" }, sub ? h("span", { class: "recuo" }, rot) : rot), h("td", { "data-rot": "A" }, va), h("td", { "data-rot": "B" }, vb), h("td", { "data-rot": "A − B", class: dif == null ? "" : sinalClasse(dif.n) }, dif == null ? "—" : dif.t));
  const df = (n) => ({ n, t: d(n) });
  return h("div", { class: "rolagem" }, h("table", { class: "comparacao" },
    h("caption", {}, "Comparação em reais: A, B e a diferença (A menos B)"),
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Item"), h("th", { scope: "col" }, "A"), h("th", { scope: "col" }, "B"), h("th", { scope: "col" }, "A − B"))),
    h("tbody", {},
      linha("Resultado líquido", d(ea.resultadoLiquido), d(eb.resultadoLiquido), df(c.dif), { forte: true }),
      linha("da cota", d(ea.efeitoAtivo), d(eb.efeitoAtivo), df(c.partes.cota), { sub: true }),
      linha("do dólar", d(ea.efeitoCambio), d(eb.efeitoCambio), df(c.partes.dolar), { sub: true }),
      linha("custos", d(-ea.custos), d(-eb.custos), df(c.partes.custos), { sub: true }),
      linha("Dinheiro que você colocou", brl(ea.entradas), brl(eb.entradas), df(ea.entradas - eb.entradas)),
      linha("Dinheiro que você retirou", brl(ea.saidas), brl(eb.saidas), df(ea.saidas - eb.saidas)),
      linha("Saldo no fim", brl(ea.saldoFinal), brl(eb.saldoFinal), df(ea.saldoFinal - eb.saldoFinal)),
      linha("Cota no fim", fmtUSD(a.precoFim), fmtUSD(b.precoFim), null),
      linha("Dólar no fim", `R$ ${fmtCambio(a.cambioFim)}`, `R$ ${fmtCambio(b.cambioFim)}`, null))));
}

function falaComparar(a, b, c) {
  const base = [
    h("p", {}, h("strong", {}, "Como comparar dois períodos. ")),
    h("ol", { class: "passos-boneco" },
      h("li", {}, "Escolha A e B. O melhor é comparar períodos do mesmo tamanho: quinzena com quinzena, mês com mês."),
      h("li", {}, "Olhe a linha “Resultado líquido”. A coluna “A − B” positiva quer dizer que A foi melhor."),
      h("li", {}, "Veja as três linhas de baixo (cota, dólar, custos): elas somam exatamente a diferença e mostram de onde ela veio."),
      h("li", {}, "Leia os avisos: eles contam quando a comparação não é justa, por exemplo se você tinha mais cotas num período.")),
  ];
  if (a && b && c && a.id !== b.id) base.push(h("p", {}, h("strong", {}, "Neste caso: "), ...frasesComparacao(a, b, c)));
  base.push(h("p", { class: "pequeno suave" }, "Comparamos só em reais. Eu não digo que um período “vale a pena” mais que o outro: só mostro o que aconteceu."));
  return base;
}

// ---------- o bloco inteiro ----------
/** ctx = { estado, linhas (movimentos do perfil), serie (Map das cotações diárias), mesesDisp, aoMudar() } */
export function blocoAnalise(ctx) {
  const { estado } = ctx;
  if (!VISOES_VALIDAS.includes(estado.visao)) estado.visao = "quinzena";
  if (!SERIES_P[estado.serieP]) estado.serieP = "resultado";
  const visao = estado.visao;
  const cab = h("h2", { id: "h-analise", tabindex: "-1" }, "Análise por período");
  if (!ctx.serie) return h("section", { "aria-labelledby": "h-analise", id: "analise" }, cab, h("div", { class: "caixa-erro", role: "alert" }, h("strong", {}, "Não foi possível calcular. "), "As cotações diárias não estão disponíveis ou não passaram na conferência, por isso a análise por dia, semana e quinzena não é mostrada. O extrato mensal acima continua valendo."));

  const listaDef = janelaDaVisao(visao === "ano" ? "mes" : visao, estado.mes, ctx.mesesDisp);
  const calc = calcularPeriodos(ctx.linhas, ctx.serie, listaDef);
  if (!calc.ok) return h("section", { "aria-labelledby": "h-analise", id: "analise" }, cab, h("div", { class: "caixa-erro", role: "alert" }, h("strong", {}, "Não foi possível calcular. "), calc.erro));
  const lista = calc.periodos;
  const S = SERIES_P[estado.serieP];

  // período marcado (padrão: o último da lista; no "mês" é o mês escolhido lá em cima)
  if (visao === "mes") estado.pSel = estado.mes;
  if (!lista.some((p) => p.id === estado.pSel)) estado.pSel = lista[lista.length - 1].id;
  const idx = lista.findIndex((p) => p.id === estado.pSel);
  const sel = lista[idx];

  const escolher = (id) => {
    estado.pSel = id;
    if (visao === "mes" || visao === "ano") estado.mes = id.slice(0, 7);
    if (visao === "ano") estado.visao = "mes";
    ctx.aoMudar();
  };

  // controles
  const radios = h("fieldset", { class: "segmentos periodo", id: "escolha-visao" },
    h("legend", {}, "Ver por"),
    VISOES.map(([k, rot]) => h("label", {}, h("input", { type: "radio", name: "visao", id: "visao-" + k, value: k, checked: k === visao }), h("span", {}, rot))));
  radios.addEventListener("change", (e) => { if (e.target.value) { estado.visao = e.target.value; estado.pSel = null; estado.cmpA = null; estado.cmpB = null; ctx.aoMudar(); } });
  const selSerie = h("select", { id: "sel-serie-p" }, Object.entries(SERIES_P).map(([k, x]) => h("option", { value: k, selected: k === estado.serieP }, x.rot)));
  selSerie.addEventListener("change", () => { estado.serieP = selSerie.value; ctx.aoMudar(); });
  const selPer = h("select", { id: "sel-per" }, lista.map((p) => h("option", { value: p.id, selected: p.id === estado.pSel }, p.rotulo)));
  selPer.addEventListener("change", () => escolher(selPer.value));

  const onde = { dia: `os dias de ${nomeMes(estado.mes)}`, semana: `as semanas de ${nomeMes(estado.mes)}`, quinzena: `as quinzenas dos ${lista.length / 2} meses até ${nomeMes(estado.mes)}`, mes: "todos os meses do extrato", ano: "os meses do ano, e embaixo a conta do ano inteiro" }[visao];
  const totalJanela = analisarIntervalo(ctx.linhas, ctx.serie, lista[0].ini, lista[lista.length - 1].fim);

  // comparação
  if (!lista.some((p) => p.id === estado.cmpA)) estado.cmpA = sel.id;
  if (!lista.some((p) => p.id === estado.cmpB)) estado.cmpB = (idx > 0 ? lista[idx - 1] : lista[Math.min(1, lista.length - 1)]).id;
  const A = lista.find((p) => p.id === estado.cmpA), B = lista.find((p) => p.id === estado.cmpB);
  const mk = (id, rot, valor) => { const el = h("select", { id }, lista.map((p) => h("option", { value: p.id, selected: p.id === valor }, p.rotulo))); return [h("label", { for: id }, rot), el, el]; };
  const [lA, sA] = mk("sel-a", "Período A", estado.cmpA), [lB, sB] = mk("sel-b", "Período B", estado.cmpB);
  sA.addEventListener("change", () => { estado.cmpA = sA.value; ctx.aoMudar("h-comparar"); });
  sB.addEventListener("change", () => { estado.cmpB = sB.value; ctx.aoMudar("h-comparar"); });
  const ordenados = [...lista].sort((x, y) => y.exibicao.resultadoLiquido - x.exibicao.resultadoLiquido);
  const melhor = ordenados[0], pior = ordenados[ordenados.length - 1];
  const temDif = melhor.exibicao.resultadoLiquido !== pior.exibicao.resultadoLiquido;
  const c = A && B && A.id !== B.id ? compararPeriodos(A, B) : null;
  const trocar = h("button", { type: "button", class: "botao claro pequeno-botao", id: "trocar-ab", onclick: () => { [estado.cmpA, estado.cmpB] = [estado.cmpB, estado.cmpA]; ctx.aoMudar("h-comparar"); } }, "Trocar A e B");
  const melhorPior = h("button", { type: "button", class: "botao claro pequeno-botao", id: "melhor-pior", disabled: !temDif, onclick: () => { estado.cmpA = melhor.id; estado.cmpB = pior.id; ctx.aoMudar("h-comparar"); } }, "Comparar a melhor com a pior");

  const detalhe = visao === "ano" ? (() => { const a = analisarIntervalo(ctx.linhas, ctx.serie, lista[0].ini, lista[lista.length - 1].fim); return a.ok ? { ...a, rotulo: `${lista[0].ini.slice(0, 4)}, do início ao fim` } : null; })() : sel;

  return h("section", { "aria-labelledby": "h-analise", id: "analise" },
    cab,
    h("p", { class: "suave" }, "Veja o seu extrato por dia, semana, quinzena, mês ou ano e compare dois períodos para saber em qual foi melhor."),
    h("div", { id: "doll-guia" }, linhaDoBoneco({ tipo: "duvida", rotulo: `Boneco da dúvida: toque para aprender a analisar por ${NOME[visao]}`, convite: `Toque em mim e eu ensino a analisar por ${NOME[visao]}.`, conteudo: () => falaGuia(visao), humor: () => "duvida" })),
    radios,
    h("div", { class: "controles" },
      h("div", {}, h("label", { for: "sel-serie-p" }, "O que mostrar"), selSerie),
      visao === "ano" ? null : h("div", {}, h("label", { for: "sel-per" }, `Ver a conta de um${visao === "semana" || visao === "quinzena" ? "a" : ""} ${NOME[visao]}`), selPer)),
    h("p", { class: "pequeno suave", id: "janela-info" }, `Mostrando ${onde}. ${visao === "dia" || visao === "semana" ? "Para ver outro mês, troque o mês lá em cima." : ""}`),
    linhaDoBoneco({ tipo: "grafico", rotulo: "Boneco do gráfico: toque para ouvir a explicação dos números do gráfico de períodos", convite: "Toque em mim e eu explico os números deste gráfico.", conteudo: () => explicarAnalise(ctx, lista, S, visao, totalJanela.ok ? totalJanela : null), humor: () => "feliz" }),
    h("p", { class: "leitura-mes", role: "status", id: "leitura-per" }, `${sel.rotulo}: ${S.fmt(S.v(sel))}`),
    graficoPeriodos(lista, S, visao, visao === "ano" ? null : estado.pSel, escolher),
    h("div", { class: "navegar-mes", role: "group", "aria-label": "Trocar de período" },
      visao === "ano" ? null : [
        h("button", { type: "button", class: "botao claro", id: "per-ant", disabled: idx <= 0, onclick: () => escolher(lista[idx - 1].id) }, `← ${NOME[visao][0].toUpperCase() + NOME[visao].slice(1)} anterior`),
        h("button", { type: "button", class: "botao claro", id: "per-seg", disabled: idx >= lista.length - 1, onclick: () => escolher(lista[idx + 1].id) }, `Próxim${visao === "semana" || visao === "quinzena" ? "a" : "o"} ${NOME[visao]} →`)]),
    detalhe ? contaDoPeriodo(detalhe) : null,
    h("h3", { id: "h-comparar", tabindex: "-1" }, "Comparar dois períodos"),
    h("p", { class: "suave" }, visao === "ano" ? "No ano, compare dois meses." : `Escolha ${visao === "semana" || visao === "quinzena" ? "duas" : "dois"} ${NOME_PL[visao]} para ver onde foi melhor.`),
    h("div", { id: "doll-comparar" }, linhaDoBoneco({ tipo: "duvida", rotulo: "Boneco da dúvida: toque para aprender a comparar dois períodos", convite: "Toque em mim e eu ensino a comparar.", conteudo: () => falaComparar(A, B, c), humor: () => (c ? (c.melhor === "a" ? "feliz" : c.melhor === "b" ? "medio" : "feliz") : "duvida") })),
    h("div", { class: "controles" }, h("div", {}, lA, sA), h("div", {}, lB, sB)),
    h("div", { class: "navegar-mes" }, trocar, melhorPior),
    c ? h("div", { id: "resultado-comparacao" },
      h("div", { class: "veredito", role: "status" }, frasesComparacao(A, B, c).map((f) => h("p", {}, f))),
      quadroComparacao(A, B, c),
      c.partesFecham ? h("p", { class: "pequeno suave" }, `Conferência: ${brl(c.partes.cota, { sinal: true })} (cota) ${brl(c.partes.dolar, { sinal: true })} (dólar) ${brl(c.partes.custos, { sinal: true })} (custos) = ${brl(c.dif, { sinal: true })}.`) : null,
      c.ressalvas.length ? h("div", { class: "aviso", id: "avisos-comparacao" }, h("strong", {}, "Antes de concluir: "), h("ul", {}, c.ressalvas.map((r) => h("li", {}, r)))) : null)
      : h("p", { class: "aviso", id: "mesmo-periodo", role: "status" }, "Escolha dois períodos diferentes para comparar."));
}
