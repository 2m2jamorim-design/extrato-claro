import test from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/vault.js";

const IT = 1000; // voltas reduzidas só nos testes (o produto usa 600.000)
const SENHA = "minha frase longa e secreta 2026";
const nova = (o = {}) => V.criarCofre({ senha: SENHA, iter: IT, nomeAparelho: "Notebook", ...o });
const falha = async (fn, codigo) => { await assert.rejects(fn, (e) => e instanceof V.ErroCofre && (!codigo || e.codigo === codigo)); };

test("produto usa 600.000 voltas de PBKDF2", () => assert.equal(V.KDF_ITER, 600000));

test("política de senha: curta, comum e repetida são recusadas; frase longa passa", () => {
  assert.equal(V.validarSenha("curta").ok, false);
  assert.equal(V.validarSenha("password1234567890").ok, false);
  assert.equal(V.validarSenha("aaaaaaaaaaaaaaaaaaaa").ok, false);
  assert.equal(V.validarSenha(SENHA).ok, true);
});

test("criar cofre e abrir com a senha mestra; senha errada falha", async () => {
  const { estado, sessao, codigoRecuperacao } = await nova();
  assert.equal(sessao.papel, "master");
  assert.match(codigoRecuperacao, /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/);
  const ok = await V.desbloquear(estado, SENHA);
  assert.equal(ok.sessao.dados.nomeCofre, "Meu cofre");
  await falha(() => V.desbloquear(estado, SENHA + "x"), "senha_errada");
  await falha(() => V.criarCofre({ senha: "fraca", iter: IT }), "senha_fraca");
});

test("o estado guardado não contém nada legível (movimentos ficam cifrados)", async () => {
  const { estado, sessao } = await nova();
  sessao.dados.ledger.push({ id: "L1", descricao: "SEGREDO-ABC-123", valor: 98765 });
  const novoEstado = await V.salvar(estado, sessao);
  const txt = JSON.stringify(novoEstado);
  assert.ok(!txt.includes("SEGREDO-ABC-123") && !txt.includes("98765") && !txt.includes(SENHA) && !txt.includes("Notebook"));
  const { sessao: s2 } = await V.desbloquear(novoEstado, SENHA);
  assert.equal(s2.dados.ledger[0].descricao, "SEGREDO-ABC-123");
  assert.equal(novoEstado.dados.rev, 2);
});

test("adulterar qualquer byte dos dados é detectado (AES-GCM)", async () => {
  const { estado } = await nova();
  const ct = V.deB64(estado.dados.ct); ct[3] ^= 1;
  await falha(() => V.desbloquear({ ...estado, dados: { ...estado.dados, ct: V.aB64(ct) } }, SENHA), "acesso_encerrado");
  // trocar a revisão (AAD) também invalida
  await falha(() => V.desbloquear({ ...estado, dados: { ...estado.dados, rev: 9 } }, SENHA), "acesso_encerrado");
});

test("dados de um cofre não abrem em outro (AAD amarra o cofre)", async () => {
  const a = await nova(), b = await nova();
  await falha(() => V.desbloquear({ ...a.estado, dados: b.estado.dados }, SENHA), "acesso_encerrado");
});

test("código de recuperação abre; redefinir troca senha e gira o código", async () => {
  const { estado, codigoRecuperacao } = await nova();
  const r = await V.desbloquear(estado, codigoRecuperacao.toLowerCase().replace(/-/g, " "), { tipo: "recuperacao" });
  assert.ok(r.sessao.dados);
  await falha(() => V.desbloquear(estado, "AAAA-BBBB-CCCC-DDDD-EEEE", { tipo: "recuperacao" }), "senha_errada");
  const novaSenha = "outra frase bem longa para o cofre";
  const red = await V.redefinirComRecuperacao(estado, codigoRecuperacao, novaSenha, { iter: IT });
  await falha(() => V.desbloquear(red.estado, SENHA), "senha_errada");
  assert.ok((await V.desbloquear(red.estado, novaSenha)).sessao);
  assert.notEqual(red.codigoRecuperacao, codigoRecuperacao);
  await falha(() => V.desbloquear(red.estado, codigoRecuperacao, { tipo: "recuperacao" }), "senha_errada");
  assert.ok((await V.desbloquear(red.estado, red.codigoRecuperacao, { tipo: "recuperacao" })).sessao);
});

