import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  lerMovimentos, lerCotacoes, lerCSV, calcularExtrato, validarLivro, gerarFrases, verificarRastro, idsConhecidosDe,
  simular, PARAMETROS_PADRAO, reciboParaLinhas, composicaoSaldo, frasesComposicao, fmtBRL, fmtCentavosBRL, decimalParaInteiro, arredondarCentavos, nCotas,
} from "../src/engine.js";

const ler = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const cotacoes = lerCotacoes(ler("data/cotacoes.csv"));
const movimentos = lerMovimentos(ler("data/movimentos.csv"));
const gabarito = lerCSV(ler("data/gabarito_mensal.csv"));
const PERFIS = ["ana", "bruno", "carla"];
const doPerfil = (p, linhas = movimentos) => linhas.filter((l) => l.perfil === p);

test("o livro-razão fictício é válido", () => {
  const v = validarLivro(movimentos, cotacoes);
  assert.deepEqual(v.erros, []);
  assert.equal(v.ok, true);
});

test("exemplo do desafio: 100 × US$ 10 × R$ 5 vira 100 × US$ 10,50 × R$ 4,80 = +R$ 40 (ativo +250, câmbio −210)", () => {
  const cot = [
    { id: "C-2024-12", mes: "2024-12", preco: 1000, cambio: 500 },
    { id: "C-2025-01", mes: "2025-01", preco: 1050, cambio: 480 },
  ];
  const linhas = [{ id: "M-1", perfil: "x", data: "2024-12-31", tipo: "abertura", quantidade: 100, preco: 1000, moeda: "USD", cambio: 500, tarifa: 0 }];
  const r = calcularExtrato(linhas, cot);
  assert.equal(r.ok, true);
  const m = r.meses[0];
  assert.equal(m.saldoInicial, 5000 * 10000);
  assert.equal(m.saldoFinal, 5040 * 10000);
  assert.equal(m.exibicao.efeitoAtivo, 25000);
  assert.equal(m.exibicao.efeitoCambio, -21000);
  assert.equal(m.exibicao.resultadoLiquido, 4000);
  assert.equal(m.semMovimentos, true);
});

test("TESTE 1 do desafio: a soma fecha em todos os meses dos 3 perfis, inclusive mês sem movimentos", () => {
  for (const p of PERFIS) {
    const r = calcularExtrato(doPerfil(p), cotacoes);
    assert.equal(r.ok, true, p);
    assert.equal(r.meses.length, 12);
    for (const m of r.meses) {
      assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal, `${p} ${m.mes}`);
      const e = m.exibicao;
      assert.equal(e.saldoInicial + e.entradas - e.saidas + e.resultadoLiquido + e.ajuste, e.saldoFinal, `${p} ${m.mes} (exibição)`);
      assert.ok(Math.abs(e.ajuste) <= 3, "ajuste de arredondamento deve ser de poucos centavos");
    }
  }
  const bruno = calcularExtrato(doPerfil("bruno"), cotacoes).meses;
  assert.ok(bruno.some((m) => m.semMovimentos), "há pelo menos um mês sem movimentos");
});

test("o motor bate com o gabarito independente (36 meses x perfil)", () => {
  assert.equal(gabarito.length, 36);
  for (const g of gabarito) {
    const m = calcularExtrato(doPerfil(g.perfil), cotacoes).meses.find((x) => x.mes === g.mes);
    assert.equal(m.saldoInicial, Number(g.saldo_inicial_u), `${g.perfil} ${g.mes} saldo inicial`);
    assert.equal(m.entradas, Number(g.entradas_u), `${g.perfil} ${g.mes} entradas`);
    assert.equal(m.saidas, Number(g.saidas_u), `${g.perfil} ${g.mes} saídas`);
    assert.equal(m.custos, Number(g.custos_u), `${g.perfil} ${g.mes} custos`);
    assert.equal(m.efeitoAtivo, Number(g.efeito_ativo_u), `${g.perfil} ${g.mes} ativo`);
    assert.equal(m.efeitoCambio, Number(g.efeito_cambio_u), `${g.perfil} ${g.mes} câmbio`);
    assert.equal(m.resultadoLiquido, Number(g.resultado_liquido_u), `${g.perfil} ${g.mes} resultado`);
    assert.equal(m.saldoFinal, Number(g.saldo_final_u), `${g.perfil} ${g.mes} saldo final`);
    assert.equal(m.qtdFinal, Number(g.qtd_final));
  }
});

