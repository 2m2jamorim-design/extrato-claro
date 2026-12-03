// Motor de cálculo: funções puras, sem DOM, sem rede, sem ponto flutuante nas contas de dinheiro.
//
// Unidades inteiras:
//   preço da cota: centavos de dólar        (US$ 10,50  -> 1050)
//   câmbio: centésimos de real por dólar    (R$ 4,80    -> 480)
//   dinheiro: "u" = 1/10.000 de real        (R$ 1,00    -> 10000)
// Como centavos de dólar x centésimos de real = 1/10.000 de real, as contas são exatas.
// Convenções (ordem da decomposição, momento dos movimentos, custos): docs/CONVENCOES.md

export const U = 10000;
/** "1 cota" / "2 cotas": o texto concorda com o número. */
export const nCotas = (n) => `${n} ${n === 1 ? "cota" : "cotas"}`;
const TIPOS = new Set(["abertura", "aporte", "resgate", "taxa"]);
const MOEDAS = new Set(["USD", "BRL"]);
export const COLUNAS_MOVIMENTOS = ["id", "perfil", "data", "tipo", "quantidade", "preco_unitario", "moeda", "cambio_aplicado", "tarifa"];

// ---------- leitura de números e CSV ----------
export function decimalParaInteiro(texto, casas) {
  const t = String(texto ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  const [inteiro, frac = ""] = t.split(".");
  if (frac.length > casas) return NaN;
  const neg = inteiro.startsWith("-");
  const v = Number(inteiro.replace("-", "") + frac.padEnd(casas, "0"));
  return neg ? -v : v;
}

/** Separador do CSV: vírgula (padrão do projeto) ou ponto e vírgula (o que o Excel em português costuma gravar). */
function detectarSeparador(t) {
  const primeira = t.split(/\r?\n/, 1)[0] || "";
  const sem = primeira.replace(/"[^"]*"/g, "");
  return (sem.match(/;/g) || []).length > (sem.match(/,/g) || []).length ? ";" : ",";
}

export function lerCSV(texto) {
  const linhas = [];
  let campo = "", linha = [], aspas = false;
  const t = texto.replace(/^﻿/, "");
  const sep = detectarSeparador(t);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((x) => x !== "")) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); if (linha.some((x) => x !== "")) linhas.push(linha); }
  if (!linhas.length) return [];
  const cab = linhas[0].map((x) => x.trim());
  return linhas.slice(1).map((l) => Object.fromEntries(cab.map((k, i) => [k, (l[i] ?? "").trim()])));
}

/**
 * Confere o CSV antes de importar e devolve os problemas com o número da linha (contando a linha de nomes como 1).
 * Pega o que a leitura tolerante deixaria passar: aspas abertas e linhas com mais ou menos colunas que o cabeçalho.
 */
export function diagnosticarCSV(texto) {
  const erros = [];
  const t = String(texto ?? "").replace(/^﻿/, "");
  const sep = detectarSeparador(t);
  let aspas = false, aspasDesde = 0, linhaFis = 1, inicio = 1, cols = 1, vazio = true;
  const registros = [];
  const fecha = () => { if (!vazio || cols > 1) registros.push({ linha: inicio, cols }); cols = 1; vazio = true; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\n") linhaFis++;
    if (aspas) { if (c === '"' && t[i + 1] === '"') i++; else if (c === '"') aspas = false; vazio = false; }
    else if (c === '"') { aspas = true; aspasDesde = linhaFis; vazio = false; }
    else if (c === sep) { cols++; vazio = false; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") { i++; linhaFis++; } fecha(); inicio = linhaFis; }
    else if (c !== " " && c !== "\t") vazio = false;
  }
  if (aspas) erros.push(`Na linha ${aspasDesde} há aspas (") abertas e nunca fechadas. Feche as aspas ou tire-as.`);
  else fecha();
  if (registros.length) {
    const esperado = registros[0].cols;
    for (const r of registros.slice(1)) if (r.cols !== esperado) erros.push(`A linha ${r.linha} tem ${r.cols} colunas, mas o cabeçalho tem ${esperado}. Confira vírgulas ou ponto e vírgula a mais ou a menos.`);
  }
  return erros;
}

/** Número digitado ou colado (10,08 · 1.234,56 · 1 234,56 · 10.08) -> texto com ponto decimal, como o resto do projeto lê. */
export function normalizarNumero(t) {
  const x = String(t ?? "").trim().replace(/\s/g, "");
  return x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x;
}
/** Data digitada ou colada (15/06/2025 · 15-06-2025 · 2025-06-15) -> AAAA-MM-DD, ou o texto original se não entender (a validação explica). */
export function normalizarDataTexto(t) {
  const x = String(t ?? "").trim();
  const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(x);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : x;
}
/** Linha de um CSV de usuário -> campos do projeto, tolerando maiúsculas, espaços, vírgula decimal e datas dd/mm/aaaa. */
export function normalizarMovimentoImportado(r) {
  const v = (c) => String(r[c] ?? "").trim();
  return {
    id: v("id"), perfil: "meu", data: normalizarDataTexto(v("data")), tipo: v("tipo").toLowerCase(), quantidade: normalizarNumero(v("quantidade")),
    preco_unitario: normalizarNumero(v("preco_unitario")), moeda: v("moeda").toUpperCase(), cambio_aplicado: normalizarNumero(v("cambio_aplicado")), tarifa: normalizarNumero(v("tarifa")) || "0",
  };
}

export function lerCotacoes(texto) {
  return lerCSV(texto).map((r) => ({
    id: r.id, mes: r.mes,
    preco: decimalParaInteiro(r.preco_cota_usd, 2),
    cambio: decimalParaInteiro(r.cambio_referencia, 2),
  }));
}

export function lerMovimentos(texto) {
  return lerCSV(texto).map((r) => ({
    id: r.id, perfil: r.perfil, data: r.data, tipo: r.tipo,
    quantidade: Number(r.quantidade), preco: decimalParaInteiro(r.preco_unitario, 2),
    moeda: r.moeda, cambio: decimalParaInteiro(r.cambio_aplicado, 2), tarifa: decimalParaInteiro(r.tarifa, 2),
    _bruto: r,
  }));
}

// ---------- validação do livro-razão ----------
/** Cotações precisam ter id e mês únicos, valores válidos e meses seguidos (sem lacuna). Devolve a lista de erros. */
export function validarCotacoes(cotacoes = []) {
  const erros = [];
  const ids = new Set(), meses = new Set();
  for (const c of cotacoes) {
    const ref = c.id || c.mes || "(sem id)";
    if (!c.id) erros.push(`Cotação do mês ${c.mes || "?"} sem id.`);
    else if (ids.has(c.id)) erros.push(`Id de cotação repetido: ${c.id}.`);
    ids.add(c.id);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(c.mes || "")) { erros.push(`${ref}: mês de cotação inválido "${c.mes ?? ""}" (use AAAA-MM).`); continue; }
    if (meses.has(c.mes)) erros.push(`Mês de cotação repetido: ${c.mes} (cada mês deve ter uma única cotação).`);
    meses.add(c.mes);
    if (!Number.isFinite(c.preco) || c.preco <= 0) erros.push(`${ref}: preço da cota inválido (precisa ser maior que zero).`);
    else if (c.preco > LIMITES.precoCentavos) erros.push(`${ref}: preço da cota acima do limite de US$ ${(LIMITES.precoCentavos / 100).toLocaleString("pt-BR")}.`);
    if (!Number.isFinite(c.cambio) || c.cambio <= 0) erros.push(`${ref}: câmbio inválido (precisa ser maior que zero).`);
    else if (c.cambio > LIMITES.cambioCentesimos) erros.push(`${ref}: câmbio acima do limite de ${(LIMITES.cambioCentesimos / 100).toLocaleString("pt-BR")}.`);
  }
  const lista = [...meses].sort();
  for (let i = 1; i < lista.length; i++) {
    if (mesAnterior(lista[i]) !== lista[i - 1]) erros.push(`Falta a cotação de ${mesAnterior(lista[i])} (os meses precisam ser seguidos).`);
  }
  return erros;
}

