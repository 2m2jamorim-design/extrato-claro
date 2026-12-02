import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lerCotacoes, lerMovimentos, lerCSV, calcularExtrato } from "../src/engine.js";
import { lerCotacoesDiarias, validarDiarias, criarSerie, analisarIntervalo, periodosDoMes, janelaDaVisao, calcularPeriodos, compararPeriodos, ultimoDiaDoMes, somarDias, diasNoMes } from "../src/periodos.js";

const ler = (c) => readFileSync(new URL("../" + c, import.meta.url), "utf8");
const cot = lerCotacoes(ler("data/cotacoes.csv"));
const mov = lerMovimentos(ler("data/movimentos.csv"));
const diarias = lerCotacoesDiarias(ler("data/cotacoes_diarias.csv"));
const serie = criarSerie(diarias);
const MESES = cot.map((c) => c.mes).sort().slice(1);
const PERFIS = ["ana", "bruno", "carla"];
const linhas = (p) => mov.filter((l) => l.perfil === p);
const CAMPOS = ["saldoInicial", "entradas", "saidas", "custos", "efeitoAtivo", "efeitoCambio", "resultadoLiquido", "saldoFinal", "qtdInicial", "qtdFinal"];

test("série diária: sem lacuna, e o último dia de cada mês é exatamente a cotação mensal", () => {
  assert.deepEqual(validarDiarias(diarias, cot), []);
  assert.equal(diarias.length, 366);
  // estraga de propósito: lacuna, valor diferente do mensal e id repetido têm de ser pegos
  assert.ok(validarDiarias(diarias.filter((d) => d.data !== "2025-03-10"), cot).some((e) => e.includes("seguidas")));
  const errada = diarias.map((d) => (d.data === "2025-03-31" ? { ...d, preco: d.preco + 1 } : d));
  assert.ok(validarDiarias(errada, cot).some((e) => e.includes("não bate com a cotação mensal")));
  assert.ok(validarDiarias([...diarias, diarias[5]], cot).some((e) => e.includes("repetido")));
});

test("dados de demonstração: preço e dia de cada aporte/resgate em dólar batem com a cotação diária daquele dia", () => {
  for (const l of mov.filter((x) => x.tipo === "aporte" || x.tipo === "resgate")) {
    assert.equal(l.preco, serie.get(l.data).preco, `${l.id}: preço do movimento ≠ cotação do dia ${l.data}`);
    const ref = serie.get(l.data).cambio, aplicado = l.cambio;
    assert.equal(aplicado, Math.floor((ref * (l.tipo === "aporte" ? 102 : 98) + 50) / 100), `${l.id}: câmbio aplicado ≠ referência do dia ± 2%`);
  }
});

test("mês pelo motor novo = mês pelo extrato mensal, ao u e na tela (todos os perfis)", () => {
  for (const p of PERFIS) {
    const ext = calcularExtrato(linhas(p), cot);
    for (const m of ext.meses) {
      const n = analisarIntervalo(linhas(p), serie, `${m.mes}-01`, ultimoDiaDoMes(m.mes));
      for (const k of CAMPOS) assert.equal(n[k], m[k], `${p} ${m.mes} ${k}`);
      assert.deepEqual(n.exibicao, m.exibicao, `${p} ${m.mes} exibição`);
    }
  }
});

test("gabarito independente em Python: todos os 1.383 períodos (dias, semanas, quinzenas, meses e ano) batem ao u", () => {
  const gab = lerCSV(ler("data/gabarito_periodos.csv"));
  assert.equal(gab.length, 1383);
  const campos = { qtd_inicial: "qtdInicial", qtd_final: "qtdFinal", saldo_inicial_u: "saldoInicial", entradas_u: "entradas", saidas_u: "saidas", custos_u: "custos", efeito_ativo_u: "efeitoAtivo", efeito_cambio_u: "efeitoCambio", resultado_liquido_u: "resultadoLiquido", saldo_final_u: "saldoFinal" };
  for (const g of gab) {
    const p = analisarIntervalo(linhas(g.perfil), serie, g.ini, g.fim);
    assert.ok(p.ok, `${g.perfil} ${g.id}: ${p.erro}`);
    for (const [col, k] of Object.entries(campos)) assert.equal(p[k], Number(g[col]), `${g.perfil} ${g.tipo} ${g.id} ${k}`);
  }
  // e o site gera exatamente os mesmos períodos (mesmos ids e datas) que o gabarito
  const doSite = new Set(MESES.flatMap((m) => ["dia", "semana", "quinzena", "mes"].flatMap((t) => periodosDoMes(m, t).map((d) => `${t}|${d.id}|${d.ini}|${d.fim}`))));
  for (const g of gab.filter((x) => x.perfil === "ana" && x.tipo !== "ano")) assert.ok(doSite.has(`${g.tipo}|${g.id}|${g.ini}|${g.fim}`), `o site não tem o período ${g.tipo} ${g.id}`);
  assert.equal(doSite.size, gab.filter((x) => x.perfil === "ana" && x.tipo !== "ano").length);
});

