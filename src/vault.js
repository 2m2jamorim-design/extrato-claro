// Cofre local criptografado e autorização de aparelhos.
//
// Princípio: os dados de cada pessoa são cifrados NO APARELHO dela (AES-256-GCM) e nunca saem dele.
// Quem hospeda o site (o proprietário do sistema) só entrega código e dados públicos: não há servidor
// que receba movimentos, saldos, senhas ou chaves. Não existe "chave mestra do fornecedor".
//
// Chaves (de dentro para fora):
//   VK  = chave do cofre (AES-256, aleatória). Cifra os dados.
//   masterEnv = VK cifrada pela senha mestra (PBKDF2-SHA256, 600.000 voltas, sal de 16 bytes).
//   recEnv    = VK cifrada pelo código de recuperação (80+ bits).
//   pinEnv    = em aparelhos autorizados: VK cifrada pelo código do aparelho + por uma chave do próprio navegador.
// Autorização de aparelho novo (sem servidor):
//   1) o aparelho novo gera um par ECDH P-256 e mostra um "pedido" + código de conferência (60 bits);
//   2) o aparelho principal confere o código com a pessoa, pede a senha mestra de novo e devolve uma "autorização"
//      com a VK cifrada para a chave pública daquele aparelho (ECDH efêmero + HKDF + AES-GCM);
//   3) alternativa: "convite" com código de acesso temporário (80 bits) para o aparelho principal preparar com antecedência.
// Limites ditos com clareza: sem servidor não dá para impor validade nem uso único; revogar = girar a chave.
// Mais em docs/SEGURANCA.md.

const cr = globalThis.crypto;
const S = cr.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

export const VERSAO = 1;
export const KDF_ITER = 600000; // OWASP: mínimo de 600.000 para PBKDF2-HMAC-SHA256
const ITER_MIN = 1000, ITER_MAX = 5000000;
const MAX_TEXTO = 2000000;
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 símbolos, sem I e O

export class ErroCofre extends Error {
  constructor(codigo, mensagem, extra = {}) { super(mensagem); this.codigo = codigo; Object.assign(this, extra); }
}

// ---------- utilidades ----------
const rand = (n) => cr.getRandomValues(new Uint8Array(n));
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
export function aB64(u8) {
  let s = ""; for (const x of u8) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function deB64(str) {
  const p = String(str).replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (String(str).length % 4)) % 4);
  const b = atob(p); const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
const concat = (...as) => { const o = new Uint8Array(as.reduce((n, a) => n + a.length, 0)); let p = 0; for (const a of as) { o.set(a, p); p += a.length; } return o; };

export function gerarCodigo(n, grupo = 4) {
  const b = rand(n); let s = "";
  for (let i = 0; i < n; i++) { if (i && i % grupo === 0) s += "-"; s += ALFABETO[b[i] & 31]; }
  return s;
}
export function normalizarCodigo(c) { return String(c || "").toUpperCase().replace(/[\s-]/g, ""); }

function codificar(prefixo, obj) { return prefixo + "." + aB64(te.encode(JSON.stringify(obj))); }
function decodificar(prefixo, texto) {
  const t = String(texto || "").trim();
  if (t.length > MAX_TEXTO) throw new ErroCofre("texto_grande", "O texto colado é grande demais.");
  if (!t.startsWith(prefixo + ".")) throw new ErroCofre("formato", `Texto inválido: esperado um código que começa com "${prefixo}.".`);
  try { return JSON.parse(td.decode(deB64(t.slice(prefixo.length + 1)))); }
  catch { throw new ErroCofre("formato", "O texto colado está incompleto ou foi alterado."); }
}

// ---------- senha ----------
const COMUNS = ["123456", "password", "senha", "qwerty", "abcdef", "111111", "admin", "brasil", "iloveyou", "letmein", "000000", "12345678", "corinthians", "flamengo"];
export function validarSenha(senha) {
  const s = String(senha ?? "");
  const len = [...s].length;
  const motivos = [];
  if (len < 15) motivos.push("Use pelo menos 15 caracteres. Uma frase longa vale mais do que símbolos.");
  if (len > 128) motivos.push("Use no máximo 128 caracteres.");
  const b = s.toLowerCase();
  if (COMUNS.some((c) => b.includes(c))) motivos.push("Evite palavras e sequências muito comuns.");
  if (len >= 15 && new Set(b).size < 7) motivos.push("A senha repete caracteres demais.");
  const forca = motivos.length ? "fraca" : len >= 24 ? "forte" : "boa";
  return { ok: motivos.length === 0, motivos, forca };
}
export function validarCodigoAparelho(c) {
  const s = String(c ?? ""); const motivos = [];
  if ([...s].length < 8) motivos.push("Use pelo menos 8 caracteres.");
  if (/^(\d)\1+$/.test(s) || ["12345678", "123456789", "00000000", "password"].includes(s.toLowerCase())) motivos.push("Esse código é fácil de adivinhar.");
  return { ok: motivos.length === 0, motivos };
}

