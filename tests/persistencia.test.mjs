// Cofre: backup completo, falha de gravação e duas abas gravando ao mesmo tempo (achados das revisões de 02/12/2026).
import test from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/vault.js";
import * as St from "../src/storage.js";
import { persistir, gravarEstado } from "../src/persistencia.js";

const IT = 1000; // voltas reduzidas só nos testes
const SENHA = "minha frase longa e secreta 2026";
const nova = (o = {}) => V.criarCofre({ senha: SENHA, iter: IT, nomeAparelho: "Notebook", ...o });
const falha = async (fn, codigo) => { await assert.rejects(fn, (e) => e instanceof V.ErroCofre && (!codigo || e.codigo === codigo)); };
const mov = (id) => ({ id, perfil: "meu", data: "2025-03-10", tipo: "aporte", quantidade: "5", preco_unitario: "10.00", moeda: "USD", cambio_aplicado: "5.00", tarifa: "10.00" });

function bancoFalso({ falhar = () => false } = {}) {
  const dados = new Map();
  return {
    _dados: dados,
    transaction() {
      const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
      tx.objectStore = () => ({
        get(k) { const rq = {}; setTimeout(() => { rq.result = dados.get(k); rq.onsuccess?.(); }, 0); return rq; },
        put(v, k) { const rq = {}; setTimeout(() => { if (falhar()) { tx.error = new Error("cota excedida"); tx.onabort?.(); } else { dados.set(k, structuredClone(v)); tx.oncomplete?.(); } }, 0); return rq; },
        delete(k) { const rq = {}; setTimeout(() => { dados.delete(k); rq.onsuccess?.(); }, 0); return rq; },
        clear() { const rq = {}; setTimeout(() => { dados.clear(); rq.onsuccess?.(); }, 0); return rq; },
      });
      return tx;
    },
  };
}

// ---------- backup completo ----------
test("o arquivo de sincronização (SN1) não restaura um cofre; o backup completo (BK1) restaura com o código de recuperação", async () => {
  const { estado, sessao, codigoRecuperacao } = await nova();
  sessao.dados.ledger.push(mov("P-1"), mov("P-2"));
  const salvo = await V.salvar(estado, sessao);
  const sn1 = V.exportarSnapshot(salvo);
  assert.ok(!JSON.stringify(V.exportarSnapshot(salvo)).includes("masterEnv"));
  assert.throws(() => V.lerBackupCompleto(sn1), (e) => e.codigo === "formato", "SN1 não vale como backup");

  // O aparelho foi apagado: só restam o BK1 (guardado antes) e o código de recuperação.
  const bk1 = V.exportarBackupCompleto(salvo);
  const restaurado = V.lerBackupCompleto(bk1);
  assert.equal(restaurado.vaultId, salvo.vaultId);
  const viaCodigo = await V.desbloquear(restaurado, codigoRecuperacao, { tipo: "recuperacao" });
  assert.deepEqual(viaCodigo.sessao.dados.ledger.map((x) => x.id), ["P-1", "P-2"]);
  const viaSenha = await V.desbloquear(restaurado, SENHA);
  assert.equal(viaSenha.sessao.dados.ledger.length, 2);
  // e dá para redefinir a senha depois de restaurar
  const r = await V.redefinirComRecuperacao(restaurado, codigoRecuperacao, "outra frase longa e secreta 2026", { iter: IT });
  assert.ok(r.codigoRecuperacao);
});

test("o backup completo não mostra nada legível e só existe no aparelho principal", async () => {
  const { estado, sessao } = await nova();
  sessao.dados.ledger.push(mov("MOVIMENTO-SECRETO-777"));
  const salvo = await V.salvar(estado, sessao);
  const bk1 = V.exportarBackupCompleto(salvo);
  const bruto = Buffer.from(bk1.slice(4), "base64").toString("utf8");
  for (const proibido of ["MOVIMENTO-SECRETO-777", SENHA, "Notebook", "Meu cofre"]) assert.ok(!bk1.includes(proibido) && !bruto.includes(proibido), `não pode conter ${proibido}`);
  assert.ok(!/"pinEnv"|"seguranca"/.test(bruto), "nada específico do aparelho vai no backup");
  // aparelho autorizado não gera backup completo
  const p = await V.criarPedido({ nomeAparelho: "Celular" });
  const ped = await V.lerPedido(p.pedido);
  const aut = await V.aprovarPedido(salvo, sessao, p.pedido);
  const disp = await V.aceitarAutorizacao(p.pendente ?? p, aut.autorizacao, "codigo do celular 1", { chaveAparelho: await V.novaChaveDoAparelho(), iter: IT });
  assert.throws(() => V.exportarBackupCompleto(disp.estado), (e) => e.codigo === "backup_indisponivel");
  assert.ok(ped);
});