export function validarLivro(linhas, cotacoes = []) {
  const erros = validarCotacoes(cotacoes);
  const vistos = new Map();
  for (const l of linhas) {
    const ref = l.id || "(sem id)";
    if (!l.id) erros.push("Linha sem id.");
    else if (!/^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,39}$/.test(l.id)) erros.push(`Id "${String(l.id).slice(0, 30)}" não é aceito: use letras, números, ponto, hífen ou barra (até 40 caracteres, começando por letra ou número).`);
    if (vistos.has(l.id)) erros.push(`Id duplicado: ${l.id}.`);
    vistos.set(l.id, true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.data || "")) erros.push(`${ref}: data inválida "${l.data ?? ""}" (use AAAA-MM-DD, por exemplo 2025-06-15).`);
    if (!TIPOS.has(l.tipo)) erros.push(`${ref}: tipo desconhecido "${l.tipo}".`);
    if (!MOEDAS.has(l.moeda)) erros.push(`${ref}: moeda desconhecida "${l.moeda}".`);
    if (!Number.isInteger(l.quantidade) || l.quantidade <= 0) erros.push(`${ref}: quantidade deve ser inteiro positivo.`);
    if (!Number.isFinite(l.preco) || l.preco <= 0) erros.push(`${ref}: preço unitário inválido (precisa ser maior que zero).`);
    if (!Number.isFinite(l.cambio) || l.cambio <= 0) erros.push(`${ref}: câmbio aplicado inválido.`);
    if (!Number.isFinite(l.tarifa) || l.tarifa < 0) erros.push(`${ref}: tarifa inválida.`);
    // limites que mantêm toda a conta em números inteiros seguros (nunca estoura sem aviso)
    if (l.quantidade > LIMITES.cotas) erros.push(`${ref}: quantidade acima do limite de ${LIMITES.cotas.toLocaleString("pt-BR")} cotas por linha.`);
    if (l.preco > LIMITES.precoCentavos) erros.push(`${ref}: preço da cota acima do limite de US$ ${(LIMITES.precoCentavos / 100).toLocaleString("pt-BR")}.`);
    if (l.cambio > LIMITES.cambioCentesimos) erros.push(`${ref}: câmbio acima do limite de ${(LIMITES.cambioCentesimos / 100).toLocaleString("pt-BR")}.`);
    if (l.tarifa > LIMITES.tarifaCentavos) erros.push(`${ref}: tarifa acima do limite de US$ ${(LIMITES.tarifaCentavos / 100).toLocaleString("pt-BR")}.`);
    if (l.tipo === "taxa" && l.tarifa !== 0) erros.push(`${ref}: linha de taxa não pode ter tarifa (evita contar o custo duas vezes).`);
    if (l.tipo === "abertura" && l.tarifa !== 0) erros.push(`${ref}: abertura não tem tarifa.`);
    if (l.moeda === "BRL" && l.cambio !== 100) erros.push(`${ref}: em reais o câmbio deve ser 1,00.`);
  }
  // datas: calendário real e dentro do período coberto pelas cotações (nada pode sumir do extrato em silêncio)
  const mesesCot = cotacoes.map((c) => c.mes).sort();
  if (mesesCot.length >= 2) {
    const [mZero, mIni, mFim] = [mesesCot[0], mesesCot[1], mesesCot[mesesCot.length - 1]];
    for (const l of linhas) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.data || "")) continue;
      if (!dataValida(l.data)) { erros.push(`${l.id || "(sem id)"}: a data ${l.data} não existe no calendário.`); continue; }
      const mes = l.data.slice(0, 7);
      if (l.tipo === "abertura") { if (mes > mZero) erros.push(`${l.id}: a abertura deve ser de ${nomeMes(mZero)} ou antes (data ${l.data}).`); }
      else if (mes < mIni || mes > mFim) erros.push(`${l.id || "(sem id)"}: a data ${l.data} está fora do período do extrato (${nomeMes(mIni)} a ${nomeMes(mFim)}); o movimento não apareceria.`);
    }
  }
  const perfisComAbertura = new Map();
  for (const l of linhas.filter((x) => x.tipo === "abertura")) perfisComAbertura.set(l.perfil, (perfisComAbertura.get(l.perfil) || 0) + 1);
  for (const [perfil, n] of perfisComAbertura) if (n > 1) erros.push(`Há ${n} linhas de abertura para o perfil "${perfil}"; só pode haver uma.`);
  const m0 = cotacoes.find((c) => c.mes === mesAnterior(primeiroMes(cotacoes)));
  for (const l of linhas.filter((x) => x.tipo === "abertura")) {
    if (m0 && (l.preco !== m0.preco || l.cambio !== m0.cambio)) {
      erros.push(`${l.id}: a abertura deve usar a cotação de ${m0.mes} (${fmtNum(m0.preco, 2)} / ${fmtNum(m0.cambio, 2)}).`);
    }
  }
  return { ok: erros.length === 0, erros };
}

