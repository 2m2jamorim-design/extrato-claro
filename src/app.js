// Interface. Toda a lógica de cálculo está em engine.js; aqui só se lê, mostra e exporta.
// Nada é escrito com innerHTML: todo texto entra por textContent (regra do estudo de segurança).
import {
  lerCotacoes, lerMovimentos, validarLivro, calcularExtrato, gerarFrases, verificarRastro, idsConhecidosDe,
  simular, reciboParaLinhas, reciboReconciliacao, composicaoSaldo, frasesComposicao, PARAMETROS_PADRAO, decimalParaInteiro,
  fmtCentavosBRL, fmtUSD, fmtCambio, nomeMes, exportarCSV, COLUNAS_MOVIMENTOS, variacaoDecimos, fmtDecimosPct, nCotas, avaliarSimulacao, REGUA, simularResgate,
} from "./engine.js";

import { h } from "./dom.js";
import { boneco, ligarFala, linhaDoBoneco, dandoVida, tocar } from "./bonecos.js";
import { iniciarAparencia } from "./aparencia.js";
import { atualizarAjudante } from "./ajudante.js";
import { iniciarCofre, paginaCofre, cofreAberto } from "./cofre.js";
import { lerCotacoesDiarias, validarDiarias, criarSerie } from "./periodos.js";
import { blocoAnalise, VISOES_VALIDAS } from "./analise.js";
import { iniciarIdioma, idiomaAtual } from "./i18n.js";

// Idioma antes da primeira tela: em inglês, o tradutor já está ligado quando as telas forem desenhadas.
await iniciarIdioma();

const NS = "http://www.w3.org/2000/svg";

// Anti-clickjacking: o GitHub Pages não deixa configurar o cabeçalho frame-ancestors; se alguém embutir este site em
// outra página, não mostramos nada (principalmente o cofre) e oferecemos abrir diretamente.
const EMBUTIDO = window.top !== window.self;
if (EMBUTIDO) {
  document.body.replaceChildren(h("main", { style: null }, h("h1", {}, "Abra o Saldo Explicado diretamente"), h("p", {}, "Por segurança, este site não funciona dentro de outra página."), h("a", { class: "botao", href: location.href, target: "_top", rel: "noopener" }, "Abrir em tela cheia")));
}
const principal = document.getElementById("principal");
const ajustes = document.getElementById("ajustes");
if (ajustes) iniciarAparencia(ajustes);

function s(tag, attrs = {}, ...filhos) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const f of filhos.flat()) if (f != null) el.append(f.nodeType ? f : document.createTextNode(String(f)));
  return el;
}

// ---------- dados ----------
const estado = { carregado: false, perfil: "ana", mes: "2025-12", nivel: "facil", serie: "resultado", periodo: "ano", visao: "quinzena", serieP: "resultado", pSel: null, cmpA: null, cmpB: null };
let D = null;

