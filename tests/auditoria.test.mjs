// Testes nascidos das revisões independentes de 02/12/2026 (ChatGPT e Gemini) e da nossa própria rodada de auditoria.
// Cada teste reproduz um defeito que existia no commit c2945d5 e que agora precisa continuar corrigido.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  lerMovimentos, lerCotacoes, calcularExtrato, validarLivro, validarCotacoes, gerarFrases, verificarRastro, idsConhecidosDe,
  simular, reciboParaLinhas, reciboReconciliacao,
} from "../src/engine.js";

const ler = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const cotacoes = lerCotacoes(ler("data/cotacoes.csv"));
const movimentos = lerMovimentos(ler("data/movimentos.csv"));
const L = (id, data, tipo, quantidade, preco = 1000, cambio = 500, tarifa = 0) =>
  ({ id, perfil: "t", data, tipo, quantidade, preco, moeda: tipo === "taxa" ? "BRL" : "USD", cambio, tarifa });
const ABERTURA = (q = 100) => L("A-1", "2024-12-31", "abertura", q);

// ---------- 1. sobra do simulador: não é custo e não pode sumir ----------
test("simulador: R$ 1.020,00 -> 18 cotas; a sobra de US$ 8,00 aparece separada dos custos", () => {
  const s = simular({ valorBRL: 102000, cambioRef: 500 });
  assert.equal(s.ok, true);
  assert.equal(s.cotas, 18);
  assert.equal(s.sobraUsd, 800);
  assert.equal(s.taxaEntrada, 1020);
  assert.equal(s.tarifaBRL, 5100);
  assert.equal(s.valorCotasBRL, 91800);
  assert.equal(s.custoEfetivoBRL, 6120, "custo = taxa de entrada + tarifa; sem a sobra");
  // custo total (como o VET), conta à mão: taxa R$ 10,20 + tarifa R$ 51,00 + margem das 18 cotas (R$ 918,00 − R$ 900,00 = R$ 18,00) = R$ 79,20
  assert.equal(s.custoTotalBRL, 7920, "custo total inclui a margem do câmbio (spread)");
  assert.equal(s.margemBRL, 1800);
  assert.equal(s.sobraBRL, 4080, "US$ 8,00 a R$ 5,10");
  assert.equal(s.custoEfetivoBRL + s.valorCotasBRL + s.sobraBRL, 102000, "tudo o que foi enviado está explicado");
  assert.ok(s.passos.some((p) => /Sobra/.test(p.titulo)), "a sobra tem um passo próprio na conta");
});

test("simulador: nos cenários A e B do desafio os números oficiais continuam (197 e 179 cotas)", () => {
  const a = simular({ valorBRL: 1020000, cambioRef: 500 });
  assert.equal(a.cotas, 197); assert.equal(a.sobraBRL, 0); assert.equal(a.custoEfetivoBRL, 15300);
  const b = simular({ valorBRL: 1020000, cambioRef: 550 });
  assert.equal(b.cotas, 179);
  assert.equal(b.custoEfetivoBRL + b.valorCotasBRL + b.sobraBRL, 1020000);
});

test("simulador (propriedade): para qualquer valor, câmbio e preço, a soma das partes é exatamente o valor enviado", () => {
  let n = 0, semente = 12345;
  const aleat = (a, b) => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return a + (semente % (b - a + 1)); };
  for (let i = 0; i < 3000; i++) {
    const s = simular({ valorBRL: aleat(1000, 50000000), cambioRef: aleat(300, 900), descontoBp: aleat(0, 500), margemBp: aleat(0, 600), tarifaUsd: aleat(0, 3000), precoCota: aleat(100, 5000) });
    if (!s.ok) continue; n++;
    assert.ok(s.sobraBRL >= 0, "a sobra nunca é negativa");
    assert.ok(s.sobraUsd >= 0 && s.sobraUsd < s.entrada.precoCota, "a sobra é menor que uma cota");
    assert.equal(s.custoEfetivoBRL + s.valorCotasBRL + s.sobraBRL, s.entrada.valorBRL);
    const p = s.particaoU;
    assert.equal(p.taxa + p.tarifa + p.cotas + p.sobra, p.valor, "partição exata em u");
    assert.ok(p.sobra >= 0);
  }
  assert.ok(n > 2000, "a maioria dos casos sorteados é válida");
});