test("os totais fecham entre as escalas: dias, semanas, quinzenas e meses somam o mês e o ano, ao u", () => {
  for (const p of PERFIS) {
    let ano = { entradas: 0, saidas: 0, custos: 0, resultadoLiquido: 0 };
    for (const mes of MESES) {
      const mensal = analisarIntervalo(linhas(p), serie, `${mes}-01`, ultimoDiaDoMes(mes));
      for (const tipo of ["dia", "semana", "quinzena"]) {
        const ps = calcularPeriodos(linhas(p), serie, periodosDoMes(mes, tipo)).periodos;
        for (const k of ["entradas", "saidas", "custos", "resultadoLiquido"]) assert.equal(ps.reduce((s, x) => s + x[k], 0), mensal[k], `${p} ${mes} Σ${tipo} ${k}`);
        assert.equal(ps[0].saldoInicial, mensal.saldoInicial); assert.equal(ps.at(-1).saldoFinal, mensal.saldoFinal);
        for (let i = 1; i < ps.length; i++) { assert.equal(ps[i].saldoInicial, ps[i - 1].saldoFinal, `${p} ${tipo} ${ps[i].id}: o saldo final de um período é o inicial do seguinte`); assert.equal(ps[i].qtdInicial, ps[i - 1].qtdFinal); }
        assert.equal(ps.reduce((s, x) => s + x.dias, 0), diasNoMes(mes));
      }
      for (const k of Object.keys(ano)) ano[k] += mensal[k];
    }
    const todo = analisarIntervalo(linhas(p), serie, `${MESES[0]}-01`, ultimoDiaDoMes(MESES.at(-1)));
    for (const k of Object.keys(ano)) assert.equal(todo[k], ano[k], `${p} ano ${k}`);
    assert.equal(todo.dias, 365);
  }
});

test("identidade em todo período: saldo inicial + entradas − saídas + resultado = saldo final, e resultado = cota + dólar − custos", () => {
  for (const p of PERFIS) for (const mes of MESES) for (const tipo of ["dia", "semana", "quinzena"]) {
    for (const x of calcularPeriodos(linhas(p), serie, periodosDoMes(mes, tipo)).periodos) {
      assert.equal(x.saldoInicial + x.entradas - x.saidas + x.resultadoLiquido, x.saldoFinal, `${p} ${x.id}`);
      assert.equal(x.efeitoAtivo + x.efeitoCambio - x.custos, x.resultadoLiquido, `${p} ${x.id}`);
      const e = x.exibicao;
      assert.equal(e.resultadoLiquido, e.efeitoAtivo + e.efeitoCambio - e.custos);
      assert.ok(Math.abs(e.ajuste) <= 3, `${p} ${x.id}: ajuste de arredondamento grande (${e.ajuste})`);
    }
  }
});

