// Gera a API de leitura (JSON estático) em api/v1 a partir de data/. Uso: node scripts/build-api.mjs [--check]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { lerCotacoes, lerMovimentos, lerCSV, calcularExtrato, gerarFrases, simular, PARAMETROS_PADRAO, validarLivro, exportarCSV, COLUNAS_MOVIMENTOS } from "../src/engine.js";

const raiz = new URL("../", import.meta.url);
const ler = (p) => readFileSync(new URL(p, raiz), "utf8");
const json = (p) => JSON.parse(ler(p));
const check = process.argv.includes("--check");
const saidas = new Map();
const emitir = (p, conteudo) => saidas.set(p, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo, null, 2) + "\n");

const cotacoes = lerCotacoes(ler("data/cotacoes.csv"));
const movimentos = lerMovimentos(ler("data/movimentos.csv"));
const perfis = json("data/perfis.json").perfis;
const regras = json("data/regras.json");
const glossario = json("data/glossario.json");
const dicionario = json("data/dicionario_colunas.json");
const gabarito = lerCSV(ler("data/gabarito_mensal.csv"));

const v = validarLivro(movimentos, cotacoes);
if (!v.ok) { console.error("Livro inválido:\n" + v.erros.join("\n")); process.exit(1); }

const AVISO = "Dados 100% fictícios (Hacklab Glina 2026). Valores monetários em unidades inteiras: 'u' = 1/10.000 de real; preço em centavos de dólar; câmbio em centésimos de real por dólar. Fonte da verdade: data/*.csv. Somente leitura.";
const base = "api/v1/";
// Endereço público do site. Todos os links da API são completos (com o prefixo /saldo-explicado/ do GitHub Pages), para
// funcionarem para qualquer leitor, inclusive IAs, sem depender de onde o índice foi aberto. Para outro endereço: SITE_URL=... node scripts/build-api.mjs
const SITE = (process.env.SITE_URL || "https://2m2jamorim-design.github.io/saldo-explicado").replace(/\/+$/, "");
const meta = { aviso: AVISO, versao_api: "1" };

emitir(base + "regras.json", { ...meta, ...regras });
emitir(base + "perfis.json", { ...meta, perfis });
emitir(base + "glossario.json", { ...meta, ...glossario });
emitir(base + "dicionario.json", { ...meta, ...dicionario });
emitir(base + "cotacoes.json", { ...meta, cotacoes: cotacoes.map((c) => ({ id: c.id, mes: c.mes, preco_cota_centavos_usd: c.preco, cambio_referencia_centesimos: c.cambio })) });
const limpa = (l) => ({ id: l.id, perfil: l.perfil, data: l.data, tipo: l.tipo, quantidade: l.quantidade, preco_unitario: l._bruto.preco_unitario, moeda: l.moeda, cambio_aplicado: l._bruto.cambio_aplicado, tarifa: l._bruto.tarifa });
emitir(base + "movimentos.json", { ...meta, movimentos: movimentos.map(limpa) });
emitir(base + "movimentos.csv", ler("data/movimentos.csv"));
emitir(base + "gabarito.json", { ...meta, descricao: "Cálculo independente (scripts/gerar_dados.py) usado para testar o motor.", linhas: gabarito });

const dadosPerfis = {};
for (const p of perfis) {
  const r = calcularExtrato(movimentos.filter((l) => l.perfil === p.id), cotacoes);
  if (!r.ok) { console.error(p.id, r.erro); process.exit(1); }
  const meses = r.meses.map((m) => ({
    mes: m.mes, cotas_inicio: m.qtdInicial, cotas_fim: m.qtdFinal,
    saldo_inicial_u: m.saldoInicial, entradas_u: m.entradas, saidas_u: m.saidas, custos_u: m.custos,
    efeito_ativo_u: m.efeitoAtivo, efeito_cambio_u: m.efeitoCambio, resultado_liquido_u: m.resultadoLiquido, saldo_final_u: m.saldoFinal,
    exibicao_centavos: m.exibicao,
    sem_movimentos: m.semMovimentos,
    frases: gerarFrases(m).map((f) => ({ texto: f.texto, linhas_fonte: f.fontes })),
  }));
  dadosPerfis[p.id] = meses;
  emitir(base + `extrato/${p.id}.json`, { ...meta, perfil: p.id, reconciliacao: "saldo_inicial + entradas - saidas + resultado_liquido = saldo_final (exato, em u)", meses });
}

const exemplos = [
  { nome: "cenario_a", valorBRL: 1020000, cambioRef: 500 },
  { nome: "cenario_b", valorBRL: 1020000, cambioRef: 550 },
].map((e) => { const s = simular({ ...PARAMETROS_PADRAO, valorBRL: e.valorBRL, cambioRef: e.cambioRef }); return { nome: e.nome, entrada: { valor_centavos_brl: e.valorBRL, cambio_referencia_centesimos: e.cambioRef }, cotas: s.cotas, taxa_entrada_centavos: s.taxaEntrada, cambio_aplicado_centesimos: s.cambioAplicado, usd_centavos: s.usd,
  para_onde_foi_o_valor_enviado_centavos: { cotas: s.valorCotasBRL, taxa_entrada: s.taxaEntrada, tarifa: s.tarifaBRL, sobra_nao_vira_cota: s.sobraBRL, total_enviado: e.valorBRL }, sobra_usd_centavos: s.sobraUsd, passos: s.passos }; });
emitir(base + "simule.json", { ...meta, parametros: PARAMETROS_PADRAO, cenarios: exemplos });

const recursos = ["regras", "perfis", "glossario", "dicionario", "cotacoes", "movimentos", "gabarito", "simule", ...perfis.map((p) => `extrato/${p.id}`)];
emitir("api/index.json", {
  ...meta, nome: "Saldo Explicado — API de leitura", site: SITE, openapi: `${SITE}/api/v1/openapi.json`, guia_para_ias: `${SITE}/llms.txt`,
  recursos: [...recursos.map((r) => `${SITE}/api/v1/${r}.json`), `${SITE}/api/v1/movimentos.csv`],
  como_contribuir: "Esta API é somente leitura. Sugestões (de pessoas ou de IAs) entram por issue ou pull request no repositório, com a ferramenta usada declarada; o mantenedor revisa antes de qualquer mudança nos dados. Veja CONTRIBUTING.md.",
});

const caminho = (r) => ({ get: { summary: `Lê ${r}`, responses: { 200: { description: "JSON estático, somente leitura", content: { "application/json": {} } } } } });
const paths = Object.fromEntries([...recursos.map((r) => [`/${r}.json`, caminho(r)]), ["/movimentos.csv", { get: { summary: "Livro-razão em CSV", responses: { 200: { description: "CSV" } } } }]]);
emitir(base + "openapi.json", { openapi: "3.0.3", info: { title: "Saldo Explicado — API de leitura", version: "1.0.0", description: AVISO }, servers: [{ url: `${SITE}/api/v1` }], paths });

let divergentes = 0;
for (const [p, c] of saidas) {
  const arq = new URL(p, raiz);
  if (check) { if (!existsSync(arq) || readFileSync(arq, "utf8") !== c) { console.error("Desatualizado:", p); divergentes++; } }
  else { mkdirSync(new URL("./", arq), { recursive: true }); writeFileSync(arq, c); }
}
if (check) { if (divergentes) { console.error(`${divergentes} arquivo(s) da API desatualizado(s). Rode: node scripts/build-api.mjs`); process.exit(1); } console.log("API em dia."); }
else console.log(`API gerada: ${saidas.size} arquivos.`);