test("recibo -> extrato: o que foi enviado fecha com o que aparece no extrato mais a sobra", () => {
  const s = simular({ valorBRL: 102000, cambioRef: 500 });
  const r = reciboReconciliacao(s);
  assert.equal(r.fecha, true);
  assert.equal(r.enviado, 102000);
  assert.equal(r.sobra, 4080);
  const ext = calcularExtrato(reciboParaLinhas(s), cotacoes);
  assert.equal(ext.ok, true);
  const jan = ext.meses[0];
  assert.equal(jan.qtdFinal, 18);
  assert.equal(jan.exibicao.entradas, 97920, "no extrato entra o que virou cota e custo (R$ 979,20)");
  assert.equal(jan.exibicao.entradas + r.sobra, 102000, "extrato + sobra = valor enviado: R$ 40,80 não somem");
});

// ---------- 2. carência de 30 dias vale entre meses ----------
test("carência: 1, 29 e 30 dias, no mesmo mês e atravessando a virada de mês", () => {
  const casos = [
    ["2025-01-10", "2025-01-11", false, "mesmo mês, 1 dia"],
    ["2025-01-31", "2025-02-01", false, "virada de mês, 1 dia"],
    ["2025-01-15", "2025-02-13", false, "virada de mês, 29 dias"],
    ["2025-01-15", "2025-02-14", true, "virada de mês, 30 dias"],
    ["2025-01-15", "2025-02-15", true, "virada de mês, 31 dias"],
    ["2025-11-25", "2025-12-24", false, "novembro -> dezembro, 29 dias"],
    ["2025-11-25", "2025-12-25", true, "novembro -> dezembro, 30 dias"],
  ];
  for (const [compra, resgate, aceita, nome] of casos) {
    const r = calcularExtrato([L("C", compra, "aporte", 10), L("R", resgate, "resgate", 5)], cotacoes); // sem abertura: o resgate tem de usar a compra
    assert.equal(r.ok, aceita, `${nome}: ${r.erro || "aceito"}`);
    if (!aceita) assert.match(r.erro, /carência/);
  }
});

test("carência: lote comprado há mais de um mês continua livre; a abertura nunca tem carência", () => {
  const r = calcularExtrato([ABERTURA(), L("C", "2025-01-20", "aporte", 10), L("R", "2025-03-05", "resgate", 110)], cotacoes);
  assert.equal(r.ok, true, r.erro);
  assert.equal(r.meses[2].qtdFinal, 0);
  assert.equal(calcularExtrato([ABERTURA(), L("R", "2025-01-01", "resgate", 100)], cotacoes).ok, true, "abertura sai no dia 1");
});

test("carência: FIFO atravessando lotes de meses diferentes", () => {
  const base = [ABERTURA(100), L("C", "2025-02-20", "aporte", 50)];
  // 100 cotas saem da abertura (livre); 150 precisariam do lote de fevereiro (9 dias em 01/03)
  assert.equal(calcularExtrato([...base, L("R", "2025-03-01", "resgate", 100)], cotacoes).ok, true);
  const r = calcularExtrato([...base, L("R", "2025-03-01", "resgate", 101)], cotacoes);
  assert.equal(r.ok, false);
  assert.match(r.erro, /compra C/, "a mensagem diz de qual compra veio o problema");
  assert.equal(calcularExtrato([...base, L("R", "2025-03-25", "resgate", 150)], cotacoes).ok, true, "depois de 30 dias libera");
});

test("os extratos dos três perfis fictícios continuam fechando ao centavo com os lotes que atravessam os meses", () => {
  for (const p of ["ana", "bruno", "carla"]) {
    const r = calcularExtrato(movimentos.filter((l) => l.perfil === p), cotacoes);
    assert.equal(r.ok, true, p + ": " + r.erro);
    for (const m of r.meses) assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal);
  }
});

// ---------- 3. cotações: nunca aceitar dado duplicado ou ambíguo ----------
test("cotações: mês repetido, id repetido, lacuna e valores inválidos são recusados com mensagem clara", () => {
  const dup = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,10.00,5.00\nC2,2025-01,10.00,5.00\nC3,2025-01,11.00,5.00\n");
  assert.ok(validarCotacoes(dup).some((e) => /Mês de cotação repetido: 2025-01/.test(e)));
  const idDup = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,10.00,5.00\nC1,2025-01,10.00,5.00\n");
  assert.ok(validarCotacoes(idDup).some((e) => /Id de cotação repetido: C1/.test(e)));
  const lacuna = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,10.00,5.00\nC2,2025-02,10.00,5.00\n");
  assert.ok(validarCotacoes(lacuna).some((e) => /Falta a cotação de 2025-01/.test(e)));
  const zero = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,0.00,5.00\nC2,2025-01,10.00,0.00\n");
  assert.equal(validarCotacoes(zero).length, 2);
  const mesRuim = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,10.00,5.00\nC2,2025-13,10.00,5.00\n");
  assert.ok(validarCotacoes(mesRuim).some((e) => /mês de cotação inválido/.test(e)));
  assert.equal(validarCotacoes(cotacoes).length, 0, "as cotações fictícias do projeto são válidas");
});

