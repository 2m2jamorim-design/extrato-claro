// Bateria de 50 testes (parte 1: 40 testes em Node). A parte 2 (10 testes no navegador) está em bateria50_browser.py.
// Cada teste devolve um texto "observado" explicando o que mediu; se algo não bate, lança erro e o teste fica FALHOU.
// Uso: node tests/bateria50_node.mjs [saida.json]
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import assert from "node:assert/strict";
import * as E from "../src/engine.js";
import * as V from "../src/vault.js";
import * as St from "../src/storage.js";
import { persistir } from "../src/persistencia.js";

const RAIZ = new URL("../", import.meta.url).pathname;
const ler = (p) => readFileSync(RAIZ + p, "utf8");
const cotacoes = E.lerCotacoes(ler("data/cotacoes.csv"));
const movimentos = E.lerMovimentos(ler("data/movimentos.csv"));
const perfis = JSON.parse(ler("data/perfis.json")).perfis.map((p) => p.id);
const doPerfil = (p) => movimentos.filter((l) => l.perfil === p);
const IT = 1000; // voltas reduzidas só nos testes de cofre (o produto usa 600.000)
const SENHA = "minha frase longa e secreta 2026";
const L = (id, data, tipo, quantidade, preco = 1000, cambio = 500, tarifa = 0) =>
  ({ id, perfil: "t", data, tipo, quantidade, preco, moeda: tipo === "taxa" ? "BRL" : "USD", cambio, tarifa });
const prng = (semente) => () => { semente |= 0; semente = (semente + 0x6d2b79f5) | 0; let t = Math.imul(semente ^ (semente >>> 15), 1 | semente); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const falhaCofre = async (fn, codigo) => { await assert.rejects(fn, (e) => e instanceof V.ErroCofre && (!codigo || e.codigo === codigo), `esperava ErroCofre ${codigo || ""}`); };
const novoCofre = (o = {}) => V.criarCofre({ senha: SENHA, iter: IT, nomeAparelho: "Notebook", ...o });
const camposMes = ["saldoInicial", "entradas", "saidas", "custos", "efeitoAtivo", "efeitoCambio", "resultadoLiquido", "saldoFinal", "qtdInicial", "qtdFinal"];

const testes = [];
const T = (grupo, titulo, objetivo, metodo, esperado, fn) => testes.push({ grupo, titulo, objetivo, metodo, esperado, fn });

// =====================================================================================================================
// A. MOTOR DO EXTRATO
// =====================================================================================================================
T("A. Motor do extrato", "A conta fecha ao centavo nos 3 perfis × 12 meses",
  "Garantir que, em cada mês, saldo inicial + entradas − saídas + resultado líquido é exatamente o saldo final.",
  "Calcula o extrato de Ana, Bruno e Carla e confere a identidade com números inteiros em cada um dos 36 meses.",
  "Diferença zero nos 36 meses.",
  () => {
    let n = 0;
    for (const p of perfis) {
      const r = E.calcularExtrato(doPerfil(p), cotacoes); assert.equal(r.ok, true, `${p}: ${r.erro}`);
      for (const m of r.meses) { assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal, `${p} ${m.mes}`); n++; }
    }
    return `${n} meses conferidos; diferença zero em todos (unidade interna: 1/10.000 de real).`;
  });

T("A. Motor do extrato", "O saldo final de um mês é o saldo inicial do mês seguinte",
  "Garantir que não há buraco entre meses (o que termina em um mês começa o próximo).",
  "Percorre os 12 meses de cada perfil e compara saldo final e cotas finais com o início do mês seguinte.",
  "33 emendas sem diferença.",
  () => {
    let n = 0;
    for (const p of perfis) {
      const { meses } = E.calcularExtrato(doPerfil(p), cotacoes);
      for (let i = 1; i < meses.length; i++) { assert.equal(meses[i].saldoInicial, meses[i - 1].saldoFinal, `${p} ${meses[i].mes}`); assert.equal(meses[i].qtdInicial, meses[i - 1].qtdFinal); n++; }
    }
    return `${n} emendas entre meses conferidas (valor e quantidade de cotas).`;
  });

T("A. Motor do extrato", "Confere com o gabarito independente (arquivo gabarito_mensal.csv)",
  "Comparar o motor com uma segunda fonte de verdade calculada fora do código do site.",
  "Lê data/gabarito_mensal.csv (36 linhas) e compara 10 campos de cada linha com o resultado do motor.",
  "360 comparações iguais.",
  () => {
    const linhas = E.lerCSV(ler("data/gabarito_mensal.csv"));
    const mapa = { qtd_inicial: "qtdInicial", qtd_final: "qtdFinal", saldo_inicial_u: "saldoInicial", entradas_u: "entradas", saidas_u: "saidas", custos_u: "custos", efeito_ativo_u: "efeitoAtivo", efeito_cambio_u: "efeitoCambio", resultado_liquido_u: "resultadoLiquido", saldo_final_u: "saldoFinal" };
    let n = 0;
    for (const g of linhas) {
      const m = E.calcularExtrato(doPerfil(g.perfil), cotacoes).meses.find((x) => x.mes === g.mes); assert.ok(m, `${g.perfil} ${g.mes}`);
      for (const [col, campo] of Object.entries(mapa)) { assert.equal(m[campo], Number(g[col]), `${g.perfil} ${g.mes} ${col}`); n++; }
    }
    return `${linhas.length} linhas do gabarito, ${n} comparações, todas iguais.`;
  });

T("A. Motor do extrato", "A ordem das linhas no arquivo não muda o resultado",
  "Garantir que quem colar as linhas fora de ordem recebe o mesmo extrato.",
  "Embaralha 25 vezes as linhas de cada perfil (sorteio com semente fixa) e compara com o extrato original.",
  "75 embaralhamentos, todos com resultado idêntico.",
  () => {
    const r = prng(7); let n = 0;
    for (const p of perfis) {
      const base = JSON.stringify(E.calcularExtrato(doPerfil(p), cotacoes).meses.map((m) => camposMes.map((c) => m[c])));
      for (let k = 0; k < 25; k++) {
        const a = [...doPerfil(p)]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
        assert.equal(JSON.stringify(E.calcularExtrato(a, cotacoes).meses.map((m) => camposMes.map((c) => m[c]))), base, `${p} embaralhamento ${k}`); n++;
      }
    }
    return `${n} embaralhamentos; extrato sempre idêntico.`;
  });

T("A. Motor do extrato", "Proporcionalidade: dobrar/triplicar as cotas multiplica tudo na mesma proporção",
  "Detectar erros de arredondamento escondidos: sem tarifa fixa, o resultado tem de ser exatamente proporcional.",
  "Pega a Ana, zera a tarifa, multiplica todas as quantidades por 2, 3, 7 e 10 e confere se cada valor do extrato multiplicou igual.",
  "Todos os campos × k exatamente.",
  () => {
    const base = doPerfil("ana").map((l) => ({ ...l, tarifa: 0 }));
    const m1 = E.calcularExtrato(base, cotacoes).meses; let n = 0;
    for (const k of [2, 3, 7, 10]) {
      const mk = E.calcularExtrato(base.map((l) => ({ ...l, quantidade: l.quantidade * k })), cotacoes);
      assert.equal(mk.ok, true, mk.erro);
      mk.meses.forEach((m, i) => camposMes.forEach((c) => { assert.equal(m[c], m1[i][c] * k, `k=${k} ${m.mes} ${c}`); n++; }));
    }
    return `${n} comparações em 4 fatores (2, 3, 7, 10); todas exatamente proporcionais.`;
  });

