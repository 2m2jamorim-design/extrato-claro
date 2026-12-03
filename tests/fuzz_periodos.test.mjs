// Fuzz de períodos: 300 livros-razão aleatórios com cotações mensais e diárias aleatórias.
// Para cada um: dias, semanas e quinzenas somam o mês ao u; o mês pelo motor de períodos = mês pelo extrato mensal;
// o saldo final de cada período é o inicial do seguinte; a identidade saldo + resultado fecha; cota + dólar − custos = resultado.
import test from "node:test";
import assert from "node:assert/strict";
import { lerCotacoes, calcularExtrato, validarLivro } from "../src/engine.js";
import { lerCotacoesDiarias, validarDiarias, criarSerie, analisarIntervalo, periodosDoMes, calcularPeriodos, ultimoDiaDoMes, somarDias } from "../src/periodos.js";

let seed = 20261203;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const f2 = (c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
const MESES = ["2024-12", ...Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, "0")}`)];
const diasDe = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const L = (id, data, tipo, quantidade, preco, cambio, tarifa = 0) => ({ id, perfil: "t", data, tipo, quantidade, preco, moeda: tipo === "taxa" ? "BRL" : "USD", cambio, tarifa });

function cenario() {
  const mensal = MESES.map((m, i) => ({ mes: m, id: `C-${m}`, preco: ri(300, 3000), cambio: ri(400, 700) }));
  const csvM = "id,mes,preco_cota_usd,cambio_referencia\n" + mensal.map((c) => `${c.id},${c.mes},${f2(c.preco)},${f2(c.cambio)}`).join("\n") + "\n";
  const linhasD = [];
  for (let i = 0; i < mensal.length; i++) {
    const m = mensal[i].mes, n = diasDe(m);
    for (let d = 1; d <= n; d++) {
      const iso = `${m}-${String(d).padStart(2, "0")}`;
      if (iso < "2024-12-31") continue;
      const ult = d === n;
      const p = ult ? mensal[i].preco : ri(300, 3000), c = ult ? mensal[i].cambio : ri(400, 700);
      linhasD.push(`D-${iso},${iso},${f2(p)},${f2(c)}`);
    }
  }
  const csvD = "id,data,preco_cota_usd,cambio_referencia\n" + linhasD.join("\n") + "\n";
  const abertura = ri(0, 400);
  const linhas = abertura ? [L("A-1", "2024-12-31", "abertura", abertura, mensal[0].preco, mensal[0].cambio)] : [];
  let n = 0, cotasAbertura = abertura;
  const qt = ri(0, 12);
  const datas = Array.from({ length: qt }, () => `2025-${String(ri(1, 12)).padStart(2, "0")}-${String(ri(1, 28)).padStart(2, "0")}`).sort();
  for (const data of datas) {
    n++;
    const ehResgate = cotasAbertura > 0 && rnd() < 0.35;
    const preco = ri(300, 3000), cambio = ri(400, 700), tarifa = ri(0, 3000);
    if (ehResgate) { const q = ri(1, cotasAbertura); cotasAbertura -= q; linhas.push(L(`R-${n}`, data, "resgate", q, preco, cambio, tarifa)); }
    else linhas.push(L(`P-${n}`, data, "aporte", ri(1, 200), preco, cambio, tarifa));
  }
  if (rnd() < 0.5) linhas.push({ id: "T-1", perfil: "t", data: "2025-06-30", tipo: "taxa", quantidade: 1, preco: ri(100, 5000), moeda: "BRL", cambio: 100, tarifa: 0 });
  return { cot: lerCotacoes(csvM), dia: lerCotacoesDiarias(csvD), linhas };
}

test("fuzz de períodos: 300 cenários aleatórios, tudo fecha ao u", () => {
  let verificados = 0, comAporte = 0;
  for (let k = 0; k < 300; k++) {
    const { cot, dia, linhas } = cenario();
    assert.deepEqual(validarDiarias(dia, cot), [], `cenário ${k}: série diária inválida`);
    const mensal = calcularExtrato(linhas, cot);
    if (!mensal.ok) continue; // o motor mensal recusou (ex.: carência); o de períodos também precisa recusar sem inventar número
    const serie = criarSerie(dia);
    if (linhas.some((l) => l.tipo === "aporte")) comAporte++;
    for (const m of mensal.meses) {
      const mes = m.mes;
      const per = analisarIntervalo(linhas, serie, `${mes}-01`, ultimoDiaDoMes(mes));
      assert.equal(per.ok, true, `cenário ${k} ${mes}: ${per.erro}`);
      assert.equal(per.resultadoLiquido, m.resultadoLiquido, `cenário ${k} ${mes}: resultado do mês (períodos × mensal)`);
      assert.equal(per.saldoFinal, m.saldoFinal, `cenário ${k} ${mes}: saldo final`);
      assert.equal(per.saldoInicial, m.saldoInicial, `cenário ${k} ${mes}: saldo inicial`);
      assert.equal(per.entradas, m.entradas); assert.equal(per.saidas, m.saidas); assert.equal(per.custos, m.custos);
      assert.equal(per.efeitoAtivo + per.efeitoCambio - per.custos, per.resultadoLiquido, `cenário ${k} ${mes}: cota + dólar − custos`);
      assert.equal(per.saldoInicial + per.entradas - per.saidas + per.resultadoLiquido, per.saldoFinal, `cenário ${k} ${mes}: identidade`);
      for (const tipo of ["dia", "semana", "quinzena"]) {
        const r = calcularPeriodos(linhas, serie, periodosDoMes(mes, tipo));
        assert.equal(r.ok, true, `cenário ${k} ${mes} ${tipo}: ${r.erro}`);
        const ps = r.periodos;
        for (const c of ["entradas", "saidas", "custos", "resultadoLiquido"]) assert.equal(ps.reduce((s, x) => s + x[c], 0), per[c], `cenário ${k} ${mes} Σ${tipo} ${c}`);
        for (let i = 1; i < ps.length; i++) assert.equal(ps[i].saldoInicial, ps[i - 1].saldoFinal, `cenário ${k} ${mes} ${tipo}: encadeamento`);
        assert.equal(ps[0].saldoInicial, per.saldoInicial); assert.equal(ps.at(-1).saldoFinal, per.saldoFinal);
        for (const x of ps) assert.equal(x.saldoInicial + x.entradas - x.saidas + x.resultadoLiquido, x.saldoFinal, `cenário ${k} ${x.id}: identidade do período`);
      }
      verificados++;
    }
  }
  assert.ok(verificados > 1500, `meses verificados: ${verificados}`);
  assert.ok(comAporte > 100, `cenários com aporte: ${comAporte}`);
  console.log(`  fuzz de períodos: ${verificados} meses verificados em 300 cenários (${comAporte} com aportes)`);
});