test("cotações duplicadas: nem o validador nem o motor deixam processar o mesmo mês duas vezes", () => {
  const dup = lerCotacoes("id,mes,preco_cota_usd,cambio_referencia\nC1,2024-12,10.00,5.00\nC2,2025-01,10.00,5.00\nC3,2025-01,10.00,5.00\nC4,2025-02,10.00,5.00\n");
  const linhas = [ABERTURA(0 + 1), L("C", "2025-01-10", "aporte", 1)];
  const v = validarLivro(linhas, dup);
  assert.equal(v.ok, false);
  const r = calcularExtrato(linhas, dup);
  assert.equal(r.ok, false);
  assert.match(r.erro, /Não foi possível calcular/);
  assert.equal(r.meses, undefined);
});

// ---------- 4. rastro: a frase do saldo cita tudo o que forma a quantidade de cotas ----------
test("rastro: a frase do saldo cita a abertura, os aportes e resgates anteriores e a cotação", () => {
  const r = calcularExtrato(movimentos.filter((l) => l.perfil === "ana"), cotacoes);
  const conhecidos = idsConhecidosDe(movimentos, cotacoes);
  const dez = r.meses[11];
  const saldo = gerarFrases(dez).find((f) => f.id === "saldo");
  const esperados = movimentos.filter((l) => l.perfil === "ana" && (l.tipo === "abertura" || l.tipo === "aporte" || l.tipo === "resgate")).map((l) => l.id);
  for (const id of esperados) assert.ok(saldo.fontes.includes(id), `a frase do saldo de dezembro deve citar ${id}`);
  assert.ok(saldo.fontes.includes("C-2025-12"));
  assert.equal(saldo.fontes.some((id) => movimentos.find((l) => l.id === id)?.tipo === "taxa"), false, "taxas não mudam a quantidade de cotas");
  assert.equal(verificarRastro(saldo, conhecidos).ok, true);
  // se uma das linhas citadas sumir da base, o rastro acusa
  const faltando = new Set(conhecidos); faltando.delete(esperados[1]);
  assert.equal(verificarRastro(saldo, faltando).ok, false);
});

// ---------- 5. oráculo independente: motor × modelo simples, com carência ----------
function oraculo(linhas, cot) {
  const por = new Map(cot.map((c) => [c.mes, c]));
  const meses = cot.map((c) => c.mes).sort().slice(1);
  const dias = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5);
  const ab = linhas.find((l) => l.tipo === "abertura");
  let lotes = ab ? [{ q: ab.quantidade, compra: null, mesCompra: null, p: ab.preco, c: ab.cambio }] : [];
  const saida = [];
  for (const mes of meses) {
    const [a, m] = mes.split("-").map(Number); const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
    const ant = por.get(mesAnt), atu = por.get(mes);
    let ativo = 0, cambio = 0;
    // base de cada lote neste mês: fechamento do mês anterior (se já existia) ou o próprio preço de compra
    const base = (l) => (l.mesCompra === mes ? { p: l.p, c: l.c } : { p: ant.preco, c: ant.cambio });
    for (const mv of linhas.filter((x) => x.tipo !== "abertura" && x.data.slice(0, 7) === mes).sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : x.id < y.id ? -1 : 1))) {
      if (mv.tipo === "aporte") lotes.push({ q: mv.quantidade, compra: mv.data, mesCompra: mes, p: mv.preco, c: mv.cambio });
      if (mv.tipo === "resgate") {
        let falta = mv.quantidade;
        for (const l of lotes) {
          if (!falta) break; const usa = Math.min(falta, l.q); if (!usa) continue;
          if (l.compra && dias(l.compra, mv.data) < 30) return { erro: "carencia" };
          const b = base(l); ativo += usa * (mv.preco - b.p) * b.c; cambio += usa * mv.preco * (mv.cambio - b.c);
          l.q -= usa; falta -= usa;
        }
        if (falta) return { erro: "posicao" };
      }
    }
    for (const l of lotes) { if (!l.q) continue; const b = base(l); ativo += l.q * (atu.preco - b.p) * b.c; cambio += l.q * atu.preco * (atu.cambio - b.c); }
    lotes = lotes.filter((l) => l.q > 0);
    saida.push({ mes, qtd: lotes.reduce((s, l) => s + l.q, 0), ativo, cambio });
  }
  return { meses: saida };
}

