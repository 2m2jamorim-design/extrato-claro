// Análise por dia, semana, quinzena, mês e ano, e comparação entre períodos.
// Usa a série de cotações DIÁRIAS (fictícia, data/cotacoes_diarias.csv) e a mesma conta do extrato mensal (docs/CONVENCOES.md):
// posição no começo do período marcada na cotação do dia anterior, compras pelo próprio preço, vendas em FIFO,
// resultado = efeito da cota + efeito do dólar − custos, e a reconciliação tem de fechar EXATA em u (1/10.000 de real).
// Nada é estimado: se faltar cotação ou a conta não fechar, devolve { ok:false, erro }.
import { lerCSV, decimalParaInteiro, montarExibicao, nomeMes, NOMES_MES, LIMITES, dataValida } from "./engine.js";

// ---------- datas (calendário, sem fuso) ----------
const t = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export function somarDias(iso, n) {
  const d = new Date(t(iso) + n * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
export function diasNoMes(mes) { return new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate(); }
export const ultimoDiaDoMes = (mes) => `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
const dd = (n) => String(n).padStart(2, "0");
export const contaDias = (ini, fim) => Math.round((t(fim) - t(ini)) / 86400000) + 1;

// ---------- leitura e validação da série diária ----------
export function lerCotacoesDiarias(texto) {
  return lerCSV(texto).map((r) => ({ id: r.id, data: r.data, preco: decimalParaInteiro(r.preco_cota_usd, 2), cambio: decimalParaInteiro(r.cambio_referencia, 2) }));
}
/** Datas seguidas (sem lacuna), valores válidos, e o último dia de cada mês igual à cotação mensal. Devolve a lista de erros. */
export function validarDiarias(diarias = [], cotacoes = []) {
  const erros = [];
  const ids = new Set();
  let anterior = null;
  for (const d of diarias) {
    if (!d.id) erros.push(`Cotação diária de ${d.data || "?"} sem id.`);
    else if (ids.has(d.id)) erros.push(`Id de cotação diária repetido: ${d.id}.`);
    ids.add(d.id);
    if (!dataValida(d.data)) { erros.push(`${d.id || "(sem id)"}: data diária inválida "${d.data ?? ""}".`); anterior = null; continue; }
    if (anterior && somarDias(anterior, 1) !== d.data) erros.push(`Falta cotação diária entre ${anterior} e ${d.data} (as datas precisam ser seguidas).`);
    anterior = d.data;
    if (!Number.isFinite(d.preco) || d.preco <= 0 || d.preco > LIMITES.precoCentavos) erros.push(`${d.id}: preço diário inválido.`);
    if (!Number.isFinite(d.cambio) || d.cambio <= 0 || d.cambio > LIMITES.cambioCentesimos) erros.push(`${d.id}: câmbio diário inválido.`);
  }
  const porData = new Map(diarias.map((d) => [d.data, d]));
  for (const c of cotacoes) {
    const dia = ultimoDiaDoMes(c.mes);
    const d = porData.get(dia);
    if (!d) { erros.push(`Falta a cotação diária de ${dia} (último dia de ${c.mes}).`); continue; }
    if (d.preco !== c.preco || d.cambio !== c.cambio) erros.push(`A cotação diária de ${dia} (${d.preco}/${d.cambio}) não bate com a cotação mensal de ${c.mes} (${c.preco}/${c.cambio}).`);
  }
  return erros;
}
export const criarSerie = (diarias) => new Map(diarias.map((d) => [d.data, d]));

// ---------- o cálculo de um período qualquer ----------
/** Extrato de um intervalo [ini, fim] (datas AAAA-MM-DD, os dois dias incluídos). Mesma conta do mês; o mês é só um caso particular. */
export function analisarIntervalo(linhasPerfil, serie, ini, fim) {
  if (!dataValida(ini) || !dataValida(fim) || ini > fim) return { ok: false, erro: `Período inválido (${ini} a ${fim}).` };
  const antes = somarDias(ini, -1);
  const ant = serie.get(antes), atu = serie.get(fim);
  if (!ant || !atu) return { ok: false, erro: `Não foi possível calcular ${ini} a ${fim}: falta cotação diária de ${!ant ? antes : fim}.` };
  const aberturas = linhasPerfil.filter((l) => l.tipo === "abertura");
  if (aberturas.length > 1) return { ok: false, erro: "Mais de uma linha de abertura para o mesmo perfil." };
  let qtd0 = aberturas.length ? aberturas[0].quantidade : 0;
  for (const l of linhasPerfil) {
    if (l.data >= ini) continue;
    if (l.tipo === "aporte") qtd0 += l.quantidade; else if (l.tipo === "resgate") qtd0 -= l.quantidade;
  }
  if (qtd0 < 0) return { ok: false, erro: `Não foi possível calcular ${ini}: a posição no começo do período ficaria negativa.` };
  const mov = linhasPerfil.filter((l) => l.tipo !== "abertura" && l.data >= ini && l.data <= fim)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1));
  const lotes = qtd0 ? [{ qtd: qtd0, preco: ant.preco, cambio: ant.cambio }] : [];
  let aportes = 0, resgatesBrutos = 0, custosEntrada = 0, custosSaida = 0, efAtivo = 0, efCambio = 0;
  const ids = { aportes: [], resgates: [], custos: [], taxas: [] };
  for (const l of mov) {
    const tarifa = l.tarifa * l.cambio;
    const v = l.quantidade * l.preco * l.cambio;
    if (l.tipo === "aporte") {
      aportes += v; ids.aportes.push(l.id);
      if (tarifa) { custosEntrada += tarifa; ids.custos.push(l.id); }
      lotes.push({ qtd: l.quantidade, preco: l.preco, cambio: l.cambio });
    } else if (l.tipo === "resgate") {
      resgatesBrutos += v; ids.resgates.push(l.id);
      if (tarifa) { custosSaida += tarifa; ids.custos.push(l.id); }
      let falta = l.quantidade;
      for (const lote of lotes) {
        if (!falta) break;
        const usa = Math.min(falta, lote.qtd);
        if (!usa) continue;
        efAtivo += usa * (l.preco - lote.preco) * lote.cambio;
        efCambio += usa * l.preco * (l.cambio - lote.cambio);
        lote.qtd -= usa; falta -= usa;
      }
      if (falta) return { ok: false, erro: `O resgate ${l.id} pede mais cotas do que existem na posição.` };
    } else if (l.tipo === "taxa") {
      custosEntrada += v; ids.taxas.push(l.id); ids.custos.push(l.id);
    }
  }
  for (const lote of lotes) {
    if (!lote.qtd) continue;
    efAtivo += lote.qtd * (atu.preco - lote.preco) * lote.cambio;
    efCambio += lote.qtd * atu.preco * (atu.cambio - lote.cambio);
  }
  const qtdFinal = lotes.reduce((s, l) => s + l.qtd, 0);
  const saldoInicial = qtd0 * ant.preco * ant.cambio, saldoFinal = qtdFinal * atu.preco * atu.cambio;
  const custos = custosEntrada + custosSaida, entradas = aportes + custosEntrada, saidas = resgatesBrutos - custosSaida;
  const resultadoLiquido = efAtivo + efCambio - custos;
  const diferenca = saldoInicial + entradas - saidas + resultadoLiquido - saldoFinal;
  if (diferenca !== 0) return { ok: false, erro: `Não foi possível calcular ${ini} a ${fim}: a reconciliação não fecha (diferença de ${diferenca} u).` };
  const p = {
    ok: true, ini, fim, dias: contaDias(ini, fim), mes: fim.slice(0, 7),
    qtdInicial: qtd0, qtdFinal, precoIni: ant.preco, cambioIni: ant.cambio, precoFim: atu.preco, cambioFim: atu.cambio,
    saldoInicial, aportes, custosEntrada, entradas, resgatesBrutos, custosSaida, saidas, custos,
    efeitoAtivo: efAtivo, efeitoCambio: efCambio, resultadoLiquido, saldoFinal,
    semMovimentos: mov.length === 0, ids, linhasDoPeriodo: mov.map((l) => l.id), idsCotacao: [ant.id, atu.id],
  };
  p.exibicao = montarExibicao(p);
  return p;
}

// ---------- quais períodos existem ----------
const MES_CURTO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMesSo = (mes) => NOMES_MES[+mes.slice(5, 7) - 1];
export const VISOES = [["dia", "Dia"], ["semana", "Semana"], ["quinzena", "Quinzena"], ["mes", "Mês"], ["ano", "Ano"]];

/** Os períodos de UM mês no tipo pedido. Semana: 1 a 7, 8 a 14, 15 a 21, 22 a 28 e 29 até o fim. Quinzena: 1 a 15 e 16 até o fim. */
export function periodosDoMes(mes, tipo) {
  const n = diasNoMes(mes), nm = nomeMesSo(mes), cur = MES_CURTO[+mes.slice(5, 7) - 1];
  if (tipo === "dia") return Array.from({ length: n }, (_, i) => ({ tipo, id: `${mes}-${dd(i + 1)}`, ini: `${mes}-${dd(i + 1)}`, fim: `${mes}-${dd(i + 1)}`, rotulo: `${i + 1} de ${nm}`, curto: String(i + 1) }));
  if (tipo === "semana") return [[1, 7], [8, 14], [15, 21], [22, 28], [29, n]].filter(([a]) => a <= n).map(([a, b], i) => ({ tipo, id: `${mes}-S${i + 1}`, ini: `${mes}-${dd(a)}`, fim: `${mes}-${dd(Math.min(b, n))}`, rotulo: `Semana ${i + 1} de ${nm} (dias ${a} a ${Math.min(b, n)})`, curto: `S${i + 1}` }));
  if (tipo === "quinzena") return [[1, 15, "1ª"], [16, n, "2ª"]].map(([a, b, o], i) => ({ tipo, id: `${mes}-Q${i + 1}`, ini: `${mes}-${dd(a)}`, fim: `${mes}-${dd(b)}`, rotulo: `${o} quinzena de ${nm} (dias ${a} a ${b})`, curto: o, grupo: cur }));
  return [{ tipo: "mes", id: mes, ini: `${mes}-01`, fim: ultimoDiaDoMes(mes), rotulo: nomeMes(mes), curto: cur }];
}

/** O que o gráfico mostra em cada visão. Dia e semana: o mês escolhido. Quinzena: as 12 quinzenas dos 6 meses até o mês escolhido. Mês e ano: todos os meses. */
export function janelaDaVisao(visao, mesSel, mesesDisp) {
  const i = Math.max(0, mesesDisp.indexOf(mesSel));
  if (visao === "dia" || visao === "semana") return periodosDoMes(mesSel, visao);
  if (visao === "quinzena") return mesesDisp.slice(Math.max(0, i - 5), i + 1).flatMap((m) => periodosDoMes(m, "quinzena"));
  if (visao === "ano") return [{ tipo: "ano", id: mesesDisp[0].slice(0, 4), ini: `${mesesDisp[0]}-01`, fim: ultimoDiaDoMes(mesesDisp[mesesDisp.length - 1]), rotulo: `Do início de ${nomeMes(mesesDisp[0])} ao fim de ${nomeMes(mesesDisp[mesesDisp.length - 1])}`, curto: "Ano" }];
  return mesesDisp.flatMap((m) => periodosDoMes(m, "mes"));
}

/** Calcula todos os períodos da lista; se algum não fechar, devolve o erro (nunca mostra números parciais). */
export function calcularPeriodos(linhasPerfil, serie, lista) {
  const out = [];
  for (const def of lista) {
    const p = analisarIntervalo(linhasPerfil, serie, def.ini, def.fim);
    if (!p.ok) return p;
    out.push({ ...p, tipo: def.tipo, id: def.id, rotulo: def.rotulo, curto: def.curto, grupo: def.grupo });
  }
  return { ok: true, periodos: out };
}

// ---------- comparação entre dois períodos ----------
/**
 * Compara A com B só com o que é comparável em reais. "Melhor" quer dizer maior resultado líquido em reais; a diferença é explicada
 * por partes (cota, dólar, custos) e a soma das partes é exatamente a diferença. Avisa quando o tamanho da posição ou o número de dias é diferente.
 */
export function compararPeriodos(a, b) {
  const ea = a.exibicao, eb = b.exibicao;
  const dif = ea.resultadoLiquido - eb.resultadoLiquido;
  const partes = { cota: ea.efeitoAtivo - eb.efeitoAtivo, dolar: ea.efeitoCambio - eb.efeitoCambio, custos: -(ea.custos - eb.custos) };
  const soma = partes.cota + partes.dolar + partes.custos;
  const maior = Object.entries(partes).reduce((x, y) => (Math.abs(y[1]) > Math.abs(x[1]) ? y : x));
  const ressalvas = [];
  const media = (p) => (p.qtdInicial + p.qtdFinal) / 2;
  const ma = media(a), mb = media(b), maxm = Math.max(ma, mb);
  if (maxm > 0 && Math.abs(ma - mb) * 10 > maxm) ressalvas.push(`Você tinha mais cotas em ${ma > mb ? "A" : "B"} (em média ${Math.round(Math.max(ma, mb))} contra ${Math.round(Math.min(ma, mb))}); com mais cotas, o mesmo movimento do mercado rende mais reais. Por isso a comparação em reais favorece quem tinha mais.`);
  if (a.dias !== b.dias) ressalvas.push(`A tem ${a.dias} dia${a.dias === 1 ? "" : "s"} e B tem ${b.dias}: um período mais longo tem mais tempo para o mercado mexer.`);
  if (ea.entradas || ea.saidas || eb.entradas || eb.saidas) ressalvas.push("Dinheiro colocado ou retirado muda o saldo, mas não é resultado: a comparação de “quem foi melhor” usa só o resultado líquido.");
  return {
    melhor: dif > 0 ? "a" : dif < 0 ? "b" : "igual", dif, partes, somaDasPartes: soma, partesFecham: soma === dif,
    maiorCausa: maior[0], ressalvas,
    mercado: { cotaA: a.precoFim - a.precoIni, cotaB: b.precoFim - b.precoIni, dolarA: a.cambioFim - a.cambioIni, dolarB: b.cambioFim - b.cambioIni },
  };
}