export const LIMITES = { cotas: 100000, precoCentavos: 100000, cambioCentesimos: 2000, tarifaCentavos: 100000 };
export function dataValida(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return false;
  const [a, mes, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(a, mes - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === mes - 1 && t.getUTCDate() === d;
}

function primeiroMes(cotacoes) {
  return cotacoes.map((c) => c.mes).sort()[1];
}
function mesAnterior(mes) {
  if (!mes) return null;
  let [a, m] = mes.split("-").map(Number);
  m -= 1; if (m === 0) { m = 12; a -= 1; }
  return `${a}-${String(m).padStart(2, "0")}`;
}

// ---------- arredondamento e formatação ----------
export function arredondarCentavos(u) {
  // u (1/10.000 de real) -> centavos, empate para longe do zero (meio acima)
  const s = Math.sign(u) || 1;
  return s * Math.floor((Math.abs(u) + U / 200) / (U / 100));
}
export function fmtNum(inteiro, casas) {
  const neg = inteiro < 0;
  const s = String(Math.abs(inteiro)).padStart(casas + 1, "0");
  return (neg ? "-" : "") + s.slice(0, -casas) + "." + s.slice(-casas);
}
export function fmtBRL(u, { sinal = false } = {}) {
  const c = arredondarCentavos(u);
  return fmtCentavosBRL(c, { sinal });
}
export function fmtCentavosBRL(c, { sinal = false } = {}) {
  const abs = Math.abs(c);
  const reais = Math.floor(abs / 100);
  const cent = String(abs % 100).padStart(2, "0");
  const milhar = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const pre = c < 0 ? "− " : sinal && c > 0 ? "+ " : "";
  return `${pre}R$ ${milhar},${cent}`;
}
export function fmtUSD(cents, { sinal = false } = {}) {
  const abs = Math.abs(cents);
  const inteiro = Math.floor(abs / 100);
  const cent = String(abs % 100).padStart(2, "0");
  const milhar = String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const pre = cents < 0 ? "− " : sinal && cents > 0 ? "+ " : "";
  return `${pre}US$ ${milhar},${cent}`;
}
export function fmtCambio(h) {
  return fmtNum(h, 2).replace(".", ",");
}
/**
 * Variação percentual em décimos de ponto percentual (inteiro), arredondada para o mais próximo (meio acima, em módulo).
 * Devolve null quando a base é zero (não existe percentual). Só aritmética inteira.
 */
export function variacaoDecimos(novo, base) {
  if (!Number.isInteger(novo) || !Number.isInteger(base) || base === 0) return null;
  const dif = novo - base, den = Math.abs(base);
  const q = Math.floor((Math.abs(dif) * 1000 + Math.floor(den / 2)) / den);
  return dif < 0 ? -q : q;
}
/** 86 -> "+ 8,6%", -25 -> "− 2,5%", 0 -> "0,0%", null -> "sem base de comparação". */
export function fmtDecimosPct(d, { sinal = true } = {}) {
  if (d === null || d === undefined) return "sem base de comparação";
  const abs = Math.abs(d), txt = `${Math.floor(abs / 10)},${abs % 10}%`;
  if (!sinal || d === 0) return d === 0 ? "0,0%" : txt;
  return `${d < 0 ? "−" : "+"} ${txt}`;
}
/**
 * Régua desta demonstração para dizer se uma simulação está "boa": olha só o CUSTO (taxa de entrada + tarifa) e a SOBRA em relação ao valor enviado.
 * Não diz se o investimento vai render e não é recomendação. Limites em décimos de ponto percentual (30 = 3,0%).
 */
// Régua do boneco do dinheiro, em décimos de %, sobre o CUSTO TOTAL (taxa + tarifa + margem do câmbio). Inventada para a demonstração.
export const REGUA = { custoBomAte: 40, custoMedioAte: 80, sobraGrandeAcima: 50 };
const pctDecimos = (parte, todo) => Math.floor((parte * 1000 + Math.floor(todo / 2)) / todo);
export function avaliarSimulacao(r) {
  if (!r || !r.ok) return null;
  const valor = r.entrada.valorBRL;
  const custoDecimos = pctDecimos(r.custoTotalBRL, valor);
  const sobraDecimos = pctDecimos(r.sobraBRL, valor);
  const sobraGrande = sobraDecimos > REGUA.sobraGrandeAcima;
  let nivel = custoDecimos <= REGUA.custoBomAte ? "bom" : custoDecimos <= REGUA.custoMedioAte ? "medio" : "alto";
  if (nivel === "bom" && sobraGrande) nivel = "medio";
  let comDobro = null;
  if (nivel !== "bom" && valor * 2 <= 1000000000) {
    const r2 = simular({ ...r.entrada, valorBRL: valor * 2 });
    if (r2.ok) comDobro = { valorBRL: valor * 2, cotas: r2.cotas, custoDecimos: pctDecimos(r2.custoTotalBRL, valor * 2) };
  }
  return { nivel, custoDecimos, sobraDecimos, sobraGrande, comDobro };
}
export const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function nomeMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return `${NOMES_MES[m - 1]} de ${a}`;
}

// ---------- cálculo do extrato ----------
function diasEntre(d1, d2) {
  const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((t(d2) - t(d1)) / 86400000);
}

/**
 * Calcula o extrato mensal de um perfil. Se algo faltar ou não fechar, devolve { ok:false, erro }
 * (nunca inventa valor). Convenções em docs/CONVENCOES.md (CONV-1 a CONV-5).
 */
export function calcularExtrato(linhasPerfil, cotacoes, { carenciaDias = 30 } = {}) {
  const errosCot = validarCotacoes(cotacoes);
  if (errosCot.length) return { ok: false, erro: `Não foi possível calcular: as cotações têm problema. ${errosCot[0]}` };
  const porMes = new Map(cotacoes.map((c) => [c.mes, c]));
  const meses = cotacoes.map((c) => c.mes).sort().slice(1);
  const aberturas = linhasPerfil.filter((l) => l.tipo === "abertura");
  if (aberturas.length > 1) return { ok: false, erro: "Mais de uma linha de abertura para o mesmo perfil." };
  let qtd = aberturas.length ? aberturas[0].quantidade : 0;
  const idAbertura = aberturas.length ? aberturas[0].id : null;
  const resultado = [];
  // Lotes que ficam de um mês para o outro, com a data da compra original (a carência REG-7.2 vale entre meses).
  // A posição de abertura não tem data de compra: não está sujeita à carência.
  let ativos = qtd ? [{ qtd, data: null, id: "abertura/" + (idAbertura || "mes-anterior") }] : [];

  for (const mes of meses) {
    const ant = porMes.get(mesAnterior(mes));
    const atu = porMes.get(mes);
    if (!ant || !atu || ![ant.preco, ant.cambio, atu.preco, atu.cambio].every(Number.isFinite)) {
      return { ok: false, erro: `Não foi possível calcular ${mes}: falta cotação do fim do mês ou do mês anterior.` };
    }
    const mov = linhasPerfil
      .filter((l) => l.tipo !== "abertura" && l.data.slice(0, 7) === mes)
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1));

    // Para medir o mês, todo lote que já existia é reancorado no fechamento do mês anterior (preço e câmbio), mas
    // mantém a data e o id da compra original. Se não há posição, a lista fica vazia.
    const lotes = ativos.map((l) => ({ qtd: l.qtd, preco: ant.preco, cambio: ant.cambio, data: l.data, id: l.id, herdado: true }));
    let aportes = 0, resgatesBrutos = 0, custosEntrada = 0, custosSaida = 0, efAtivo = 0, efCambio = 0;
    const ids = { aportes: [], resgates: [], custos: [], taxas: [] };
    const passos = { aportes: [], resgates: [], custos: [], ativo: [], cambio: [] };

    for (const l of mov) {
      const valorTarifa = l.tarifa * l.cambio; // tarifa em USD (centavos) x câmbio (centésimos) -> u
      if (l.tipo === "aporte") {
        const v = l.quantidade * l.preco * l.cambio;
        aportes += v; ids.aportes.push(l.id);
        passos.aportes.push({ id: l.id, texto: `${nCotas(l.quantidade)} × ${fmtUSD(l.preco)} × câmbio ${fmtCambio(l.cambio)}`, valor: v });
        if (valorTarifa) { custosEntrada += valorTarifa; ids.custos.push(l.id); passos.custos.push({ id: l.id, texto: `tarifa fixa ${fmtUSD(l.tarifa)} × câmbio ${fmtCambio(l.cambio)}`, valor: valorTarifa }); }
        lotes.push({ qtd: l.quantidade, preco: l.preco, cambio: l.cambio, data: l.data, id: l.id });
      } else if (l.tipo === "resgate") {
        const v = l.quantidade * l.preco * l.cambio;
        resgatesBrutos += v; ids.resgates.push(l.id);
        passos.resgates.push({ id: l.id, texto: `${nCotas(l.quantidade)} × ${fmtUSD(l.preco)} × câmbio ${fmtCambio(l.cambio)}`, valor: v });
        if (valorTarifa) { custosSaida += valorTarifa; ids.custos.push(l.id); passos.custos.push({ id: l.id, texto: `tarifa fixa ${fmtUSD(l.tarifa)} × câmbio ${fmtCambio(l.cambio)} (descontada do valor recebido)`, valor: valorTarifa }); }
        let falta = l.quantidade;
        for (const lote of lotes) {
          if (!falta) break;
          const usa = Math.min(falta, lote.qtd);
          if (!usa) continue;
          if (lote.data && carenciaDias && diasEntre(lote.data, l.data) < carenciaDias) {
            return { ok: false, erro: `O resgate ${l.id} usa cotas compradas há menos de ${carenciaDias} dias (compra ${lote.id}, em ${lote.data}; carência, regra REG-7.2 v2).` };
          }
          const dA = usa * (l.preco - lote.preco) * lote.cambio;
          const dC = usa * l.preco * (l.cambio - lote.cambio);
          efAtivo += dA; efCambio += dC;
          passos.ativo.push({ id: l.id, texto: `${nCotas(usa)} vendida${usa === 1 ? "" : "s"}: (${fmtUSD(l.preco)} − ${fmtUSD(lote.preco)}) × câmbio base ${fmtCambio(lote.cambio)}`, valor: dA });
          passos.cambio.push({ id: l.id, texto: `${nCotas(usa)} vendida${usa === 1 ? "" : "s"}: ${fmtUSD(l.preco)} × (${fmtCambio(l.cambio)} − ${fmtCambio(lote.cambio)})`, valor: dC });
          lote.qtd -= usa; falta -= usa;
        }
        if (falta) return { ok: false, erro: `O resgate ${l.id} pede mais cotas do que existem na posição.` };
      } else if (l.tipo === "taxa") {
        const v = l.quantidade * l.preco * l.cambio;
        custosEntrada += v; ids.taxas.push(l.id); ids.custos.push(l.id);
        passos.custos.push({ id: l.id, texto: `taxa avulsa ${l.quantidade} × ${l.moeda === "BRL" ? fmtCentavosBRL(l.preco) : fmtUSD(l.preco)}`, valor: v });
      }
    }
    // Lotes herdados do mês anterior (todos reancorados no mesmo preço e câmbio) entram numa linha só na explicação;
    // as compras do mês aparecem uma a uma. Os totais são os mesmos de lote a lote.
    let hQtd = 0, hA = 0, hC = 0, hId = null, hLotes = 0;
    for (const lote of lotes) {
      if (!lote.qtd) continue;
      const dA = lote.qtd * (atu.preco - lote.preco) * lote.cambio;
      const dC = lote.qtd * atu.preco * (atu.cambio - lote.cambio);
      efAtivo += dA; efCambio += dC;
      if (lote.herdado) { hQtd += lote.qtd; hA += dA; hC += dC; hId = hId || lote.id; hLotes++; continue; }
      passos.ativo.push({ id: lote.id, texto: `${nCotas(lote.qtd)} (compra ${lote.id}): (${fmtUSD(atu.preco)} − ${fmtUSD(lote.preco)}) × câmbio base ${fmtCambio(lote.cambio)}`, valor: dA });
      passos.cambio.push({ id: lote.id, texto: `${nCotas(lote.qtd)} (compra ${lote.id}): ${fmtUSD(atu.preco)} × (${fmtCambio(atu.cambio)} − ${fmtCambio(lote.cambio)})`, valor: dC });
    }
    if (hQtd) {
      passos.ativo.unshift({ id: hId, texto: `${nCotas(hQtd)} (posição do início do mês): (${fmtUSD(atu.preco)} − ${fmtUSD(ant.preco)}) × câmbio base ${fmtCambio(ant.cambio)}`, valor: hA });
      passos.cambio.unshift({ id: hId, texto: `${nCotas(hQtd)} (posição do início do mês): ${fmtUSD(atu.preco)} × (${fmtCambio(atu.cambio)} − ${fmtCambio(ant.cambio)})`, valor: hC });
    }
    const qtdFinal = lotes.reduce((s, l) => s + l.qtd, 0);
    const saldoInicial = qtd * ant.preco * ant.cambio;
    const saldoFinal = qtdFinal * atu.preco * atu.cambio;
    const custos = custosEntrada + custosSaida;
    const entradas = aportes + custosEntrada;
    const saidas = resgatesBrutos - custosSaida;
    const resultadoLiq = efAtivo + efCambio - custos;
    const diferenca = saldoInicial + entradas - saidas + resultadoLiq - saldoFinal;
    if (diferenca !== 0) return { ok: false, erro: `Não foi possível calcular ${mes}: a reconciliação não fecha (diferença de ${diferenca} u).` };

    const m = {
      mes, qtdInicial: qtd, qtdFinal, precoFim: atu.preco, cambioFim: atu.cambio, precoIni: ant.preco, cambioIni: ant.cambio,
      saldoInicial, aportes, custosEntrada, entradas, resgatesBrutos, custosSaida, saidas, custos,
      efeitoAtivo: efAtivo, efeitoCambio: efCambio, resultadoLiquido: resultadoLiq, saldoFinal,
      semMovimentos: mov.length === 0, ids, passos, idsCotacao: [ant.id, atu.id], idAbertura,
      linhasDoMes: mov.map((l) => l.id),
      idsAnteriores: linhasPerfil.filter((l) => l.tipo !== "abertura" && l.data.slice(0, 7) < mes).map((l) => l.id),
      idsAnterioresQtd: linhasPerfil.filter((l) => (l.tipo === "aporte" || l.tipo === "resgate") && l.data.slice(0, 7) < mes).map((l) => l.id),
    };
    m.exibicao = montarExibicao(m);
    resultado.push(m);
    qtd = qtdFinal;
    ativos = lotes.filter((l) => l.qtd > 0).map((l) => ({ qtd: l.qtd, data: l.data, id: l.id }));
  }
  return { ok: true, meses: resultado };
}