test("motor × oráculo independente em 600 livros sorteados (inclui carência, FIFO e resgates impossíveis)", () => {
  let semente = 987654321;
  const aleat = (a, b) => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return a + ((semente >>> 8) % (b - a + 1)); };
  const dia = () => `2025-${String(aleat(1, 12)).padStart(2, "0")}-${String(aleat(1, 28)).padStart(2, "0")}`;
  let ok = 0, carencia = 0, posicao = 0;
  for (let i = 0; i < 600; i++) {
    const linhas = [];
    if (aleat(0, 4)) linhas.push(L("A", "2024-12-31", "abertura", aleat(1, 200), 1000, 500));
    const n = aleat(1, 8); let disponivel = linhas[0]?.quantidade ?? 0;
    for (let k = 0; k < n; k++) {
      const aporte = disponivel < 5 || aleat(0, 2) > 0;
      if (aporte) { const q = aleat(1, 120); disponivel += q; linhas.push(L(`M${k}`, dia(), "aporte", q, aleat(800, 1300), aleat(450, 600), aleat(0, 1) * 1000)); }
      else { const q = aleat(1, Math.max(1, disponivel + (aleat(0, 9) === 0 ? 20 : 0))); disponivel -= q; linhas.push(L(`M${k}`, dia(), "resgate", q, aleat(800, 1300), aleat(450, 600), aleat(0, 1) * 1000)); }
    }
    const esperado = oraculo(linhas, cotacoes);
    const r = calcularExtrato(linhas, cotacoes);
    if (esperado.erro) {
      assert.equal(r.ok, false, `caso ${i}: o oráculo recusa (${esperado.erro}) e o motor aceitou`);
      if (esperado.erro === "carencia") { assert.match(r.erro, /carência/); carencia++; } else { assert.match(r.erro, /pede mais cotas|carência/); posicao++; }
      continue;
    }
    assert.equal(r.ok, true, `caso ${i}: ${r.erro}`);
    ok++;
    r.meses.forEach((m, j) => {
      assert.equal(m.qtdFinal, esperado.meses[j].qtd, `caso ${i}, ${m.mes}: cotas`);
      assert.equal(m.efeitoAtivo, esperado.meses[j].ativo, `caso ${i}, ${m.mes}: efeito do ativo`);
      assert.equal(m.efeitoCambio, esperado.meses[j].cambio, `caso ${i}, ${m.mes}: efeito do câmbio`);
      assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal, `caso ${i}, ${m.mes}: reconciliação`);
    });
  }
  assert.ok(ok > 150 && carencia > 20, `cobertura do sorteio: ${ok} aceitos, ${carencia} por carência, ${posicao} por posição`);
});

// ---------- 6. importação de CSV como o Excel em português grava ----------
import { lerCSV, normalizarMovimentoImportado, normalizarNumero } from "../src/engine.js";
test("importação: CSV com ponto e vírgula, BOM, quebras de linha do Windows, vírgula decimal, datas dd/mm/aaaa e tipos com maiúscula", () => {
  const original = ler("data/movimentos.csv").trim().split("\n");
  const ptbr = original.map((linha, i) => {
    if (i === 0) return linha.replaceAll(",", ";");
    const c = linha.split(",");
    const [a, m, d] = c[2].split("-");
    return [c[0], c[1], `${d}/${m}/${a}`, c[3][0].toUpperCase() + c[3].slice(1), c[4], c[5].replace(".", ","), c[6].toLowerCase(), c[7].replace(".", ","), c[8].replace(".", ",")].join(";");
  });
  const texto = "﻿" + ptbr.join("\r\n") + "\r\n";
  const rows = lerCSV(texto);
  assert.equal(rows.length, original.length - 1);
  const soAna = rows.filter((r) => r.perfil === "ana");
  const linhas = lerMovimentos(exportarCSVLinhas(soAna.map(normalizarMovimentoImportado)));
  const v = validarLivro(linhas, cotacoes);
  assert.equal(v.ok, true, JSON.stringify(v.erros));
  const esperado = calcularExtrato(movimentos.filter((l) => l.perfil === "ana"), cotacoes).meses.map((m) => m.saldoFinal);
  assert.deepEqual(calcularExtrato(linhas, cotacoes).meses.map((m) => m.saldoFinal), esperado, "mesmos 12 saldos da Ana, lidos do CSV em formato brasileiro");
});
import { exportarCSV, COLUNAS_MOVIMENTOS } from "../src/engine.js";
const exportarCSVLinhas = (rows) => exportarCSV(COLUNAS_MOVIMENTOS, rows);