test("calendário: fevereiro tem 4 semanas e 28 dias, março 5 semanas (a última com 3 dias), quinzena 2 vai até o último dia", () => {
  assert.equal(periodosDoMes("2025-02", "semana").length, 4);
  assert.equal(periodosDoMes("2025-02", "dia").length, 28);
  const s = periodosDoMes("2025-03", "semana"); assert.equal(s.length, 5); assert.deepEqual([s[4].ini, s[4].fim], ["2025-03-29", "2025-03-31"]);
  const q = periodosDoMes("2025-02", "quinzena"); assert.deepEqual([q[0].ini, q[0].fim, q[1].ini, q[1].fim], ["2025-02-01", "2025-02-15", "2025-02-16", "2025-02-28"]);
  assert.equal(somarDias("2025-03-01", -1), "2025-02-28"); assert.equal(somarDias("2024-12-31", 1), "2025-01-01");
  assert.equal(janelaDaVisao("quinzena", "2025-03", MESES).length, 6);   // jan, fev, mar = 3 meses × 2
  assert.equal(janelaDaVisao("quinzena", "2025-12", MESES).length, 12);
  assert.equal(janelaDaVisao("mes", "2025-05", MESES).length, 12);
  assert.equal(janelaDaVisao("ano", "2025-05", MESES).length, 1);
});

test("comparar períodos: as partes (cota, dólar, custos) somam exatamente a diferença; o 'melhor' segue o resultado em reais", () => {
  for (const p of PERFIS) {
    const qs = calcularPeriodos(linhas(p), serie, MESES.flatMap((m) => periodosDoMes(m, "quinzena"))).periodos;
    for (let i = 0; i < qs.length; i++) for (let j = 0; j < qs.length; j++) {
      const c = compararPeriodos(qs[i], qs[j]);
      assert.ok(c.partesFecham, `${p} ${qs[i].id} × ${qs[j].id}`);
      assert.equal(c.dif, qs[i].exibicao.resultadoLiquido - qs[j].exibicao.resultadoLiquido);
      assert.equal(c.melhor, c.dif > 0 ? "a" : c.dif < 0 ? "b" : "igual");
    }
  }
  // Carla vendeu parte da posição em junho: a comparação avisa que o tamanho da posição é diferente
  const c = calcularPeriodos(linhas("carla"), serie, [...periodosDoMes("2025-05", "mes"), ...periodosDoMes("2025-07", "mes")]).periodos;
  assert.ok(compararPeriodos(c[0], c[1]).ressalvas.some((r) => r.includes("mais cotas")));
  const mesmo = compararPeriodos(c[0], c[0]); assert.equal(mesmo.melhor, "igual"); assert.equal(mesmo.dif, 0);
  // 1ª quinzena (15 dias) × 2ª de fevereiro (13 dias): avisa que os dias são diferentes
  const f = calcularPeriodos(linhas("ana"), serie, periodosDoMes("2025-02", "quinzena")).periodos;
  assert.ok(compararPeriodos(f[0], f[1]).ressalvas.some((r) => r.includes("15 dias") && r.includes("13")));
});

test("nunca inventa: sem cotação diária ou com resgate maior que a posição, devolve erro e nenhum número", () => {
  const sem = new Map(serie); sem.delete("2025-03-10");
  const r = analisarIntervalo(linhas("ana"), sem, "2025-03-11", "2025-03-12"); assert.equal(r.ok, false); assert.match(r.erro, /falta cotação diária/);
  const lista = calcularPeriodos(linhas("ana"), sem, periodosDoMes("2025-03", "dia")); assert.equal(lista.ok, false); assert.equal(lista.periodos, undefined);
  const abusivo = [...linhas("bruno"), { id: "X1", perfil: "bruno", data: "2025-03-10", tipo: "resgate", quantidade: 999, preco: serie.get("2025-03-10").preco, moeda: "USD", cambio: 480, tarifa: 1000 }];
  assert.equal(analisarIntervalo(abusivo, serie, "2025-03-01", "2025-03-31").ok, false);
  assert.equal(analisarIntervalo(linhas("ana"), serie, "2025-03-05", "2025-03-01").ok, false);
  assert.equal(analisarIntervalo(linhas("ana"), serie, "2024-01-01", "2024-01-05").ok, false);
});

test("dia de compra mostra o custo da compra (tarifa e margem do câmbio), e dia comum só mostra o mercado", () => {
  const dias = calcularPeriodos(linhas("ana"), serie, periodosDoMes("2025-04", "dia")).periodos;
  const compra = dias.find((d) => d.ini === "2025-04-15"), comum = dias.find((d) => d.ini === "2025-04-10");
  assert.ok(compra.entradas > 0 && compra.custos > 0 && compra.resultadoLiquido < 0);
  assert.equal(comum.entradas, 0); assert.equal(comum.custos, 0); assert.ok(comum.semMovimentos);
});