// Valores em centavos como o usuário os lê, com linha de ajuste quando os arredondamentos não fecham.
export function montarExibicao(m) {
  const c = arredondarCentavos;
  const e = {
    saldoInicial: c(m.saldoInicial), entradas: c(m.entradas), saidas: c(m.saidas),
    efeitoAtivo: c(m.efeitoAtivo), efeitoCambio: c(m.efeitoCambio), custos: c(m.custos), saldoFinal: c(m.saldoFinal),
    aportes: c(m.aportes), custosEntrada: c(m.custosEntrada), resgatesBrutos: c(m.resgatesBrutos), custosSaida: c(m.custosSaida),
  };
  e.resultadoLiquido = e.efeitoAtivo + e.efeitoCambio - e.custos;
  e.ajuste = e.saldoFinal - (e.saldoInicial + e.entradas - e.saidas + e.resultadoLiquido);
  e.variacaoSaldo = e.saldoFinal - e.saldoInicial;
  return e;
}

// ---------- frases automáticas rastreáveis ----------
export function gerarFrases(m) {
  const e = m.exibicao;
  const f = [];
  const idsPosicao = [...(m.idAbertura ? [m.idAbertura] : []), ...m.idsAnteriores, ...m.idsCotacao];
  f.push({ id: "saldo", texto: `No fim de ${nomeMes(m.mes)} você tem ${fmtCentavosBRL(e.saldoFinal)} (${nCotas(m.qtdFinal)}).`, fontes: [...new Set([...(m.idAbertura ? [m.idAbertura] : []), ...m.idsAnterioresQtd, ...m.ids.aportes, ...m.ids.resgates, m.idsCotacao[1]])] });
  if (m.semMovimentos) {
    f.push({ id: "entrada", texto: "Neste mês você não aportou nem resgatou: nenhuma linha em movimentos.csv.", fontes: [] , semLinhas: true });
  }
  if (m.ids.aportes.length || e.custosEntrada) {
    const quais = [...new Set([...m.ids.aportes, ...m.ids.taxas])];
    f.push({ id: "entrada", texto: `Você colocou ${fmtCentavosBRL(e.entradas)} do seu bolso (${fmtCentavosBRL(e.aportes)} aplicados em cotas e ${fmtCentavosBRL(e.custosEntrada)} de custos pagos à parte).`, fontes: quais });
  }
  if (m.ids.resgates.length) {
    f.push({ id: "saida", texto: `Você recebeu ${fmtCentavosBRL(e.saidas)} de resgates (${fmtCentavosBRL(e.resgatesBrutos)} em cotas menos ${fmtCentavosBRL(e.custosSaida)} de tarifa).`, fontes: [...m.ids.resgates] });
  }
  f.push({ id: "mudou", texto: `O efeito da cota foi ${fmtCentavosBRL(e.efeitoAtivo, { sinal: true })} e o do dólar foi ${fmtCentavosBRL(e.efeitoCambio, { sinal: true })}.`, fontes: [...idsPosicao, ...m.ids.aportes, ...m.ids.resgates] });
  if (e.custos) f.push({ id: "custos", texto: `Os custos do mês somaram ${fmtCentavosBRL(e.custos)}.`, fontes: [...new Set(m.ids.custos)] });
  const explic = e.variacaoSaldo !== e.resultadoLiquido
    ? ` O saldo variou ${fmtCentavosBRL(e.variacaoSaldo, { sinal: true })}, mas só ${fmtCentavosBRL(e.resultadoLiquido, { sinal: true })} é resultado: o resto veio de aportes e resgates.`
    : "";
  f.push({ id: "resultado", texto: `O resultado líquido do mês foi ${fmtCentavosBRL(e.resultadoLiquido, { sinal: true })}.${explic}`, fontes: [...idsPosicao, ...new Set([...m.ids.aportes, ...m.ids.resgates, ...m.ids.custos])] });
  return f;
}