// ---------- primitivas ----------
const limitarIter = (n) => Math.min(ITER_MAX, Math.max(ITER_MIN, Number(n) || KDF_ITER));

async function derivarKek(segredo, salt, iter) {
  const base = await S.importKey("raw", te.encode(String(segredo).normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return S.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cifrar(chave, bytes, aad) {
  const iv = rand(12);
  const ct = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, chave, bytes));
  return { iv: aB64(iv), ct: aB64(ct) };
}
async function decifrar(chave, env, aad, codigoErro = "falha_decifrar") {
  try {
    return new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: deB64(env.iv), additionalData: te.encode(aad) }, chave, deB64(env.ct)));
  } catch {
    if (codigoErro === "dados_ilegiveis") throw new ErroCofre(codigoErro, "Não consegui ler estes dados com a chave deste aparelho. Provavelmente foram gravados depois de uma revogação (a chave do cofre foi trocada) ou pertencem a outro cofre. Neste aparelho, use Segurança → Apagar este aparelho e peça uma nova autorização ao usuário principal.");
    throw new ErroCofre(codigoErro, "Senha ou código incorreto, ou os dados foram alterados.");
  }
}
const importarVK = (raw, extraivel) => S.importKey("raw", raw, "AES-GCM", extraivel, ["encrypt", "decrypt"]);
const novaVK = () => S.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
export const novaChaveDoAparelho = () => S.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

async function selarDados(vk, vaultId, rev, dados) {
  const env = await cifrar(vk, te.encode(JSON.stringify(dados)), `v1:${vaultId}:dados:${rev}`);
  return { ...env, rev };
}
async function abrirDados(vk, vaultId, env) {
  const bytes = await decifrar(vk, env, `v1:${vaultId}:dados:${env.rev}`, "dados_ilegiveis");
  return JSON.parse(td.decode(bytes));
}

function dadosIniciais({ nomeCofre, aparelhoId, nomeAparelho, papel, agora }) {
  return {
    v: VERSAO, nomeCofre, ledger: [], removidos: [],
    aparelhos: [{ id: aparelhoId, nome: nomeAparelho, papel, status: "ativo", criadoEm: agora }],
    auditoria: [{ t: agora, evento: papel === "master" ? "Cofre criado" : "Aparelho ativado", aparelho: nomeAparelho }],
    config: { autoBloqueioMin: 5 },
  };
}
export function registrar(sessao, evento, detalhe = "", agora = new Date().toISOString()) {
  const nome = sessao.dados.aparelhos.find((a) => a.id === sessao.aparelhoId)?.nome ?? "";
  sessao.dados.auditoria.push({ t: agora, evento: detalhe ? `${evento}: ${detalhe}` : evento, aparelho: nome });
  if (sessao.dados.auditoria.length > 200) sessao.dados.auditoria = sessao.dados.auditoria.slice(-200);
}

/** Grava os dados da sessão no estado (nova revisão, novo IV). Devolve o novo estado. */
export async function salvar(estado, sessao) {
  const rev = (estado.dados.rev || 0) + 1;
  const dados = await selarDados(sessao.vk, estado.vaultId, rev, sessao.dados);
  sessao.rev = rev;
  return { ...estado, dados };
}

// ---------- bloqueio por tentativas (melhor esforço; contra ataque offline vale a força da senha) ----------
export function esperaRestanteMs(estado, agoraMs = Date.now()) { return Math.max(0, (estado.seguranca?.bloqueadoAte || 0) - agoraMs); }
function comFalha(estado, agoraMs) {
  const f = (estado.seguranca?.falhas || 0) + 1;
  const espera = f >= 5 ? Math.min(15 * 60 * 1000, 30000 * 2 ** (f - 5)) : 0;
  return { ...estado, seguranca: { falhas: f, bloqueadoAte: espera ? agoraMs + espera : 0 } };
}
const semFalhas = (estado) => ({ ...estado, seguranca: { falhas: 0, bloqueadoAte: 0 } });