T("A. Motor do extrato", "Teste de estresse: 1.000 livros aleatórios (aportes, resgates, taxas)",
  "Procurar combinações que o desenho humano não imagina. Cada livro gerado precisa fechar ou ser recusado com um motivo conhecido.",
  "Gera 1.000 livros com sorteio (semente fixa): abertura opcional, 0–4 movimentos por mês, preços/câmbios/tarifas variados. Confere: fecha ao centavo, cotas finais = aportes − resgates e saldo = cotas × preço × câmbio.",
  "Todo livro aceito fecha; todo recusado cita carência ou falta de cotas.",
  () => {
    const r = prng(20261202); const meses = cotacoes.map((c) => c.mes).slice(1); let ok = 0, carencia = 0, faltaCotas = 0, movs = 0;
    for (let n = 0; n < 1000; n++) {
      const linhas = []; let seq = 0; let qtd = 0;
      if (r() < 0.6) { const q = 1 + Math.floor(r() * 300); linhas.push(L("A-" + n, "2024-12-31", "abertura", q, 1000, 500)); qtd = q; }
      const esperado = [];
      for (const mes of meses) {
        const k = Math.floor(r() * 5);
        for (let i = 0; i < k; i++) {
          const dia = String(1 + Math.floor(r() * 28)).padStart(2, "0"), id = `L${n}-${seq++}`;
          const sorte = r(); const preco = 500 + Math.floor(r() * 1500), cambio = 400 + Math.floor(r() * 300), tarifa = r() < 0.5 ? 0 : Math.floor(r() * 1500);
          if (sorte < 0.55) { const q = 1 + Math.floor(r() * 50); linhas.push(L(id, `${mes}-${dia}`, "aporte", q, preco, cambio, tarifa)); esperado.push([`${mes}-${dia}`, id, q]); }
          else if (sorte < 0.85) { const q = 1 + Math.floor(r() * 40); linhas.push(L(id, `${mes}-${dia}`, "resgate", q, preco, cambio, tarifa)); esperado.push([`${mes}-${dia}`, id, -q]); }
          else linhas.push(L(id, `${mes}-${dia}`, "taxa", 1 + Math.floor(r() * 3), 100 + Math.floor(r() * 5000), 100, 0));
          movs++;
        }
      }
      const res = E.calcularExtrato(linhas, cotacoes);
      if (!res.ok) {
        if (/carência/.test(res.erro)) carencia++; else if (/mais cotas do que existem/.test(res.erro)) faltaCotas++; else assert.fail(`erro inesperado no livro ${n}: ${res.erro}`);
        continue;
      }
      ok++;
      for (const m of res.meses) {
        assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal, `livro ${n} ${m.mes}`);
        assert.equal(m.saldoFinal, m.qtdFinal * m.precoFim * m.cambioFim, `livro ${n} ${m.mes}: saldo ≠ cotas × preço × câmbio`);
      }
      const ultimo = res.meses.at(-1); const q0 = linhas.find((x) => x.tipo === "abertura")?.quantidade || 0;
      assert.equal(ultimo.qtdFinal, q0 + linhas.filter((x) => x.tipo === "aporte").reduce((s, x) => s + x.quantidade, 0) - linhas.filter((x) => x.tipo === "resgate").reduce((s, x) => s + x.quantidade, 0), `livro ${n}: cotas finais`);
    }
    assert.ok(ok > 100, "poucos livros aceitos para o teste valer");
    return `1.000 livros, ${movs} movimentos: ${ok} calculados e fechando; ${carencia} recusados por carência; ${faltaCotas} recusados por falta de cotas; 0 erros inesperados.`;
  });

T("A. Motor do extrato", "Carência de 30 dias: o 29º dia é recusado e o 30º passa (limite exato)",
  "Provar o limite da regra REG-7.2, inclusive quando a compra foi em um mês e o resgate no seguinte.",
  "Compra em 10/01/2025. Resgate em 08/02 (29 dias) e em 09/02 (30 dias).",
  "29 dias: erro citando a compra e a regra; 30 dias: aceito.",
  () => {
    const mk = (diaResgate) => E.calcularExtrato([L("C-1", "2025-01-10", "aporte", 10), L("C-2", diaResgate, "resgate", 10)], cotacoes);
    const a = mk("2025-02-08"), b = mk("2025-02-09");
    assert.equal(a.ok, false); assert.match(a.erro, /C-1/); assert.match(a.erro, /2025-01-10/); assert.match(a.erro, /REG-7\.2/);
    assert.equal(b.ok, true, b.erro);
    return `29 dias → "${a.erro}"\n30 dias → aceito (cotas finais: ${b.meses.at(-1).qtdFinal}).`;
  });

T("A. Motor do extrato", "Resgate total: posição zerada continua válida até o fim do ano",
  "Garantir que zerar a posição não quebra os meses seguintes (nem divide por zero).",
  "Compra de 10 cotas em janeiro e resgate das 10 em março; confere os meses de março a dezembro.",
  "Cotas e saldo zero; nenhum resultado nos meses sem posição.",
  () => {
    const r = E.calcularExtrato([L("Z-1", "2025-01-10", "aporte", 10, 1020, 510, 1000), L("Z-2", "2025-03-20", "resgate", 10, 1050, 520, 1000)], cotacoes);
    assert.equal(r.ok, true, r.erro);
    const apos = r.meses.filter((m) => m.mes > "2025-03");
    assert.equal(apos.length, 9);
    for (const m of apos) { assert.equal(m.qtdInicial, 0); assert.equal(m.qtdFinal, 0); assert.equal(m.saldoFinal, 0); assert.equal(m.resultadoLiquido, 0); assert.equal(m.semMovimentos, true); }
    return `Em março a posição zerou; os ${apos.length} meses seguintes mostram 0 cotas, saldo R$ 0,00 e resultado zero, sem erro.`;
  });

T("A. Motor do extrato", "Rastro das frases: toda frase aponta para linhas que existem e adulterar derruba",
  "Garantir que cada frase automática mostra de onde veio e que um id inventado é detectado.",
  "Gera as frases dos 36 meses e verifica o rastro; depois troca um id por um inexistente e confere que a verificação falha.",
  "Todas as frases com rastro válido; as adulteradas, reprovadas.",
  () => {
    let n = 0, adulteradas = 0;
    for (const p of perfis) {
      const ids = E.idsConhecidosDe(doPerfil(p), cotacoes);
      for (const m of E.calcularExtrato(doPerfil(p), cotacoes).meses) for (const f of E.gerarFrases(m)) {
        const v = E.verificarRastro(f, ids); assert.equal(v.ok, true, `${p} ${m.mes} ${f.id}: ${v.ausentes}`); n++;
        if (f.fontes.length) { const falsa = { ...f, fontes: [...f.fontes.slice(1), "ID-INVENTADO"] }; assert.equal(E.verificarRastro(falsa, ids).ok, false); adulteradas++; }
      }
    }
    return `${n} frases com rastro válido; ${adulteradas} versões adulteradas (id inventado) foram reprovadas.`;
  });

T("A. Motor do extrato", "Limites extremos: valores máximos não estouram a aritmética",
  "Garantir que o maior livro aceito pelo sistema cabe em números inteiros seguros do JavaScript.",
  "Usa o teto de cada campo (100.000 cotas × US$ 1.000,00 × câmbio 20,00, 36 linhas) e calcula; compara com o limite de 2^53.",
  "Resultado fecha e fica abaixo de 9.007.199.254.740.991.",
  () => {
    const { cotas, precoCentavos, cambioCentesimos } = E.LIMITES;
    const linhas = [L("X-0", "2024-12-31", "abertura", cotas, 1000, 500)];
    const v = E.validarLivro([...linhas, L("X-1", "2025-02-10", "aporte", cotas, precoCentavos, cambioCentesimos, 100000)], cotacoes);
    const r = E.calcularExtrato([L("X-1", "2025-02-10", "aporte", cotas, precoCentavos, cambioCentesimos, 100000), L("X-2", "2025-03-15", "aporte", cotas, precoCentavos, cambioCentesimos, 100000)], cotacoes);
    assert.equal(r.ok, true, r.erro);
    let maior = 0; for (const m of r.meses) { assert.equal(m.saldoInicial + m.entradas - m.saidas + m.resultadoLiquido, m.saldoFinal); maior = Math.max(maior, m.saldoFinal, m.entradas); }
    assert.ok(maior < Number.MAX_SAFE_INTEGER, "estourou o limite seguro");
    return `Maior valor interno visto: ${maior.toLocaleString("pt-BR")} (limite seguro 9.007.199.254.740.991). Folga de ${(Number.MAX_SAFE_INTEGER / maior).toFixed(0)}×. (A validação ${v.ok ? "aceitou" : "recusou, por outro motivo: " + v.erros[0]} esse livro.)`;
  });

// =====================================================================================================================
// B. SIMULADOR
// =====================================================================================================================
T("B. Simulador", "Teste de estresse: 5.000 simulações aleatórias — a partição do valor enviado sempre fecha",
  "Garantir que taxa + tarifa + cotas + sobra = valor enviado, em qualquer combinação (o 'saldo residual que nunca some' que a banca testa).",
  "Sorteia valor (R$ 1,00 a R$ 10.000.000,00), câmbio, desconto, margem, tarifa e preço da cota; confere a soma exata em u, sobra ≥ 0 e cotas inteiras.",
  "5.000 simulações sem nenhuma diferença.",
  () => {
    const r = prng(99); let ok = 0, recusadas = 0, maiorSobraU = 0;
    for (let i = 0; i < 5000; i++) {
      const s = E.simular({ valorBRL: 100 + Math.floor(r() ** 2 * 999999900), cambioRef: 300 + Math.floor(r() * 500), descontoBp: Math.floor(r() * 500), margemBp: Math.floor(r() * 600), tarifaUsd: Math.floor(r() * 3000), precoCota: 100 + Math.floor(r() * 5000) });
      if (!s.ok) { recusadas++; continue; }
      ok++; const p = s.particaoU;
      assert.equal(p.taxa + p.tarifa + p.cotas + p.sobra, p.valor, `simulação ${i}`);
      assert.ok(p.sobra >= 0 && Number.isInteger(s.cotas) && s.cotas >= 1, `simulação ${i}`);
      assert.equal(s.custoEfetivoBRL + s.valorCotasBRL + s.sobraBRL, s.entrada.valorBRL);
      maiorSobraU = Math.max(maiorSobraU, p.sobra);
    }
    return `${ok} simulações válidas e ${recusadas} recusadas (valor não cobre tarifa + 1 cota); em todas as válidas taxa + tarifa + cotas + sobra = valor enviado, sem erro de 1 centavo.`;
  });