test("backup completo: textos adulterados, truncados ou de outro tipo são recusados com mensagem clara", async () => {
  const { estado } = await nova();
  const bk1 = V.exportarBackupCompleto(estado);
  const dec = (t) => JSON.parse(Buffer.from(t.slice(4), "base64").toString("utf8"));
  const enc = (o) => "BK1." + Buffer.from(JSON.stringify(o)).toString("base64");
  for (const ruim of ["", "BK1.", "BK1.@@@", bk1.slice(0, 40), "SN1." + bk1.slice(4), enc({ ...dec(bk1), v: 99 }), enc({ ...dec(bk1), papel: "aparelho" }),
    enc({ ...dec(bk1), masterEnv: null }), enc({ ...dec(bk1), recEnv: { salt: "x" } }), enc({ ...dec(bk1), dados: { iv: "AAAA", ct: "AAAA", rev: "1" } }),
    enc({ ...dec(bk1), vaultId: "x".repeat(200) }), "BK1." + "A".repeat(3_000_000)]) {
    assert.throws(() => V.lerBackupCompleto(ruim), (e) => e instanceof V.ErroCofre, `deveria recusar: ${String(ruim).slice(0, 30)}`);
  }
  // ajuste feito por quem tem o arquivo: abrir falha de forma controlada (o AES-GCM acusa)
  const adulterado = V.lerBackupCompleto(enc({ ...dec(bk1), dados: { ...dec(bk1).dados, rev: 7 } }));
  await falha(() => V.desbloquear(adulterado, SENHA), "acesso_encerrado");
});

// ---------- falha de gravação ----------
test("gravação: só devolve true com a transação confirmada; se falha, a memória guarda a versão mais nova e a leitura devolve ela", async () => {
  let quebrado = false;
  const banco = bancoFalso({ falhar: () => quebrado });
  St._definirBancoParaTeste(banco);
  assert.equal(await St.gravar("estado", { rev: 1 }), true);
  assert.deepEqual(await St.ler("estado"), { rev: 1 });
  assert.equal(St.temPendenteEmMemoria(), false);

  quebrado = true;
  assert.equal(await St.gravar("estado", { rev: 2 }), false, "falha de gravação precisa ser avisada");
  assert.equal(St.temPendenteEmMemoria(), true);
  assert.deepEqual(await St.ler("estado"), { rev: 2 }, "não pode devolver a versão velha do disco (rev 1)");
  assert.deepEqual(banco._dados.get("estado"), { rev: 1 }, "o disco continua com a versão antiga");

  quebrado = false;
  assert.equal(await St.gravar("estado", { rev: 3 }), true);
  assert.equal(St.temPendenteEmMemoria(), false);
  assert.deepEqual(await St.ler("estado"), { rev: 3 });
});

test("sem IndexedDB (modo privado restrito): grava em memória, avisa com false e a leitura seguinte funciona", async () => {
  St._definirBancoParaTeste(null);
  assert.equal(await St.persistente(), false);
  assert.equal(await St.gravar("estado", { rev: 1 }), false);
  assert.deepEqual(await St.ler("estado"), { rev: 1 });
  assert.equal(St.temPendenteEmMemoria(), true);
  await St.apagarTudo();
  assert.equal(St.temPendenteEmMemoria(), false);
});

test("persistir: com armazenamento falho o cofre diz que está só em memória; com armazenamento bom, que salvou", async () => {
  let quebrado = true;
  St._definirBancoParaTeste(bancoFalso({ falhar: () => quebrado }));
  const { estado, sessao } = await nova();
  const S = { estado, sessao };
  sessao.dados.ledger.push(mov("P-1"));
  const r1 = await persistir(S);
  assert.equal(r1.persistente, false);
  assert.equal(S.somenteMemoria, true);
  quebrado = false;
  sessao.dados.ledger.push(mov("P-2"));
  const r2 = await persistir(S);
  assert.equal(r2.persistente, true);
  assert.equal(S.somenteMemoria, false);
  const guardado = await St.ler("estado");
  const aberto = await V.desbloquear(guardado, SENHA);
  assert.deepEqual(aberto.sessao.dados.ledger.map((x) => x.id), ["P-1", "P-2"], "nada se perdeu na passagem pela falha");
  assert.equal(await gravarEstado(S), true);
});

// ---------- duas abas ao mesmo tempo ----------
test("duas abas gravando ao mesmo tempo: nenhum movimento se perde (ler, reconciliar e gravar numa trava só)", async () => {
  St._definirBancoParaTeste(bancoFalso());
  const { estado, sessao } = await nova();
  await St.gravar("estado", estado);
  // seis "abas": cada uma abriu o cofre na mesma revisão e adiciona um movimento diferente ao mesmo tempo
  const abas = [];
  for (let i = 0; i < 6; i++) {
    const guardado = await St.ler("estado");
    const { sessao: s, estado: e } = await V.desbloquear(guardado, SENHA);
    abas.push({ estado: e, sessao: s, i });
  }
  assert.ok(abas.every((a) => a.estado.dados.rev === 1), "todas partiram da mesma revisão");
  await Promise.all(abas.map((a) => { a.sessao.dados.ledger.push(mov("P-aba" + a.i)); return persistir(a); }));
  const final = await V.desbloquear(await St.ler("estado"), SENHA);
  assert.deepEqual(final.sessao.dados.ledger.map((x) => x.id).sort(), abas.map((a) => "P-aba" + a.i).sort(), "os seis movimentos sobreviveram");
  assert.ok(sessao); // (a sessão original não participou)
});