test("TESTE 2 do desafio: aporte grande com ativo em queda aparece como aporte, não como ganho", () => {
  const m = calcularExtrato(doPerfil("ana"), cotacoes).meses.find((x) => x.mes === "2025-03");
  assert.ok(m.exibicao.variacaoSaldo > 400000, "o saldo cresceu muito (mais de R$ 4.000)");
  assert.ok(m.exibicao.efeitoAtivo < 0, "o ativo caiu");
  assert.ok(m.exibicao.resultadoLiquido < 0, "o resultado líquido do mês é negativo");
  assert.ok(m.entradas > 40000000, "o aporte aparece como entrada");
  const f = gerarFrases(m).find((x) => x.id === "resultado").texto;
  assert.match(f, /só .* é resultado: o resto veio de aportes e resgates/);
});

test("TESTE 3 do desafio: cada frase aponta para linhas reais; linha ausente e linha duplicada são detectadas", () => {
  const conhecidos = idsConhecidosDe(movimentos, cotacoes);
  for (const p of PERFIS) {
    for (const m of calcularExtrato(doPerfil(p), cotacoes).meses) {
      for (const fr of gerarFrases(m)) {
        const v = verificarRastro(fr, conhecidos);
        assert.equal(v.ok, true, `${p} ${m.mes} ${fr.id}: ${v.ausentes}`);
      }
    }
  }
  // linha ausente: removo M-004 (aporte grande de março da Ana) do livro
  const semLinha = movimentos.filter((l) => l.id !== "M-004");
  const conhecidos2 = idsConhecidosDe(semLinha, cotacoes);
  const marco = calcularExtrato(doPerfil("ana"), cotacoes).meses.find((x) => x.mes === "2025-03");
  const falhou = gerarFrases(marco).map((f) => verificarRastro(f, conhecidos2)).filter((v) => !v.ok);
  assert.ok(falhou.length > 0 && falhou.some((v) => v.ausentes.includes("M-004")), "frase com linha ausente deve falhar");
  // linha duplicada: o livro é rejeitado e o extrato não deve ser usado
  const dup = [...movimentos, movimentos[1]];
  const v = validarLivro(dup, cotacoes);
  assert.equal(v.ok, false);
  assert.ok(v.erros.some((e) => /Id duplicado: M-002/.test(e)));
});

test("quando faltam dados, o resultado é 'não foi possível calcular', sem valor inventado", () => {
  const semMarco = cotacoes.filter((c) => c.mes !== "2025-03");
  const r = calcularExtrato(doPerfil("ana"), semMarco);
  assert.equal(r.ok, false);
  assert.match(r.erro, /Não foi possível calcular/);
  assert.equal(r.meses, undefined);
});

test("validação: taxa com tarifa, moeda errada e abertura fora da cotação são rejeitadas", () => {
  const ruins = [
    { id: "X-1", perfil: "p", data: "2025-02-01", tipo: "taxa", quantidade: 1, preco: 2500, moeda: "BRL", cambio: 100, tarifa: 1000 },
    { id: "X-2", perfil: "p", data: "2025-02-01", tipo: "aporte", quantidade: 1, preco: 1000, moeda: "EUR", cambio: 500, tarifa: 0 },
    { id: "X-3", perfil: "p", data: "2024-12-31", tipo: "abertura", quantidade: 10, preco: 999, moeda: "USD", cambio: 500, tarifa: 0 },
  ];
  const v = validarLivro(ruins, cotacoes);
  assert.equal(v.ok, false);
  assert.ok(v.erros.some((e) => /não pode ter tarifa/.test(e)));
  assert.ok(v.erros.some((e) => /moeda desconhecida/.test(e)));
  assert.ok(v.erros.some((e) => /abertura deve usar a cotação/.test(e)));
});

test("carência: resgate de cotas compradas há menos de 30 dias é recusado", () => {
  const linhas = [
    { id: "A", perfil: "z", data: "2025-02-01", tipo: "aporte", quantidade: 10, preco: 1000, moeda: "USD", cambio: 500, tarifa: 0 },
    { id: "B", perfil: "z", data: "2025-02-11", tipo: "resgate", quantidade: 10, preco: 1000, moeda: "USD", cambio: 480, tarifa: 0 },
  ];
  const r = calcularExtrato(linhas, cotacoes);
  assert.equal(r.ok, false);
  assert.match(r.erro, /carência/);
  assert.equal(calcularExtrato(linhas, cotacoes, { carenciaDias: 0 }).ok, true);
});