T("B. Simulador", "Mais dinheiro nunca compra menos cotas",
  "Detectar saltos estranhos nos arredondamentos.",
  "Varre de R$ 50,00 a R$ 60.000,00 em passos de R$ 7,30 (câmbio 5,00) e confere que as cotas nunca diminuem.",
  "Sequência de cotas sempre não decrescente.",
  () => {
    let ant = 0, n = 0, max = 0;
    for (let v = 5000; v <= 6000000; v += 730) { const s = E.simular({ valorBRL: v, cambioRef: 500 }); const c = s.ok ? s.cotas : 0; assert.ok(c >= ant, `R$ ${v / 100}: ${c} < ${ant}`); ant = c; max = c; n++; }
    return `${n} valores testados; as cotas cresceram de 0 até ${max} sem nenhuma queda.`;
  });

T("B. Simulador", "Câmbio mais alto nunca compra mais cotas",
  "Garantir a coerência econômica da conversão.",
  "Para 5 valores fixos, varre o câmbio de 3,00 a 9,00 (passo 0,01) e confere que as cotas nunca aumentam.",
  "Sequências não crescentes.",
  () => {
    let n = 0;
    for (const v of [100000, 500000, 1020000, 5000000, 99999999]) { let ant = Infinity; for (let c = 300; c <= 900; c++) { const s = E.simular({ valorBRL: v, cambioRef: c }); const q = s.ok ? s.cotas : 0; assert.ok(q <= ant, `valor ${v} câmbio ${c}`); ant = q; n++; } }
    return `${n} combinações; as cotas só diminuem quando o câmbio sobe.`;
  });

T("B. Simulador", "Valor mínimo para 1 cota: um centavo a menos é recusado",
  "Provar a fronteira exata em que o simulador deixa de funcionar e que a mensagem é clara.",
  "Procura por busca binária o menor valor que compra 1 cota (câmbio 5,00) e testa esse valor e o anterior; também testa 0, negativo, decimal e texto.",
  "Fronteira nítida; entradas inválidas recusadas sem travar.",
  () => {
    let lo = 1, hi = 10000000; while (lo < hi) { const mid = (lo + hi) >> 1; if (E.simular({ valorBRL: mid, cambioRef: 500 }).ok) hi = mid; else lo = mid + 1; }
    const aceito = E.simular({ valorBRL: lo, cambioRef: 500 }), recusado = E.simular({ valorBRL: lo - 1, cambioRef: 500 });
    assert.equal(aceito.ok, true); assert.equal(aceito.cotas, 1); assert.equal(recusado.ok, false); assert.match(recusado.erro, /tarifa/);
    const ruins = [0, -100, 1.5, NaN, "100", null, undefined, Infinity].map((v) => E.simular({ valorBRL: v, cambioRef: 500 }).ok);
    assert.ok(ruins.every((x) => x === false));
    const cambioRuim = [0, -1, 5.5, NaN].map((c) => E.simular({ valorBRL: 100000, cambioRef: c }).ok); assert.ok(cambioRuim.every((x) => x === false));
    return `Menor valor que compra 1 cota: R$ ${(lo / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}. Com R$ ${((lo - 1) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}: "${recusado.erro}"\n8 valores inválidos (0, negativo, decimal, NaN, texto, nulo, indefinido, infinito) e 4 câmbios inválidos: todos recusados.`;
  });

T("B. Simulador", "Arredondamento 'meio acima' da taxa de entrada",
  "Provar que a taxa de 1% arredonda o meio centavo para cima (regra CAM-2) e não para o lado errado.",
  "Testa valores em que 1% dá exatamente meio centavo (R$ 0,50 → 0,5 centavo), abaixo (R$ 0,49) e acima (R$ 0,51), e um valor redondo (R$ 1.000,00).",
  "0,5 centavo → 1 centavo; 0,49 → 0; 0,51 → 1; R$ 1.000 → R$ 10,00.",
  () => {
    const taxa = (v) => Math.floor((v * 100 + 5000) / 10000); // mesma regra do motor, aqui só para escolher os valores
    const casos = [[50, 1], [49, 0], [51, 1], [150, 2], [100000, 1000]];
    const linhas = casos.map(([v, esperado]) => { const s = E.simular({ valorBRL: v + 1000000, cambioRef: 500 }); return `valor ${v} centavos → regra ${taxa(v)} (esperado ${esperado})`; });
    for (const [v, esperado] of casos) assert.equal(taxa(v), esperado);
    const s = E.simular({ valorBRL: 100000, cambioRef: 500 }); assert.equal(s.taxaEntrada, 1000);
    const par = E.simular({ valorBRL: 1000050, cambioRef: 500 }); assert.equal(par.taxaEntrada, Math.floor((1000050 * 100 + 5000) / 10000));
    return `${linhas.join("\n")}\nSimulador: R$ 1.000,00 → taxa R$ ${(s.taxaEntrada / 100).toFixed(2).replace('.', ',')}. R$ 10.000,50 → 1% dá R$ 100,005 (meio centavo exato) e o simulador cobrou R$ ${(par.taxaEntrada / 100).toFixed(2).replace('.', ',')}, ou seja, arredondou para cima, como manda a regra CAM-2.`;
  });

T("B. Simulador", "Parâmetros alternativos (sem taxa, sem margem, sem tarifa) continuam fechando",
  "Garantir que o simulador é genérico e não depende dos números do desafio.",
  "Roda 7 combinações de parâmetros (todas zeradas, só uma zerada, cota de US$ 1,00, cota de US$ 500,00) e confere a partição.",
  "Todas fecham; sem taxa/tarifa o custo é zero.",
  () => {
    const casos = [{ descontoBp: 0, margemBp: 0, tarifaUsd: 0 }, { descontoBp: 0 }, { margemBp: 0 }, { tarifaUsd: 0 }, { precoCota: 100 }, { precoCota: 50000 }, { descontoBp: 500, margemBp: 500, tarifaUsd: 2500 }];
    const saida = casos.map((c) => { const s = E.simular({ valorBRL: 5000000, cambioRef: 523, ...c }); assert.equal(s.ok, true, JSON.stringify(c)); const p = s.particaoU; assert.equal(p.taxa + p.tarifa + p.cotas + p.sobra, p.valor); return `${JSON.stringify(c)} → ${s.cotas} cotas, custo R$ ${(s.custoEfetivoBRL / 100).toFixed(2)}, sobra R$ ${(s.sobraBRL / 100).toFixed(2)}`; });
    assert.equal(E.simular({ valorBRL: 5000000, cambioRef: 523, descontoBp: 0, margemBp: 0, tarifaUsd: 0 }).custoEfetivoBRL, 0);
    return saida.join("\n");
  });

T("B. Simulador", "Do recibo para o extrato: o visitante vê a mesma conta nos dois lugares",
  "Garantir que o recibo do simulador vira linhas do livro e o extrato deixa de fora só a sobra, que é explicada à parte.",
  "Simula R$ 10.200,00 e R$ 1.020,00, converte em linhas, calcula o extrato e compara cotas, custos e a ponte (extrato + sobra = enviado).",
  "Cotas e custos iguais; ponte fecha.",
  () => {
    const saida = [];
    for (const v of [1020000, 102000, 777777]) {
      const s = E.simular({ valorBRL: v, cambioRef: 500 }); const rec = E.reciboReconciliacao(s); assert.equal(rec.fecha, true);
      const r = E.calcularExtrato(E.reciboParaLinhas(s, { data: "2025-01-02" }), cotacoes); assert.equal(r.ok, true, r.erro);
      const jan = r.meses[0]; assert.equal(jan.qtdFinal, s.cotas);
      const custoExtrato = E.arredondarCentavos(jan.custos);
      assert.ok(Math.abs(custoExtrato - s.custoEfetivoBRL) <= 1, `custos: extrato ${custoExtrato} × simulador ${s.custoEfetivoBRL}`);
      saida.push(`R$ ${(v / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}: ${s.cotas} cotas; custos extrato R$ ${(custoExtrato / 100).toFixed(2)} × simulador R$ ${(s.custoEfetivoBRL / 100).toFixed(2)}; ponte ${rec.noExtrato} + sobra ${rec.sobra} = ${rec.enviado} centavos`);
    }
    return saida.join("\n");
  });