async function carregar() {
  const buscar = async (p, tipo = "text") => {
    const r = await fetch(p, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${p}: ${r.status}`);
    return tipo === "json" ? r.json() : r.text();
  };
  const [csvCot, csvMov, glossario, perfis, regras, csvDia] = await Promise.all([
    buscar("data/cotacoes.csv"), buscar("data/movimentos.csv"),
    buscar("data/glossario.json", "json"), buscar("data/perfis.json", "json"), buscar("data/regras.json", "json"),
    buscar("data/cotacoes_diarias.csv").catch(() => null),
  ]);
  const cotacoes = lerCotacoes(csvCot);
  const movimentos = lerMovimentos(csvMov);
  const valid = validarLivro(movimentos, cotacoes);
  const extratos = {};
  if (valid.ok) for (const p of perfis.perfis) extratos[p.id] = calcularExtrato(movimentos.filter((l) => l.perfil === p.id), cotacoes);
  // Cotações diárias (fictícias): só valem se passarem na conferência (datas seguidas e fim de mês igual à cotação mensal).
  let serieDiaria = null, errosDiarias = [];
  if (csvDia) { try { const dia = lerCotacoesDiarias(csvDia); errosDiarias = validarDiarias(dia, cotacoes); if (!errosDiarias.length) serieDiaria = criarSerie(dia); } catch (e) { errosDiarias = [String(e.message || e)]; } }
  D = { serieDiaria, errosDiarias, csvCot, csvMov, cotacoes, movimentos, glossario, perfis: perfis.perfis, regras, valid, extratos, conhecidos: idsConhecidosDe(movimentos, cotacoes) };
  estado.carregado = true;
}

// ---------- dados privados do cofre (só em memória, enquanto o cofre está aberto) ----------
function registrarPrivado(linhas) {
  limparPrivado();
  if (!linhas.length) return;
  D.perfis.push({ id: "meu", nome: "Meu cofre", descricao: "seus movimentos privados, calculados só neste aparelho", privado: true });
  D.movimentos.push(...linhas);
  D.extratos.meu = calcularExtrato(linhas, D.cotacoes);
  D.conhecidos = idsConhecidosDe(D.movimentos, D.cotacoes);
  renderizar();
}
function limparPrivado() {
  if (!D) return;
  const tinha = D.perfis.some((p) => p.privado);
  D.perfis = D.perfis.filter((p) => !p.privado);
  D.movimentos = D.movimentos.filter((l) => l.perfil !== "meu");
  delete D.extratos.meu;
  D.conhecidos = idsConhecidosDe(D.movimentos, D.cotacoes);
  if (estado.perfil === "meu") { estado.perfil = "ana"; if (location.hash.includes("perfil=meu")) { history.replaceState(null, "", "#/extrato"); estado.pediuMeuFechado = extrasLigados(); } }
  if (tinha) renderizar();
}

// ---------- componentes ----------
let seqAjuda = 0;
function ajuda(chave) {
  const t = D.glossario.termos[chave];
  if (!t) return { btn: null, painel: null };
  const id = "ajuda-" + ++seqAjuda;
  const painel = h("div", { id, class: "ajuda-painel", role: "note", hidden: true }, h("strong", {}, t.titulo + ": "), t.curto + " " + t.longo);
  const btn = h("button", { type: "button", class: "ajuda-btn", "aria-expanded": "false", "aria-controls": id, "aria-label": `O que é ${t.titulo}? Toque no boneco para ouvir a explicação.` }, boneco("duvida"));
  ligarFala(btn, painel);
  return { btn, painel };
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const abertos = [...document.querySelectorAll('.boneco-btn[aria-expanded="true"]')];
  if (!abertos.length) return;
  const ultimo = abertos[abertos.length - 1];
  ultimo.setAttribute("aria-expanded", "false");
  document.getElementById(ultimo.getAttribute("aria-controls")).hidden = true;
  ultimo.focus();
});

function cartao(titulo, chave, valor, sub, classeValor = "", extra = {}) {
  const a = ajuda(chave);
  const verGraf = extra.serie ? h("button", { type: "button", class: "ver-grafico" + (estado.serie === extra.serie ? " ativo" : ""), "aria-pressed": String(estado.serie === extra.serie), onclick: () => { estado.serie = extra.serie; atualizarHash(); atualizarExtrato("h-graf"); } }, estado.serie === extra.serie ? "No gráfico ↓" : "Ver no gráfico ↓") : null;
  return h("article", { class: "cartao" + (extra.serie && estado.serie === extra.serie ? " destacado" : "") },
    h("div", { class: "cab" }, h("h3", {}, titulo), a.btn),
    h("div", { class: "valor " + classeValor }, valor),
    h("div", { class: "sub" }, sub),
    extra.delta ? h("div", { class: "delta" }, extra.delta) : null,
    verGraf,
    a.painel);
}
/** Recarrega a página do extrato mantendo a rolagem; se vier um id, leva a tela até aquela seção. */
function atualizarExtrato(irPara) {
  const y = window.scrollY;
  renderizar();
  if (irPara) document.getElementById(irPara)?.scrollIntoView({ block: "start" });
  else window.scrollTo(0, y);
}
function selecionarMes(mes) { estado.mes = mes; atualizarHash(); atualizarExtrato(); }
const sinalClasse = (v) => (v > 0 ? "positivo" : v < 0 ? "negativo" : "");
const brl = (c, o) => fmtCentavosBRL(c, o);

/** O que o gráfico pode mostrar. v = valor do mês; fmt = como escrever; eixo = como escrever no eixo; linha = linha em vez de barras. */
const SERIES = {
  resultado: { rot: "Resultado líquido de cada mês", curto: "Resultado", v: (m) => m.exibicao.resultadoLiquido, fmt: (v) => brl(v, { sinal: true }), eixo: (v) => brl(v).replace("R$ ", ""), nota: "Valores em reais (R$). Barras para baixo e sinal − indicam resultado negativo no mês. A tabela abaixo traz os mesmos números." },
  saldo: { rot: "Saldo no fim de cada mês", curto: "Saldo", v: (m) => m.exibicao.saldoFinal, fmt: (v) => brl(v), eixo: (v) => brl(v).replace("R$ ", ""), nota: "Valores em reais (R$). Cada barra é o saldo no último dia do mês." },
  colocou: { rot: "O que você colocou em cada mês", curto: "Colocou", v: (m) => m.exibicao.entradas, fmt: (v) => brl(v), eixo: (v) => brl(v).replace("R$ ", ""), nota: "Valores em reais (R$): cotas compradas mais as taxas e tarifas de entrada." },
  retirou: { rot: "O que você retirou em cada mês", curto: "Retirou", v: (m) => m.exibicao.saidas, fmt: (v) => brl(v), eixo: (v) => brl(v).replace("R$ ", ""), nota: "Valores em reais (R$): o que saiu das cotas menos a tarifa de saída." },
  custos: { rot: "Custos de cada mês", curto: "Custos", v: (m) => m.exibicao.custos, fmt: (v) => brl(v), eixo: (v) => brl(v).replace("R$ ", ""), nota: "Valores em reais (R$): taxas de entrada, tarifas e cobranças avulsas." },
  cota: { rot: "Preço da cota no fim de cada mês", curto: "Cota", v: (m) => m.precoFim, fmt: (v) => fmtUSD(v), eixo: (v) => fmtUSD(v).replace("US$ ", ""), linha: true, nota: "Dólares americanos (US$) por cota, no último dia do mês." },
  dolar: { rot: "Dólar no fim de cada mês", curto: "Dólar", v: (m) => m.cambioFim, fmt: (v) => `R$ ${fmtCambio(v)}`, eixo: (v) => fmtCambio(v), linha: true, nota: "Reais (R$) por dólar, no último dia do mês." },
};
const PERIODOS = [["mes", "Só este mês"], ["tri", "3 meses até aqui"], ["ano", "Do início até aqui"]];
/** Meses que entram no período escolhido, sempre terminando no mês selecionado. */
function mesesDoPeriodo(meses, mes, periodo) {
  const i = Math.max(0, meses.findIndex((m) => m.mes === mes));
  const ini = periodo === "mes" ? i : periodo === "tri" ? Math.max(0, i - 2) : 0;
  return meses.slice(ini, i + 1);
}

function termoComAjuda(texto, chave) {
  const a = ajuda(chave);
  return h("span", {}, texto, " ", a.btn, a.painel);
}

// ---------- páginas ----------
/** As perguntas da tela inicial. Cada resposta é escrita em linguagem simples; os números vêm dos dados e das regras do projeto. */
function perguntasInicio() {
  const regra = (id) => D.regras.regras.find((r) => r.id === id);
  const cot = [...D.cotacoes].sort((a, b) => (a.mes < b.mes ? -1 : 1));
  const primeira = cot[0], ultima = cot[cot.length - 1];
  const reaisDeUmaCota = Math.floor((ultima.preco * ultima.cambio + 50) / 100);
  const custos = ["TAX-1.1", "TAX-2.1", "TAX-3.1", "CAM-1"].map(regra).filter(Boolean);
  return [
    { q: "Quanto eu tenho?", resp: [
      h("p", {}, "É o seu saldo no último dia do mês: quantas cotas você tem, vezes o preço de cada cota em dólar, vezes o valor do dólar naquele dia. O resultado vem em reais."),
      h("p", {}, "Ele pode mudar de um mês para o outro mesmo que você não faça nada, porque o preço da cota e o dólar mudam.")],
      link: ["Ver no meu extrato", "#/extrato"] },
    { q: "Quanto eu coloquei?", resp: [
      h("p", {}, "É o dinheiro que saiu do seu bolso no mês para comprar cotas, junto com os custos pagos na compra."),
      h("p", {}, "Colocar dinheiro aumenta o saldo, mas não é ganho: você já tinha esse dinheiro.")],
      link: ["Ver no meu extrato", "#/extrato?serie=colocou"] },
    { q: "Quanto eu retirei?", resp: [
      h("p", {}, "É o valor das cotas que você vendeu, já descontada a tarifa de saída."),
      h("p", {}, "Retirar diminui o saldo, mas não é perda: o dinheiro saiu das cotas e foi para você.")],
      link: ["Ver no meu extrato", "#/extrato?serie=retirou"] },
    { q: "O que mudou?", resp: [
      h("p", {}, "O extrato separa tudo o que mexeu no seu saldo no mês: o dinheiro que você colocou, o que retirou, quanto a cota subiu ou caiu, quanto o dólar subiu ou caiu e quanto foi de custos."),
      h("p", {}, "Somando as partes, a conta fecha ao centavo.")],
      link: ["Ver no meu extrato", "#/extrato"] },
    { q: "Quanto isso custou?", resp: [
      h("p", {}, "Estes são os custos desta demonstração:"),
      h("ul", {}, custos.map((r) => h("li", {}, h("strong", {}, r.titulo + ": "), r.texto)))],
      link: ["Ver os custos no meu extrato", "#/extrato?serie=custos"] },
    { q: "Quanto custa uma cota?", resp: [
      h("p", {}, `Na primeira cotação desta demonstração (${nomeMes(primeira.mes)}), 1 cota valia ${fmtUSD(primeira.preco)}. Na última (${nomeMes(ultima.mes)}), valia ${fmtUSD(ultima.preco)}, cerca de ${brl(reaisDeUmaCota)} com o dólar a R$ ${fmtCambio(ultima.cambio)}.`),
      h("p", {}, "Além do preço da cota, a compra paga a taxa de entrada e a tarifa fixa. E só se compram cotas inteiras.")],
      link: ["Simular uma entrada", "#/simule"] },
    { q: "O que é uma cota?", resp: [
      h("p", {}, "Uma cota é uma fatia pequena do fundo, com preço em dólar. Quando o preço sobe, as suas cotas valem mais; quando cai, valem menos."),
      h("p", {}, "Só dá para comprar cotas inteiras. O dinheiro que não completa uma cota fica de sobra: não vira cota e não é custo.")],
      link: ["Ver quantas cotas eu levo", "#/simule"] },
    { q: "Quando posso retirar?", resp: [
      h("p", {}, "Cada cota comprada precisa esperar 30 dias antes de poder ser retirada. A contagem vale para cada compra e continua valendo se a retirada cair em outro mês."),
      h("p", {}, "As cotas que você já tinha no começo do extrato não têm essa espera.")],
      link: ["Ver um exemplo com retiradas (Carla)", "#/extrato?perfil=carla"] },
    { q: "Por que o saldo muda se eu não fiz nada?", resp: [
      h("p", {}, "Porque o saldo é calculado todo mês com o preço da cota e o dólar daquele dia. Se a cota sobe, o saldo sobe. Se o dólar cai, o saldo em reais cai, mesmo com a cota parada."),
      h("p", {}, "O extrato mostra cada parte separada, para você saber o que foi do mercado e o que foi movimento seu.")],
      link: ["Ver o exemplo do Bruno, que só mantém", "#/extrato?perfil=bruno"] },
    // As três abaixo vieram de perguntas de pessoas que olharam o site (03/12/2026).
    { q: "Posso investir por aqui?", resp: [
      h("p", {}, "Não. Este site não compra nem vende cotas, não pede conta e não recebe dinheiro. É uma demonstração com dados inventados."),
      h("p", {}, "Ele mostra como um extrato pode explicar um investimento feito numa corretora: quanto você tem, o que mudou e por quê.")],
      link: ["Ver um extrato de exemplo", "#/extrato"] },
    { q: "Quem atualiza o meu extrato?", resp: [
      h("p", {}, "Numa versão de verdade, quem manda os números é a instituição onde você investe: as compras, as retiradas, as taxas e as cotações. O extrato só organiza e explica, e mostra de qual linha veio cada número."),
      h("p", {}, "Aqui os dados são fictícios e fixos: ninguém atualiza, e nada seu é enviado.")],
      link: ["Ver de onde vem cada número", "#/extrato"] },
    { q: "Dá para ganhar dinheiro com isso?", resp: [
      h("p", {}, "O site não faz o dinheiro render e não promete ganho. Ele explica o que aconteceu com o dinheiro, mês a mês."),
      h("p", {}, "Investimento em cotas em dólar pode subir e pode cair: nos exemplos há meses negativos, como abril de 2025 da Ana. Isto não é recomendação de investimento.")],
      link: ["Ver um mês negativo explicado", "#/extrato?perfil=ana&mes=2025-04"] },
  ];
}

function paginaInicio() {
  const itens = perguntasInicio().map(({ q, resp, link }, i) => {
    const id = "pergunta-" + i;
    const painel = h("div", { id, class: "resposta", role: "region", "aria-labelledby": id + "-b", hidden: true }, resp, link ? h("p", {}, h("a", { href: link[1] }, link[0] + " →")) : null);
    const mais = h("span", { class: "mais", "aria-hidden": "true" }, "+");
    const btn = h("button", { type: "button", class: "pergunta", id: id + "-b", "aria-expanded": "false", "aria-controls": id }, h("span", {}, q), mais);
    btn.addEventListener("click", () => {
      const abre = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(abre));
      painel.hidden = !abre;
      mais.textContent = abre ? "−" : "+";
    });
    return h("li", {}, btn, painel);
  });
  return h("div", {},
    h("section", { "aria-labelledby": "h-duvidas" },
      h("h1", { id: "h-duvidas" }, "Tire suas dúvidas"),
      h("p", { class: "suave" }, "Estes são os três ajudantes do Saldo Explicado. Passe o mouse (ou toque) em um deles para saber o que ele faz."),
      ajudantesInicio(),
      h("h2", { id: "h-perguntas" }, "Perguntas que as pessoas mais fazem"),
      h("p", { class: "suave" }, "Toque em uma pergunta para ver a resposta."),
      h("ul", { class: "perguntas" }, itens),
      h("div", { class: "dica-cota" }, h("p", {}, h("strong", {}, "Quer saber se pode confiar nestes números? "), "Mostramos de onde eles vêm e como conferimos cada conta."), h("a", { class: "botao claro", href: "#/confianca" }, "Por que confiar?"))));
}

/** Os três bonecos da tela Início: sempre se mexendo, dizem o que fazem ao passar o mouse ou ao receber o foco, e explicam melhor ao clicar. */
function ajudantesInicio() {
  const lista = [
    { tipo: "duvida", nome: "Boneco da dúvida", dica: "Eu tiro as suas dúvidas: explico cada palavra e ensino a analisar o extrato por dia, semana, quinzena, mês e ano.",
      fala: ["Eu apareço ao lado das palavras difíceis e dos números. Toque em mim e eu explico em frases curtas.", "Também ensino, passo a passo, como analisar o seu extrato por dia, por semana, por quinzena, por mês e por ano, e como comparar dois períodos."],
      link: ["Ver no meu extrato", "#/extrato"], humor: "duvida" },
    { tipo: "grafico", nome: "Boneco do gráfico", dica: "Eu explico os números do gráfico: o maior, o menor, quanto deu no total e o que cada barra quer dizer.",
      fala: ["Eu fico junto dos gráficos. Toque em mim e eu digo o que cada barra mostra, qual período foi o maior e qual foi o menor.", "Eu só explico o que o gráfico mostra, com os números dele. Não digo o que você deve fazer."],
      link: ["Ver os gráficos no meu extrato", "#/extrato"], humor: "feliz" },
    { tipo: "dinheiro", nome: "Boneco do dinheiro", dica: "Eu digo se a sua simulação está boa ou não e explico por quê: quanto vai para custos e quanto sobra.",
      fala: ["Eu fico na tela Simule. Depois que você simula uma entrada, toque em mim: eu digo se o custo está baixo, médio ou alto e por quê.", "Eu falo só de custo e de sobra. Não digo se o investimento vai render."],
      link: ["Ir para o Simule", "#/simule"], humor: "feliz" },
  ];
  const padrao = "Passe o mouse ou toque em um boneco para ouvir o que ele diz.";
  const dica = h("p", { class: "ajudantes-dica", id: "ajudantes-dica", "aria-live": "polite" }, padrao);
  const itens = lista.map((a, i) => {
    const painel = h("div", { id: "ajudante-fala-" + i, class: "balao", role: "region", "aria-label": a.nome, hidden: true });
    const sv = boneco(a.tipo);
    const btn = h("button", { type: "button", class: "boneco-btn grande ajudante-btn", id: "ajudante-btn-" + i, "aria-expanded": "false", "aria-controls": painel.id, "aria-label": `${a.nome}: ${a.dica}` }, sv);
    ligarFala(btn, painel, { aoAbrir: () => [h("p", {}, h("strong", {}, a.nome + ". ")), ...a.fala.map((x) => h("p", {}, x)), h("p", {}, h("a", { class: "botao claro", href: a.link[1] }, a.link[0] + " →"))], humor: () => a.humor });
    const mostrar = () => { dica.replaceChildren(h("strong", {}, a.nome + ": "), a.dica); dica.dataset.i = String(i); tocar(sv, "pulo"); };
    const limpar = () => { if (!document.querySelector(".ajudante-btn:hover, .ajudante-btn:focus-visible")) { dica.textContent = padrao; delete dica.dataset.i; } };
    btn.addEventListener("mouseenter", mostrar); btn.addEventListener("focus", () => { if (btn.matches(":focus-visible")) mostrar(); });
    btn.addEventListener("mouseleave", () => setTimeout(limpar, 0)); btn.addEventListener("blur", () => setTimeout(limpar, 0));
    btn.addEventListener("click", () => { dica.replaceChildren(h("strong", {}, a.nome + ": "), a.dica); dica.dataset.i = String(i); });
    dandoVida(sv, a.tipo);
    return { li: h("li", { class: "ajudante" }, btn, h("span", { class: "ajudante-nome" }, a.nome)), painel };
  });
  return h("div", { class: "ajudantes-bloco" },
    h("ul", { class: "ajudantes" }, itens.map((x) => x.li)),
    dica,
    itens.map((x) => x.painel));
}

function ligar(selectPerfil, selectMes) {
  selectPerfil.addEventListener("change", () => { if (!selectPerfil.value) return; estado.perfil = selectPerfil.value; atualizarHash(); atualizarExtrato(); });
  selectMes.addEventListener("change", () => selecionarMes(selectMes.value));
}
function atualizarHash() {
  const extra = `&visao=${estado.visao}` + (estado.pSel ? `&sel=${estado.pSel}` : "") + (estado.cmpA ? `&a=${estado.cmpA}` : "") + (estado.cmpB ? `&b=${estado.cmpB}` : "");
  history.replaceState(null, "", `#/extrato?perfil=${estado.perfil}&mes=${estado.mes}&serie=${estado.serie}&periodo=${estado.periodo}${extra}`);
}

function paginaExtrato() {
  if (!D.valid.ok) {
    return h("div", { class: "caixa-erro", role: "alert" }, h("strong", {}, "Não foi possível calcular."), " Os dados de origem têm problemas e, por segurança, nenhum extrato é mostrado:", h("ul", {}, D.valid.erros.map((e) => h("li", {}, e))));
  }
  const r = D.extratos[estado.perfil];
  const selPerfil = h("select", { id: "sel-perfil" }, D.perfis.map((p) => h("option", { value: p.id, selected: p.id === estado.perfil }, p.nome)));
  const mesesDisp = D.cotacoes.map((c) => c.mes).sort().slice(1);
  if (!mesesDisp.includes(estado.mes)) estado.mes = mesesDisp[mesesDisp.length - 1];
  const selMes = h("select", { id: "sel-mes" }, mesesDisp.map((m) => h("option", { value: m, selected: m === estado.mes }, nomeMes(m))));
  ligar(selPerfil, selMes);
  const perfilInfo = D.perfis.find((p) => p.id === estado.perfil);
  const topo = h("div", {},
    h("h1", {}, "Meu extrato"),
    estado.pediuMeuFechado ? h("div", { class: "aviso", role: "status" }, "Você abriu um link para o seu extrato privado, mas o cofre está fechado. Abra o cofre em ", h("a", { href: "#/cofre" }, "Meu cofre"), " para ver. Enquanto isso, está aparecendo a pessoa fictícia Ana.") : null,
    h("div", { class: "controles filtros" },
      h("div", {}, h("label", { for: "sel-perfil" }, "Investidor"), selPerfil),
      h("div", {}, h("label", { for: "sel-mes" }, "Mês"), selMes)),
    h("p", { class: "suave" }, perfilInfo.privado ? `${perfilInfo.nome}: ${perfilInfo.descricao}` : `${perfilInfo.nome} (pessoa fictícia): ${perfilInfo.descricao}`),
    h("div", { class: "navegar-mes", role: "group", "aria-label": "Trocar de mês" },
      h("button", { type: "button", class: "botao claro", id: "mes-ant", disabled: mesesDisp.indexOf(estado.mes) <= 0, onclick: () => selecionarMes(mesesDisp[mesesDisp.indexOf(estado.mes) - 1]) }, "← Mês anterior"),
      h("button", { type: "button", class: "botao claro", id: "mes-seg", disabled: mesesDisp.indexOf(estado.mes) >= mesesDisp.length - 1, onclick: () => selecionarMes(mesesDisp[mesesDisp.indexOf(estado.mes) + 1]) }, "Próximo mês →")));
  if (!r.ok) return h("div", {}, topo, h("div", { class: "caixa-erro", role: "alert" }, h("strong", {}, "Não foi possível calcular. "), r.erro));
  const m = r.meses.find((x) => x.mes === estado.mes);
  const idx = r.meses.findIndex((x) => x.mes === estado.mes);
  const anterior = idx > 0 ? r.meses[idx - 1] : null;
  const periodoMeses = mesesDoPeriodo(r.meses, estado.mes, estado.periodo);
  return h("div", {}, topo, blocoCinco(m, anterior), blocoPeriodo(periodoMeses), blocoGrafico(r.meses, periodoMeses), blocoAnalise({ estado, linhas: D.movimentos.filter((l) => l.perfil === estado.perfil), serie: D.serieDiaria, mesesDisp, aoMudar: (irPara) => { atualizarHash(); atualizarExtrato(irPara); } }), blocoMercado(m, anterior), blocoReconciliacao(m), blocoFrases(m), blocoComposicao(periodoMeses), blocoTabela(r.meses), blocoConta(m), blocoLinhas(m), blocoExportar(r.meses));
}

function blocoCinco(m, ant) {
  const e = m.exibicao;
  const vs = (atual, antes, { pct = false, sinal = false } = {}) => {
    if (!ant) return "Primeiro mês do extrato: não há mês anterior para comparar.";
    const dif = atual - antes;
    const parte = dif === 0 ? "igual" : brl(dif, { sinal: true });
    void pct; void sinal;
    return `Mês anterior: ${brl(antes)} · ${parte}`;
  };
  const a = ant?.exibicao;
  return h("section", { "aria-labelledby": "h-cinco" },
    h("h2", { id: "h-cinco" }, `${nomeMes(m.mes)[0].toUpperCase() + nomeMes(m.mes).slice(1)} em cinco respostas`),
    h("p", { class: "pequeno suave" }, "Toque em “Ver no gráfico” para acompanhar qualquer um destes números mês a mês."),
    h("div", { class: "cartoes cinco" },
      cartao("Quanto eu tenho?", "saldo_final", brl(e.saldoFinal), `${nCotas(m.qtdFinal)} × ${fmtUSD(m.precoFim)} = ${fmtUSD(m.qtdFinal * m.precoFim)}, a R$ ${fmtCambio(m.cambioFim)} por dólar (cotação do fim do mês)`, "", { serie: "saldo", delta: vs(e.saldoFinal, a?.saldoFinal, { pct: true }) }),
      cartao("Quanto eu coloquei?", "aporte", brl(e.entradas), m.ids.aportes.length || e.custosEntrada ? `${brl(e.aportes)} em cotas + ${brl(e.custosEntrada)} de custos` : "Nenhum aporte neste mês", "", { serie: "colocou", delta: vs(e.entradas, a?.entradas) }),
      cartao("Quanto eu retirei?", "resgate", brl(e.saidas), m.ids.resgates.length ? `${brl(e.resgatesBrutos)} em cotas − ${brl(e.custosSaida)} de tarifa` : "Nenhum resgate neste mês", "", { serie: "retirou", delta: vs(e.saidas, a?.saidas) }),
      cartao("O que mudou?", "resultado_liquido", brl(e.resultadoLiquido, { sinal: true }), `${e.resultadoLiquido > 0 ? "O mês foi positivo" : e.resultadoLiquido < 0 ? "O mês foi negativo" : "O mês ficou no zero a zero"}, sem contar o que você colocou ou retirou. Cota ${brl(e.efeitoAtivo, { sinal: true })} · dólar ${brl(e.efeitoCambio, { sinal: true })} · custos − ${brl(e.custos)}`, sinalClasse(e.resultadoLiquido), { serie: "resultado", delta: vs(e.resultadoLiquido, a?.resultadoLiquido) }),
      cartao("Quanto isso custou?", "custos", brl(e.custos), e.custos ? "Tarifas e taxas do mês" : "Sem custos neste mês", "", { serie: "custos", delta: vs(e.custos, a?.custos) })));
}

function blocoReconciliacao(m) {
  const e = m.exibicao;
  const linha = (rot, v, chave, classe = "") => h("tr", { class: classe }, h("td", {}, chave ? termoComAjuda(rot, chave) : rot), h("td", {}, v));
  return h("section", { "aria-labelledby": "h-rec" },
    h("h2", { id: "h-rec" }, "A conta fecha?"),
    h("p", { class: "suave" }, "Antes de qualquer gráfico, conferimos que o saldo inicial, o que entrou, o que saiu e o resultado levam exatamente ao saldo final."),
    h("table", { class: "recon" },
      h("caption", {}, `A conta de ${nomeMes(m.mes)} (em reais)`),
      h("tbody", {},
        linha("Saldo no início do mês", brl(e.saldoInicial), "saldo_inicial"),
        linha("+ O que você colocou", brl(e.entradas), "aporte"),
        linha("− O que você retirou", brl(e.saidas), "resgate"),
        linha("± Resultado líquido do mês", brl(e.resultadoLiquido, { sinal: true }), "resultado_liquido"),
        e.ajuste !== 0 ? linha("± Ajuste de arredondamento", brl(e.ajuste, { sinal: true })) : null,
        linha("= Saldo no fim do mês", brl(e.saldoFinal), "saldo_final", "total"))),
    h("p", { class: "selo-ok", role: "status" }, "✓ A conta fecha", e.ajuste !== 0 ? ` (com ${brl(Math.abs(e.ajuste))} de ajuste de arredondamento, mostrado acima)` : " ao centavo"));
}

function blocoFrases(m) {
  const frases = gerarFrases(m);
  const itens = frases.map((f) => {
    const v = verificarRastro(f, D.conhecidos);
    if (!v.ok) return h("li", {}, h("em", {}, "Não foi possível confirmar a origem desta informação, por isso ela não é mostrada."), h("span", { class: "fonte" }, `Origem não encontrada: ${v.ausentes.join(", ")}`));
    const fontes = [...new Set(f.fontes.map((x) => x.replace(/^abertura\//, "")))].filter((x) => x !== "mes-anterior");
    return h("li", {}, f.texto, h("span", { class: "fonte" }, fontes.length ? ["Linhas de origem: ", fontes.map((x, i) => [i ? ", " : "", h("code", {}, x)])] : "Sem linhas de origem: não houve movimentos."));
  });
  return h("section", { "aria-labelledby": "h-frases" }, h("h2", { id: "h-frases" }, "Em palavras"), h("ul", { class: "frases" }, itens));
}

function blocoGrafico(meses, periodoMeses) {
  const serie = h("select", { id: "sel-serie" }, Object.entries(SERIES).map(([k, x]) => h("option", { value: k, selected: k === estado.serie }, x.rot)));
  serie.addEventListener("change", () => { estado.serie = serie.value; atualizarHash(); atualizarExtrato(); });
  const S = SERIES[estado.serie];
  const sel = meses.find((m) => m.mes === estado.mes);
  const noMes = h("p", { class: "leitura-mes", role: "status" }, `${nomeMes(estado.mes)}: ${S.fmt(S.v(sel))}`);
  return h("section", { "aria-labelledby": "h-graf" }, h("h2", { id: "h-graf", tabindex: "-1" }, "Os 12 meses"),
    h("p", { class: "pequeno suave" }, "Toque numa coluna para ver aquele mês em todo o extrato. A faixa clara marca o período escolhido lá em cima."),
    h("div", { class: "controles" }, h("div", {}, h("label", { for: "sel-serie" }, "O que mostrar"), serie)),
    h("div", { id: "doll-grafico" }, linhaDoBoneco({ tipo: "grafico", rotulo: "Boneco do gráfico: toque para ouvir a explicação dos números do gráfico", convite: "Toque em mim e eu explico os números deste gráfico.", conteudo: () => explicarGrafico(meses, periodoMeses), humor: () => "feliz" })),
    noMes,
    grafico(meses, estado.serie, periodoMeses),
    h("p", { class: "pequeno suave" }, S.nota));
}

/** O que o boneco do gráfico diz. Todo número vem da própria série desenhada; nada é estimado. */
function explicarGrafico(meses, periodoMeses) {
  const S = SERIES[estado.serie];
  const valores = meses.map((m) => ({ mes: m.mes, v: S.v(m) }));
  const maior = valores.reduce((a, b) => (b.v > a.v ? b : a)), menor = valores.reduce((a, b) => (b.v < a.v ? b : a));
  const idx = meses.findIndex((m) => m.mes === estado.mes), atual = valores[idx], ant = idx > 0 ? valores[idx - 1] : null;
  const como = {
    resultado: "Cada barra é o que o mês deu depois dos custos. Barra para cima: ganho. Barra para baixo: perda. O dinheiro que você colocou ou retirou não entra aqui.",
    saldo: "Cada barra é quanto você tinha no último dia do mês. Ela sobe quando você coloca dinheiro ou quando a cota e o dólar sobem, e cai quando você retira ou quando eles caem.",
    colocou: "Cada barra é o dinheiro que saiu do seu bolso naquele mês para comprar cotas, com os custos pagos junto. Mês sem barra: você não colocou nada.",
    retirou: "Cada barra é o que você retirou naquele mês, já sem a tarifa de saída. Mês sem barra: nenhuma retirada.",
    custos: "Cada barra é o que você pagou em taxas e tarifas naquele mês. Mês sem barra: nenhum custo.",
    cota: "A linha mostra o preço de uma cota, em dólar, no fim de cada mês. Quando a linha sobe, as suas cotas valem mais.",
    dolar: "A linha mostra quantos reais valia um dólar no fim de cada mês. Quando o dólar sobe, o seu saldo em reais sobe, mesmo que a cota fique parada.",
  }[estado.serie];
  const partes = [h("p", {}, h("strong", {}, S.rot + ". "), como)];
  if (maior.v === menor.v) partes.push(h("p", {}, `Nestes 12 meses o valor é sempre ${S.fmt(maior.v)}.`));
  else partes.push(h("p", {}, `O maior valor foi em ${nomeMes(maior.mes)} (${S.fmt(maior.v)}) e o menor em ${nomeMes(menor.mes)} (${S.fmt(menor.v)}).`));
  const fmtDif = (v) => (estado.serie === "cota" ? fmtUSD(v) : estado.serie === "dolar" ? "R$ " + fmtCambio(v) : brl(v));
  let nota = `Em ${nomeMes(atual.mes)}, o valor é ${S.fmt(atual.v)}`;
  if (ant) {
    const d = atual.v - ant.v;
    nota += d === 0 ? `, igual ao mês anterior (${nomeMes(ant.mes)}).` : `, ${d > 0 ? "acima" : "abaixo"} do mês anterior (${nomeMes(ant.mes)}) em ${fmtDif(Math.abs(d))}.`;
  } else nota += ". É o primeiro mês do extrato, então não há mês anterior para comparar.";
  partes.push(h("p", {}, nota));
  if (periodoMeses.length > 1) {
    const vs = periodoMeses.map(S.v);
    if (["resultado", "colocou", "retirou", "custos"].includes(estado.serie)) partes.push(h("p", {}, `Somando os ${periodoMeses.length} meses do período marcado no gráfico (até ${nomeMes(estado.mes)}), dá ${S.fmt(vs.reduce((a, b) => a + b, 0))}.`));
    else partes.push(h("p", {}, `No período marcado (${nomeMes(periodoMeses[0].mes)} a ${nomeMes(estado.mes)}), o valor foi de ${S.fmt(vs[0])} para ${S.fmt(vs[vs.length - 1])}.`));
  }
  partes.push(h("p", { class: "pequeno suave" }, "Trocou o mês ou o gráfico? Toque em mim de novo e eu explico com os números novos."));
  return partes;
}

function grafico(meses, chave, periodoMeses = []) {
  const S = SERIES[chave];
  const estreito = window.innerWidth < 600; // no celular o desenho usa o tamanho real da tela, para as letras não encolherem
  const L = estreito ? 340 : 720, A = estreito ? 250 : 280, mE = estreito ? 68 : 56, mD = 12, mT = 22, mB = 38;
  const valores = meses.map(S.v);
  let max = Math.max(...valores), min = Math.min(...valores);
  if (S.linha) { const folga = Math.max(1, Math.round((max - min) * 0.15)); max += folga; min -= folga; }
  else { max = Math.max(0, max); min = Math.min(0, min); }
  const faixa = max - min || 1;
  const y = (v) => mT + ((max - v) / faixa) * (A - mT - mB);
  const largura = (L - mE - mD) / meses.length;
  const resumo = `${S.rot}, de ${nomeMes(meses[0].mes)} a ${nomeMes(meses[meses.length - 1].mes)}. Cada coluna é um botão: ative para ver aquele mês. Os valores exatos estão na tabela logo abaixo.`;
  const g = s("svg", { class: "grafico", viewBox: `0 0 ${L} ${A}`, role: "group", "aria-label": resumo });
  g.append(s("title", {}, S.rot));
  const noPeriodo = new Set(periodoMeses.map((m) => m.mes));
  meses.forEach((m, i) => { if (noPeriodo.has(m.mes) && periodoMeses.length > 1) g.append(s("rect", { class: "faixa-periodo", x: mE + i * largura, y: mT - 6, width: largura, height: A - mT - mB + 6 })); });
  for (const t of [max, 0, min].filter((v, i, a) => a.indexOf(v) === i && (S.linha ? v !== 0 : true))) {
    g.append(s("line", { class: "eixo", x1: mE, x2: L - mD, y1: y(t), y2: y(t) }));
    g.append(s("text", { x: mE - 6, y: y(t) + 4, "text-anchor": "end" }, S.eixo(t)));
  }
  if (S.linha) {
    g.append(s("polyline", { class: "linha-serie", points: meses.map((m, i) => `${mE + i * largura + largura / 2},${y(valores[i])}`).join(" ") }));
  }
  meses.forEach((m, i) => {
    const v = valores[i], selecionado = m.mes === estado.mes;
    const x = mE + i * largura + largura * 0.15, w = largura * 0.7;
    if (S.linha) {
      g.append(s("circle", { class: "ponto" + (selecionado ? " selecionado" : ""), cx: mE + i * largura + largura / 2, cy: y(v), r: selecionado ? 6 : 3.5 }));
    } else {
      const top = Math.min(y(v), y(0)), alt = Math.max(Math.abs(y(v) - y(0)), 1);
      const cls = chave === "resultado" ? (v < 0 ? "barra-neg" : "barra-pos") : "barra-neutra";
      g.append(s("rect", { class: cls + (selecionado ? " selecionado" : ""), x, y: top, width: w, height: alt }));
    }
    const rotulo = nomeMes(m.mes).slice(0, 3);
    g.append(s("text", { x: x + w / 2, y: A - 20, "text-anchor": "middle", class: selecionado ? "mes-sel" : "" }, rotulo));
    if (i === 0 || m.mes.endsWith("-01")) g.append(s("text", { x: x + w / 2, y: A - 7, "text-anchor": "middle" }, m.mes.slice(0, 4)));
    // área de toque da coluna inteira (fácil de acertar com o dedo e com o teclado)
    const hit = s("rect", { class: "hit", id: `col-${m.mes}`, x: mE + i * largura, y: mT - 6, width: largura, height: A - mT - mB + 6 + 30, tabindex: "0", role: "button", "aria-pressed": String(selecionado), "aria-label": `${nomeMes(m.mes)}: ${S.fmt(v)}. Ver este mês` }, s("title", {}, `${nomeMes(m.mes)}: ${S.fmt(v)}`));
    hit.addEventListener("click", () => selecionarMes(m.mes));
    hit.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); selecionarMes(m.mes); } });
    g.append(hit);
  });
  return g;
}

/** Cota e dólar: de onde vêm o "efeito do ativo" e o "efeito do câmbio" do mês, com números do próprio mês. */
function blocoMercado(m, ant) {
  const e = m.exibicao;
  const linha = (rot, de, para, fmt, d) => h("tr", {}, h("th", { scope: "row" }, rot), h("td", {}, fmt(de)), h("td", {}, fmt(para)), h("td", {}, d === null ? "—" : fmtDecimosPct(d)));
  return h("section", { "aria-labelledby": "h-merc" },
    h("h2", { id: "h-merc" }, "O que mexeu: a cota, o dólar e a quantidade"),
    h("p", { class: "suave" }, `Em ${nomeMes(m.mes)}, o efeito da cota foi ${brl(e.efeitoAtivo, { sinal: true })} e o do dólar foi ${brl(e.efeitoCambio, { sinal: true })}. Aqui estão os números de onde eles vêm:`),
    h("div", { class: "rolagem" }, h("table", { class: "passos mercado" },
      h("caption", {}, `Do início ao fim de ${nomeMes(m.mes)}`),
      h("thead", {}, h("tr", {}, ["", "Início do mês", "Fim do mês", "Variação"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {},
        linha("Preço da cota", m.precoIni, m.precoFim, (v) => fmtUSD(v), variacaoDecimos(m.precoFim, m.precoIni)),
        linha("Dólar (R$ por US$)", m.cambioIni, m.cambioFim, (v) => `R$ ${fmtCambio(v)}`, variacaoDecimos(m.cambioFim, m.cambioIni)),
        linha("Cotas que você tem", m.qtdInicial, m.qtdFinal, (v) => String(v), variacaoDecimos(m.qtdFinal, m.qtdInicial))))),
    h("p", { class: "pequeno suave" }, ant ? "Para ver a cota ou o dólar em todos os meses, escolha “Cota” ou “Dólar” em “O que mostrar”, no gráfico acima." : "Primeiro mês: o início do mês é a posição de abertura."));
}

function seletorPeriodo() {
  return h("fieldset", { class: "segmentos periodo" }, h("legend", {}, "Quantos meses somar nos blocos abaixo"),
    PERIODOS.map(([v, rot]) => h("label", {}, h("input", { type: "radio", name: "periodo", value: v, checked: v === estado.periodo, onchange: () => { estado.periodo = v; atualizarHash(); atualizarExtrato("h-per"); } }), h("span", {}, rot))));
}

/** Soma do período escolhido (Só este mês, 3 meses ou do início até aqui). Só aparece quando há mais de um mês. */
function blocoPeriodo(meses) {
  if (meses.length < 2) {
    return h("section", { "aria-labelledby": "h-per" }, h("h2", { id: "h-per", tabindex: "-1" }, "Somando vários meses"), seletorPeriodo(),
      h("p", { class: "suave" }, "Escolha “3 meses até aqui” ou “Do início até aqui” lá em cima para ver quanto você colocou, retirou, pagou de custos e quanto o saldo variou no período."));
  }
  const c = composicaoSaldo(meses);
  if (!c.ok) return h("section", {}, h("h2", {}, "Somando vários meses"), h("div", { class: "caixa-erro", role: "alert" }, c.erro));
  const e = c.exibicao, t = c.totais;
  const resultado = e.ativo + e.cambio - e.custos;
  const variacao = e.saldoFinal - e.saldoInicial;
  const custoPor100 = e.entradas > 0 ? Math.round((e.custos * 10000) / e.entradas) : null; // centavos para cada R$ 100,00 colocados
  void t;
  const item = (rot, v, sub, classe = "") => h("article", { class: "cartao" }, h("div", { class: "cab" }, h("h3", {}, rot)), h("div", { class: "valor " + classe }, v), h("div", { class: "sub" }, sub));
  return h("section", { "aria-labelledby": "h-per" },
    h("h2", { id: "h-per", tabindex: "-1" }, `Somando ${meses.length} meses: ${nomeMes(c.primeiroMes)} a ${nomeMes(c.ultimoMes)}`), seletorPeriodo(),
    h("div", { class: "cartoes soma" },
      item("Você colocou", brl(e.entradas), `Somando os ${meses.length} meses`),
      item("Você retirou", brl(e.saidas), e.saidas ? "Somando os meses com resgate" : "Nenhum resgate no período"),
      item("Resultado do período", brl(resultado, { sinal: true }), `Cota ${brl(e.ativo, { sinal: true })} · dólar ${brl(e.cambio, { sinal: true })} · custos − ${brl(e.custos)}`, sinalClasse(resultado)),
      item("Custos do período", brl(e.custos), custoPor100 === null ? "Sem aportes no período" : `Cerca de ${brl(custoPor100)} para cada R$ 100,00 colocados`),
      item("Saldo no fim", brl(e.saldoFinal), `Variou ${brl(variacao, { sinal: true })} desde ${brl(e.saldoInicial)}. Inclui o que você colocou: não é ganho.`)));
}

function blocoComposicao(meses) {
  const c = composicaoSaldo(meses);
  if (!c.ok) return h("section", {}, h("h2", {}, "De onde vem o seu saldo?"), h("div", { class: "caixa-erro", role: "alert" }, c.erro));
  const e = c.exibicao;
  const itens = [
    { nome: "Você já tinha", v: e.saldoInicial, tipo: "total" },
    { nome: "Você colocou", v: e.entradas, tipo: "mais" },
    { nome: "Você retirou", v: -e.saidas, tipo: "menos" },
    { nome: "A cota mexeu", v: e.ativo, tipo: e.ativo < 0 ? "menos" : "mais" },
    { nome: "O dólar mexeu", v: e.cambio, tipo: e.cambio < 0 ? "menos" : "mais" },
    { nome: "Custos", v: -e.custos, tipo: "menos" },
  ];
  if (e.ajuste !== 0) itens.push({ nome: "Ajuste de arredondamento", v: e.ajuste, tipo: e.ajuste < 0 ? "menos" : "mais" });
  itens.push({ nome: "Saldo final", v: e.saldoFinal, tipo: "total" });
  // posições acumuladas (cascata)
  let acum = 0; const pos = itens.map((it) => { const ini = it.tipo === "total" ? 0 : acum; const fim = it.tipo === "total" ? it.v : acum + it.v; if (it.tipo !== "total") acum = fim; else acum = it.v; return { ...it, ini, fim }; });
  const max = Math.max(0, ...pos.flatMap((p) => [p.ini, p.fim])), min = Math.min(0, ...pos.flatMap((p) => [p.ini, p.fim]));
  const faixa = max - min || 1;
  const estreito = window.innerWidth < 600;
  const L = estreito ? 340 : 720, linhaH = 34, mE = estreito ? 98 : 150, mD = estreito ? 84 : 110, A = pos.length * linhaH + 12;
  const x = (v) => mE + ((v - min) / faixa) * (L - mE - mD);
  const g = s("svg", { class: "grafico", viewBox: `0 0 ${L} ${A}`, role: "img", "aria-label": `Como o saldo de ${brl(e.saldoFinal)} se formou entre ${nomeMes(c.primeiroMes)} e ${nomeMes(c.ultimoMes)}. Os valores exatos estão na lista abaixo.` });
  g.append(s("title", {}, "De onde vem o seu saldo"));
  g.append(s("line", { class: "eixo", x1: x(0), x2: x(0), y1: 4, y2: A - 4 }));
  pos.forEach((p, i) => {
    const y = 6 + i * linhaH, a = Math.min(x(p.ini), x(p.fim)), w = Math.max(Math.abs(x(p.fim) - x(p.ini)), 2);
    g.append(s("text", { x: mE - 8, y: y + 17, "text-anchor": "end" }, p.nome));
    g.append(s("rect", { class: p.tipo === "total" ? "barra-neutra" : p.tipo === "mais" ? "barra-pos" : "barra-neg", x: a, y, width: w, height: 22 }, s("title", {}, `${p.nome}: ${brl(p.v, { sinal: p.tipo !== "total" })}`)));
    g.append(s("text", { x: Math.max(x(p.ini), x(p.fim)) + 6, y: y + 17 }, brl(p.v, { sinal: p.tipo !== "total" })));
  });
  const frases = frasesComposicao(c);
  return h("section", { "aria-labelledby": "h-comp" },
    h("h2", { id: "h-comp" }, "De onde vem o seu saldo?"),
    h("p", { class: "suave" }, meses.length === 1 ? `Em ${nomeMes(c.primeiroMes)}, do saldo que você tinha no início do mês ao saldo do fim do mês.` : `Somando os ${meses.length} meses (${nomeMes(c.primeiroMes)} a ${nomeMes(c.ultimoMes)}), do saldo que você tinha no começo ao saldo do fim.`),
    g,
    h("ul", { class: "frases" }, (meses.length === 1 ? frases.slice(0, 1) : frases).map((f) => h("li", {}, f.texto))),
    h("table", { class: "recon" }, h("caption", {}, "Mesmos números, em ordem"),
      h("tbody", {}, pos.map((p) => h("tr", { class: p.tipo === "total" && p.nome === "Saldo final" ? "total" : "" }, h("td", {}, p.nome), h("td", { class: p.tipo === "total" ? "" : sinalClasse(p.v) }, brl(p.v, { sinal: p.tipo !== "total" })))))),
    h("p", { class: "selo-ok", role: "status" }, "✓ A soma fecha ao centavo"));
}

function blocoTabela(meses) {
  const cab = ["Mês", "Saldo inicial", "Colocou", "Retirou", "Cota", "Dólar", "Custos", "Resultado", "Saldo final"];
  const linhas = meses.map((m) => {
    const e = m.exibicao;
    const cel = [nomeMes(m.mes), brl(e.saldoInicial), brl(e.entradas), brl(e.saidas), brl(e.efeitoAtivo, { sinal: true }), brl(e.efeitoCambio, { sinal: true }), brl(e.custos), brl(e.resultadoLiquido, { sinal: true }), brl(e.saldoFinal)];
    return h("tr", { class: m.mes === estado.mes ? "destaque" : "" }, cel.map((c, i) => h("td", { "data-rotulo": cab[i] }, c)));
  });
  const negativos = meses.filter((m) => m.exibicao.resultadoLiquido < 0);
  const explic = negativos.length
    ? h("div", {},
      h("h3", {}, "Por que alguns meses ficam negativos?"),
      h("p", {}, "Um mês negativo significa que, naquele mês, a cota ou o dólar caíram ou os custos pesaram mais do que o ganho. Não significa que seus aportes sumiram. Neste perfil:"),
      h("ul", {}, negativos.map((m) => {
        const e = m.exibicao, causas = [];
        if (e.efeitoAtivo < 0) causas.push(`a cota caiu (${brl(e.efeitoAtivo, { sinal: true })})`);
        if (e.efeitoCambio < 0) causas.push(`o dólar caiu (${brl(e.efeitoCambio, { sinal: true })})`);
        if (e.custos > 0) causas.push(`houve custos de ${brl(e.custos)}`);
        return h("li", {}, h("strong", {}, nomeMes(m.mes)), `: resultado ${brl(e.resultadoLiquido, { sinal: true })}, porque ${causas.join(", ")}.`);
      })))
    : h("p", {}, "Neste perfil, nenhum mês teve resultado negativo.");
  const tabela12 = h("table", { class: "tabela-cartoes" },
    h("caption", {}, "Mesmos números do gráfico, mês a mês"),
    h("thead", {}, h("tr", {}, cab.map((c) => h("th", { scope: "col" }, c)))),
    h("tbody", {}, linhas));
  return h("section", { "aria-labelledby": "h-tab" },
    h("h2", { id: "h-tab" }, "Tabela dos 12 meses"),
    h("p", { class: "pequeno suave" }, "Todos os valores em reais (R$). Em telas pequenas, cada mês aparece como um cartão."),
    window.innerWidth < 600
      ? h("details", {}, h("summary", {}, "Ver a tabela mês a mês"), h("div", { class: "rolagem" }, tabela12))
      : h("div", { class: "rolagem" }, tabela12),
    explic);
}

function blocoConta(m) {
  // valores intermediários em u -> mostrados em reais com centavos
  const fmt = (u) => fmtCentavosBRL(Math.sign(u) * Math.floor((Math.abs(u) + 50) / 100), { sinal: true });
  const g = (titulo, itens, sinal) => itens.length ? h("div", {}, h("h4", {}, titulo), h("ul", {}, itens.map((p) => h("li", {}, h("code", {}, p.id.replace(/^abertura\//, "")), " ", p.texto, " = ", sinal ? fmt(p.valor) : fmtCentavosBRL(Math.floor((p.valor + 50) / 100))))) ) : null;
  return h("details", {}, h("summary", {}, "Mostre a conta deste mês"),
    h("p", { class: "pequeno suave" }, "Cada linha mostra a multiplicação feita. Os centavos de cada parcela são arredondados só na hora de mostrar."),
    g("O que você colocou", m.passos.aportes, false), g("O que você retirou", m.passos.resgates, false),
    g("Custos", m.passos.custos, false), g("Efeito da cota", m.passos.ativo, true), g("Efeito do dólar", m.passos.cambio, true));
}

function blocoLinhas(m) {
  const ids = new Set([...m.linhasDoMes, ...(m.idAbertura ? [m.idAbertura] : [])]);
  const linhas = D.movimentos.filter((l) => ids.has(l.id) && l.perfil === estado.perfil);
  return h("details", {}, h("summary", {}, `Linhas de origem de ${nomeMes(m.mes)}`),
    linhas.length ? h("div", { class: "rolagem" }, h("table", {},
      h("thead", {}, h("tr", {}, ["id", "data", "tipo", "cotas", "preço", "câmbio", "tarifa"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, linhas.map((l) => h("tr", {}, [l.id, l.data, l.tipo, l.quantidade, l.moeda === "BRL" ? fmtCentavosBRL(l.preco) : fmtUSD(l.preco), fmtCambio(l.cambio), l.tarifa ? fmtUSD(l.tarifa) : "—"].map((c) => h("td", {}, c)))))))
      : h("p", {}, "Nenhuma linha em movimentos.csv neste mês: não houve aportes nem resgates."),
    h("p", { class: "pequeno suave" }, `Cotações usadas: ${m.idsCotacao.join(" e ")} (${fmtUSD(m.precoIni)} a ${fmtUSD(m.precoFim)}; câmbio ${fmtCambio(m.cambioIni)} a ${fmtCambio(m.cambioFim)}).`));
}

function blocoExportar(meses) {
  const cols = ["mes", "saldo_inicial", "entradas", "saidas", "efeito_ativo", "efeito_cambio", "custos", "resultado_liquido", "ajuste_arredondamento", "saldo_final"];
  const dec = (c) => (c < 0 ? "-" : "") + Math.floor(Math.abs(c) / 100) + "." + String(Math.abs(c) % 100).padStart(2, "0");
  const botao = h("button", { type: "button", class: "botao claro" }, "Baixar este extrato em CSV");
  botao.addEventListener("click", () => {
    const linhas = meses.map((m) => ({ mes: m.mes, saldo_inicial: dec(m.exibicao.saldoInicial), entradas: dec(m.exibicao.entradas), saidas: dec(m.exibicao.saidas), efeito_ativo: dec(m.exibicao.efeitoAtivo), efeito_cambio: dec(m.exibicao.efeitoCambio), custos: dec(m.exibicao.custos), resultado_liquido: dec(m.exibicao.resultadoLiquido), ajuste_arredondamento: dec(m.exibicao.ajuste), saldo_final: dec(m.exibicao.saldoFinal) }));
    const url = URL.createObjectURL(new Blob([exportarCSV(cols, linhas)], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: `extrato-${estado.perfil}.csv` });
    document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  });
  return h("div", { class: "acoes" }, botao);
}

// ---------- simulador ----------
function lerCampo(txt, casas) {
  // Aceita 1.000,50 (padrão brasileiro), 1000,50, 1000.50 e 1000. Um ponto seguido de 3 dígitos é separador de milhar;
  // um ponto seguido de 1 ou 2 dígitos, sem vírgula, é decimal (quem digita 10.50 quer dizer dez e cinquenta).
  let t = String(txt).trim().replace(/\s/g, "").replace(/^R\$/i, "").replace(/^US\$/i, "");
  // Formato dos EUA (10,200.00): vírgula de milhar e ponto decimal no fim. Em inglês, 10,200 também é milhar.
  if (t.includes(",") && t.includes(".") && t.lastIndexOf(".") > t.lastIndexOf(",")) t = t.replace(/,/g, "");
  else if (idiomaAtual() === "en" && /^\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return decimalParaInteiro(t, casas);
}

function paginaSimule() {
  const niveis = [["facil", "Fácil"], ["medio", "Médio"], ["dificil", "Difícil"]];
  const ini = { valor: "10.200,00", cambio: "5,00", desc: "1,00", margem: "2,00", tarifa: "10,00", cota: "10,00", limite: "5,00", ...(estado.simParams || {}) };
  const entrada = (id, k) => h("input", { type: "text", id, inputmode: "decimal", value: ini[k], autocomplete: "off" });
  const campos = {
    valor: entrada("c-valor", "valor"), cambio: entrada("c-cambio", "cambio"), desc: entrada("c-desc", "desc"),
    margem: entrada("c-margem", "margem"), tarifa: entrada("c-tarifa", "tarifa"), cota: entrada("c-cota", "cota"),
  };
  // Fica fora de "campos" porque não entra na conta: só decide quando avisar (Desafio 2, nível Difícil: alerta de custo).
  const campoLimite = entrada("c-limite", "limite");
  const saida = h("div", { "aria-live": "polite" });
  const valorDaCota = h("span", {});
  const caixaCota = h("div", { class: "dica-cota", id: "dica-cota", tabindex: "-1" },
    h("strong", {}, "O que é uma cota? "),
    "Uma fatia pequena do fundo, com preço em dólar. Você só compra cotas inteiras. ",
    valorDaCota);
  // Cada campo tem o bonequinho da dúvida: ao tocar nele, ele explica o que o campo significa.
  const campo = (rotulo, id, el, chave) => { const a = ajuda(chave); return h("div", { class: "campo" }, h("div", { class: "campo-cab" }, h("label", { for: id }, rotulo), a.btn), a.painel, el); };
  const avancados = h("div", { class: "grade-campos" },
    campo("Taxa de entrada (%, como o IOF)", "c-desc", campos.desc, "taxa_entrada"),
    campo("Margem do câmbio (%, o spread)", "c-margem", campos.margem, "margem_cambio"),
    campo("Tarifa fixa (US$)", "c-tarifa", campos.tarifa, "tarifa_fixa"),
    campo("Preço da cota (US$)", "c-cota", campos.cota, "preco_cota"),
    campo("Avise se o custo total passar de (%)", "c-limite", campoLimite, "limite_custo"));
  const fieldset = h("fieldset", { class: "segmentos" }, h("legend", {}, "Nível"),
    niveis.map(([v, rot]) => h("label", {}, h("input", { type: "radio", name: "nivel", value: v, checked: v === estado.nivel }), h("span", {}, rot))));
  const botaoB = h("button", { type: "button", class: "botao claro" }, "E se o câmbio fosse R$ 5,50?");
  botaoB.addEventListener("click", () => { campos.cambio.value = "5,50"; calcular(); });

  const calcular = () => {
    estado.nivel = fieldset.querySelector("input:checked").value;
    avancados.hidden = estado.nivel !== "dificil";
    botaoB.hidden = estado.nivel === "facil";
    const v = {
      valorBRL: lerCampo(campos.valor.value, 2), cambioRef: lerCampo(campos.cambio.value, 2),
      descontoBp: estado.nivel === "dificil" ? lerCampo(campos.desc.value, 2) : PARAMETROS_PADRAO.descontoBp,
      margemBp: estado.nivel === "dificil" ? lerCampo(campos.margem.value, 2) : PARAMETROS_PADRAO.margemBp,
      tarifaUsd: estado.nivel === "dificil" ? lerCampo(campos.tarifa.value, 2) : PARAMETROS_PADRAO.tarifaUsd,
      precoCota: estado.nivel === "dificil" ? lerCampo(campos.cota.value, 2) : PARAMETROS_PADRAO.precoCota,
    };
    if ([v.precoCota, v.cambioRef, v.margemBp].every(Number.isInteger) && v.precoCota > 0 && v.cambioRef > 0 && v.margemBp >= 0) {
      const ca = Math.floor((v.cambioRef * (10000 + v.margemBp) + 5000) / 10000);
      valorDaCota.textContent = `Nesta simulação, 1 cota custa ${fmtUSD(v.precoCota)}, cerca de ${brl(Math.floor((v.precoCota * ca + 50) / 100))} no câmbio aplicado de R$ ${fmtCambio(ca)}. A taxa de entrada e a tarifa fixa são cobradas à parte.`;
    } else valorDaCota.textContent = "";
    const nomes = { valorBRL: "Quanto você envia", cambioRef: "Câmbio de referência", descontoBp: "Taxa de entrada", margemBp: "Margem do câmbio", tarifaUsd: "Tarifa fixa", precoCota: "Preço da cota" };
    const bruto = { valorBRL: campos.valor.value, cambioRef: campos.cambio.value, descontoBp: campos.desc.value, margemBp: campos.margem.value, tarifaUsd: campos.tarifa.value, precoCota: campos.cota.value };
    const exemplo = { valorBRL: "10.200,00", cambioRef: "5,00", descontoBp: "1,00", margemBp: "2,00", tarifaUsd: "10,00", precoCota: "10,00" };
    const precisaPositivo = new Set(["valorBRL", "cambioRef", "precoCota"]);
    const problemas = Object.entries(v).filter(([k, x]) => !Number.isInteger(x) || x < 0 || (precisaPositivo.has(k) && x === 0)).map(([k, x]) => {
      if (!String(bruto[k]).trim()) return `Preencha o campo "${nomes[k]}".`;
      if (Number.isInteger(x) && x === 0) return `O campo "${nomes[k]}" precisa ser maior que zero.`;
      return `O campo "${nomes[k]}" não está num formato que eu entenda. Escreva um número positivo, como ${exemplo[k]} (até 2 casas depois da vírgula).`;
    });
    const r = problemas.length ? { ok: false, erro: problemas.slice(0, 2).join(" ") } : simular(v);
    if (!r.ok) { saida.replaceChildren(h("div", { class: "caixa-erro", role: "alert" }, r.erro)); return; }
    const limBp = estado.nivel === "dificil" ? lerCampo(campoLimite.value, 2) : null;
    saida.replaceChildren(resultadoSimulacao(r, v, { limiteBp: limBp, bruto: { valor: campos.valor.value, cambio: campos.cambio.value, desc: campos.desc.value, margem: campos.margem.value, tarifa: campos.tarifa.value, cota: campos.cota.value, limite: campoLimite.value } }));
  };
  fieldset.addEventListener("change", calcular);
  for (const c of [...Object.values(campos), campoLimite]) c.addEventListener("input", calcular);
  setTimeout(calcular, 0);
  return h("div", {},
    h("h1", {}, "Simule antes de enviar"),
    h("p", { class: "suave" }, "Veja, passo a passo, o que acontece com o dinheiro que você envia: taxa, câmbio, tarifa e quantas cotas você leva."),
    caixaCota,
    fieldset,
    h("div", { class: "grade-campos" },
      campo("Quanto você envia (R$)", "c-valor", campos.valor, "valor_enviado"),
      campo("Câmbio de referência (R$ por US$)", "c-cambio", campos.cambio, "cambio_referencia")),
    avancados, h("div", { class: "acoes" }, botaoB), saida, blocoKYC());
}

/** Documentos fictícios e checklist (Desafio 2). Fica SEPARADO da conta: pendência de documento não é desconto e não é aprovação. */
function blocoKYC() {
  const DOCS = [
    { id: "ficha", nome: "Ficha cadastral", detalhe: "Identificador TESTE-001 · Pessoa Fictícia da Silva · FICTÍCIO" },
    { id: "endereco", nome: "Comprovante de endereço (simulado)", detalhe: "Rua Inventada, 123, Cidade Exemplo · FICTÍCIO" },
    { id: "origem", nome: "Declaração de origem dos recursos", detalhe: "“Economias do salário” · FICTÍCIO" },
  ];
  const CASOS = {
    completo: { rot: "Tudo entregue", st: { ficha: "ok", endereco: "ok", origem: "ok" } },
    falta: { rot: "Falta o comprovante", st: { ficha: "ok", endereco: "pendente", origem: "ok" } },
    inconsistente: { rot: "Dados que não batem", st: { ficha: "revisar", endereco: "ok", origem: "ok" } },
  };
  const STATUS = {
    ok: ["✓ Recebido", "Nada a fazer."],
    pendente: ["⏳ Pendente", "Envie o comprovante de endereço. Até chegar, o envio fica parado; nenhum valor é descontado por isso."],
    revisar: ["⚠ Precisa de revisão", "O nome na ficha não é o mesmo da declaração. Corrija a ficha e envie de novo."],
  };
  const lista = h("ul", { class: "kyc-lista", "aria-live": "polite" });
  const resumo = h("p", { class: "kyc-resumo", role: "status" });
  const desenhar = (caso) => {
    const st = CASOS[caso].st;
    lista.replaceChildren(...DOCS.map((d) => h("li", { class: "kyc-item kyc-" + st[d.id] },
      h("strong", {}, d.nome), h("span", { class: "kyc-status" }, STATUS[st[d.id]][0]),
      h("span", { class: "pequeno suave" }, d.detalhe), h("span", { class: "pequeno" }, STATUS[st[d.id]][1]))));
    const n = Object.values(st).filter((x) => x !== "ok").length;
    resumo.textContent = n ? `${n} documento ${n === 1 ? "precisa" : "precisam"} de atenção. Isso não muda nenhum número da simulação acima.` : "Os 3 documentos foram recebidos. Isso não muda nenhum número da simulação acima.";
  };
  const opcoes = h("fieldset", { class: "segmentos" }, h("legend", {}, "Ver o exemplo"),
    Object.entries(CASOS).map(([k, c]) => h("label", {}, h("input", { type: "radio", name: "kyc", value: k, checked: k === "completo" }), h("span", {}, c.rot))));
  opcoes.addEventListener("change", () => desenhar(opcoes.querySelector("input:checked").value));
  desenhar("completo");
  return h("section", { "aria-labelledby": "h-kyc" },
    h("h2", { id: "h-kyc" }, "Documentos (exemplo fictício)"),
    h("p", {}, "Antes de enviar dinheiro, a corretora confere quem você é (o ", termoComAjuda("KYC", "kyc"), "). Aqui é só um exemplo com documentos inventados: nada é enviado e ninguém é aprovado."),
    opcoes, resumo, lista,
    h("p", { class: "pequeno suave" }, "Pendência de documento não é desconto e não é aprovação de identidade: é uma lista separada da conta do dinheiro."));
}

/** Alerta quando o custo total passa do limite escolhido pela pessoa (nível Difícil). */
function alertaLimite(r, limiteBp) {
  if (limiteBp === null || limiteBp === undefined) return null;
  if (!Number.isInteger(limiteBp) || limiteBp < 0) return h("p", { class: "caixa-erro", role: "alert" }, "O limite de custo não está num formato que eu entenda. Escreva um número como 5,00.");
  const custoBp = Math.round((r.custoTotalBRL * 10000) / r.entrada.valorBRL);
  const lim = fmtDecimosPct(Math.round(limiteBp / 10), { sinal: false });
  return custoBp > limiteBp
    ? h("p", { class: "caixa-erro", role: "alert", id: "alerta-limite" }, `⚠ Atenção: o custo total (${fmtDecimosPct(avaliarSimulacao(r).custoDecimos, { sinal: false })}) passou do seu limite de ${lim}.`)
    : h("p", { class: "selo-ok", id: "alerta-limite" }, `✓ O custo total está dentro do seu limite de ${lim}.`);
}

/** Gráfico do caminho do dinheiro: uma barra só, dividida em cotas, sobra e cada custo. A tabela abaixo traz os mesmos números. */
function caminhoDoDinheiro(r) {
  const partes = [
    ["cotas", `Cotas (no dólar de referência)`, r.cotasRefBRL], ["sobra", "Sobra", r.sobraBRL], ["margem", "Margem do câmbio", r.margemBRL],
    ["taxa", "Taxa de entrada", r.taxaEntrada], ["tarifa", "Tarifa fixa", r.tarifaBRL],
  ].filter((p) => p[2] > 0);
  const total = r.entrada.valorBRL;
  const pc = (v) => fmtDecimosPct(Math.round((v * 1000) / total), { sinal: false });
  const desc = partes.map(([, n, v]) => `${n}: ${brl(v)} (${pc(v)})`).join("; ");
  return h("figure", { class: "caminho" },
    h("figcaption", {}, "O caminho do dinheiro"),
    h("div", { class: "caminho-barra", role: "img", "aria-label": `De ${brl(total)} enviados: ${desc}.` },
      partes.map(([k, , v]) => { const s = h("span", { class: "seg seg-" + k }); s.style.flexGrow = String(v); return s; })),
    h("ul", { class: "caminho-legenda" }, partes.map(([k, n, v]) => h("li", {}, h("span", { class: "seg seg-" + k, "aria-hidden": "true" }), `${n}: ${brl(v)} (${pc(v)})`))));
}

/** Tabela de parâmetros publicada junto com o resultado (Desafio 2). */
function tabelaParametros(r) {
  const e = r.entrada;
  const pctBp = (bp) => `${(bp / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  const ehA = e.cambioRef === 500 && e.descontoBp === PARAMETROS_PADRAO.descontoBp && e.margemBp === PARAMETROS_PADRAO.margemBp && e.tarifaUsd === PARAMETROS_PADRAO.tarifaUsd && e.precoCota === PARAMETROS_PADRAO.precoCota;
  const ehB = e.cambioRef === 550 && e.descontoBp === PARAMETROS_PADRAO.descontoBp && e.margemBp === PARAMETROS_PADRAO.margemBp && e.tarifaUsd === PARAMETROS_PADRAO.tarifaUsd && e.precoCota === PARAMETROS_PADRAO.precoCota;
  const linhas = [
    ["Cenário", ehA ? "A (dólar a R$ 5,00)" : ehB ? "B (dólar a R$ 5,50)" : "Personalizado"],
    ["Câmbio de referência", `R$ ${fmtCambio(e.cambioRef)} por US$`],
    ["Margem do câmbio (spread)", `${pctBp(e.margemBp)} sobre a cotação`],
    ["Taxa de entrada (tributo simulado, como o IOF)", `${pctBp(e.descontoBp)} sobre o valor em reais enviado`],
    ["Tarifa fixa", `${fmtUSD(e.tarifaUsd)} sobre os dólares, depois da conversão`],
    ["Preço da cota", fmtUSD(e.precoCota)],
    ["Precisão", "centavos de real e de dólar; câmbio com 2 casas"],
    ["Arredondamento", "câmbio e taxa: meio acima; dólares e cotas: para baixo (só cotas inteiras)"],
    ["Regras", `versão ${D.regras.versao} (TAX-1.1, CAM-1, CAM-2, TAX-2.1, SIM-2)`],
  ];
  return h("details", { class: "parametros" }, h("summary", {}, "Tabela de parâmetros desta simulação"),
    h("div", { class: "rolagem" }, h("table", { class: "passos" }, h("caption", {}, "Parâmetros (números inventados para a demonstração)"),
      h("tbody", {}, linhas.map(([a, b]) => h("tr", {}, h("th", { scope: "row" }, a), h("td", {}, b)))))),
    h("p", { class: "pequeno suave" }, "Cada percentual tem uma base diferente (cotação, valor em reais, dólares). Por isso eles não se somam: o custo total é somado em reais."));
}

/** Botão que copia um link com os números desta simulação (Desafio 2, nível Médio: recibo compartilhável por link). */
function linkDaSimulacao(bruto) {
  if (!bruto) return null;
  const q = new URLSearchParams({ nivel: estado.nivel, valor: bruto.valor, cambio: bruto.cambio });
  if (estado.nivel === "dificil") for (const k of ["desc", "margem", "tarifa", "cota", "limite"]) q.set(k, bruto[k]);
  const url = `${location.origin}${location.pathname}#/simule?${q.toString()}`;
  const aviso = h("span", { class: "pequeno", role: "status" });
  const caixa = h("input", { type: "text", readonly: true, value: url, class: "link-sim", "aria-label": "Link desta simulação", hidden: true });
  const botao = h("button", { type: "button", class: "botao claro", id: "copiar-link-sim" }, "Copiar o link desta simulação");
  botao.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(url); aviso.textContent = " Link copiado. Quem abrir vê esta mesma simulação."; }
    catch { caixa.hidden = false; caixa.select(); aviso.textContent = " Copie o link na caixa abaixo."; }
  });
  return h("div", { class: "acoes" }, botao, aviso, caixa,
    h("p", { class: "pequeno suave" }, "O link leva só os números da simulação, nada pessoal. Nada é enviado para nenhum servidor."));
}

/** Caminho inverso: de cotas para reais (Desafio 2, nível Difícil). */
function blocoResgate(r) {
  const e = r.entrada;
  const campoCotas = h("input", { type: "text", id: "c-resgate", inputmode: "numeric", value: String(r.cotas || 1), autocomplete: "off" });
  const area = h("div", { "aria-live": "polite" });
  const calc = () => {
    const n = lerCampo(campoCotas.value, 0);
    const x = Number.isInteger(n) ? simularResgate({ cotas: n, precoCota: e.precoCota, cambioRef: e.cambioRef, margemBp: e.margemBp, tarifaUsd: e.tarifaUsd }) : { ok: false, erro: "Escreva um número inteiro de cotas, como 10." };
    if (!x.ok) { area.replaceChildren(h("p", { class: "caixa-erro", role: "alert" }, x.erro)); return; }
    area.replaceChildren(...[
      h("p", { class: "resultado-medio" }, `Você recebe ${brl(x.reais)}.`),
      h("ol", {}, x.passos.map((p) => h("li", {}, `${p.titulo}: ${p.conta} = ${p.resultado} (${p.regra})`))),
      h("p", {}, `No dólar de referência, ${x.entrada.cotas === 1 ? "essa cota vale" : "essas cotas valem"} ${brl(x.brutoRefBRL)}. A diferença de ${brl(x.custoBRL)} é a tarifa e a margem do câmbio na saída. Na saída não há taxa de entrada.`),
      x.entrada.cotas === r.cotas ? h("p", { class: "pequeno" }, `Ida e volta no mesmo dólar: você enviou ${brl(e.valorBRL)} e receberia ${brl(x.reais)}. A diferença de ${brl(e.valorBRL - x.reais)} são os custos das duas pontas${r.sobraBRL ? " e a sobra que não virou cota" : ""}.`) : null,
      h("p", { class: "pequeno suave" }, "Lembrete: nesta demonstração, cotas só podem ser resgatadas 30 dias depois da compra (regra REG-7.2).")].filter(Boolean));
  };
  campoCotas.addEventListener("input", calc);
  calc();
  return h("section", { "aria-labelledby": "h-resgate" },
    h("h2", { id: "h-resgate" }, "E na volta? De cotas para reais"),
    h("p", { class: "pequeno suave" }, `Mesmas regras, ao contrário: o dólar de venda é R$ ${fmtCambio(e.cambioRef)} menos a margem, e a tarifa fixa é cobrada de novo.`),
    h("div", { class: "campo" }, h("label", { for: "c-resgate" }, "Quantas cotas resgatar"), campoCotas), area);
}

/** Dois cenários de câmbio lado a lado (Desafio 2: comparar pelo menos dois cenários). O B é o dólar a R$ 5,50 (ou R$ 5,00 se o A já for 5,50). */
function comparacaoCenarios(v, rA) {
  const cambioB = v.cambioRef === 550 ? 500 : 550;
  const rB = simular({ ...v, cambioRef: cambioB });
  if (!rB.ok) return h("p", { class: "pequeno suave" }, `Com o câmbio a R$ ${fmtCambio(cambioB)} não dá para comparar: ${rB.erro}`);
  const dif = rB.cotas - rA.cotas;
  const frase = dif === 0 ? "Nos dois cenários você leva o mesmo número de cotas."
    : `Com o dólar a R$ ${fmtCambio(cambioB)} em vez de R$ ${fmtCambio(v.cambioRef)}, você leva ${nCotas(Math.abs(dif))} ${dif < 0 ? "a menos" : "a mais"}: o dólar mais ${dif < 0 ? "caro" : "barato"} compra menos cotas com o mesmo dinheiro.`;
  const linha = (rot, a, b) => h("tr", {}, h("th", { scope: "row" }, rot), h("td", {}, a), h("td", {}, b));
  return h("section", { "aria-labelledby": "h-cenarios" },
    h("h2", { id: "h-cenarios" }, "Dois cenários lado a lado"),
    h("p", { class: "pequeno suave" }, "Mesmo valor enviado, só muda o dólar. Assim dá para ver quanto o câmbio pesa."),
    h("div", { class: "rolagem" }, h("table", { class: "passos" },
      h("caption", {}, `Comparação para ${brl(rA.entrada.valorBRL)} enviados`),
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Item"), h("th", { scope: "col" }, `Cenário A: dólar a R$ ${fmtCambio(v.cambioRef)}`), h("th", { scope: "col" }, `Cenário B: dólar a R$ ${fmtCambio(cambioB)}`))),
      h("tbody", {},
        linha("Câmbio aplicado (com margem)", `R$ ${fmtCambio(rA.cambioAplicado)}`, `R$ ${fmtCambio(rB.cambioAplicado)}`),
        linha("Cotas que você leva", nCotas(rA.cotas), nCotas(rB.cotas)),
        linha("Cobranças à parte (taxa de entrada e tarifa)", brl(rA.custoEfetivoBRL), brl(rB.custoEfetivoBRL)),
        linha("Custo total (com a margem do câmbio)", brl(rA.custoTotalBRL), brl(rB.custoTotalBRL)),
        linha("Sobra (não vira cota)", brl(rA.sobraBRL), brl(rB.sobraBRL))))),
    h("p", {}, frase));
}

function resultadoSimulacao(r, v, extra = {}) {
  const brl_ = (c) => brl(c);
  const ajudaVet = ajuda("vet");
  const linhaP = (rot, v, classe = "") => h("tr", { class: classe }, h("th", { scope: "row" }, rot), h("td", {}, v));
  const partes = [
    h("p", { class: "resultado-grande", role: "status" }, `Você leva ${nCotas(r.cotas)}.`),
    linhaDoBoneco({ tipo: "dinheiro", rotulo: "Boneco do dinheiro: toque para saber se esta simulação está boa", convite: "Toque em mim: eu digo se esta simulação está boa e explico por quê.", conteudo: () => falaDoDinheiro(r), humor: () => ({ bom: "feliz", medio: "medio", alto: "triste" })[avaliarSimulacao(r).nivel] }),
    h("p", {}, r.sobraBRL > 0
      ? `De ${brl_(r.entrada.valorBRL)} enviados, ${brl_(r.valorCotasBRL)} viram cotas, ${brl_(r.custoEfetivoBRL)} são cobranças à parte (taxa de entrada e tarifa) e ${brl_(r.sobraBRL)} ficam de sobra: não viram cota, mas também não são custo.`
      : `De ${brl_(r.entrada.valorBRL)} enviados, ${brl_(r.valorCotasBRL)} viram cotas e ${brl_(r.custoEfetivoBRL)} são cobranças à parte (taxa de entrada e tarifa). Não sobra nada.`),
    h("p", { class: "custo-total", id: "custo-total" }, h("strong", {}, `Custo total da operação: ${brl_(r.custoTotalBRL)} (${fmtDecimosPct(avaliarSimulacao(r).custoDecimos, { sinal: false })} do que você enviou)`),
      ` = taxa de entrada ${brl_(r.taxaEntrada)} + tarifa ${brl_(r.tarifaBRL)} + margem do câmbio ${brl_(r.margemBRL)}. `, ajudaVet.btn, ajudaVet.painel),
    alertaLimite(r, extra.limiteBp),
    caminhoDoDinheiro(r),
    h("div", { class: "rolagem" }, h("table", { class: "passos" },
      h("caption", {}, "Para onde foi cada real enviado"),
      h("tbody", {},
        linhaP(termoComAjuda(`${nCotas(r.cotas)}`, "cota"), brl_(r.valorCotasBRL)),
        linhaP(termoComAjuda("Taxa de entrada (como o IOF)", "taxa_entrada"), brl_(r.taxaEntrada)),
        linhaP(termoComAjuda(`Tarifa fixa (${fmtUSD(r.entrada.tarifaUsd)} no câmbio aplicado)`, "tarifa_fixa"), brl_(r.tarifaBRL)),
        h("tr", {}, h("th", { scope: "row" }, termoComAjuda("Sobra", "sobra"), ` (${fmtUSD(r.sobraUsd)}): não vira cota`), h("td", {}, brl_(r.sobraBRL))),
        linhaP(termoComAjuda("Total enviado", "valor_enviado"), brl_(r.entrada.valorBRL), "total")))),
    h("p", { class: "pequeno suave" }, `A margem do câmbio (o spread) não aparece como cobrança separada: ela vem dentro do dólar mais caro (R$ ${fmtCambio(r.cambioAplicado)} em vez de R$ ${fmtCambio(r.entrada.cambioRef)}). Por isso ${r.cotas === 1 ? "a cota custou" : `as ${nCotas(r.cotas)} custaram`} ${brl_(r.valorCotasBRL)}; no dólar de referência ${r.cotas === 1 ? "ela valeria" : "elas valeriam"} ${brl_(r.cotasRefBRL)}. A diferença, ${brl_(r.margemBRL)}, é a margem do câmbio.`),
    tabelaParametros(r),
  ];
  if (estado.nivel !== "facil") {
    partes.push(h("div", { class: "rolagem" }, h("table", { class: "passos" },
      h("caption", {}, "A conta, passo a passo"),
      h("thead", {}, h("tr", {}, ["Passo", "O que acontece", "Conta", "Resultado", "Regra"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, r.passos.map((p) => h("tr", {}, [p.n, p.titulo, p.conta, p.resultado, p.regra].map((c) => h("td", {}, c))))))));
  } else {
    partes.push(h("details", {}, h("summary", {}, "Mostre a conta"), h("ol", {}, r.passos.map((p) => h("li", {}, `${p.titulo}: ${p.conta} = ${p.resultado}`)))));
  }
  partes.push(h("p", { class: "pequeno suave" }, "Simulação com regras fictícias da demonstração (veja a lista em Confiança). Não é uma oferta nem recomendação."));
  if (v) partes.push(comparacaoCenarios(v, r));
  if (estado.nivel === "dificil") partes.push(blocoResgate(r));
  partes.push(linkDaSimulacao(extra.bruto));
  partes.push(verNoExtrato(r));
  return h("div", {}, partes);
}

/** O que o boneco do dinheiro diz. A régua é só sobre CUSTO e SOBRA; não diz se o investimento vai render. */
function falaDoDinheiro(r) {
  const a = avaliarSimulacao(r);
  const pct = (d) => fmtDecimosPct(d, { sinal: false });
  const titulos = { bom: ["✓ Está boa: custo baixo.", "veredito bom"], medio: ["⚠ Dá para melhorar: custo médio.", "veredito medio"], alto: ["✗ Não está boa: custo alto.", "veredito alto"] }[a.nivel];
  const partes = [h("p", { class: titulos[1] }, titulos[0]),
    h("p", {}, `De ${brl(r.entrada.valorBRL)} enviados, ${brl(r.custoTotalBRL)} vão para custos (${pct(a.custoDecimos)}): a taxa de entrada (${brl(r.taxaEntrada)}), a tarifa fixa (${brl(r.tarifaBRL)}) e a margem do câmbio (${brl(r.margemBRL)}), que vem embutida no dólar mais caro.`)];
  if (r.sobraBRL > 0) partes.push(h("p", {}, a.sobraGrande
    ? `Sobram ${brl(r.sobraBRL)} (${pct(a.sobraDecimos)}) que não completam uma cota e ficam de fora. É uma parte grande do que você enviou.`
    : `Sobram ${brl(r.sobraBRL)} (${pct(a.sobraDecimos)}), que não completam uma cota. É pouco.`));
  if (a.nivel !== "bom") {
    partes.push(h("p", {}, "A tarifa fixa é a mesma para qualquer valor, por isso pesa mais quando o valor enviado é pequeno."));
    if (a.comDobro) partes.push(h("p", {}, `Com o dobro (${brl(a.comDobro.valorBRL)}), o custo cairia para ${pct(a.comDobro.custoDecimos)} e você levaria ${nCotas(a.comDobro.cotas)}.`));
  }
  partes.push(h("p", { class: "pequeno suave" }, `Minha régua nesta demonstração, sobre o custo total: até ${pct(REGUA.custoBomAte)} é baixo, até ${pct(REGUA.custoMedioAte)} é médio e acima disso é alto; sobra acima de ${pct(REGUA.sobraGrandeAcima)} também pede atenção. Eu avalio só o custo e o aproveitamento do dinheiro desta simulação. Não sei se o investimento vai render, e isto não é recomendação.`));
  return partes;
}

/** Mostra onde foi cada centavo do valor enviado: o extrato tem cotas e custos; a sobra fica fora e não some. */
function blocoPonteRecibo(r) {
  const b = reciboReconciliacao(r);
  return h("section", { "aria-labelledby": "h-ponte" },
    h("h2", { id: "h-ponte" }, "E o valor que você enviou?"),
    h("p", {}, `Você enviou ${brl(b.enviado)}. No extrato aparecem ${brl(b.noExtrato)} (${brl(b.cotas)} em cotas e ${brl(b.custos)} de custos).`,
      b.sobra > 0 ? ` Os outros ${brl(b.sobra)} são a sobra de ${fmtUSD(r.sobraUsd)}: não viram cota, não são custo e por isso não entram no extrato de cotas. Nesta demonstração esse valor fica fora do extrato de cotas; não é um saldo que alguém guarda para você.` : " Não houve sobra."),
    h("p", { class: b.fecha ? "selo-ok" : "caixa-erro", role: "status" }, b.fecha ? `✓ ${brl(b.noExtrato)} no extrato + ${brl(b.sobra)} de sobra = ${brl(b.enviado)} enviados` : "Não foi possível conferir a soma do recibo."));
}

function verNoExtrato(r) {
  const area = h("div", {});
  const botao = h("button", { type: "button", class: "botao" }, "Ver como isso aparece no meu extrato");
  let empurrou = false;
  // O botão Voltar do navegador (e do celular) fecha o extrato simulado e volta ao Simule, em vez de sair do site.
  const aoVoltar = () => {
    if (!area.isConnected) { window.removeEventListener("popstate", aoVoltar); return; }
    if (history.state?.simExt) return;
    area.replaceChildren(); empurrou = false; window.removeEventListener("popstate", aoVoltar);
    botao.focus();
  };
  botao.addEventListener("click", () => {
    const linhas = reciboParaLinhas(r);
    const ext = calcularExtrato(linhas, D.cotacoes);
    if (!ext.ok) { area.replaceChildren(h("div", { class: "caixa-erro", role: "alert" }, ext.erro)); return; }
    const m = ext.meses[0];
    estado.perfilSimulado = true;
    area.replaceChildren(
      h("h2", {}, "No extrato de janeiro de 2025"),
      h("p", { class: "suave" }, "Se você tivesse enviado esse valor no início de janeiro, o extrato do mês ficaria assim:"),
      h("p", { class: "pequeno suave", id: "aviso-cotacao-jan" }, `Atenção: o extrato marca o saldo pela cotação do fim de janeiro da demonstração (cota a ${fmtUSD(D.cotacoes.find((c) => c.mes === m.mes).preco)} e dólar a R$ ${fmtCambio(D.cotacoes.find((c) => c.mes === m.mes).cambio)}). Você simulou com cota a ${fmtUSD(r.entrada.precoCota)} e câmbio aplicado de R$ ${fmtCambio(r.cambioAplicado)}. A diferença entre as duas coisas aparece como “resultado” do mês, mas não é ganho nem perda de verdade: é só efeito de usar números diferentes dos da demonstração.`),
      blocoCinco(m), blocoReconciliacao(m), blocoPonteRecibo(r));
    area.querySelector("h2").setAttribute("tabindex", "-1");
    area.querySelector("h2").focus();
    if (!empurrou) { try { history.pushState({ simExt: true }, "", location.href); empurrou = true; window.addEventListener("popstate", aoVoltar); } catch { /* sem histórico: segue sem o Voltar */ } }
  });
  return h("div", {}, h("div", { class: "acoes" }, botao), area);
}

// ---------- confiança ----------
async function impressao(texto) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function paginaConfianca() {
  let fechamentos = 0, total = 0, frasesOk = 0, frasesTotal = 0;
  for (const p of D.perfis.filter((x) => !x.privado)) {
    const r = D.extratos[p.id];
    if (!r || !r.ok) continue;
    for (const m of r.meses) {
      total++;
      const e = m.exibicao;
      if (e.saldoInicial + e.entradas - e.saidas + e.resultadoLiquido + e.ajuste === e.saldoFinal) fechamentos++;
      for (const f of gerarFrases(m)) { frasesTotal++; if (verificarRastro(f, D.conhecidos).ok) frasesOk++; }
    }
  }
  const hashes = h("dl", {});
  Promise.all([impressao(D.csvMov), impressao(D.csvCot)]).then(([a, b]) => {
    hashes.replaceChildren(h("dt", {}, "movimentos.csv"), h("dd", {}, h("code", {}, a)), h("dt", {}, "cotacoes.csv"), h("dd", {}, h("code", {}, b)));
  });
  const razao = (titulo, ...texto) => h("li", {}, h("strong", {}, titulo), " ", texto);
  return h("div", {},
    h("h1", {}, "Por que confiar?"),
    h("p", { class: "suave" }, "Você não precisa acreditar na nossa palavra. Aqui estão as razões, em linguagem simples, e o que você mesmo pode conferir."),
    h("h2", {}, "Por que confiar nos números"),
    h("ul", { class: "razoes" },
      razao("A conta sempre fecha.", `Em cada mês, o que você tinha no começo, mais o que colocou, menos o que retirou, mais o resultado do mês, tem de dar exatamente o que você tem no fim. Conferido agora, no seu navegador: ${fechamentos < total ? "✗" : "✓"} fechou em ${fechamentos} de ${total} meses.`),
      razao("Cada número tem origem.", `As frases do extrato apontam para a linha de dados de onde saíram. Conferido agora: ${frasesOk < frasesTotal ? "✗" : "✓"} ${frasesOk} de ${frasesTotal} frases têm origem nos dados. Isso mostra que a origem existe; não substitui o seu olhar.`),
      razao("Se algo não bate, o site não mostra.", D.valid.ok ? "✓ Os dados passaram na verificação. Se faltar um dado ou a conta não fechar, aparece \"não foi possível calcular\" em vez de um número inventado." : "✗ Os dados têm problemas, e por isso nenhum extrato é mostrado."),
      razao("Sem arredondamento escondido.", "As contas são feitas em números inteiros, em centavos, e cada regra de arredondamento está escrita. Não aparecem diferenças pequenas que ninguém sabe explicar."),
      razao("Conferido por fora.", "Os testes automáticos comparam o resultado do site com uma planilha feita à parte. As duas têm de dar o mesmo número."),
      razao("Sem promessa de ganho.", "O extrato mostra valores em reais e nunca um percentual de retorno da sua carteira, para não levar a comparações enganosas.")),
    h("h2", {}, "Por que confiar na plataforma"),
    h("ul", { class: "razoes" },
      razao("Não pede nada de você.", "Não tem cadastro, CPF, e-mail nem senha. O site não usa cookies e não rastreia quem entra."),
      razao("Calcula tudo no seu aparelho.", "As contas acontecem no seu navegador. Nenhum dado seu é enviado a lugar nenhum."),
            razao("Dá para conferir.", "Os dados do exemplo ficam em arquivos simples e o programa foi escrito para ser lido por quem quiser conferir as contas. Para quem avalia ou desenvolve, o caminho está no README do projeto."),
      razao("Dados 100% inventados.", "Os três investidores são fictícios. Aqui ninguém vende produto, recomenda investimento ou promete retorno.")),
    h("p", { class: "aviso" }, "Nenhum sistema é 100% seguro. Esta é uma demonstração e não mexe com dinheiro de verdade. Um produto real precisaria de login, controles no servidor e revisão jurídica."),
    h("details", {},
      h("summary", {}, "Para quem quer conferir em detalhe (técnico)"),
      h("h2", {}, "Impressão digital dos dados"),
      h("p", { class: "pequeno suave" }, "Código SHA-256 dos arquivos de dados. Se alguém mudar uma vírgula, o código muda. Ele só prova que o arquivo não mudou em relação a um código que você já tenha obtido por outro caminho confiável (por exemplo, o repositório oficial)."),
      hashes,
      h("h2", {}, "Regras usadas nas contas (versão " + D.regras.versao + ")"),
      h("ul", {}, D.regras.regras.map((r) => h("li", {}, h("code", {}, r.id), " ", h("strong", {}, r.titulo), ": ", r.texto)))));
}

// ---------- API ----------
function paginaAPI() {
  const rec = ["regras", "perfis", "glossario", "dicionario", "cotacoes", "movimentos", "gabarito", "simule", ...D.perfis.filter((p) => !p.privado).map((p) => `extrato/${p.id}`)];
  return h("div", {},
    h("h1", {}, "Dados abertos para pessoas e para IAs"),
    h("p", {}, "Tudo que o site mostra está disponível em arquivos JSON de leitura. Qualquer pessoa, ou qualquer assistente de IA (ChatGPT, Gemini, Claude e outros), pode ler e conferir os números sem chave nem cadastro."),
    h("h2", {}, "Endereços (somente leitura)"),
    h("ul", { class: "lista-api" },
      h("li", {}, h("a", { href: "api/index.json" }, "api/index.json"), " — o índice"),
      h("li", {}, h("a", { href: "api/v1/openapi.json" }, "api/v1/openapi.json"), " — descrição no padrão OpenAPI"),
      h("li", {}, h("a", { href: "llms.txt" }, "llms.txt"), " — guia curto para assistentes de IA"),
      rec.map((r) => h("li", {}, h("a", { href: `api/v1/${r}.json` }, `api/v1/${r}.json`))),
      h("li", {}, h("a", { href: "api/v1/movimentos.csv" }, "api/v1/movimentos.csv"), " — o livro de movimentos em CSV")),
    h("h2", {}, "Exemplo"),
    h("pre", {}, h("code", {}, "const r = await fetch('api/v1/extrato/ana.json');\nconst { meses } = await r.json();\nconsole.log(meses[2].frases);")),
    h("h2", {}, "Como uma IA (ou uma pessoa) pode contribuir"),
    h("p", {}, "A API é só de leitura, de propósito: ninguém consegue alterar os dados por ela. Quem quiser sugerir uma correção, uma regra nova ou um caso de teste abre uma sugestão no repositório (issue ou pull request), dizendo qual ferramenta usou. A mudança só entra depois de revisada por uma pessoa e de os testes passarem."),
    h("p", { class: "pequeno suave" }, "Detalhes em CONTRIBUTING.md e AI_USE.md, no repositório."));
}

// ---------- privacidade ----------
function paginaPrivacidade() {
  const recursos = h("ul", { class: "lista-api", id: "lista-recursos" });
  const mostrar = h("button", { type: "button", class: "botao claro" }, "Mostrar o que esta página pediu à rede");
  mostrar.addEventListener("click", () => {
    const itens = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => !n.startsWith("data:"));
    const fora = itens.filter((n) => new URL(n, location.href).origin !== location.origin);
    recursos.replaceChildren(h("li", {}, `${itens.length} arquivos pedidos desde que a página abriu; ${fora.length} de outros endereços.`), ...itens.map((n) => h("li", {}, h("code", {}, n.replace(location.origin, "")))));
  });
  const linha = (a, b, c) => h("tr", {}, h("td", {}, a), h("td", {}, b), h("td", {}, c));
  return h("div", {},
    h("h1", {}, "Privacidade: o que o proprietário do sistema vê"),
    h("p", { class: "suave" }, "Em resumo: o proprietário entrega o site e os dados públicos (cotações, regras, o glossário). Os seus movimentos nunca chegam a ele, porque o site não tem servidor que os receba. Eles ficam cifrados no seu aparelho."),
    h("div", { class: "rolagem" }, h("table", { class: "priv" }, h("caption", {}, "Quem vê o quê"),
      h("thead", {}, h("tr", {}, ["Informação", "Proprietário do sistema", "Você (e seus aparelhos autorizados)"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {},
        linha("Cotações, regras, glossário, exemplos fictícios", "Vê (é público)", "Vê"),
        linha("Seus movimentos, saldos e extrato", "Não vê. Não recebe nem guarda.", "Vê, cifrados no aparelho"),
        linha("Sua senha mestra e seus códigos", "Não vê. Não existe cópia.", "Só você conhece"),
        linha("Quais aparelhos você autorizou", "Não vê", "Vê, no histórico cifrado do cofre"),
        linha("Quantas pessoas usam o sistema", "Não vê (sem cadastro e sem contador)", "—")))),
    h("h2", {}, "Como isso é garantido"),
    h("ul", {},
      h("li", {}, h("strong", {}, "Sem servidor de dados. "), "O site é um conjunto de arquivos. Não há banco de dados, cadastro, login central nem telemetria."),
      h("li", {}, h("strong", {}, "A política de segurança do navegador (CSP) só permite falar com o próprio endereço do site. "), "O navegador é instruído a bloquear o envio de dados para outros endereços, o que reduz o risco, mas não é garantia absoluta (por exemplo, ele não impede que um código malicioso abra um link). Os testes automáticos conferem que, ao usar o cofre, só há pedidos de leitura ao próprio site."),
      h("li", {}, h("strong", {}, "Cifra no aparelho. "), "AES-256-GCM, com a chave protegida pela sua senha mestra (PBKDF2-SHA256, 600.000 voltas) e pelo código de recuperação."),
      h("li", {}, h("strong", {}, "Aparelho novo precisa de autorização do aparelho principal. "), "Pedido com código de conferência, confirmação por senha mestra e a chave do cofre cifrada só para aquele aparelho."),
      h("li", {}, h("strong", {}, "Sem chave mestra do fornecedor. "), "Por isso, se você perder a senha e o código de recuperação, ninguém recupera os dados.")),
    h("h2", {}, "Limites, ditos com clareza"),
    h("ul", {},
      h("li", {}, "Sem servidor, não dá para derrubar um aparelho à distância. Revogar troca a chave do cofre, mas o aparelho revogado continua com a cópia que já tinha."),
      h("li", {}, "Validade de convite e limite de tentativas são conferidos no próprio aparelho. Contra quem copia o arquivo cifrado, o que protege é a força da senha."),
      h("li", {}, "Se o aparelho estiver com vírus, ou outra pessoa o usar com o cofre aberto, os dados ficam expostos. Por isso há bloqueio automático."),
      h("li", {}, "Esta é uma demonstração para o hackathon e não passou por auditoria independente.")),
    h("h2", {}, "Confira você mesmo"),
    h("p", {}, "Abra a aba “Rede” das ferramentas do navegador (F12) e use o cofre: você verá só arquivos do próprio site sendo lidos, nenhum envio. Ou use o botão abaixo."),
    mostrar, recursos,
    h("p", { class: "pequeno suave" }, cofreAberto() ? "O seu cofre está aberto neste aparelho agora." : "Nenhum cofre está aberto neste aparelho agora."));
}

// ---------- roteador ----------
// Telas guardadas, fora da vista: Meu cofre, Privacidade e API continuam no código, mas só abrem em "modo extras"
// (para quem desenvolve ou testa: abra qualquer endereço com ?extras=1; vale até fechar a aba). Para a pessoa que usa, não existem.
const TELAS_EXTRAS = new Set(["cofre", "privacidade", "api"]);
const extrasLigados = () => { try { return sessionStorage.getItem("saldo_extras") === "1"; } catch { return false; } };
function rota() {
  const bruto = location.hash.replace(/^#\/?/, "");
  const [nomeBruto, query = ""] = bruto.split("?");
  const q = new URLSearchParams(query);
  if (q.get("extras") === "1") { try { sessionStorage.setItem("saldo_extras", "1"); } catch { /* sem armazenamento: segue sem extras */ } }
  let nome = nomeBruto;
  if (TELAS_EXTRAS.has(nome) && !extrasLigados()) { nome = "inicio"; history.replaceState(null, "", "#/inicio"); }
  if (q.get("perfil") && D?.perfis.some((p) => p.id === q.get("perfil"))) { estado.perfil = q.get("perfil"); estado.pediuMeuFechado = false; }
  else if (q.get("perfil") === "meu") estado.pediuMeuFechado = extrasLigados(); // link para o extrato privado, mas o cofre está fechado
  if (q.get("mes") && /^\d{4}-\d{2}$/.test(q.get("mes"))) estado.mes = q.get("mes");
  if (q.get("serie") && Object.hasOwn(SERIES, q.get("serie"))) estado.serie = q.get("serie");
  if (["mes", "tri", "ano"].includes(q.get("periodo"))) estado.periodo = q.get("periodo");
  if (VISOES_VALIDAS.includes(q.get("visao"))) estado.visao = q.get("visao");
  if (nome === "simule") {
    const p = {};
    for (const k of ["valor", "cambio", "desc", "margem", "tarifa", "cota", "limite"]) if (/^[0-9.,]{1,20}$/.test(q.get(k) || "")) p[k] = q.get(k);
    estado.simParams = Object.keys(p).length ? p : null;
    if (["facil", "medio", "dificil"].includes(q.get("nivel"))) estado.nivel = q.get("nivel");
  }
  for (const [par, chave] of [["sel", "pSel"], ["a", "cmpA"], ["b", "cmpB"]]) if (/^\d{4}-\d{2}(-[0-9A-Z]{1,2})?$/.test(q.get(par) || "")) estado[chave] = q.get(par);
  return nome || "inicio";
}

function renderizar() {
  if (!estado.carregado) return;
  const nome = rota();
  const paginas = { inicio: paginaInicio, extrato: paginaExtrato, simule: paginaSimule, cofre: paginaCofre, privacidade: paginaPrivacidade, confianca: paginaConfianca, api: paginaAPI };
  const pagina = paginas[nome] || paginaInicio;
  document.querySelectorAll(".topo nav a").forEach((a) => (a.dataset.rota === (paginas[nome] ? nome : "inicio") ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const foco = document.activeElement?.id;
  principal.replaceChildren(pagina());
  document.title = `${{ inicio: "Início", extrato: "Meu extrato", simule: "Simule", cofre: "Meu cofre", privacidade: "Privacidade", confianca: "Confiança", api: "API" }[paginas[nome] ? nome : "inicio"]} — Saldo Explicado`;
  if (foco) document.getElementById(foco)?.focus();
  atualizarAjudante(nome === "extrato" || nome === "simule" ? nome : null, opcoesDoAjudante(nome));
}

/** Leva a pessoa até um trecho da tela e, se houver, abre o boneco dele. */
function irPara(seletor, boneca) {
  const alvo = document.querySelector(seletor);
  if (!alvo) return;
  alvo.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  // O foco vai junto (leitor de tela acompanha). Tabela, caixa ou seção sem foco próprio ganha tabindex=-1 só para isso.
  if (!alvo.matches("input,select,textarea,button,a[href],[tabindex]")) alvo.setAttribute("tabindex", "-1");
  alvo.focus({ preventScroll: true });
  const b = boneca ? (typeof boneca === "function" ? boneca() : document.querySelector(boneca)) : null;
  if (b && b.getAttribute("aria-expanded") !== "true") b.click();
}
/** O que o ajudante do canto oferece em cada tela. */
function opcoesDoAjudante(nome) {
  if (nome === "extrato") return [
    { rotulo: "Entender o que cada número significa", acao: () => irPara("#h-cinco", () => document.querySelector("#h-cinco")?.closest("section")?.querySelector(".ajuda-btn")) },
    { rotulo: "Ver como ler o gráfico", acao: () => irPara("#h-graf", "#doll-grafico .boneco-btn") },
    { rotulo: "Aprender a analisar por dia, semana, quinzena, mês ou ano", acao: () => irPara("#h-analise", "#doll-guia .boneco-btn") },
    { rotulo: "Aprender a comparar dois períodos", acao: () => irPara("#h-comparar", "#doll-comparar .boneco-btn") },
    { rotulo: "Conferir se a conta fecha", acao: () => irPara("#h-rec") },
  ];
  if (nome === "simule") return [
    { rotulo: "Saber o que é uma cota", acao: () => irPara("#dica-cota") },
    { rotulo: "Entender cada campo da simulação", acao: () => irPara("#c-valor", () => document.querySelector(".grade-campos .ajuda-btn")) },
    { rotulo: "Mudar o valor que eu envio", acao: () => irPara("#c-valor") },
    { rotulo: "Saber se a minha simulação está boa", acao: () => irPara(".resultado-grande", () => document.querySelector(".boneco-dinheiro")?.closest("button")) },
    { rotulo: "Ver para onde foi cada real", acao: () => irPara("table.passos") },
  ];
  return [];
}

let ultimaRota = null;
window.addEventListener("hashchange", () => {
  const nome = rota();
  renderizar();
  if (nome !== ultimaRota) { principal.focus(); window.scrollTo(0, 0); }
  ultimaRota = nome;
});

(EMBUTIDO ? Promise.resolve() : carregar().then(() => iniciarCofre({ D, renderizar, registrarPrivado, limparPrivado })).then(() => { ultimaRota = rota(); renderizar(); }).catch((e) => {
  principal.replaceChildren(h("div", { class: "caixa-erro", role: "alert" }, h("strong", {}, "Não foi possível carregar os dados. "), "Abra este site por um endereço web (não direto do arquivo). Detalhe técnico: " + e.message));
}));

void COLUNAS_MOVIMENTOS;