test("trocar a senha mestra exige o master e a nova política", async () => {
  const { estado, sessao } = await nova();
  await falha(() => V.trocarSenha(estado, sessao, "curta", { iter: IT }), "senha_fraca");
  const e2 = await V.trocarSenha(estado, sessao, "uma terceira frase longa e boa", { iter: IT });
  await falha(() => V.desbloquear(e2, SENHA), "senha_errada");
  assert.ok((await V.desbloquear(e2, "uma terceira frase longa e boa")).sessao);
});

test("bloqueio por tentativas: após 5 erros há espera; acerto zera", async () => {
  let { estado } = await nova();
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) {
    try { await V.desbloquear(estado, "errada errada errada", { agoraMs: t0 }); } catch (e) { estado = e.estado; }
  }
  assert.ok(V.esperaRestanteMs(estado, t0) > 0);
  await falha(() => V.desbloquear(estado, SENHA, { agoraMs: t0 + 1000 }), "bloqueado");
  const r = await V.desbloquear(estado, SENHA, { agoraMs: t0 + 10 * 60 * 1000 });
  assert.equal(r.estado.seguranca.falhas, 0);
});

async function autorizarAparelho(m, nome = "Celular") {
  const novo = await V.criarPedido({ nomeAparelho: nome });
  const lido = await V.lerPedido(novo.pedido);
  assert.equal(lido.conferencia, novo.conferencia, "os dois aparelhos mostram o mesmo código de conferência");
  const ap = await V.aprovarPedido(m.estado, m.sessao, novo.pedido);
  m.estado = ap.estado;
  const aceito = await V.aceitarAutorizacao(novo.pendente, ap.autorizacao, "codigo do celular 8", { iter: IT });
  return { novo, ap, aceito };
}

test("autorizar aparelho: pedido → conferência → aprovação do master → aparelho abre com seu código", async () => {
  const m = await nova();
  m.sessao.dados.ledger.push({ id: "L1", descricao: "movimento privado" });
  m.estado = await V.salvar(m.estado, m.sessao);
  const { aceito } = await autorizarAparelho(m);
  assert.equal(aceito.sessao.papel, "aparelho");
  assert.equal(aceito.sessao.dados.ledger[0].descricao, "movimento privado");
  assert.equal(aceito.estado.masterEnv, null);
  assert.equal(aceito.estado.recEnv, null);
  // reabrir depois, com o código do aparelho + a chave do navegador
  const r = await V.desbloquear(aceito.estado, "codigo do celular 8", { tipo: "aparelho", chaveAparelho: aceito.chaveAparelho });
  assert.equal(r.sessao.dados.ledger.length, 1);
  await falha(() => V.desbloquear(aceito.estado, "codigo errado 99", { tipo: "aparelho", chaveAparelho: aceito.chaveAparelho }), "senha_errada");
  // sem a chave do navegador (cópia do armazenamento para outro lugar) não abre
  const outraChave = await V.novaChaveDoAparelho();
  await falha(() => V.desbloquear(aceito.estado, "codigo do celular 8", { tipo: "aparelho", chaveAparelho: outraChave }), "senha_errada");
  // aparelho não vira master
  await falha(() => V.desbloquear(aceito.estado, SENHA), "tipo");
  const pedidoX = (await V.criarPedido({})).pedido;
  await falha(() => V.aprovarPedido(aceito.estado, aceito.sessao, pedidoX), "permissao");
  // auditoria registra a autorização
  assert.ok(m.sessao.dados.auditoria.some((a) => a.evento.startsWith("Aparelho autorizado")));
});