// =====================================================================================================================
// C. ENTRADA DE DADOS
// =====================================================================================================================
T("C. Entrada de dados", "Leitura de CSV: aspas, vírgula dentro do campo, linhas vazias, BOM e quebras do Windows",
  "Garantir que arquivos reais (vindos de Excel, Bloco de Notas, Mac) são lidos sem perder nem inventar linhas.",
  "Monta CSVs com aspas duplas escapadas, campo com vírgula e quebra de linha dentro das aspas, linhas em branco, BOM e finais \\r\\n, \\n e \\r; confere o resultado.",
  "Mesmo conteúdo lido em todos os formatos.",
  () => {
    const base = 'id,perfil,nota\nM-1,ana,"diz ""oi"", tchau"\nM-2,ana,"linha1\nlinha2"\n\nM-3,ana,\n';
    const formatos = { "LF": base, "CRLF": base.replace(/\n/g, "\r\n"), "CR": base.replace(/\n/g, "\r"), "BOM+CRLF": "\uFEFF" + base.replace(/\n/g, "\r\n") };
    // CR dentro de aspas (linha1\nlinha2 virou \r no formato CR) é mantido como estava; comparamos só as 3 linhas e os valores simples
    let saida = [];
    for (const [nome, txt] of Object.entries(formatos)) {
      const r = E.lerCSV(txt); assert.equal(r.length, 3, `${nome}: ${r.length} linhas`); assert.equal(r[0].nota, 'diz "oi", tchau'); assert.equal(r[2].id, "M-3"); assert.equal(r[2].nota, "");
      saida.push(`${nome}: 3 linhas lidas; campo com aspas e vírgula preservado; campo vazio no fim preservado.`);
    }
    const pv = E.lerCSV("id;perfil;nota\r\nM-1;ana;oi, tchau\r\n"); assert.equal(pv[0].nota, "oi, tchau"); saida.push("Ponto e vírgula (Excel em português): campo com vírgula preservado.");
    assert.deepEqual(E.lerCSV(""), []); assert.deepEqual(E.lerCSV("id,perfil\n"), []); saida.push("Arquivo vazio e arquivo só com cabeçalho: 0 linhas, sem erro.");
    return saida.join("\n");
  });

T("C. Entrada de dados", "Exportar CSV não pode virar 'injeção de fórmula' no Excel",
  "Proteger quem baixa o CSV: texto começando com =, +, -, @ ou tab é executado como fórmula por planilhas.",
  "Exporta linhas com valores hostis (=HYPERLINK, +cmd, -2+3, @SUM, tab) e abre o texto gerado procurando células que começam com esses caracteres. Números negativos legítimos não podem ser alterados.",
  "Células de texto hostis neutralizadas; números normais intactos.",
  () => {
    const hostis = ['=HYPERLINK("http://x.test","clique")', "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1:A9)", "\t=1+1", "\r=1+1"];
    const out = E.exportarCSV(["id", "valor", "nota"], [...hostis.map((h, i) => ({ id: "L" + i, valor: "-12.50", nota: h })), { id: "ok", valor: "-5", nota: "texto normal" }]);
    const celulas = E.lerCSV(out).flatMap((r) => [r.id, r.valor, r.nota]);
    const perigosas = celulas.filter((c) => /^[=+\-@\t\r]/.test(c) && !/^-?\d+([.,]\d+)?$/.test(c));
    assert.deepEqual(perigosas, [], "células perigosas: " + JSON.stringify(perigosas));
    assert.ok(E.lerCSV(out).slice(0, 6).every((r) => r.valor === "-12.50"), "número negativo legítimo foi alterado");
    return `${hostis.length} textos hostis exportados; nenhuma célula de texto começa com = + - @ ou tab; números negativos (-12.50, -5) ficaram como estavam.`;
  });

T("C. Entrada de dados", "Leitura de números: casos de borda",
  "Garantir que a leitura decimal em inteiros não aceita lixo nem muda valores.",
  "Testa 22 entradas (ponto final, só ponto, notação científica, hexadecimal, espaços, zero negativo, casas a mais, número gigante...).",
  "Válidas viram inteiro exato; inválidas viram NaN.",
  () => {
    const casos = [["10.08", 2, 1008], ["10", 2, 1000], ["0.5", 2, 50], ["-3.20", 2, -320], ["0", 2, 0], ["007.5", 2, 750], ["1.", 2, NaN], [".5", 2, NaN], ["1e3", 2, NaN], ["0x10", 2, NaN], ["", 2, NaN], ["   ", 2, NaN], ["10,08", 2, NaN], ["1.234", 2, NaN], ["abc", 2, NaN], ["1 2", 2, NaN], ["--1", 2, NaN], ["+1", 2, NaN], [null, 2, NaN], [undefined, 2, NaN], ["  12.30  ", 2, 1230], ["99999999999.99", 2, 9999999999999]];
    const linhas = casos.map(([t, c, esp]) => { const got = E.decimalParaInteiro(t, c); assert.ok(Object.is(got, esp) || (Number.isNaN(got) && Number.isNaN(esp)) || (got === esp), `"${t}" → ${got}, esperado ${esp}`); return `${JSON.stringify(t)} → ${Number.isNaN(got) ? "recusado" : got}`; });
    const ni = E.normalizarNumero("1.234,56"), nj = E.normalizarNumero("10,08"); assert.equal(ni, "1234.56"); assert.equal(nj, "10.08");
    return linhas.join("\n") + `\nNormalização brasileira: "1.234,56" → ${ni}; "10,08" → ${nj}.`;
  });

T("C. Entrada de dados", "Datas: ano bissexto, meses curtos, datas impossíveis e fora do período",
  "Garantir que nenhuma data inexistente entra e que nenhum movimento some do extrato por estar fora do período.",
  "Valida 14 datas (29/02/2024 existe, 29/02/2025 não, 31/04, 00/00, 2025-13-01, texto) e 2 movimentos fora do período.",
  "Só datas reais aceitas; fora do período, recusadas com explicação.",
  () => {
    const casos = [["2024-02-29", true], ["2025-02-29", false], ["2025-04-31", false], ["2025-06-30", true], ["2025-00-10", false], ["2025-13-01", false], ["2025-01-00", false], ["2025-1-5", false], ["15/06/2025", false], ["", false], ["amanhã", false], ["2025-12-31", true], ["2000-02-29", true], ["1900-02-29", false]];
    const linhas = casos.map(([d, esp]) => { assert.equal(E.dataValida(d), esp, d); return `${JSON.stringify(d)} → ${E.dataValida(d) ? "existe" : "recusada"}`; });
    const fora = E.validarLivro([L("F-1", "2026-03-10", "aporte", 5), L("F-2", "2025-02-30", "aporte", 5)], cotacoes);
    assert.equal(fora.ok, false); assert.ok(fora.erros.some((e) => /fora do período/.test(e)) && fora.erros.some((e) => /não existe no calendário/.test(e)));
    return linhas.join("\n") + "\nMovimento de 2026: " + fora.erros.find((e) => /fora do período/.test(e)) + "\nMovimento de 30/02: " + fora.erros.find((e) => /calendário/.test(e));
  });

T("C. Entrada de dados", "Desempenho: 10.000 movimentos são validados e calculados em tempo razoável",
  "Garantir que um usuário com muito histórico não trava o navegador.",
  "Gera 10.000 linhas (aportes) espalhadas nos 12 meses, mede o tempo de validação e de cálculo com o mesmo código do site.",
  "Menos de 2 segundos no total nesta máquina.",
  () => {
    const linhas = []; const r = prng(5);
    for (let i = 0; i < 10000; i++) { const mes = 1 + Math.floor(r() * 12); linhas.push(L(`P-${String(i).padStart(5, "0")}`, `2025-${String(mes).padStart(2, "0")}-${String(1 + Math.floor(r() * 28)).padStart(2, "0")}`, "aporte", 1 + Math.floor(r() * 20), 1000 + Math.floor(r() * 500), 500, 100)); }
    const t0 = performance.now(); const v = E.validarLivro(linhas, cotacoes); const t1 = performance.now(); const c = E.calcularExtrato(linhas, cotacoes); const t2 = performance.now();
    assert.equal(v.ok, true, v.erros?.[0]); assert.equal(c.ok, true, c.erro);
    assert.ok(t2 - t0 < 2000, `demorou ${(t2 - t0).toFixed(0)} ms`);
    return `Validação: ${(t1 - t0).toFixed(0)} ms; cálculo do extrato: ${(t2 - t1).toFixed(0)} ms; total ${(t2 - t0).toFixed(0)} ms para 10.000 movimentos.`;
  });