// ---------- criar cofre ----------
export async function criarCofre({ senha, nomeCofre = "Meu cofre", nomeAparelho = "Este aparelho", iter = KDF_ITER, agora = new Date().toISOString() }) {
  const v = validarSenha(senha);
  if (!v.ok) throw new ErroCofre("senha_fraca", v.motivos.join(" "));
  iter = limitarIter(iter);
  const vaultId = hex(rand(8)), aparelhoId = hex(rand(6));
  const vk = await novaVK();
  const vkRaw = new Uint8Array(await S.exportKey("raw", vk));
  const saltM = rand(16);
  const kek = await derivarKek(senha, saltM, iter);
  const masterEnv = { salt: aB64(saltM), iter, ...(await cifrar(kek, vkRaw, `v1:${vaultId}:vk:master`)) };
  const codigoRecuperacao = gerarCodigo(20);
  const saltR = rand(16);
  const kekR = await derivarKek(normalizarCodigo(codigoRecuperacao), saltR, iter);
  const recEnv = { salt: aB64(saltR), iter, ...(await cifrar(kekR, vkRaw, `v1:${vaultId}:vk:rec`)) };
  const dados = dadosIniciais({ nomeCofre, aparelhoId, nomeAparelho, papel: "master", agora });
  const estado = {
    v: VERSAO, vaultId, aparelhoId, papel: "master", masterEnv, recEnv, pinEnv: null,
    dados: await selarDados(vk, vaultId, 1, dados), seguranca: { falhas: 0, bloqueadoAte: 0 }, criadoEm: agora,
  };
  const sessao = { vk, vaultId, aparelhoId, papel: "master", dados, rev: 1, kek };
  return { estado, sessao, codigoRecuperacao };
}

// ---------- desbloquear ----------
/** tipo: "master" (senha mestra) | "recuperacao" (código de recuperação) | "aparelho" (código do aparelho + chave do navegador) */
export async function desbloquear(estado, segredo, { tipo = "master", chaveAparelho, agoraMs = Date.now() } = {}) {
  const espera = esperaRestanteMs(estado, agoraMs);
  if (espera > 0) throw new ErroCofre("bloqueado", `Muitas tentativas. Tente de novo em ${Math.ceil(espera / 1000)} segundos.`, { estado, esperaMs: espera });
  let vkRaw, kek;
  try {
    if (tipo === "aparelho") {
      if (estado.papel !== "aparelho" || !estado.pinEnv) throw new ErroCofre("tipo", "Este aparelho não usa código de aparelho.");
      if (!chaveAparelho) throw new ErroCofre("sem_chave", "A chave deste navegador não foi encontrada. Peça uma nova autorização.");
      const kp = await derivarKek(segredo, deB64(estado.pinEnv.salt), estado.pinEnv.iter);
      const interno = JSON.parse(td.decode(await decifrar(kp, estado.pinEnv, `v1:${estado.vaultId}:vk:aparelho`)));
      vkRaw = await decifrar(chaveAparelho, interno, `v1:${estado.vaultId}:vk:navegador`);
    } else if (tipo === "recuperacao") {
      if (!estado.recEnv) throw new ErroCofre("tipo", "Só o aparelho principal tem código de recuperação.");
      kek = await derivarKek(normalizarCodigo(segredo), deB64(estado.recEnv.salt), estado.recEnv.iter);
      vkRaw = await decifrar(kek, estado.recEnv, `v1:${estado.vaultId}:vk:rec`);
    } else {
      if (!estado.masterEnv) throw new ErroCofre("tipo", "Este aparelho não é o principal.");
      kek = await derivarKek(segredo, deB64(estado.masterEnv.salt), estado.masterEnv.iter);
      vkRaw = await decifrar(kek, estado.masterEnv, `v1:${estado.vaultId}:vk:master`);
    }
  } catch (e) {
    if (e instanceof ErroCofre && ["falha_decifrar"].includes(e.codigo)) throw new ErroCofre("senha_errada", e.message, { estado: comFalha(estado, agoraMs) });
    throw e;
  }
  const vk = await importarVK(vkRaw, estado.papel === "master");
  let dados;
  try { dados = await abrirDados(vk, estado.vaultId, estado.dados); }
  catch { throw new ErroCofre("acesso_encerrado", "O acesso deste aparelho foi encerrado ou os dados foram alterados. Peça uma nova autorização ao usuário principal.", { estado: semFalhas(estado) }); }
  const sessao = { vk, vaultId: estado.vaultId, aparelhoId: estado.aparelhoId, papel: estado.papel, dados, rev: estado.dados.rev, kek: estado.papel === "master" && tipo === "master" ? kek : undefined };
  return { sessao, estado: semFalhas(estado) };
}