/** Confere se cada id citado numa frase existe no livro-razão ou nas cotações. */
export function verificarRastro(frase, idsConhecidos) {
  const ausentes = frase.fontes.filter((id) => {
    const base = id.startsWith("abertura/") ? id.slice(9) : id;
    return base !== "mes-anterior" && !idsConhecidos.has(base);
  });
  if (frase.semLinhas) return { ok: true, ausentes: [] };
  if (!frase.fontes.length) return { ok: false, ausentes: ["(frase sem fonte)"] };
  return { ok: ausentes.length === 0, ausentes };
}

export function idsConhecidosDe(linhas, cotacoes) {
  return new Set([...linhas.map((l) => l.id), ...cotacoes.map((c) => c.id)]);
}


// ---------- análise acumulada: de onde vem o saldo ----------
/**
 * Composição do saldo final ao longo de todo o período (exata em u).
 * saldo final = saldo inicial + colocou − retirou + ativo + câmbio − custos
 */
export function composicaoSaldo(meses) {
  if (!meses || !meses.length) return { ok: false, erro: "Não foi possível calcular: não há meses." };
  const t = { entradas: 0, saidas: 0, custos: 0, ativo: 0, cambio: 0, resultado: 0 };
  const serie = [];
  let melhor = null, pior = null;
  for (const m of meses) {
    t.entradas += m.entradas; t.saidas += m.saidas; t.custos += m.custos;
    t.ativo += m.efeitoAtivo; t.cambio += m.efeitoCambio; t.resultado += m.resultadoLiquido;
    serie.push({ mes: m.mes, entradas: t.entradas, saidas: t.saidas, custos: t.custos, ativo: t.ativo, cambio: t.cambio, resultado: t.resultado, saldoFinal: m.saldoFinal });
    if (!melhor || m.resultadoLiquido > melhor.resultadoLiquido) melhor = m;
    if (!pior || m.resultadoLiquido < pior.resultadoLiquido) pior = m;
  }
  const saldoInicial = meses[0].saldoInicial;
  const saldoFinal = meses[meses.length - 1].saldoFinal;
  const fecha = saldoInicial + t.entradas - t.saidas + t.resultado === saldoFinal && t.ativo + t.cambio - t.custos === t.resultado;
  const c = arredondarCentavos;
  const e = { saldoInicial: c(saldoInicial), entradas: c(t.entradas), saidas: c(t.saidas), ativo: c(t.ativo), cambio: c(t.cambio), custos: c(t.custos), saldoFinal: c(saldoFinal) };
  e.ajuste = e.saldoFinal - (e.saldoInicial + e.entradas - e.saidas + e.ativo + e.cambio - e.custos);
  return {
    ok: fecha, erro: fecha ? undefined : "Não foi possível calcular: a composição do saldo não fecha.",
    primeiroMes: meses[0].mes, ultimoMes: meses[meses.length - 1].mes,
    saldoInicial, saldoFinal, totais: t, serie, exibicao: e,
    melhorMes: { mes: melhor.mes, valor: c(melhor.resultadoLiquido) }, piorMes: { mes: pior.mes, valor: c(pior.resultadoLiquido) },
  };
}