test("duas abas: se a chave mudou em outra aba (revogação), não sobrescreve e avisa", async () => {
  St._definirBancoParaTeste(bancoFalso());
  const { estado, sessao } = await nova();
  await St.gravar("estado", estado);
  const velha = { estado, sessao: { ...sessao, dados: structuredClone(sessao.dados) } };
  // outra aba troca a chave (como numa revogação) e grava
  const outra = await V.desbloquear(await St.ler("estado"), SENHA);
  const p = await V.criarPedido({ nomeAparelho: "Celular" });
  const ap = await V.aprovarPedido(outra.estado, outra.sessao, p.pedido);
  const comAparelho = await V.salvar(ap.estado ?? outra.estado, outra.sessao);
  const rev = await V.revogarAparelho(comAparelho, outra.sessao, outra.sessao.dados.aparelhos.find((a) => a.papel !== "master").id, { iter: IT });
  await St.gravar("estado", rev.estado);
  velha.sessao.dados.ledger.push(mov("P-velha"));
  await assert.rejects(() => persistir(velha), (e) => e.codigo === "outra_aba");
  const guardado = await St.ler("estado");
  assert.equal(guardado.dados.rev, rev.estado.dados.rev, "o que a outra aba gravou continua lá");
});

// ---------- pedido de autorização hostil ----------
test("pedido de autorização hostil: id fora do formato, nome com caracteres de controle, tipos errados e base64 inválido", async () => {
  const p = await V.criarPedido({ nomeAparelho: "Celular" });
  const bruto = JSON.parse(Buffer.from(p.pedido.slice(4), "base64").toString("utf8"));
  const enc = (o) => "EC1." + Buffer.from(JSON.stringify(o)).toString("base64");
  for (const ruim of [{ ...bruto, id: "<script>" }, { ...bruto, id: "a".repeat(5000) }, { ...bruto, id: 123 }, { ...bruto, pub: 5 }, { ...bruto, nonce: null }, { ...bruto, pub: "@@@" }, null, [], { v: 2 }]) {
    await falha(() => V.lerPedido(enc(ruim)), "formato");
  }
  const lido = await V.lerPedido(enc({ ...bruto, nome: "<b>Evil</b>\u0000\n" + "x".repeat(100) }));
  assert.ok(!/[<>\u0000\n]/.test(lido.nome) && lido.nome.length <= 40, "nome limpo e curto: " + lido.nome);
  assert.equal((await V.lerPedido(enc({ ...bruto, nome: "   " }))).nome, "Aparelho");
});

// ---------- duas abas: aba parada não apaga o que a outra salvou (achado A1/A2 das revisões de 02/12/2026) ----------
test("aba velha abrindo o cofre não apaga a revisão nova salva por outra aba", async () => {
  St._definirBancoParaTeste(bancoFalso());
  const { estado, sessao } = await nova();
  const A = { estado, sessao };
  await gravarEstado(A, { modo: "substituir" });
  const velho = structuredClone(estado);                       // o que a aba B carregou quando abriu a página
  A.sessao.dados.ledger.push(mov("P-1"), mov("P-2"));
  await persistir(A);                                          // aba A grava a revisão 2
  const revNova = (await St.ler("estado")).dados.rev;
  assert.ok(revNova > velho.dados.rev);

  const B = { estado: velho, sessao: null };
  const r = await V.desbloquear(B.estado, SENHA, { tipo: "master", iter: IT });
  B.estado = r.estado; B.sessao = r.sessao;
  await gravarEstado(B, { modo: "seguranca" });                // abrir NÃO pode voltar o cofre para a revisão antiga
  assert.equal((await St.ler("estado")).dados.rev, revNova, "a revisão nova continua guardada");
  await persistir(B);                                          // e a aba B passa a enxergar os dados da A
  const final = await V.desbloquear(await St.ler("estado"), SENHA, { tipo: "master", iter: IT });
  assert.deepEqual(final.sessao.dados.ledger.map((x) => x.id).sort(), ["P-1", "P-2"]);
});

test("ação que muda o cofre, feita numa aba velha, é recusada com estado_obsoleto e não sobrescreve", async () => {
  St._definirBancoParaTeste(bancoFalso());
  const { estado, sessao } = await nova();
  const A = { estado, sessao };
  await gravarEstado(A, { modo: "substituir" });
  const velho = structuredClone(estado);
  A.sessao.dados.ledger.push(mov("P-9"));
  await persistir(A);
  const guardado = structuredClone(await St.ler("estado"));
  await falha(() => gravarEstado({ estado: velho }), "estado_obsoleto");
  assert.deepEqual((await St.ler("estado")).dados, guardado.dados, "nada foi sobrescrito");
});