/** Pede a senha de novo antes de ações sensíveis (autorizar, revogar, trocar senha). */
export async function reautenticar(estado, senha) {
  if (!estado.masterEnv) return false;
  try { await decifrar(await derivarKek(senha, deB64(estado.masterEnv.salt), estado.masterEnv.iter), estado.masterEnv, `v1:${estado.vaultId}:vk:master`); return true; }
  catch { return false; }
}

// ---------- pareamento por pedido e aprovação do aparelho principal ----------
/** Código de conferência: 60 bits do hash da chave pública + nonce, em 12 caracteres. Compare nos dois aparelhos. */
export async function codigoConferencia(pubRaw, nonce) {
  const h = new Uint8Array(await S.digest("SHA-256", concat(te.encode("saldo-explicado/conf/v1"), pubRaw, nonce)));
  let s = "";
  for (let i = 0; i < 12; i++) { if (i && i % 4 === 0) s += "-"; s += ALFABETO[h[i] & 31]; }
  return s;
}

/** No aparelho NOVO. `pendente` deve ser guardado até a autorização chegar. */
export async function criarPedido({ nomeAparelho = "Aparelho novo" }) {
  const par = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const pubRaw = new Uint8Array(await S.exportKey("raw", par.publicKey));
  const id = hex(rand(6)), nonce = rand(16), nome = String(nomeAparelho).slice(0, 40);
  const pedido = codificar("EC1", { v: 1, id, nome, pub: aB64(pubRaw), nonce: aB64(nonce) });
  return { pedido, conferencia: await codigoConferencia(pubRaw, nonce), pendente: { id, nome, privateKey: par.privateKey, nonce: aB64(nonce), criadoEm: Date.now() } };
}

/** No aparelho MASTER: lê o pedido e mostra nome + código de conferência, sem autorizar ainda. */
export async function lerPedido(pedidoTexto) {
  const r = decodificar("EC1", pedidoTexto);
  if (!r || r.v !== 1 || typeof r.id !== "string" || !/^[0-9a-f]{12}$/.test(r.id) || typeof r.pub !== "string" || typeof r.nonce !== "string") throw new ErroCofre("formato", "Pedido inválido.");
  let pub, nonce;
  try { pub = deB64(r.pub); nonce = deB64(r.nonce); } catch { throw new ErroCofre("formato", "Pedido inválido."); }
  if (pub.length !== 65 || nonce.length !== 16) throw new ErroCofre("formato", "Pedido inválido.");
  const nome = String(r.nome ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40) || "Aparelho";
  return { id: r.id, nome, conferencia: await codigoConferencia(pub, nonce), pub, nonce };
}