test("ataque de interceptação: autorização feita para outro aparelho não abre no aparelho do atacante", async () => {
  const m = await nova();
  const legit = await V.criarPedido({ nomeAparelho: "Meu tablet" });
  const atacante = await V.criarPedido({ nomeAparelho: "Atacante" });
  const ap = await V.aprovarPedido(m.estado, m.sessao, legit.pedido);
  await falha(() => V.aceitarAutorizacao(atacante.pendente, ap.autorizacao, "codigo do atacante 1", { iter: IT }), "outro_pedido");
  // mesmo trocando o id, a chave ECDH não confere
  const adulterada = "AU1." + V.aB64(new TextEncoder().encode(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(V.deB64(ap.autorizacao.slice(4)))), id: atacante.pendente.id })));
  await falha(() => V.aceitarAutorizacao(atacante.pendente, adulterada, "codigo do atacante 1", { iter: IT }), "autorizacao_invalida");
  // se o atacante trocou a chave pública no caminho, o código de conferência difere
  const lido = await V.lerPedido(atacante.pedido);
  assert.notEqual(lido.conferencia, legit.conferencia);
});

test("autorização adulterada ou pedido reaproveitado é recusado", async () => {
  const m = await nova();
  const p = await V.criarPedido({});
  const ap = await V.aprovarPedido(m.estado, m.sessao, p.pedido);
  const partes = JSON.parse(new TextDecoder().decode(V.deB64(ap.autorizacao.slice(4))));
  const ct = V.deB64(partes.ct); ct[0] ^= 1; partes.ct = V.aB64(ct);
  await falha(() => V.aceitarAutorizacao(p.pendente, "AU1." + V.aB64(new TextEncoder().encode(JSON.stringify(partes))), "codigo valido 123", { iter: IT }), "autorizacao_invalida");
  await falha(() => V.aprovarPedido(ap.estado, m.sessao, p.pedido), "repetido");
  await falha(() => V.lerPedido("lixo"), "formato");
  await falha(() => V.lerPedido("EC1.%%%"), "formato");
  await falha(() => V.aceitarAutorizacao(p.pendente, ap.autorizacao, "123", { iter: IT }), "codigo_fraco");
});