test("resgate maior que a posição é recusado", () => {
  const linhas = [{ id: "B", perfil: "z", data: "2025-02-11", tipo: "resgate", quantidade: 10, preco: 1000, moeda: "USD", cambio: 480, tarifa: 0 }];
  const r = calcularExtrato(linhas, cotacoes, { carenciaDias: 0 });
  assert.equal(r.ok, false);
  assert.match(r.erro, /mais cotas do que existem/);
});

test("simulador, cenário A do desafio 2: R$ 10.200 -> 197 cotas", () => {
  const s = simular({ valorBRL: 1020000, cambioRef: 500 });
  assert.equal(s.ok, true);
  assert.equal(s.taxaEntrada, 10200);
  assert.equal(s.liquido, 1009800);
  assert.equal(s.cambioAplicado, 510);
  assert.equal(s.usd, 198000);
  assert.equal(s.usdInvestivel, 197000);
  assert.equal(s.cotas, 197);
  assert.equal(s.sobraUsd, 0);
  // custo total, conta à mão: taxa R$ 102 + tarifa R$ 51 + margem US$ 1.970 × (5,10 − 5,00) = R$ 197 → R$ 350
  assert.equal(s.custoTotalBRL, 35000);
  assert.equal(s.margemBRL, 19700);
});

test("custo total: cotas no dólar de referência + margem + taxa + tarifa + sobra = valor enviado, para 2.000 valores", () => {
  for (let v = 10300; v < 10300 + 2000 * 997; v += 997) {
    for (const ref of [500, 523, 550]) {
      const s = simular({ valorBRL: v, cambioRef: ref });
      if (!s.ok) continue;
      // conta independente: cotas no dólar de referência + margem + taxa + tarifa + sobra = valor enviado, ao centavo
      const cotasRef = Math.floor(s.cotas * s.entrada.precoCota * ref / 100);
      assert.equal(cotasRef + s.margemBRL + s.taxaEntrada + s.tarifaBRL + s.sobraBRL, v);
      assert.equal(s.margemBRL, s.valorCotasBRL - cotasRef);
      assert.ok(s.custoTotalBRL >= s.custoEfetivoBRL && s.margemBRL >= 0, `v=${v} ref=${ref}`);
      assert.equal(s.custoEfetivoBRL + s.margemBRL, s.custoTotalBRL);
    }
  }
});

test("simulador, cenário B do desafio 2: câmbio 5,50 -> 179 cotas", () => {
  const s = simular({ valorBRL: 1020000, cambioRef: 550 });
  assert.equal(s.cambioAplicado, 561);
  assert.equal(s.usd, 180000);
  assert.equal(s.usdInvestivel, 179000);
  assert.equal(s.cotas, 179);
});

test("simulador recusa valor que não cobre a tarifa", () => {
  const s = simular({ valorBRL: 3000, cambioRef: 500 });
  assert.equal(s.ok, false);
  assert.match(s.erro, /não cobre a tarifa/);
});

test("recibo -> extrato: o recibo do simulador aparece como 197 cotas e R$ 10.200 do bolso", () => {
  const s = simular({ valorBRL: 1020000, cambioRef: 500 });
  const linhas = reciboParaLinhas(s);
  assert.equal(validarLivro(linhas, []).ok, true);
  const r = calcularExtrato(linhas, cotacoes);
  assert.equal(r.ok, true);
  const jan = r.meses[0];
  assert.equal(jan.qtdFinal, 197);
  assert.equal(jan.exibicao.entradas, 1020000);
  assert.equal(jan.exibicao.aportes, 1004700);
  assert.equal(jan.exibicao.custos, 15300);
  assert.equal(jan.saldoInicial + jan.entradas - jan.saidas + jan.resultadoLiquido, jan.saldoFinal);
});