/** Frases da composição, cada uma com os meses de origem. */
export function frasesComposicao(comp) {
  const e = comp.exibicao;
  const meses = `${comp.primeiroMes} a ${comp.ultimoMes}`;
  return [
    { texto: `Seu saldo de ${fmtCentavosBRL(e.saldoFinal)} em ${nomeMes(comp.ultimoMes)} tem cinco origens: ${fmtCentavosBRL(e.saldoInicial)} que você já tinha, ${fmtCentavosBRL(e.entradas)} que você colocou, ${fmtCentavosBRL(e.saidas)} retirados, ${fmtCentavosBRL(e.ativo + e.cambio, { sinal: true })} de efeito da cota e do dólar e ${fmtCentavosBRL(e.custos)} de custos.`, meses },
    { texto: `O melhor mês foi ${nomeMes(comp.melhorMes.mes)} (${fmtCentavosBRL(comp.melhorMes.valor, { sinal: true })}) e o pior foi ${nomeMes(comp.piorMes.mes)} (${fmtCentavosBRL(comp.piorMes.valor, { sinal: true })}).`, meses },
  ];
}

// ---------- simulador (Desafio 2) ----------
export const PARAMETROS_PADRAO = { descontoBp: 100, margemBp: 200, tarifaUsd: 1000, precoCota: 1000 };