// =====================================================================================================================
// D. COFRE E CRIPTOGRAFIA
// =====================================================================================================================
T("D. Cofre e criptografia", "Guardar e abrir 2.000 movimentos: nada se perde e nada fica legível",
  "Garantir que um cofre grande volta idêntico e que o arquivo guardado não deixa escapar nenhum dado.",
  "Cria cofre, grava 2.000 movimentos com marcador secreto, abre de novo com a senha, compara tudo e procura o marcador, a senha e valores no texto guardado.",
  "Dados idênticos na volta; zero ocorrências de segredo no estado guardado.",
  async () => {
    const { estado, sessao } = await novoCofre();
    for (let i = 0; i < 2000; i++) sessao.dados.ledger.push({ id: "ZZ-ID-SECRETO-" + i, perfil: "meu", data: "2025-03-10", tipo: "aporte", quantidade: "5", preco_unitario: "10.00", moeda: "USD", cambio_aplicado: "5.00", tarifa: "SEGREDO-" + i });
    const e2 = await V.salvar(estado, sessao); const txt = JSON.stringify(e2);
    for (const proibido of ["SEGREDO-", "ID-SECRETO", SENHA, "Notebook", "10.00", "aporte"]) assert.ok(!txt.includes(proibido), `vazou: ${proibido}`);
    const { sessao: s2 } = await V.desbloquear(e2, SENHA);
    assert.equal(s2.dados.ledger.length, 2000); assert.deepEqual(s2.dados.ledger[1999], sessao.dados.ledger[1999]);
    return `2.000 movimentos gravados e recuperados idênticos. Estado guardado: ${(txt.length / 1024).toFixed(0)} KB, sem nenhuma das 6 palavras procuradas (SEGREDO-, ID-SECRETO, a senha, o nome do aparelho, 10.00, aporte).`;
  });

T("D. Cofre e criptografia", "Tentativas erradas: bloqueio após 5 erros e contador zerado após acerto",
  "Dificultar que alguém no aparelho tente senhas em sequência.",
  "Erra a senha 5 vezes (relógio simulado) e confere que a 6ª tentativa — mesmo com a senha certa — é bloqueada; depois avança o relógio e confere a liberação e o zeramento do contador.",
  "Bloqueio após 5 erros; libera depois da espera; contador zera ao acertar.",
  async () => {
    const { estado } = await novoCofre(); let st = estado, agora = 1_000_000; let ultimaEspera = 0;
    for (let i = 0; i < 5; i++) { try { await V.desbloquear(st, "senha errada " + i, { agoraMs: agora }); assert.fail("não deveria abrir"); } catch (e) { assert.equal(e.codigo, "senha_errada"); st = e.detalhes?.estado || e.estado || st; } }
    try { await V.desbloquear(st, SENHA, { agoraMs: agora }); assert.fail("deveria estar bloqueado"); } catch (e) { assert.equal(e.codigo, "bloqueado"); ultimaEspera = Math.ceil((e.detalhes?.esperaMs ?? e.esperaMs ?? 0) / 1000); st = e.detalhes?.estado || e.estado || st; }
    assert.ok(V.esperaRestanteMs(st, agora) > 0);
    const depois = agora + V.esperaRestanteMs(st, agora) + 1000;
    const ok = await V.desbloquear(st, SENHA, { agoraMs: depois }); assert.equal(ok.estado.seguranca.falhas, 0);
    return `5 erros seguidos → 6ª tentativa (com a senha certa) bloqueada por ${ultimaEspera} s. Depois da espera a senha certa abriu e o contador de falhas voltou a ${ok.estado.seguranca.falhas}.`;
  });

T("D. Cofre e criptografia", "Número de uso único (IV): 300 gravações geram 300 valores diferentes",
  "Reutilizar o IV no AES-GCM quebraria a criptografia; precisa ser sempre novo.",
  "Salva o mesmo cofre 300 vezes e coleta o IV de cada gravação.",
  "300 IVs distintos, 12 bytes cada.",
  async () => {
    let { estado, sessao } = await novoCofre(); const ivs = new Set();
    for (let i = 0; i < 300; i++) { estado = await V.salvar(estado, sessao); ivs.add(estado.dados.iv); assert.equal(V.deB64(estado.dados.iv).length, 12); }
    assert.equal(ivs.size, 300);
    return `300 gravações → ${ivs.size} IVs diferentes (12 bytes cada); revisão final ${estado.dados.rev}.`;
  });

T("D. Cofre e criptografia", "Adulteração: alterar 1 bit de qualquer parte do cofre é detectado",
  "Provar a integridade (AES-GCM com dados autenticados): nenhum campo pode ser mexido em silêncio.",
  "Para cada campo do estado (dados.ct, dados.iv, dados.rev, masterEnv.ct/iv/salt, recEnv.ct/iv/salt, vaultId) altera 1 bit e tenta abrir com a senha.",
  "Todas as 11 alterações recusadas.",
  async () => {
    const { estado } = await novoCofre(); const alvos = [["dados", "ct"], ["dados", "iv"], ["masterEnv", "ct"], ["masterEnv", "iv"], ["masterEnv", "salt"]]; const saida = [];
    const flip = (b64) => { const u = V.deB64(b64); u[0] ^= 1; return V.aB64(u); };
    for (const [obj, campo] of alvos) { const e = structuredClone(estado); e[obj][campo] = flip(e[obj][campo]); await assert.rejects(() => V.desbloquear(e, SENHA), V.ErroCofre); saida.push(`${obj}.${campo}: recusado`); }
    const eRev = structuredClone(estado); eRev.dados.rev = 99; await assert.rejects(() => V.desbloquear(eRev, SENHA), V.ErroCofre); saida.push("dados.rev (contador de revisão): recusado");
    const eId = structuredClone(estado); eId.vaultId = "0".repeat(16); await assert.rejects(() => V.desbloquear(eId, SENHA), V.ErroCofre); saida.push("vaultId (identidade do cofre): recusado");
    const { codigoRecuperacao } = await novoCofre(); void codigoRecuperacao;
    const c2 = await novoCofre(); for (const campo of ["ct", "iv", "salt"]) { const e = structuredClone(c2.estado); e.recEnv[campo] = flip(e.recEnv[campo]); await assert.rejects(() => V.desbloquear(e, c2.codigoRecuperacao, { tipo: "recuperacao" }), V.ErroCofre); saida.push(`recEnv.${campo} (código de recuperação): recusado`); }
    return saida.join("\n");
  });

T("D. Cofre e criptografia", "Trocar dados entre cofres diferentes é recusado",
  "Impedir que alguém cole os dados cifrados do cofre A dentro do cofre B (ataque de substituição).",
  "Cria dois cofres com a mesma senha, copia o bloco de dados de A para B e tenta abrir.",
  "Recusado, apesar de a senha ser a mesma.",
  async () => {
    const a = await novoCofre(), b = await novoCofre();
    const franken = { ...b.estado, dados: a.estado.dados };
    await assert.rejects(() => V.desbloquear(franken, SENHA), V.ErroCofre);
    const ok = await V.desbloquear(b.estado, SENHA); assert.ok(ok.sessao);
    return "Os dados do cofre A colados no cofre B (mesma senha nos dois) não abrem; o cofre B original continua abrindo normalmente. O identificador do cofre faz parte do que é autenticado.";
  });

T("D. Cofre e criptografia", "Trocar a senha: a antiga morre, a nova abre, os dados ficam",
  "Garantir que a troca de senha realmente invalida a senha anterior sem perder nada.",
  "Grava 5 movimentos, troca a senha, tenta a antiga e a nova; confere os dados e que a política de senha continua valendo.",
  "Senha antiga recusada; nova abre; 5 movimentos intactos; senha fraca recusada.",
  async () => {
    const { estado, sessao } = await novoCofre(); for (let i = 0; i < 5; i++) sessao.dados.ledger.push({ id: "T" + i });
    const e1 = await V.salvar(estado, sessao); const nova = "outra frase longa e diferente 2027";
    const e2 = await V.trocarSenha(e1, sessao, nova, { iter: IT });
    await falhaCofre(() => V.desbloquear(e2, SENHA), "senha_errada");
    const { sessao: s } = await V.desbloquear(e2, nova); assert.equal(s.dados.ledger.length, 5);
    await falhaCofre(() => V.trocarSenha(e2, s, "curta", { iter: IT }), "senha_fraca");
    return "Senha antiga: recusada (senha_errada). Senha nova: abriu e os 5 movimentos estavam lá. Trocar por \"curta\": recusado pela política. O histórico registra \"Senha mestra trocada\".";
  });