test("formatação e arredondamento", () => {
  assert.equal(fmtBRL(50400000), "R$ 5.040,00");
  assert.equal(fmtCentavosBRL(-21000), "− R$ 210,00");
  assert.equal(fmtCentavosBRL(4000, { sinal: true }), "+ R$ 40,00");
  assert.equal(arredondarCentavos(50), 1);   // meio acima
  assert.equal(arredondarCentavos(-50), -1); // longe do zero
  assert.equal(arredondarCentavos(49), 0);
  assert.equal(decimalParaInteiro("10.5", 2), 1050);
  assert.ok(Number.isNaN(decimalParaInteiro("10.555", 2)));
  assert.ok(Number.isNaN(decimalParaInteiro("abc", 2)));
});

test("análise acumulada: o saldo final = inicial + colocou − retirou + ativo + câmbio − custos, exato, nos 3 perfis", () => {
  for (const p of PERFIS) {
    const meses = calcularExtrato(doPerfil(p), cotacoes).meses;
    const c = composicaoSaldo(meses);
    assert.equal(c.ok, true, p);
    assert.equal(c.saldoInicial + c.totais.entradas - c.totais.saidas + c.totais.ativo + c.totais.cambio - c.totais.custos, c.saldoFinal, p);
    assert.equal(c.serie.length, 12);
    assert.equal(c.serie[11].resultado, c.totais.resultado);
    const e = c.exibicao;
    assert.equal(e.saldoInicial + e.entradas - e.saidas + e.ativo + e.cambio - e.custos + e.ajuste, e.saldoFinal);
    assert.ok(Math.abs(e.ajuste) <= 6);
    assert.equal(frasesComposicao(c).length, 2);
  }
  const carla = composicaoSaldo(calcularExtrato(doPerfil("carla"), cotacoes).meses);
  assert.ok(carla.totais.saidas > 0, "carla fez resgates");
  assert.equal(composicaoSaldo([]).ok, false);
});

test("validação protege contra coisas que um leigo digita: data fora do período, data inexistente, preço zero, números enormes, duas aberturas", () => {
  const cab = "id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\n";
  const ab = "P1,x,2024-12-31,abertura,100,10.00,USD,5.00,0.00";
  const v = (linha) => validarLivro(lerMovimentos(cab + ab + "\n" + linha), cotacoes);
  assert.match(v("P2,x,2026-03-15,aporte,10,10.10,USD,5.15,10.00").erros.join(), /fora do período/);
  assert.match(v("P2,x,2024-06-15,aporte,10,10.10,USD,5.15,10.00").erros.join(), /fora do período/);
  assert.match(v("P2,x,2025-02-31,aporte,10,10.10,USD,5.15,10.00").erros.join(), /não existe no calendário/);
  assert.match(v("P2,x,2025-02-15,aporte,10,0.00,USD,5.15,10.00").erros.join(), /maior que zero/);
  assert.match(v("P2,x,2025-02-15,aporte,99999999,10.10,USD,5.15,10.00").erros.join(), /limite/);
  assert.match(v("P2,x,2025-02-15,aporte,10,10.10,USD,5.15,10.00\nP3,x,2024-12-31,abertura,5,10.00,USD,5.00,0.00").erros.join(), /só pode haver uma/);
  assert.equal(v("P2,x,2025-02-15,aporte,10,10.10,USD,5.15,10.00").ok, true);
  assert.equal(validarLivro(lerMovimentos(cab + ab), cotacoes).ok, true);
});

test("simulador: valor gigante é barrado com mensagem, não estoura", () => {
  const r = simular({ valorBRL: 99999999999999, cambioRef: 500 });
  assert.equal(r.ok, false); assert.match(r.erro, /limite/);
});

test("quando o valor é pequeno demais, a mensagem diz o mínimo exato para levar 1 cota", () => {
  const base = { cambioRef: 500, ...PARAMETROS_PADRAO };
  const r = simular({ valorBRL: 5000, ...base });
  assert.equal(r.ok, false);
  const minimo = Math.round(Number(r.erro.match(/R\$ ([\d.,]+)/)[1].replace(/\./g, "").replace(",", ".")) * 100);
  assert.equal(simular({ valorBRL: minimo - 1, ...base }).ok, false, "um centavo a menos ainda não basta");
  assert.equal(simular({ valorBRL: minimo, ...base }).ok, true, "o mínimo informado funciona de fato");
});