/**
 * valorBRL em centavos, cambioRef em centésimos. Regras: TAX-1.1 (entrada 1%), CAM-1 (margem 2%),
 * TAX-2.1 (tarifa US$ 10), CAM-2 (arredondamentos). Cotas inteiras; a sobra não vira cota.
 */
export function simular({ valorBRL, cambioRef, descontoBp = 100, margemBp = 200, tarifaUsd = 1000, precoCota = 1000 }) {
  if (![valorBRL, cambioRef, descontoBp, margemBp, tarifaUsd, precoCota].every(Number.isInteger) || valorBRL <= 0 || cambioRef <= 0 || precoCota <= 0) {
    return { ok: false, erro: "Preencha valores válidos (números positivos)." };
  }
  if (valorBRL > 1000000000) return { ok: false, erro: "Valor acima do limite desta demonstração (R$ 10.000.000,00)." };
  const taxaEntrada = Math.floor((valorBRL * descontoBp + 5000) / 10000);        // centavos de real, meio acima
  const liquido = valorBRL - taxaEntrada;
  const cambioAplicado = Math.floor((cambioRef * (10000 + margemBp) + 5000) / 10000); // centésimos, meio acima
  const usd = Math.floor((liquido * 100) / cambioAplicado);                       // centavos de dólar, para baixo
  const usdInvestivel = usd - tarifaUsd;
  if (usdInvestivel < precoCota) {
    if (descontoBp >= 10000) return { ok: false, erro: "Com taxa de entrada de 100% ou mais, nada sobra para virar dólar. Use uma taxa menor." };
    // quanto seria o mínimo com estes números (busca a partir de uma estimativa, em centavos de real)
    let minimo = Math.ceil(((tarifaUsd + precoCota) * cambioAplicado * 10000) / (100 * (10000 - descontoBp))) - 3;
    for (let k = 0; k < 12; k++, minimo++) {
      const liq = minimo - Math.floor((minimo * descontoBp + 5000) / 10000);
      if (Math.floor((liq * 100) / cambioAplicado) - tarifaUsd >= precoCota) break;
    }
    return { ok: false, erro: `O valor não cobre a tarifa fixa e pelo menos uma cota. Com estes números, o mínimo para levar 1 cota é cerca de R$ ${(minimo / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` };
  }
  const cotas = Math.floor(usdInvestivel / precoCota);
  const sobraUsd = usdInvestivel - cotas * precoCota;
  // Partição exata do valor enviado, em u (1/10.000 de real): taxa + tarifa + cotas + sobra = valor enviado.
  // A sobra inclui o resto sub-centavo da conversão (CAM-2 arredonda para baixo), então a soma sempre fecha.
  const valorU = valorBRL * 100;
  const taxaU = taxaEntrada * 100;
  const tarifaU = tarifaUsd * cambioAplicado;
  const cotasU = cotas * precoCota * cambioAplicado;
  const sobraU = valorU - taxaU - tarifaU - cotasU;
  // Em centavos para mostrar: tarifa e cotas arredondam para baixo; a diferença vai para a sobra (nunca negativa).
  const tarifaBRL = Math.floor(tarifaU / 100);
  const valorCotasBRL = Math.floor(cotasU / 100);
  const sobraBRL = valorBRL - taxaEntrada - tarifaBRL - valorCotasBRL;
  // Cobranças à parte (aparecem como "custos" no extrato): taxa de entrada + tarifa fixa.
  const custoEfetivoBRL = taxaEntrada + tarifaBRL;
  // Custo TOTAL da operação (como o VET): taxa de entrada + tarifa + margem do câmbio (spread) que vem embutida no preço das cotas.
  // Margem = o que as cotas custaram no câmbio aplicado − o que valem no câmbio de referência. A sobra fica pelo valor que você pagou
  // (é dinheiro seu, em dólar), igual à tabela "Para onde foi cada real". Partição exata, em centavos:
  //   valor enviado = cotas no câmbio de referência + margem + taxa de entrada + tarifa + sobra.
  const cotasRefBRL = Math.floor((cotas * precoCota * cambioRef) / 100);
  const margemBRL = valorCotasBRL - cotasRefBRL;
  const custoTotalBRL = custoEfetivoBRL + margemBRL;
  const passos = [
    { n: 1, titulo: "Valor enviado", conta: fmtCentavosBRL(valorBRL), resultado: fmtCentavosBRL(valorBRL), regra: "SIM-1" },
    { n: 2, titulo: "Taxa de entrada", conta: `${fmtCentavosBRL(valorBRL)} × ${(descontoBp / 100).toString().replace(".", ",")}%`, resultado: fmtCentavosBRL(taxaEntrada), regra: "TAX-1.1" },
    { n: 3, titulo: "Valor que segue para câmbio", conta: `${fmtCentavosBRL(valorBRL)} − ${fmtCentavosBRL(taxaEntrada)}`, resultado: fmtCentavosBRL(liquido), regra: "TAX-1.1" },
    { n: 4, titulo: "Câmbio aplicado (com margem)", conta: `${fmtCambio(cambioRef)} × ${(10000 + margemBp) / 10000}`.replace(".", ","), resultado: fmtCambio(cambioAplicado), regra: "CAM-1" },
    { n: 5, titulo: "Conversão para dólar", conta: `${fmtCentavosBRL(liquido)} ÷ ${fmtCambio(cambioAplicado)}`, resultado: fmtUSD(usd), regra: "CAM-2" },
    { n: 6, titulo: "Tarifa fixa", conta: `${fmtUSD(usd)} − ${fmtUSD(tarifaUsd)}`, resultado: fmtUSD(usdInvestivel), regra: "TAX-2.1" },
    { n: 7, titulo: "Cotas compradas", conta: `${fmtUSD(usdInvestivel)} ÷ ${fmtUSD(precoCota)} (só cotas inteiras)`, resultado: `${nCotas(cotas)}`, regra: "SIM-2" },
    { n: 8, titulo: "Sobra (não vira cota, não é custo)", conta: `${fmtUSD(usdInvestivel)} − ${cotas} × ${fmtUSD(precoCota)}`, resultado: `${fmtUSD(sobraUsd)} (${fmtCentavosBRL(sobraBRL)})`, regra: "SIM-2" },
  ];
  return { ok: true, entrada: { valorBRL, cambioRef, descontoBp, margemBp, tarifaUsd, precoCota }, taxaEntrada, liquido, cambioAplicado, usd, usdInvestivel, cotas, sobraUsd, passos,
    tarifaBRL, valorCotasBRL, cotasRefBRL, sobraBRL, margemBRL, custoEfetivoBRL, custoTotalBRL,
    particaoU: { valor: valorU, taxa: taxaU, tarifa: tarifaU, cotas: cotasU, sobra: sobraU } };
}