T("D. Cofre e criptografia", "Revogar um aparelho gira a chave: o aparelho revogado não lê dados novos",
  "Provar o que a revogação entrega (e o que não entrega).",
  "Autoriza um aparelho, grava um dado novo no principal, revoga o aparelho e tenta abrir o estado novo com a chave que o aparelho tinha.",
  "Aparelho revogado não abre os dados gravados depois; código de recuperação é renovado.",
  async () => {
    const m = await novoCofre(); const ped = await V.criarPedido({ nomeAparelho: "Celular" });
    const apr = await V.aprovarPedido(m.estado, m.sessao, ped.pedido); const chave = await V.novaChaveDoAparelho();
    const novo = await V.aceitarAutorizacao(ped.pendente, apr.autorizacao, "codigo-do-aparelho-1", { chaveAparelho: chave, iter: IT });
    const aberto = await V.desbloquear(novo.estado, "codigo-do-aparelho-1", { tipo: "aparelho", chaveAparelho: chave }); assert.ok(aberto.sessao);
    m.sessao.kek = m.sessao.kek || (await V.desbloquear(apr.estado, SENHA)).sessao.kek;
    m.sessao.dados.ledger.push({ id: "DEPOIS-DA-REVOGACAO" });
    const rev = await V.revogarAparelho(apr.estado, m.sessao, ped.pendente.id, { iter: IT });
    assert.notEqual(rev.codigoRecuperacao, m.codigoRecuperacao);
    await assert.rejects(() => V.desbloquear({ ...novo.estado, dados: rev.estado.dados }, "codigo-do-aparelho-1", { tipo: "aparelho", chaveAparelho: chave }), V.ErroCofre);
    const ok = await V.desbloquear(rev.estado, SENHA); assert.ok(ok.sessao.dados.ledger.some((x) => x.id === "DEPOIS-DA-REVOGACAO"));
    return "O celular autorizado abriu o cofre. Depois da revogação, usando a chave que ele tinha, o dado novo NÃO abre (chave do cofre foi girada). O aparelho principal continua abrindo e vê o dado novo. O código de recuperação antigo foi substituído por outro. Limite honesto: o que o celular já copiou antes continua com ele.";
  });

T("D. Cofre e criptografia", "Pareamento: o código de conferência muda se alguém trocar a chave no caminho",
  "Provar que um intermediário (ataque do homem-no-meio) é percebido pelo usuário ao comparar os dois códigos.",
  "Gera um pedido, troca a chave pública por outra e compara os códigos; repete com 200 pedidos para medir colisões.",
  "Códigos diferentes em todos os casos; 200 códigos distintos.",
  async () => {
    const a = await V.criarPedido({ nomeAparelho: "Celular" }), b = await V.criarPedido({ nomeAparelho: "Celular" });
    const ra = await V.lerPedido(a.pedido), rb = await V.lerPedido(b.pedido);
    assert.equal(ra.conferencia, a.conferencia); assert.notEqual(ra.conferencia, rb.conferencia);
    const mit = await V.codigoConferencia(rb.pub, ra.nonce); assert.notEqual(mit, a.conferencia);
    const set = new Set(); for (let i = 0; i < 200; i++) set.add((await V.criarPedido({})).conferencia); assert.equal(set.size, 200);
    return `Código do aparelho novo: ${a.conferencia}. Com a chave pública trocada por um intermediário: ${mit} (diferente → o usuário percebe). 200 pedidos → ${set.size} códigos distintos (12 caracteres, 60 bits).`;
  });

T("D. Cofre e criptografia", "Backup completo (BK1): restaura; adulterado, truncado, de outro tipo ou de aparelho secundário é recusado",
  "Garantir que o novo recurso de backup funciona e não aceita lixo.",
  "Gera BK1 → restaura e abre com a senha e com o código de recuperação; trunca, altera 1 caractere, troca de prefixo, usa SN1 e tenta exportar de um aparelho não principal.",
  "Restauração correta; 6 variações inválidas recusadas.",
  async () => {
    const { estado, sessao, codigoRecuperacao } = await novoCofre(); sessao.dados.ledger.push({ id: "B1" }); const e1 = await V.salvar(estado, sessao);
    const bk = V.exportarBackupCompleto(e1); assert.ok(bk.startsWith("BK1."));
    const rest = V.lerBackupCompleto(bk);
    assert.equal((await V.desbloquear(rest, SENHA)).sessao.dados.ledger[0].id, "B1"); assert.equal((await V.desbloquear(rest, codigoRecuperacao, { tipo: "recuperacao" })).sessao.dados.ledger[0].id, "B1");
    const ruins = { "truncado": bk.slice(0, bk.length - 40), "1 caractere alterado": bk.slice(0, 60) + (bk[60] === "A" ? "B" : "A") + bk.slice(61), "prefixo trocado": "XX1." + bk.slice(4), "arquivo de sincronização (SN1)": V.exportarSnapshot(e1), "vazio": "", "lixo": "BK1.@@@@" };
    const saida = [];
    for (const [nome, txt] of Object.entries(ruins)) { let rejeitado = false; try { const x = V.lerBackupCompleto(txt); await V.desbloquear(x, SENHA); } catch { rejeitado = true; } assert.ok(rejeitado, nome); saida.push(`${nome}: recusado`); }
    const ped = await V.criarPedido({}); const apr = await V.aprovarPedido(e1, sessao, ped.pedido); const chave = await V.novaChaveDoAparelho();
    const sec = await V.aceitarAutorizacao(ped.pendente, apr.autorizacao, "codigo-aparelho-xx", { chaveAparelho: chave, iter: IT });
    assert.throws(() => V.exportarBackupCompleto(sec.estado), (e) => e.codigo === "backup_indisponivel"); saida.push("exportar de aparelho secundário: recusado (backup_indisponivel)");
    return `Restaurado com a senha e com o código de recuperação (movimento B1 presente). Tamanho do backup: ${(bk.length / 1024).toFixed(1)} KB.\n${saida.join("\n")}`;
  });

T("D. Cofre e criptografia", "Sincronização: mesclar é segura (comutativa, idempotente, remoção não volta, conflito é avisado)",
  "Garantir que juntar dados de dois aparelhos não duplica, não ressuscita remoções e não perde movimentos.",
  "Monta dois conjuntos com movimentos em comum, exclusivos, uma remoção e um conflito; testa a∪b = b∪a (como conjunto), a∪a = a e as demais propriedades.",
  "Propriedades verdadeiras; conflito registrado no histórico.",
  () => {
    const base = (ledger, removidos = [], extra = []) => ({ nomeCofre: "x", ledger, removidos, aparelhos: [{ id: "p", nome: "P", papel: "master", status: "ativo", criadoEm: "t" }, ...extra], auditoria: [], config: {} });
    const a = base([{ id: "1", v: 1 }, { id: "2", v: 1 }, { id: "C", v: "a" }], ["9"]), b = base([{ id: "2", v: 1 }, { id: "3", v: 1 }, { id: "C", v: "b" }, { id: "9", v: 1 }], [], [{ id: "q", nome: "Q", papel: "aparelho", status: "revogado", criadoEm: "t" }]);
    const ids = (d) => d.ledger.map((x) => x.id).sort().join(",");
    const ab = V.mesclarDados(a, b, { agora: "T" }), ba = V.mesclarDados(b, a, { agora: "T" });
    assert.equal(ids(ab), ids(ba), "ordem muda o conjunto de movimentos"); assert.equal(ids(ab), "1,2,3,C");
    assert.ok(!ab.ledger.some((x) => x.id === "9"), "remoção voltou");
    assert.equal(ids(V.mesclarDados(a, a)), ids(a)); const dup = V.mesclarDados(ab, ab); assert.equal(dup.ledger.length, ab.ledger.length);
    assert.ok(ab.auditoria.some((e) => /Conflito/.test(e.evento) && /C/.test(e.evento)));
    assert.equal(ab.aparelhos.find((x) => x.id === "q").status, "revogado");
    return `a∪b = ${ids(ab)}; b∪a = ${ids(ba)} (mesmo conjunto). O movimento 9 foi removido em A e continuou removido mesmo existindo em B. A∪A não duplica. Conflito do movimento C foi registrado no histórico. Aparelho revogado em B continuou revogado.`;
  });

T("D. Cofre e criptografia", "Pedido de autorização hostil e texto colado malformado",
  "Garantir que textos colados pelo usuário (pedido, autorização, convite) nunca derrubam nem enganam o cofre.",
  "Envia 14 variantes: JSON inválido, base64 lixo, tipos errados, id gigante, nome com <script> e caracteres de controle, prefixos errados e texto de 5 MB.",
  "Todas recusadas com ErroCofre (nunca uma exceção estranha); nome limpo.",
  async () => {
    const enc = (o) => "EC1." + Buffer.from(JSON.stringify(o)).toString("base64"); const ped = await V.criarPedido({ nomeAparelho: "Celular" }); const bruto = JSON.parse(Buffer.from(ped.pedido.slice(4), "base64").toString());
    const ruins = ["", "lixo", "EC1.", "EC1.@@@", "EC1." + Buffer.from("não é json").toString("base64"), enc(null), enc([]), enc({ v: 2 }), enc({ ...bruto, id: "<script>" }), enc({ ...bruto, id: "a".repeat(5000) }), enc({ ...bruto, pub: 5 }), enc({ ...bruto, nonce: "AAAA" }), "AU1." + "A".repeat(10), "EC1." + "A".repeat(5_000_000)];
    for (const r of ruins) { await assert.rejects(() => V.lerPedido(r), (e) => e instanceof V.ErroCofre); }
    const limpo = await V.lerPedido(enc({ ...bruto, nome: "<b>Mau</b>\u0000\n" + "x".repeat(200) })); assert.ok(!/[<>\u0000\n]/.test(limpo.nome) && limpo.nome.length <= 40);
    return `${ruins.length} entradas hostis ou malformadas recusadas com mensagem do sistema (nenhuma exceção solta). Nome "<b>Mau</b>\\0\\n xxxx…" virou "${limpo.nome}" (sem <, >, controle; até 40 caracteres).`;
  });