test("variacaoDecimos e fmtDecimosPct: percentuais só com inteiros, sem base zero", async () => {
  const { variacaoDecimos, fmtDecimosPct } = await import("../src/engine.js");
  assert.equal(variacaoDecimos(1100, 1000), 100);   // +10,0%
  assert.equal(variacaoDecimos(1086, 1000), 86);    // +8,6%
  assert.equal(variacaoDecimos(975, 1000), -25);    // −2,5%
  assert.equal(variacaoDecimos(1000, 1000), 0);
  assert.equal(variacaoDecimos(5, 0), null);
  assert.equal(variacaoDecimos(1.5, 10), null);
  assert.equal(variacaoDecimos(-50, -100), 500);    // de −100 para −50: +50 sobre |base|
  assert.equal(fmtDecimosPct(86), "+ 8,6%");
  assert.equal(fmtDecimosPct(-25), "− 2,5%");
  assert.equal(fmtDecimosPct(0), "0,0%");
  assert.equal(fmtDecimosPct(null), "sem base de comparação");
  assert.equal(fmtDecimosPct(1234, { sinal: false }), "123,4%");
});

test("avaliarSimulacao: régua só de custo e sobra, e o dobro melhora o custo", async () => {
  const { simular, avaliarSimulacao } = await import("../src/engine.js");
  const grande = avaliarSimulacao(simular({ valorBRL: 1020000, cambioRef: 500 }));
  assert.equal(grande.nivel, "bom"); assert.equal(grande.comDobro, null);
  const pequeno = avaliarSimulacao(simular({ valorBRL: 30000, cambioRef: 500 }));
  assert.equal(pequeno.nivel, "alto"); assert.equal(pequeno.custoDecimos, 193); // R$ 3 + R$ 51 + margem sobre 4 cotas (R$ 204 − R$ 200) = R$ 58 de R$ 300 assert.ok(pequeno.sobraGrande);
  assert.ok(pequeno.comDobro.custoDecimos < pequeno.custoDecimos, "com o dobro o custo percentual cai (tarifa fixa)");
  assert.equal(avaliarSimulacao({ ok: false }), null);
});

test("texto concorda com o número: 1 cota, 2 cotas (achado das 30 simulações)", () => {
  assert.equal(nCotas(1), "1 cota");
  assert.equal(nCotas(2), "2 cotas");
  assert.equal(nCotas(0), "0 cotas");
  const uma = simular({ valorBRL: 300000, cambioRef: 500, precoCota: 50000 });
  assert.equal(uma.cotas, 1);
  assert.equal(uma.passos[6].resultado, "1 cota");
  const varias = simular({ valorBRL: 1020000, cambioRef: 500 });
  assert.equal(varias.passos[6].resultado, "197 cotas");
});

test("caminho inverso (resgate), conta à mão: 197 cotas a US$ 10, dólar a R$ 5,00, margem 2%, tarifa US$ 10", async () => {
  const { simularResgate } = await import("../src/engine.js");
  const r = simularResgate({ cotas: 197, cambioRef: 500 });
  assert.equal(r.ok, true);
  assert.equal(r.brutoUsd, 197000);       // US$ 1.970,00
  assert.equal(r.usd, 196000);            // − US$ 10 = US$ 1.960,00
  assert.equal(r.cambioVenda, 490);       // 5,00 × 0,98 = 4,90
  assert.equal(r.reais, 960400);          // 1.960 × 4,90 = R$ 9.604,00
  assert.equal(r.brutoRefBRL, 985000);    // no dólar de referência as cotas valem R$ 9.850,00
  assert.equal(r.custoBRL, 24600);        // R$ 246,00 = tarifa US$ 10 × R$ 5,00 (R$ 50) + margem US$ 1.960 × R$ 0,10 (R$ 196)
  assert.equal(simularResgate({ cotas: 1, cambioRef: 500, precoCota: 500 }).ok, false, "US$ 5 não cobre a tarifa de US$ 10");
  assert.equal(simularResgate({ cotas: 0, cambioRef: 500 }).ok, false);
  assert.equal(simularResgate({ cotas: 1.5, cambioRef: 500 }).ok, false);
});

test("taxa de entrada de 100%: mensagem clara, sem 'R$ ∞'", () => {
  const r = simular({ valorBRL: 1020000, cambioRef: 500, descontoBp: 10000 });
  assert.equal(r.ok, false);
  assert.ok(!/∞|Infinity|NaN/.test(r.erro), r.erro);
  assert.match(r.erro, /100%/);
});