async function chaveDeAutorizacao(privada, publicaRaw, nonce, vaultId, idPedido) {
  const pub = await S.importKey("raw", publicaRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await S.deriveBits({ name: "ECDH", public: pub }, privada, 256);
  const base = await S.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return S.deriveKey({ name: "HKDF", hash: "SHA-256", salt: nonce, info: te.encode(`saldo-explicado/aut/v1/${vaultId}/${idPedido}`) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** No aparelho MASTER, depois de a pessoa conferir o código e digitar a senha de novo. */
export async function aprovarPedido(estado, sessao, pedidoTexto, { agora = new Date().toISOString() } = {}) {
  if (sessao.papel !== "master") throw new ErroCofre("permissao", "Só o aparelho principal autoriza novos aparelhos.");
  const r = await lerPedido(pedidoTexto);
  if (sessao.dados.aparelhos.some((a) => a.id === r.id)) throw new ErroCofre("repetido", "Este pedido já foi usado.");
  sessao.dados.aparelhos.push({ id: r.id, nome: r.nome, papel: "aparelho", status: "ativo", criadoEm: agora });
  registrar(sessao, "Aparelho autorizado", r.nome, agora);
  const novo = await salvar(estado, sessao);
  const efemero = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const epub = new Uint8Array(await S.exportKey("raw", efemero.publicKey));
  const k = await chaveDeAutorizacao(efemero.privateKey, r.pub, r.nonce, sessao.vaultId, r.id);
  const vkRaw = new Uint8Array(await S.exportKey("raw", sessao.vk));
  const carga = te.encode(JSON.stringify({ vk: aB64(vkRaw), vaultId: sessao.vaultId, nome: r.nome, dados: novo.dados }));
  const env = await cifrar(k, carga, `aut:${r.id}`);
  return { autorizacao: codificar("AU1", { v: 1, id: r.id, vault: sessao.vaultId, epub: aB64(epub), ...env }), estado: novo, aparelho: { id: r.id, nome: r.nome } };
}

async function criarEstadoDeAparelho({ vkRaw, vaultId, aparelhoId, dadosEnv, codigoAparelho, chaveAparelho, iter, agora }) {
  const v = validarCodigoAparelho(codigoAparelho);
  if (!v.ok) throw new ErroCofre("codigo_fraco", v.motivos.join(" "));
  iter = limitarIter(iter);
  const vk = await importarVK(vkRaw, false);
  const dados = await abrirDados(vk, vaultId, dadosEnv);
  const chave = chaveAparelho || (await novaChaveDoAparelho());
  const interno = await cifrar(chave, vkRaw, `v1:${vaultId}:vk:navegador`);
  const salt = rand(16);
  const kp = await derivarKek(codigoAparelho, salt, iter);
  const pinEnv = { salt: aB64(salt), iter, ...(await cifrar(kp, te.encode(JSON.stringify(interno)), `v1:${vaultId}:vk:aparelho`)) };
  const estado = { v: VERSAO, vaultId, aparelhoId, papel: "aparelho", masterEnv: null, recEnv: null, pinEnv, dados: dadosEnv, seguranca: { falhas: 0, bloqueadoAte: 0 }, criadoEm: agora };
  const sessao = { vk, vaultId, aparelhoId, papel: "aparelho", dados, rev: dadosEnv.rev };
  return { estado, sessao, chaveAparelho: chave };
}

/** No aparelho NOVO: usa a autorização recebida do aparelho principal e define o código deste aparelho. */
export async function aceitarAutorizacao(pendente, autorizacaoTexto, codigoAparelho, { chaveAparelho, iter = KDF_ITER, agora = new Date().toISOString() } = {}) {
  const a = decodificar("AU1", autorizacaoTexto);
  if (a.v !== 1 || a.id !== pendente.id) throw new ErroCofre("outro_pedido", "Esta autorização é de outro pedido. Gere um pedido novo neste aparelho e peça de novo.");
  let carga;
  try {
    // o vaultId só aparece dentro da carga; a chave depende dele, então tentamos com o vaultId informado no próprio envelope
    const epub = deB64(a.epub);
    const nonce = deB64(pendente.nonce);
    // vaultId vai em claro no campo "vault" (não é segredo); está amarrado ao AAD e à chave
    const k = await chaveDeAutorizacao(pendente.privateKey, epub, nonce, a.vault, pendente.id);
    carga = JSON.parse(td.decode(await decifrar(k, a, `aut:${pendente.id}`)));
  } catch (e) {
    if (e instanceof ErroCofre) throw new ErroCofre("autorizacao_invalida", "A autorização não confere com este aparelho ou foi alterada.");
    throw e;
  }
  if (carga.vaultId !== a.vault) throw new ErroCofre("autorizacao_invalida", "A autorização não confere.");
  return criarEstadoDeAparelho({ vkRaw: deB64(carga.vk), vaultId: carga.vaultId, aparelhoId: pendente.id, dadosEnv: carga.dados, codigoAparelho, chaveAparelho, iter, agora });
}

// ---------- convite com código de acesso temporário (preparado antes pelo aparelho principal) ----------
export async function criarConvite(estado, sessao, { nomeAparelho = "Aparelho convidado", validadeMin = 15, iter = KDF_ITER, agoraMs = Date.now() } = {}) {
  if (sessao.papel !== "master") throw new ErroCofre("permissao", "Só o aparelho principal cria convites.");
  iter = limitarIter(iter);
  const id = hex(rand(6)), exp = agoraMs + Math.max(1, validadeMin) * 60000, nome = String(nomeAparelho).slice(0, 40);
  const agora = new Date(agoraMs).toISOString();
  sessao.dados.aparelhos.push({ id, nome, papel: "aparelho", status: "convidado", criadoEm: agora, expiraEm: new Date(exp).toISOString() });
  registrar(sessao, "Convite criado", nome, agora);
  const novo = await salvar(estado, sessao);
  const codigo = gerarCodigo(16);
  const salt = rand(16);
  const kek = await derivarKek(normalizarCodigo(codigo), salt, iter);
  const vkRaw = new Uint8Array(await S.exportKey("raw", sessao.vk));
  const carga = te.encode(JSON.stringify({ vk: aB64(vkRaw), vaultId: sessao.vaultId, id, nome, dados: novo.dados }));
  const env = await cifrar(kek, carga, `convite:${id}:${exp}`);
  return { convite: codificar("CV1", { v: 1, id, exp, salt: aB64(salt), iter, ...env }), codigo, estado: novo, aparelho: { id, nome }, expiraEm: exp };
}

export async function aceitarConvite(conviteTexto, codigo, codigoAparelho, { chaveAparelho, iter = KDF_ITER, agoraMs = Date.now() } = {}) {
  const c = decodificar("CV1", conviteTexto);
  if (c.v !== 1 || !c.id || !c.salt) throw new ErroCofre("formato", "Convite inválido.");
  if (agoraMs > Number(c.exp)) throw new ErroCofre("convite_expirado", "Este convite expirou. Peça um novo ao usuário principal.");
  let carga;
  try {
    const kek = await derivarKek(normalizarCodigo(codigo), deB64(c.salt), limitarIter(c.iter));
    carga = JSON.parse(td.decode(await decifrar(kek, c, `convite:${c.id}:${c.exp}`)));
  } catch { throw new ErroCofre("convite_invalido", "Código incorreto ou convite alterado."); }
  return criarEstadoDeAparelho({ vkRaw: deB64(carga.vk), vaultId: carga.vaultId, aparelhoId: c.id, dadosEnv: carga.dados, codigoAparelho, chaveAparelho, iter, agora: new Date(agoraMs).toISOString() });
}

// ---------- senha, recuperação e revogação ----------
export async function trocarSenha(estado, sessao, senhaNova, { iter = KDF_ITER } = {}) {
  if (sessao.papel !== "master") throw new ErroCofre("permissao", "Só o aparelho principal troca a senha.");
  const v = validarSenha(senhaNova);
  if (!v.ok) throw new ErroCofre("senha_fraca", v.motivos.join(" "));
  iter = limitarIter(iter);
  const vkRaw = new Uint8Array(await S.exportKey("raw", sessao.vk));
  const salt = rand(16);
  const kek = await derivarKek(senhaNova, salt, iter);
  const masterEnv = { salt: aB64(salt), iter, ...(await cifrar(kek, vkRaw, `v1:${estado.vaultId}:vk:master`)) };
  registrar(sessao, "Senha mestra trocada");
  sessao.kek = kek;
  const novo = await salvar({ ...estado, masterEnv }, sessao);
  return novo;
}

/** Esqueceu a senha: o código de recuperação abre o cofre e define uma senha nova (e um código novo). */
export async function redefinirComRecuperacao(estado, codigoRecuperacao, senhaNova, { iter = KDF_ITER, agoraMs = Date.now() } = {}) {
  const { sessao } = await desbloquear(estado, codigoRecuperacao, { tipo: "recuperacao", agoraMs });
  sessao.papel = "master";
  const v = validarSenha(senhaNova);
  if (!v.ok) throw new ErroCofre("senha_fraca", v.motivos.join(" "));
  iter = limitarIter(iter);
  const vk = await importarVK(new Uint8Array(await S.exportKey("raw", sessao.vk)), true);
  sessao.vk = vk;
  const vkRaw = new Uint8Array(await S.exportKey("raw", vk));
  const salt = rand(16), kek = await derivarKek(senhaNova, salt, iter);
  const masterEnv = { salt: aB64(salt), iter, ...(await cifrar(kek, vkRaw, `v1:${estado.vaultId}:vk:master`)) };
  const novoCodigo = gerarCodigo(20);
  const saltR = rand(16), kekR = await derivarKek(normalizarCodigo(novoCodigo), saltR, iter);
  const recEnv = { salt: aB64(saltR), iter, ...(await cifrar(kekR, vkRaw, `v1:${estado.vaultId}:vk:rec`)) };
  sessao.kek = kek;
  registrar(sessao, "Senha redefinida com o código de recuperação");
  const novo = await salvar({ ...semFalhas(estado), masterEnv, recEnv }, sessao);
  return { estado: novo, sessao, codigoRecuperacao: novoCodigo };
}

/**
 * Gera um código de recuperação novo (o antigo deixa de abrir o cofre neste aparelho). Serve para quem fechou a página
 * antes de anotar o código, ou perdeu o papel. Só o aparelho principal, e a tela pede a senha mestra antes.
 */
export async function novoCodigoRecuperacao(estado, sessao, { iter = KDF_ITER } = {}) {
  if (sessao.papel !== "master") throw new ErroCofre("permissao", "Só o aparelho principal gera um novo código de recuperação.");
  iter = limitarIter(iter);
  const vkRaw = new Uint8Array(await S.exportKey("raw", sessao.vk));
  const novoCodigo = gerarCodigo(20);
  const saltR = rand(16), kekR = await derivarKek(normalizarCodigo(novoCodigo), saltR, iter);
  const recEnv = { salt: aB64(saltR), iter, ...(await cifrar(kekR, vkRaw, `v1:${estado.vaultId}:vk:rec`)) };
  registrar(sessao, "Código de recuperação renovado");
  const novo = await salvar({ ...estado, recEnv }, sessao);
  return { estado: novo, codigoRecuperacao: novoCodigo };
}

/**
 * Revogar = girar a chave do cofre. O aparelho revogado perde o acesso aos dados NOVOS (a cópia antiga que ele já
 * tinha continua com ele: não há como apagar à distância). Os demais aparelhos precisam ser autorizados de novo.
 */
export async function revogarAparelho(estado, sessao, aparelhoId, { iter = KDF_ITER } = {}) {
  if (sessao.papel !== "master") throw new ErroCofre("permissao", "Só o aparelho principal revoga aparelhos.");
  if (!sessao.kek) throw new ErroCofre("reautenticar", "Entre com a senha mestra para revogar aparelhos.");
  if (aparelhoId === sessao.aparelhoId) throw new ErroCofre("proprio", "O aparelho principal não pode revogar a si mesmo.");
  const alvo = sessao.dados.aparelhos.find((a) => a.id === aparelhoId);
  if (!alvo) throw new ErroCofre("inexistente", "Aparelho não encontrado.");
  iter = limitarIter(iter);
  alvo.status = "revogado";
  registrar(sessao, "Aparelho revogado e chave do cofre girada", alvo.nome);
  const vk2 = await novaVK();
  const vkRaw = new Uint8Array(await S.exportKey("raw", vk2));
  sessao.vk = vk2;
  const masterEnv = { ...estado.masterEnv, ...(await cifrar(sessao.kek, vkRaw, `v1:${estado.vaultId}:vk:master`)) };
  const novoCodigo = gerarCodigo(20);
  const saltR = rand(16), kekR = await derivarKek(normalizarCodigo(novoCodigo), saltR, iter);
  const recEnv = { salt: aB64(saltR), iter, ...(await cifrar(kekR, vkRaw, `v1:${estado.vaultId}:vk:rec`)) };
  const novo = await salvar({ ...estado, masterEnv, recEnv }, sessao);
  return { estado: novo, sessao, codigoRecuperacao: novoCodigo };
}

// ---------- sincronizar entre aparelhos (arquivo/texto cifrado, sem servidor) ----------
const PESO_STATUS = { convidado: 0, ativo: 1, revogado: 2 };
export function mesclarDados(a, b, { agora = new Date().toISOString() } = {}) {
  const removidos = new Set([...(a.removidos || []), ...(b.removidos || [])]);
  const mapa = new Map(); const conflitos = [];
  for (const x of [...a.ledger, ...b.ledger]) {
    if (removidos.has(x.id)) continue;
    const ant = mapa.get(x.id);
    if (!ant) mapa.set(x.id, x);
    else if (JSON.stringify(ant) !== JSON.stringify(x)) conflitos.push(x.id);
  }
  const apar = new Map();
  for (const x of [...a.aparelhos, ...b.aparelhos]) { const ant = apar.get(x.id); apar.set(x.id, !ant || PESO_STATUS[x.status] > PESO_STATUS[ant.status] ? x : ant); }
  const visto = new Set(); const auditoria = [];
  for (const e of [...a.auditoria, ...b.auditoria].sort((x, y) => (x.t < y.t ? -1 : x.t > y.t ? 1 : 0))) {
    const k = `${e.t}|${e.evento}|${e.aparelho}`; if (!visto.has(k)) { visto.add(k); auditoria.push(e); }
  }
  for (const id of new Set(conflitos)) auditoria.push({ t: agora, evento: `Conflito na sincronização: o movimento ${id} é diferente nos dois aparelhos; foi mantido o deste aparelho`, aparelho: "" });
  return { ...a, ledger: [...mapa.values()], removidos: [...removidos], aparelhos: [...apar.values()], auditoria: auditoria.slice(-200) };
}
/** Remove movimentos e guarda a remoção, para que a sincronização não os traga de volta. */
export function removerMovimentos(sessao, ids) {
  const set = new Set(ids);
  sessao.dados.ledger = sessao.dados.ledger.filter((x) => !set.has(x.id));
  sessao.dados.removidos = [...new Set([...(sessao.dados.removidos || []), ...set])];
}
// ---------- backup completo (para restaurar o cofre se o aparelho for apagado) ----------
// O arquivo de sincronização (SN1) leva só os dados. O backup completo (BK1) leva também os envelopes que a senha mestra e
// o código de recuperação abrem, e por isso permite restaurar o cofre em um aparelho limpo. Tudo continua cifrado:
// quem tiver o BK1 ainda precisa da senha mestra ou do código de recuperação (e pode tentar adivinhar a senha offline).
const b64Ok = (x) => { try { return typeof x === "string" && x.length > 0 && x.length < 4_000_000 && deB64(x).length > 0; } catch { return false; } };
const envValido = (e) => !!e && typeof e === "object" && ["salt", "iv", "ct"].every((k) => b64Ok(e[k])) && Number.isInteger(e.iter);
export function exportarBackupCompleto(estado) {
  if (estado?.papel !== "master" || !envValido(estado.masterEnv) || !envValido(estado.recEnv)) {
    throw new ErroCofre("backup_indisponivel", "Só o aparelho principal tem o necessário para um backup completo. Em um aparelho autorizado, se ele for apagado, peça uma nova autorização.");
  }
  const { vaultId, aparelhoId, masterEnv, recEnv, dados, criadoEm } = estado;
  return codificar("BK1", { v: VERSAO, vaultId, aparelhoId, papel: "master", masterEnv, recEnv, dados, criadoEm });
}
/** Lê um BK1 e devolve o estado do aparelho (sem contador de tentativas). Não abre nada: quem abre é a senha ou o código. */
export function lerBackupCompleto(texto) {
  const b = decodificar("BK1", texto);
  const falha = () => new ErroCofre("backup_invalido", "Este backup está incompleto, foi alterado ou é de outra versão.");
  if (!b || b.v !== VERSAO || b.papel !== "master" || typeof b.vaultId !== "string" || typeof b.aparelhoId !== "string" || b.vaultId.length > 64 || b.aparelhoId.length > 64) throw falha();
  if (!envValido(b.masterEnv) || !envValido(b.recEnv) || !b.dados || !b64Ok(b.dados.iv) || !b64Ok(b.dados.ct) || !Number.isInteger(b.dados.rev)) throw falha();
  const env = (e) => ({ salt: e.salt, iter: e.iter, iv: e.iv, ct: e.ct });
  return {
    v: VERSAO, vaultId: b.vaultId, aparelhoId: b.aparelhoId, papel: "master", masterEnv: env(b.masterEnv), recEnv: env(b.recEnv), pinEnv: null,
    dados: { iv: b.dados.iv, ct: b.dados.ct, rev: b.dados.rev }, seguranca: { falhas: 0, bloqueadoAte: 0 }, criadoEm: typeof b.criadoEm === "string" ? b.criadoEm : new Date().toISOString(),
  };
}

export function exportarSnapshot(estado) { return codificar("SN1", { v: 1, vaultId: estado.vaultId, dados: estado.dados }); }
export async function importarSnapshot(estado, sessao, texto) {
  const s = decodificar("SN1", texto);
  if (s.vaultId !== estado.vaultId) throw new ErroCofre("outro_cofre", "Este arquivo é de outro cofre.");
  const outros = await abrirDados(sessao.vk, estado.vaultId, s.dados);
  sessao.dados = mesclarDados(sessao.dados, outros);
  registrar(sessao, "Dados sincronizados de outro aparelho");
  return salvar(estado, sessao);
}

/**
 * Duas abas do mesmo aparelho podem gravar no mesmo cofre. Antes de gravar, se o armazenamento já tem uma revisão mais
 * nova (outra aba gravou), traz os dados dela para esta sessão e parte da versão mais nova. Se a chave foi trocada
 * (revogação em outra aba), não grava: avisa para recarregar.
 */
export async function reconciliar(estado, sessao, guardado) {
  if (!guardado || guardado.vaultId !== estado.vaultId || !(guardado.dados.rev > estado.dados.rev)) return estado;
  let outros;
  try { outros = await abrirDados(sessao.vk, estado.vaultId, guardado.dados); }
  catch { throw new ErroCofre("outra_aba", "O cofre foi alterado em outra aba ou janela (a chave mudou). Recarregue a página e abra o cofre de novo; nada foi sobrescrito."); }
  sessao.dados = mesclarDados(sessao.dados, outros);
  return { ...guardado };
}

/** Apaga a referência às chaves da memória (bloquear). */
export function bloquear(sessao) { if (sessao) { sessao.vk = null; sessao.kek = null; sessao.dados = null; } return null; }