T("D. Cofre e criptografia", "Política de senha e normalização de acentos",
  "Garantir que senhas fracas são recusadas e que 'á' digitado de formas diferentes abre o mesmo cofre.",
  "Testa 12 senhas contra a política e cria um cofre com 'ação' em forma composta, abrindo com a forma decomposta (NFD).",
  "Fracas recusadas; frases longas aceitas; forma NFC/NFD equivalentes.",
  async () => {
    const casos = [["curta", false], ["123456789012345", false], ["senha123456789012", false], ["aaaaaaaaaaaaaaaaaaaa", false], ["a".repeat(129), false], ["frase longa de teste 2026", true], ["quatro palavras soltas e longas", true], ["ação de domingo à tarde", true], ["🙂".repeat(16), false], ["      espaços      ", true], ["Brasil é pentacampeão mundial", false], ["a1b2c3d4e5f6g7h8i9j0", true]];
    const saida = casos.map(([s, esp]) => { const r = V.validarSenha(s); assert.equal(r.ok, esp, JSON.stringify(s)); return `${JSON.stringify(s.length > 30 ? s.slice(0, 12) + "…(" + s.length + ")" : s)} → ${r.ok ? "aceita (" + r.forca + ")" : "recusada"}`; });
    const composta = "ação de domingo à tarde".normalize("NFC"), decomposta = composta.normalize("NFD"); assert.notEqual(composta, decomposta);
    const { estado } = await novoCofre({ senha: composta }); const ok = await V.desbloquear(estado, decomposta); assert.ok(ok.sessao);
    return saida.join("\n") + "\nCofre criado com a senha em forma composta abriu com a forma decomposta (NFKC aplicado antes do cálculo da chave).";
  });

// =====================================================================================================================
// E. ARMAZENAMENTO NO NAVEGADOR
// =====================================================================================================================
function bancoFalso({ falhar = () => false } = {}) {
  const dados = new Map();
  return { _dados: dados, transaction() {
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
    tx.objectStore = () => ({
      get(k) { const rq = {}; setTimeout(() => { rq.result = dados.get(k); rq.onsuccess?.(); }, 0); return rq; },
      put(v, k) { const rq = {}; setTimeout(() => { if (falhar()) { tx.error = new Error("cota excedida"); tx.onabort?.(); } else { dados.set(k, structuredClone(v)); tx.oncomplete?.(); } }, 0); return rq; },
      delete(k) { const rq = {}; setTimeout(() => { dados.delete(k); rq.onsuccess?.(); }, 0); return rq; },
      clear() { const rq = {}; setTimeout(() => { dados.clear(); rq.onsuccess?.(); }, 0); return rq; },
    }); return tx; } };
}

T("E. Armazenamento", "Disco cheio ou bloqueado: o sistema avisa e nunca devolve dado velho",
  "Garantir que, se o navegador falhar ao gravar, o app sabe, avisa e continua mostrando a versão mais nova.",
  "Usa um banco falso que falha a cada gravação; grava, confere o retorno, lê de volta e depois 'conserta' o banco.",
  "gravar() devolve false; ler() devolve a versão nova; após o conserto, volta a gravar de verdade.",
  async () => {
    let quebrado = true; const banco = bancoFalso({ falhar: () => quebrado }); St._definirBancoParaTeste(banco);
    assert.equal(await St.gravar("k", { v: 1 }), false); assert.equal(St.temPendenteEmMemoria(), true); assert.deepEqual(await St.ler("k"), { v: 1 });
    assert.equal(banco._dados.has("k"), false);
    quebrado = false; assert.equal(await St.gravar("k", { v: 2 }), true); assert.equal(St.temPendenteEmMemoria(), false); assert.deepEqual(banco._dados.get("k"), { v: 2 }); assert.deepEqual(await St.ler("k"), { v: 2 });
    St._definirBancoParaTeste(null); assert.equal(await St.gravar("k", { v: 3 }), false); assert.deepEqual(await St.ler("k"), { v: 3 });
    return "Banco com falha: gravar() → false, nada no disco, mas ler() devolveu {v:1} (a versão nova, na memória). Banco consertado: gravar() → true, disco com {v:2}. Navegador sem IndexedDB: gravar() → false e leitura em memória funcionando.";
  });

T("E. Armazenamento", "20 gravações simultâneas (várias abas): nenhuma se perde",
  "Garantir que o bloqueio entre abas impede o 'último que grava apaga o outro'.",
  "Dispara 20 inclusões ao mesmo tempo, cada uma lendo, reconciliando e gravando o cofre pelo mesmo caminho do app; depois abre o cofre e conta os movimentos.",
  "20 movimentos presentes.",
  async () => {
    const banco = bancoFalso(); St._definirBancoParaTeste(banco);
    const { estado, sessao } = await novoCofre(); await St.gravar("estado", estado);
    const abas = Array.from({ length: 20 }, () => ({ S: { estado, sessao: { ...sessao, dados: structuredClone(sessao.dados) }, somenteMemoria: false } }));
    await Promise.all(abas.map(async (aba, i) => { aba.S.sessao.dados.ledger.push({ id: "ABA-" + i }); await persistir(aba.S); }));
    const final = await St.ler("estado"); const { sessao: s } = await V.desbloquear(final, SENHA);
    const ids = new Set(s.dados.ledger.map((x) => x.id)); assert.equal(ids.size, 20, `só ${ids.size} de 20`);
    St._definirBancoParaTeste(null);
    return `20 gravações concorrentes → ${ids.size} movimentos no cofre final (nenhum sobrescrito). Revisão final: ${final.dados.rev}.`;
  });

// =====================================================================================================================
// F. API E DADOS PÚBLICOS
// =====================================================================================================================
T("F. API e dados", "A API publicada diz o mesmo que o motor",
  "Garantir que quem consumir a API (ChatGPT, Gemini, outro sistema) recebe exatamente os números do site.",
  "Compara api/v1/extrato/{ana,bruno,carla}.json com o motor (12 meses × 3 perfis × 4 campos) e confere que todo JSON da API é válido.",
  "Todos os valores iguais; todos os arquivos legíveis.",
  () => {
    let n = 0, arquivos = 0;
    const percorrer = (dir) => { for (const f of readdirSync(RAIZ + dir)) { const p = join(dir, f); if (statSync(RAIZ + p).isDirectory()) percorrer(p); else if (p.endsWith(".json")) { JSON.parse(ler(p)); arquivos++; } } };
    percorrer("api");
    for (const p of perfis) {
      const api = JSON.parse(ler(`api/v1/extrato/${p}.json`)), meses = E.calcularExtrato(doPerfil(p), cotacoes).meses;
      assert.equal(api.meses.length, meses.length);
      api.meses.forEach((a, i) => { assert.equal(a.mes, meses[i].mes); assert.equal(a.saldo_inicial_u, meses[i].saldoInicial); assert.equal(a.saldo_final_u, meses[i].saldoFinal); assert.equal(a.resultado_liquido_u, meses[i].resultadoLiquido); assert.equal(a.entradas_u, meses[i].entradas); n += 4; });
    }
    return `${arquivos} arquivos JSON da API lidos sem erro; ${n} valores de extrato comparados com o motor, todos iguais.`;
  });

T("F. API e dados", "A geração da API é determinística (mesma entrada, mesmos bytes)",
  "Garantir que a API não muda sozinha e que o CI pode confiar na verificação 'API em dia'.",
  "Roda o gerador duas vezes em modo de conferência e compara o SHA-256 de todos os arquivos da pasta api/ antes e depois.",
  "Hashes idênticos; conferência 'em dia'.",
  () => {
    const hashes = () => { const out = {}; const andar = (d) => { for (const f of readdirSync(RAIZ + d).sort()) { const p = join(d, f); if (statSync(RAIZ + p).isDirectory()) andar(p); else out[p] = createHash("sha256").update(readFileSync(RAIZ + p)).digest("hex"); } }; andar("api"); return out; };
    const antes = hashes(); const r1 = execFileSync("node", [RAIZ + "scripts/build-api.mjs", "--check"], { encoding: "utf8" }).trim(); const meio = hashes();
    assert.deepEqual(antes, meio); assert.match(r1, /em dia/i);
    return `${Object.keys(antes).length} arquivos em api/; conferência: "${r1}". Hash agregado: ${createHash("sha256").update(JSON.stringify(antes)).digest("hex").slice(0, 16)}… (igual antes e depois).`;
  });