/**
 * Caminho inverso (resgate): de cotas para reais, com as mesmas regras fictícias.
 * Dólares = cotas × preço da cota − tarifa fixa (TAX-2.1). Câmbio de venda = referência × (1 − margem), meio acima (CAM-1).
 * Reais = dólares × câmbio de venda, para baixo (CAM-2). A taxa de entrada (TAX-1.1) não existe na saída.
 * Custos do resgate = tarifa no câmbio de venda + margem (dólares × (referência − câmbio de venda)).
 */
export function simularResgate({ cotas, precoCota = PARAMETROS_PADRAO.precoCota, cambioRef, margemBp = PARAMETROS_PADRAO.margemBp, tarifaUsd = PARAMETROS_PADRAO.tarifaUsd }) {
  for (const [k, x] of Object.entries({ cotas, precoCota, cambioRef, margemBp, tarifaUsd })) if (!Number.isInteger(x) || x < 0) return { ok: false, erro: `Valor inválido em ${k}.` };
  if (cotas === 0) return { ok: false, erro: "Escreva quantas cotas quer resgatar (pelo menos 1)." };
  if (cotas > LIMITES.cotas) return { ok: false, erro: `Quantidade acima do limite desta demonstração (${LIMITES.cotas.toLocaleString("pt-BR")} cotas).` };
  if (precoCota === 0 || cambioRef === 0) return { ok: false, erro: "Preço da cota e câmbio precisam ser maiores que zero." };
  if (margemBp >= 10000) return { ok: false, erro: "Com margem de 100% ou mais não sobra nada no resgate." };
  const brutoUsd = cotas * precoCota;
  const usd = brutoUsd - tarifaUsd;
  if (usd <= 0) return { ok: false, erro: `O valor das cotas (${fmtUSD(brutoUsd)}) não cobre a tarifa fixa de ${fmtUSD(tarifaUsd)}.` };
  const cambioVenda = Math.floor((cambioRef * (10000 - margemBp) + 5000) / 10000);
  const reais = Math.floor((usd * cambioVenda) / 100);
  const brutoRefBRL = Math.floor((brutoUsd * cambioRef) / 100);
  const custoBRL = brutoRefBRL - reais;
  const passos = [
    { n: 1, titulo: "Cotas resgatadas", conta: `${nCotas(cotas)} × ${fmtUSD(precoCota)}`, resultado: fmtUSD(brutoUsd), regra: "SIM-2" },
    { n: 2, titulo: "Tarifa fixa", conta: `${fmtUSD(brutoUsd)} − ${fmtUSD(tarifaUsd)}`, resultado: fmtUSD(usd), regra: "TAX-2.1" },
    { n: 3, titulo: "Câmbio de venda (com margem)", conta: `${fmtCambio(cambioRef)} × ${(10000 - margemBp) / 10000}`.replace(".", ","), resultado: fmtCambio(cambioVenda), regra: "CAM-1" },
    { n: 4, titulo: "Conversão para reais", conta: `${fmtUSD(usd)} × ${fmtCambio(cambioVenda)}`, resultado: fmtCentavosBRL(reais), regra: "CAM-2" },
  ];
  return { ok: true, entrada: { cotas, precoCota, cambioRef, margemBp, tarifaUsd }, brutoUsd, usd, cambioVenda, reais, brutoRefBRL, custoBRL, passos };
}

/** Linhas de livro-razão equivalentes a um recibo do simulador (para ver no extrato do visitante). */
export function reciboParaLinhas(sim, { data = "2025-01-02", idBase = "S-001" } = {}) {
  const linhas = [{
    id: idBase + "-a", perfil: "voce", data, tipo: "aporte", quantidade: sim.cotas, preco: sim.entrada.precoCota,
    moeda: "USD", cambio: sim.cambioAplicado, tarifa: sim.entrada.tarifaUsd, _bruto: {},
  }];
  if (sim.taxaEntrada > 0) {
    linhas.push({ id: idBase + "-t", perfil: "voce", data, tipo: "taxa", quantidade: 1, preco: sim.taxaEntrada, moeda: "BRL", cambio: 100, tarifa: 0, _bruto: {} });
  }
  return linhas;
}

/**
 * Ponte entre o recibo e o extrato: o extrato mostra só o que virou cota (mais custos). A sobra não vira cota e não é
 * custo, então fica de fora do extrato; esta função mostra onde cada centavo enviado foi parar, para nada "sumir".
 * enviado = no extrato (cotas + tarifa + taxa) + sobra.
 */
export function reciboReconciliacao(sim) {
  const noExtrato = sim.valorCotasBRL + sim.custoEfetivoBRL;
  return { enviado: sim.entrada.valorBRL, cotas: sim.valorCotasBRL, custos: sim.custoEfetivoBRL, sobra: sim.sobraBRL, noExtrato, fecha: noExtrato + sim.sobraBRL === sim.entrada.valorBRL };
}

export function exportarCSV(colunas, linhas) {
  // Defesa contra "injeção de fórmula": planilhas executam texto que começa com = + - @ tab ou CR. Texto assim ganha um
  // apóstrofo na frente. Números (inclusive negativos) não são texto e ficam como estão.
  const NUMERO = /^-?\d+([.,]\d+)?$/;
  const esc = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s) && !NUMERO.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [colunas.join(","), ...linhas.map((l) => colunas.map((c) => esc(l[c])).join(","))].join("\n") + "\n";
}