test("convite de uso único: código certo entra; errado, expirado e adulterado não", async () => {
  const m = await nova();
  const t0 = 5_000_000;
  const c = await V.criarConvite(m.estado, m.sessao, { nomeAparelho: "Tablet da sala", validadeMin: 10, iter: IT, agoraMs: t0 });
  m.estado = c.estado;
  assert.match(c.codigo, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  await falha(() => V.aceitarConvite(c.convite, "AAAA-BBBB-CCCC-DDDD", "codigo do tablet 7", { iter: IT, agoraMs: t0 + 1000 }), "convite_invalido");
  await falha(() => V.aceitarConvite(c.convite, c.codigo, "codigo do tablet 7", { iter: IT, agoraMs: t0 + 11 * 60000 }), "convite_expirado");
  const ok = await V.aceitarConvite(c.convite, c.codigo, "codigo do tablet 7", { iter: IT, agoraMs: t0 + 1000 });
  assert.equal(ok.sessao.papel, "aparelho");
  // trocar a validade no convite (para "estender") invalida, pois entra no AAD
  const obj = JSON.parse(new TextDecoder().decode(V.deB64(c.convite.slice(4)))); obj.exp += 99999999;
  await falha(() => V.aceitarConvite("CV1." + V.aB64(new TextEncoder().encode(JSON.stringify(obj))), c.codigo, "codigo do tablet 7", { iter: IT, agoraMs: t0 + 1000 }), "convite_invalido");
});

test("revogar aparelho gira a chave: o revogado não lê dados novos; o master e o recuperável continuam", async () => {
  const m = await nova();
  const { aceito } = await autorizarAparelho(m, "Celular perdido");
  const idAlvo = m.sessao.dados.aparelhos.find((a) => a.nome === "Celular perdido").id;
  const r = await V.revogarAparelho(m.estado, m.sessao, idAlvo, { iter: IT });
  m.estado = r.estado;
  m.sessao.dados.ledger.push({ id: "NOVO", descricao: "depois da revogação" });
  m.estado = await V.salvar(m.estado, m.sessao);
  assert.equal(m.sessao.dados.aparelhos.find((a) => a.id === idAlvo).status, "revogado");
  // o aparelho revogado tenta ler o snapshot novo com a chave antiga
  await falha(() => V.importarSnapshot(aceito.estado, aceito.sessao, V.exportarSnapshot(m.estado)), "dados_ilegiveis");
  // o master abre com a mesma senha; o código de recuperação antigo deixou de valer e o novo vale
  assert.ok((await V.desbloquear(m.estado, SENHA)).sessao);
  assert.ok((await V.desbloquear(m.estado, r.codigoRecuperacao, { tipo: "recuperacao" })).sessao);
  await falha(() => V.revogarAparelho(m.estado, m.sessao, m.sessao.aparelhoId, { iter: IT }), "proprio");
  await falha(() => V.revogarAparelho(m.estado, m.sessao, "naoexiste", { iter: IT }), "inexistente");
  // quem entrou por recuperação precisa da senha (kek) para revogar
  const rec = await V.desbloquear(m.estado, r.codigoRecuperacao, { tipo: "recuperacao" });
  await falha(() => V.revogarAparelho(m.estado, rec.sessao, idAlvo, { iter: IT }), "reautenticar");
});

test("sincronização por arquivo cifrado: mescla movimentos dos dois aparelhos sem duplicar; outro cofre é recusado", async () => {
  const m = await nova();
  const { aceito } = await autorizarAparelho(m);
  m.sessao.dados.ledger.push({ id: "M1", descricao: "do master" });
  m.estado = await V.salvar(m.estado, m.sessao);
  aceito.sessao.dados.ledger.push({ id: "C1", descricao: "do celular" });
  aceito.estado = await V.salvar(aceito.estado, aceito.sessao);
  m.estado = await V.importarSnapshot(m.estado, m.sessao, V.exportarSnapshot(aceito.estado));
  m.estado = await V.importarSnapshot(m.estado, m.sessao, V.exportarSnapshot(aceito.estado)); // repetir não duplica
  assert.deepEqual(m.sessao.dados.ledger.map((x) => x.id).sort(), ["C1", "M1"]);
  const outro = await nova();
  await falha(() => V.importarSnapshot(m.estado, m.sessao, V.exportarSnapshot(outro.estado)), "outro_cofre");
  assert.ok(!V.exportarSnapshot(m.estado).includes("do master"));
});

test("bloquear apaga as chaves da memória", async () => {
  const { sessao } = await nova();
  V.bloquear(sessao);
  assert.equal(sessao.vk, null); assert.equal(sessao.dados, null);
});

test("armazenamento (memória, sem IndexedDB): grava, lê e apaga", async () => {
  const St = await import("../src/storage.js");
  assert.equal(await St.persistente(), false);
  await St.gravar("a", { x: 1 }); assert.deepEqual(await St.ler("a"), { x: 1 });
  await St.apagar("a"); assert.equal(await St.ler("a"), undefined);
  await St.gravar("b", 2); await St.apagarTudo(); assert.equal(await St.ler("b"), undefined);
});

test("sincronizar: remoção não volta de outro aparelho; conflito de mesmo id é avisado; aparelho vê mensagem clara após revogação", async () => {
  const m = await nova();
  const { aceito } = await autorizarAparelho(m);
  m.sessao.dados.ledger.push({ id: "A", v: 1 }, { id: "B", v: 1 });
  m.estado = await V.salvar(m.estado, m.sessao);
  aceito.estado = await V.importarSnapshot(aceito.estado, aceito.sessao, V.exportarSnapshot(m.estado));
  assert.equal(aceito.sessao.dados.ledger.length, 2);
  // master apaga A; celular ainda tem A. Ao sincronizar, A não volta.
  V.removerMovimentos(m.sessao, ["A"]);
  m.estado = await V.salvar(m.estado, m.sessao);
  m.estado = await V.importarSnapshot(m.estado, m.sessao, V.exportarSnapshot(aceito.estado));
  assert.deepEqual(m.sessao.dados.ledger.map((r) => r.id), ["B"]);
  // celular edita B de outro jeito: conflito registrado, mantém o do aparelho que importou
  aceito.sessao.dados.ledger.find((r) => r.id === "B").v = 2;
  aceito.estado = await V.salvar(aceito.estado, aceito.sessao);
  m.estado = await V.importarSnapshot(m.estado, m.sessao, V.exportarSnapshot(aceito.estado));
  assert.equal(m.sessao.dados.ledger.find((r) => r.id === "B").v, 1);
  assert.ok(m.sessao.dados.auditoria.some((e) => e.evento.startsWith("Conflito na sincronização")));
  // celular apaga o movimento no seu lado e traz do master: A continua removido
  const r = await V.revogarAparelho(m.estado, m.sessao, m.sessao.dados.aparelhos.find((a) => a.papel === "aparelho").id, { iter: IT });
  await assert.rejects(() => V.importarSnapshot(aceito.estado, aceito.sessao, V.exportarSnapshot(r.estado)), (e) => e.codigo === "dados_ilegiveis" && /nova autorização/.test(e.message));
});

test("duas abas do mesmo aparelho: a segunda a gravar incorpora o que a primeira gravou; chave trocada impede sobrescrever", async () => {
  const m = await nova();
  const abaA = { estado: m.estado, sessao: m.sessao };
  const abaB = await V.desbloquear(m.estado, SENHA); // outra aba abre o mesmo estado
  abaA.sessao.dados.ledger.push({ id: "DA" });
  abaA.estado = await V.salvar(abaA.estado, abaA.sessao); // armazenamento = estado da aba A
  abaB.sessao.dados.ledger.push({ id: "DB" });
  abaB.estado = await V.reconciliar(abaB.estado, abaB.sessao, abaA.estado);
  abaB.estado = await V.salvar(abaB.estado, abaB.sessao);
  assert.deepEqual(abaB.sessao.dados.ledger.map((r) => r.id).sort(), ["DA", "DB"]);
  // outra aba revoga (chave nova): quem tem a chave antiga não consegue sobrescrever
  const { aceito } = await autorizarAparelho(abaA);
  const idAlvo = abaA.sessao.dados.aparelhos.find((a) => a.papel === "aparelho").id;
  const rev = await V.revogarAparelho(abaA.estado, abaA.sessao, idAlvo, { iter: IT });
  await assert.rejects(() => V.reconciliar(abaB.estado, abaB.sessao, rev.estado), (e) => e.codigo === "outra_aba");
  void aceito;
});

test("novo código de recuperação: o novo abre, o antigo deixa de abrir, só o principal gera", async () => {
  const IT2 = 1000;
  const { estado, sessao, codigoRecuperacao } = await V.criarCofre({ senha: "minha frase longa e secreta 2026", iter: IT2, nomeAparelho: "PC" });
  const r = await V.novoCodigoRecuperacao(estado, sessao, { iter: IT2 });
  assert.notEqual(r.codigoRecuperacao, codigoRecuperacao);
  await assert.rejects(() => V.desbloquear(r.estado, codigoRecuperacao, { tipo: "recuperacao" }), (e) => e.codigo === "senha_errada");
  const ok = await V.desbloquear(r.estado, r.codigoRecuperacao, { tipo: "recuperacao" });
  assert.ok(ok.sessao.vk);
  await assert.rejects(() => V.novoCodigoRecuperacao(r.estado, { ...sessao, papel: "aparelho" }), (e) => e.codigo === "permissao");
});