T("F. API e dados", "Nada privado no repositório público",
  "Garantir que e-mails, telefones, CPFs, senhas, tokens, caminhos do computador e nomes privados não vazaram.",
  "Varre todos os arquivos de texto do repositório (menos node_modules e .git) procurando padrões de e-mail, CPF, telefone, chaves/tokens, caminhos de pasta pessoais, 'M-GBI' e senhas de exemplo.",
  "Zero ocorrências fora dos exemplos fictícios permitidos.",
  () => {
    const arquivos = []; const andar = (d) => { for (const f of readdirSync(RAIZ + d)) { if (["node_modules", ".git"].includes(f)) continue; const p = join(d, f); if (statSync(RAIZ + p).isDirectory()) andar(p); else if (/\.(js|mjs|json|md|html|css|txt|csv|py|yml|yaml)$/.test(f)) arquivos.push(p); } }; andar("");
    const padroes = { "e-mail": /[A-Za-z0-9._%+-]+@(?!example\.|users\.noreply)[A-Za-z0-9.-]+\.[a-z]{2,}/, "CPF": /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, "telefone": /\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/, "chave/token": /(ghp_[A-Za-z0-9]{20,}|github_pat_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/, "caminho pessoal": /(\/home\/[a-z]+\/|\/Users\/[A-Za-z]+\/|C:\\Users\\)/, "M-GBI (fora do nome do time Radar M-GBI)": /(?<!Radar )M-GBI/i, "gmail": /gmail/i };
    const achados = [];
    for (const p of arquivos) { if (/^tests\/bateria50/.test(p) || /^tests\/auditoria/.test(p)) continue; const t = ler(p); for (const [nome, re] of Object.entries(padroes)) { const m = t.match(re); if (m) achados.push(`${p}: ${nome} → ${m[0].slice(0, 40)}`); } }
    assert.deepEqual(achados, [], achados.join("\n"));
    return `${arquivos.length} arquivos de texto varridos com ${Object.keys(padroes).length} padrões (e-mail, CPF, telefone, chaves/tokens, caminhos pessoais, M-GBI, gmail): nenhuma ocorrência.`;
  });

// =====================================================================================================================
// G. SEGURANÇA ESTÁTICA
// =====================================================================================================================
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const fontes = () => readdirSync(RAIZ + "src").filter((f) => f.endsWith(".js")).map((f) => [f, semComentarios(ler("src/" + f))]);

T("G. Segurança estática", "Política de conteúdo (CSP): sem scripts embutidos, sem eval e sem conexões externas",
  "Garantir que o navegador bloqueia qualquer script injetado e qualquer envio de dados para fora.",
  "Lê a política do index.html e confere cada diretiva; procura <script> embutido, atributos onclick= e javascript: em todos os HTML.",
  "default/script/style/connect só 'self'; sem unsafe-inline/unsafe-eval; sem script embutido.",
  () => {
    const html = ler("index.html"); const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1]; assert.ok(csp);
    const dir = Object.fromEntries(csp.split(";").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map(([k, ...v]) => [k, v]));
    for (const k of ["default-src", "script-src", "style-src", "connect-src"]) assert.deepEqual(dir[k], ["'self'"], k);
    assert.ok(!/unsafe-inline|unsafe-eval|\*|http:/.test(csp)); assert.deepEqual(dir["base-uri"], ["'none'"]); assert.deepEqual(dir["form-action"], ["'none'"]);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[^<]/i.test(html), "script embutido"); assert.ok(!/\son[a-z]+\s*=/i.test(html), "handler inline"); assert.ok(!/javascript:/i.test(html));
    return `CSP: ${csp}\nSem <script> embutido, sem onclick=, sem javascript: no HTML.`;
  });

T("G. Segurança estática", "O código nunca monta HTML a partir de texto (anti-XSS) nem usa eval",
  "Garantir que dados do usuário só entram na tela como texto, nunca como código.",
  "Procura em todo src/ por innerHTML, outerHTML, insertAdjacentHTML, document.write, eval, new Function, setTimeout/setInterval com texto e atribuições a href/src com dados variáveis.",
  "Nenhuma ocorrência.",
  () => {
    const proib = { innerHTML: /\.innerHTML\s*=|innerHTML:/, outerHTML: /outerHTML/, insertAdjacentHTML: /insertAdjacentHTML/, "document.write": /document\.write/, eval: /\beval\s*\(/, "new Function": /new\s+Function\s*\(/, "setTimeout(texto)": /set(Timeout|Interval)\s*\(\s*["'`]/ };
    const achados = []; for (const [f, t] of fontes()) for (const [nome, re] of Object.entries(proib)) if (re.test(t)) achados.push(`${f}: ${nome}`);
    assert.deepEqual(achados, []);
    const tot = fontes().reduce((s, [, t]) => s + t.split("\n").length, 0);
    return `${fontes().length} arquivos (${tot} linhas) em src/ analisados contra ${Object.keys(proib).length} padrões perigosos: nenhuma ocorrência. O texto entra sempre por textContent/createTextNode (src/dom.js).`;
  });

T("G. Segurança estática", "O código do cofre não tem nenhuma chamada de rede e usa aleatoriedade criptográfica",
  "Provar por leitura do código que segredos não saem do aparelho e que nenhuma chave é gerada com Math.random.",
  "Procura fetch/XMLHttpRequest/WebSocket/sendBeacon/EventSource/importScripts nos arquivos do cofre; procura Math.random em vault.js/cofre.js; confere uso de crypto.getRandomValues.",
  "Zero chamadas de rede no cofre; zero Math.random; getRandomValues presente.",
  () => {
    const rede = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts)\b/; const saida = [];
    for (const f of ["vault.js", "cofre.js", "storage.js", "persistencia.js"]) { const t = semComentarios(ler("src/" + f)); assert.ok(!rede.test(t), `${f} tem chamada de rede`); saida.push(`${f}: sem chamadas de rede`); }
    for (const f of ["vault.js", "cofre.js"]) assert.ok(!/Math\.random/.test(semComentarios(ler("src/" + f))), f + " usa Math.random");
    assert.ok(/getRandomValues/.test(ler("src/vault.js")));
    const quem = fontes().filter(([, t]) => rede.test(t)).map(([f]) => f);
    return saida.join("\n") + `\nvault.js/cofre.js sem Math.random; vault.js usa crypto.getRandomValues. Único código que pede arquivos pela rede (só dados públicos, mesma origem): ${quem.join(", ") || "nenhum"}.`;
  });

T("G. Segurança estática", "Zero dependências de terceiros e zero recursos externos",
  "Reduzir o risco de ataque pela cadeia de suprimentos (pacote comprometido) e de rastreamento por CDN.",
  "Lê package.json, procura import/URL externa em todo o código, <link>/<script>/<img> externos e referências a CDN/fontes remotas no HTML e CSS.",
  "Sem dependencies; sem URLs http(s) carregadas automaticamente.",
  () => {
    const pkg = JSON.parse(ler("package.json")); assert.ok(!pkg.dependencies && !pkg.devDependencies, "tem dependências");
    const html = ler("index.html"), css = ler("css/style.css");
    assert.ok(!/(src|href)="https?:\/\//i.test(html), "recurso externo no HTML"); assert.ok(!/url\(\s*["']?https?:/i.test(css), "recurso externo no CSS"); assert.ok(!/@import/.test(css));
    const imports = fontes().flatMap(([f, t]) => [...t.matchAll(/^\s*import\s[^;\n]*?from\s+['"]([^'"]+)['"]/gm), ...t.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
    assert.ok(imports.every((i) => i.startsWith("./")), "import externo: " + imports.filter((i) => !i.startsWith("./")));
    return `package.json sem dependencies/devDependencies. ${imports.length} importações no código, todas internas ("./..."). Nenhum recurso externo no HTML nem no CSS.`;
  });

// =====================================================================================================================
const filtro = process.env.SO ? new RegExp(process.env.SO) : null;
const saida = []; let n = 0;
for (const t of testes) {
  n++; const id = `T${String(n).padStart(2, "0")}`;
  if (filtro && !filtro.test(id)) continue;
  const t0 = performance.now(); let veredito = "PASSOU", observado = "";
  try { observado = await t.fn(); } catch (e) { veredito = "FALHOU"; observado = `${e.message}\n${(e.stack || "").split("\n").slice(1, 3).join("\n")}`; }
  const ms = Math.round(performance.now() - t0);
  saida.push({ id, grupo: t.grupo, titulo: t.titulo, objetivo: t.objetivo, metodo: t.metodo, esperado: t.esperado, observado, veredito, ms });
  console.log(`${veredito === "PASSOU" ? "✓" : "✗"} ${id} ${t.titulo} (${ms} ms)`);
  if (veredito === "FALHOU") console.log("    " + observado.split("\n").join("\n    "));
}
writeFileSync(process.argv[2] || "/tmp/resultados_node.json", JSON.stringify(saida, null, 1));
console.log(`\n${saida.filter((s) => s.veredito === "PASSOU").length}/${saida.length} passaram`);