test("importação: números e datas coloquiais", () => {
  assert.equal(normalizarNumero("1.234,56"), "1234.56");
  assert.equal(normalizarNumero(" 10,08 "), "10.08");
  assert.equal(normalizarNumero("10.08"), "10.08");
  assert.equal(normalizarNumero("1 234,5"), "1234.5");
  const r = normalizarMovimentoImportado({ id: " P-1 ", perfil: "x", data: "5/3/2025", tipo: " APORTE ", quantidade: "10", preco_unitario: "10,08", moeda: "usd", cambio_aplicado: "5,28", tarifa: "" });
  assert.deepEqual(r, { id: "P-1", perfil: "meu", data: "2025-03-05", tipo: "aporte", quantidade: "10", preco_unitario: "10.08", moeda: "USD", cambio_aplicado: "5.28", tarifa: "0" });
});

test("ids estranhos (HTML, fórmula de planilha, comprimento absurdo) são recusados na validação", () => {
  for (const id of ["<img src=x onerror=alert(1)>", "=HYPERLINK(\"http://x\")", "+cmd", "-1+1", "@SUM(A1)", "a".repeat(41), "com espaço", "ação-1", "\tM-1"]) {
    const v = validarLivro([L(id, "2025-01-10", "aporte", 1)], cotacoes);
    assert.equal(v.ok, false, `deveria recusar o id ${JSON.stringify(id)}`);
    assert.ok(v.erros.some((e) => /não é aceito|sem id/.test(e)));
  }
  for (const id of ["M-001", "P-ABCD12", "1", "2025/01/a.b_c-d"]) assert.equal(validarLivro([L(id, "2025-01-10", "aporte", 1)], cotacoes).ok, true, id);
});

// ---------- 7. exportar CSV não vira "injeção de fórmula" (achado da bateria de 50 testes) ----------
import { exportarCSV as exportarCSVSeguro } from "../src/engine.js";
test("exportar CSV: texto que começa com = + - @ tab é neutralizado; números negativos ficam como estão", () => {
  const out = exportarCSVSeguro(["id", "valor", "nota"], [{ id: "a", valor: "-12.50", nota: "=HYPERLINK(\"http://x\")" }, { id: "b", valor: "-5", nota: "+cmd" }, { id: "c", valor: "3", nota: "@SUM(A1)" }, { id: "d", valor: "3", nota: "-2+3" }, { id: "e", valor: "3", nota: "\t=1" }]);
  const cel = lerCSV(out).flatMap((r) => [r.valor, r.nota]);
  assert.ok(cel.every((c) => !/^[=+\-@\t\r]/.test(c) || /^-?\d+([.,]\d+)?$/.test(c)), JSON.stringify(cel));
  assert.equal(lerCSV(out)[0].valor, "-12.50");
});

// ---------- CSV importado: aspas abertas e colunas a mais/menos (achado A5) ----------
import { diagnosticarCSV } from "../src/engine.js";
test("diagnosticarCSV aponta aspas abertas e linha com número de colunas diferente do cabeçalho, com o número da linha", () => {
  const cab = "id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa";
  assert.deepEqual(diagnosticarCSV(cab + "\nP-1,meu,2025-08-15,aporte,10,10.00,USD,5.00,10.00\n"), []);
  assert.deepEqual(diagnosticarCSV(cab + "\r\nP-1,meu,2025-08-15,aporte,10,10.00,USD,5.00,10.00\r\n"), []);
  const aberto = diagnosticarCSV(cab + '\nP-1,meu,2025-08-15,aporte,10,10.00,USD,5.00,"10.00');
  assert.equal(aberto.length, 1); assert.match(aberto[0], /linha 2.*aspas/);
  const curta = diagnosticarCSV(cab + "\nP-1,meu,2025-08-15,aporte,10\n");
  assert.match(curta[0], /linha 2 tem 5 colunas, mas o cabeçalho tem 9/);
  const longa = diagnosticarCSV(cab + "\nP-1,meu,2025-08-15,aporte,10,10.00,USD,5.00,10.00,extra\n");
  assert.match(longa[0], /linha 2 tem 10 colunas/);
  assert.deepEqual(diagnosticarCSV(cab.replaceAll(",", ";") + "\nP-1;meu;2025-08-15;aporte;10;10,00;USD;5,00;10,00\n"), []);
  assert.deepEqual(diagnosticarCSV(cab + '\nP-1,meu,2025-08-15,aporte,10,"10,00",USD,"5,00",10.00\n'), [], "vírgula dentro de aspas conta como um campo só");
});
