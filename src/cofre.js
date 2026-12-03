// Telas do cofre: criar, entrar, autorizar aparelhos, movimentos privados, sincronizar, segurança.
// Tudo acontece neste aparelho. Nenhuma chamada de rede é feita aqui (a política de segurança do site, CSP,
// só permite falar com o próprio endereço, e este arquivo não usa fetch/XMLHttpRequest/WebSocket).
import { h } from "./dom.js";
import * as V from "./vault.js";
import * as St from "./storage.js";
import { persistir as persistirCore, gravarEstado } from "./persistencia.js";
import { lerCSV, diagnosticarCSV, lerMovimentos, validarLivro, calcularExtrato, exportarCSV, COLUNAS_MOVIMENTOS, decimalParaInteiro, normalizarMovimentoImportado, normalizarNumero, nomeMes, fmtUSD, fmtCambio } from "./engine.js";

const S = {
  carregado: false, estado: null, sessao: null, chaveAparelho: null, pendente: null,
  visao: "resumo", msg: null, ocupado: false, recuperacaoNova: null, ultimoPedido: null, ultimaAutorizacao: null,
  ultimoConvite: null, leitura: null, modo: null, timer: null, ultimaAtividade: Date.now(),
};
let ctx = null; // { D, renderizar, registrarPrivado, limparPrivado }

export const cofreAberto = () => !!S.sessao;

export async function iniciarCofre(c) {
  ctx = c;
  S.estado = (await St.ler("estado")) || null;
  S.chaveAparelho = (await St.ler("chaveAparelho")) || null;
  S.pendente = (await St.ler("pendente")) || null;
  S.semArmazenamento = !(await St.persistente());
  S.carregado = true;
}

// ---------- pequenos componentes ----------
const dizer = (tipo, texto) => { S.msg = texto ? { tipo, texto } : null; };
const caixaMsg = () => (S.msg ? h("div", { class: S.msg.tipo === "erro" ? "caixa-erro" : "caixa-ok", role: S.msg.tipo === "erro" ? "alert" : "status" }, S.msg.texto) : null);
function campoTexto(id, rotulo, { tipo = "text", dica, autocomplete = "off", valor = "", minimo = 0 } = {}) {
  const input = h("input", { id, type: tipo, autocomplete, value: valor, spellcheck: "false", autocapitalize: "off" });
  // Enter aciona o botão principal que vem logo depois deste campo (quem digita senha espera isso)
  input.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" || ev.isComposing) return;
    const raiz = input.closest(".passo") || document.getElementById("principal");
    const botoes = [...raiz.querySelectorAll("button.botao:not(.claro):not(.perigo)")].filter((b) => input.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (botoes[0]) { ev.preventDefault(); botoes[0].click(); }
  });
  const extras = [];
  if (tipo === "password") {
    const ver = h("button", { type: "button", class: "link-botao", "aria-pressed": "false", "aria-controls": id }, "Mostrar");
    ver.addEventListener("click", () => { const mostrando = input.type === "text"; input.type = mostrando ? "password" : "text"; ver.textContent = mostrando ? "Mostrar" : "Ocultar"; ver.setAttribute("aria-pressed", String(!mostrando)); });
    extras.push(ver);
  }
  if (minimo) {
    const cont = h("p", { class: "pequeno suave", "aria-live": "polite" }, `0 de ${minimo} caracteres`);
    input.addEventListener("input", () => { const n = [...input.value].length; cont.textContent = n >= minimo ? `✓ ${n} caracteres: tamanho suficiente` : `${n} de ${minimo} caracteres`; });
    extras.push(cont);
  }
  return h("div", { class: "campo" }, h("label", { for: id }, rotulo), h("div", { class: "linha-campo" }, input, extras[0] && tipo === "password" ? extras[0] : null),
    minimo ? extras[extras.length - 1] : null, dica ? h("p", { class: "pequeno suave" }, dica) : null);
}
const val = (id) => document.getElementById(id)?.value ?? "";
function areaTexto(id, rotulo, { somenteLeitura = false, valor = "", linhas = 5 } = {}) {
  const ta = h("textarea", { id, rows: linhas, spellcheck: "false", autocapitalize: "off", readonly: somenteLeitura }, "");
  ta.value = valor;
  return h("div", { class: "campo" }, h("label", { for: id }, rotulo), ta);
}
function botaoCopiar(idArea, rotulo = "Copiar") {
  const b = h("button", { type: "button", class: "botao claro" }, rotulo);
  b.addEventListener("click", async () => {
    const t = document.getElementById(idArea);
    try { await navigator.clipboard.writeText(t.value); b.textContent = "Copiado"; }
    catch { t.focus(); t.select(); b.textContent = "Selecionado: use Copiar do aparelho"; }
    setTimeout(() => { b.textContent = rotulo; }, 2500);
  });
  return b;
}
function botaoBaixar(texto, nomeArquivo, rotulo = "Baixar como arquivo") {
  const b = h("button", { type: "button", class: "botao claro" }, rotulo);
  b.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
    const a = h("a", { href: url, download: nomeArquivo });
    document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  });
  return b;
}
function acao(rotulo, fn, { classe = "botao", ocupadoTexto = "Aguarde…" } = {}) {
  const b = h("button", { type: "button", class: classe }, rotulo);
  b.addEventListener("click", async () => {
    if (S.ocupado) return;
    S.ocupado = true; b.disabled = true; b.textContent = ocupadoTexto;
    try { await fn(); }
    catch (e) {
      if (e instanceof V.ErroCofre) { if (e.estado) { S.estado = e.estado; await gravarEstado(S, { modo: "seguranca" }); } dizer("erro", e.message); }
      else { dizer("erro", "Algo deu errado: " + (e?.message || e)); }
    } finally {
      S.ocupado = false;
      // se deu erro, devolve o que a pessoa já tinha digitado (menos senhas), para não perder textos colados
      const guardado = S.msg?.tipo === "erro" ? [...document.querySelectorAll("main textarea[id], main input[id]:not([type=password]):not([type=file]):not([type=checkbox]), main select[id]")].map((el) => [el.id, el.value]) : [];
      ctx.renderizar();
      for (const [id, v] of guardado) { const el = document.getElementById(id); if (el && !el.readOnly) el.value = v; }
    }
  });
  return b;
}
const persistir = async () => { await persistirCore(S); };
const aposAbrir = () => {
  S.ultimaAtividade = Date.now();
  carregarPrivado();
  armarAutoBloqueio();
};
const nomeStatus = { ativo: "ativo", convidado: "convite pendente", revogado: "revogado" };
const quando = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

// ---------- movimentos privados -> motor ----------
function carregarPrivado() {
  const linhas = lerMovimentos(exportarCSV(COLUNAS_MOVIMENTOS, S.sessao.dados.ledger));
  ctx.registrarPrivado(linhas);
}
function validarMeusMovimentos(rows) {
  const linhas = lerMovimentos(exportarCSV(COLUNAS_MOVIMENTOS, rows));
  const v = validarLivro(linhas, ctx.D.cotacoes);
  if (!v.ok) return v;
  // também confere que o extrato consegue ser calculado (ex.: resgate maior que as cotas que existem)
  const r = calcularExtrato(linhas, ctx.D.cotacoes);
  return r.ok ? v : { ok: false, erros: [r.erro] };
}
const idAleatorio = () => "P-" + V.gerarCodigo(6, 6);
function normalizarData(t) {
  const x = String(t ?? "").trim();
  let m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(x);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null;
}

// ---------- auto-bloqueio ----------
function armarAutoBloqueio() {
  clearInterval(S.timer);
  const marca = () => { S.ultimaAtividade = Date.now(); };
  if (!armarAutoBloqueio.ligado) {
    for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, marca, { passive: true });
    armarAutoBloqueio.ligado = true;
  }
  S.timer = setInterval(() => {
    if (!S.sessao) return;
    const min = S.sessao.dados?.config?.autoBloqueioMin ?? 5;
    if (Date.now() - S.ultimaAtividade > min * 60000) bloquearAgora("Bloqueado automaticamente por inatividade.");
  }, 5000);
}
export function bloquearAgora(aviso) {
  if (S.sessao) V.bloquear(S.sessao);
  S.sessao = null; S.visao = "resumo"; S.ultimoPedido = null; S.ultimaAutorizacao = null; S.ultimoConvite = null; S.recuperacaoNova = null; S.leitura = null;
  clearInterval(S.timer);
  ctx.limparPrivado();
  dizer("ok", aviso || "Cofre bloqueado.");
  ctx.renderizar();
}

// ---------- página ----------
export function paginaCofre() {
  const topo = [h("h1", {}, "Meu cofre"), h("p", { class: "suave" }, "Seus movimentos ficam cifrados neste aparelho. Quem mantém este site não recebe nada, não tem chave e não consegue abrir. Veja a prova em ", h("a", { href: "#/privacidade" }, "Privacidade"), ".")];
  if (!S.carregado) return h("div", {}, topo, h("p", {}, "Carregando…"));
  if (!window.crypto?.subtle) return h("div", {}, topo, h("div", { class: "caixa-erro", role: "alert" }, "Este navegador não oferece criptografia segura (é preciso abrir por https). Por segurança, o cofre não funciona assim."));
  if (S.sessao) return h("div", {}, topo, avisoArmazenamento(), caixaMsg(), S.recuperacaoNova ? telaRecuperacao() : telaAberta());
  if (S.estado) return h("div", {}, topo, avisoArmazenamento(), caixaMsg(), telaBloqueada());
  if (S.pendente) return h("div", {}, topo, avisoArmazenamento(), caixaMsg(), telaAguardandoAutorizacao());
  return h("div", {}, topo, avisoArmazenamento(), caixaMsg(), telaInicial());
}

function avisoArmazenamento() {
  if (!(S.somenteMemoria || S.semArmazenamento)) return null;
  return h("div", { class: "caixa-erro", role: "alert", id: "aviso-memoria" },
    h("strong", {}, "Atenção: este navegador não está guardando o cofre. "),
    "O armazenamento está bloqueado (modo privado ou sem espaço), então os dados ficam só na memória desta aba e somem ao fechá-la. Antes de fechar, copie o backup completo (cofre aberto → Segurança → Backup completo) ou saia do modo privado.");
}

// ----- sem cofre neste aparelho -----
function telaInicial() {
  const modo = S.modo;
  const escolha = h("div", { class: "cartoes duplo" },
    h("article", { class: "cartao" }, h("h3", {}, "Sou o usuário principal"), h("p", { class: "suave" }, "Primeiro aparelho: crio o cofre, defino a senha mestra e recebo o código de recuperação."), h("button", { type: "button", class: "botao", onclick: () => { S.modo = "criar"; dizer(null); ctx.renderizar(); } }, "Criar meu cofre")),
    h("article", { class: "cartao" }, h("h3", {}, "Este aparelho é novo"), h("p", { class: "suave" }, "O cofre já existe em outro aparelho. Este aparelho só entra quando o usuário principal autorizar."), h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = "novo"; dizer(null); ctx.renderizar(); } }, "Pedir autorização")),
    h("article", { class: "cartao" }, h("h3", {}, "Tenho um convite"), h("p", { class: "suave" }, "O usuário principal me deu um texto de convite e um código de acesso."), h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = "convite"; dizer(null); ctx.renderizar(); } }, "Usar convite")),
    h("article", { class: "cartao" }, h("h3", {}, "Tenho um backup completo"), h("p", { class: "suave" }, "Apaguei este aparelho ou troquei de computador e guardei o backup completo do cofre."), h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = "restaurar"; dizer(null); ctx.renderizar(); } }, "Restaurar backup")));
  const voltar = h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = null; dizer(null); ctx.renderizar(); } }, "Voltar");
  if (modo === "criar") return h("div", {}, passoCriar(), voltar);
  if (modo === "novo") return h("div", {}, passoPedir(), voltar);
  if (modo === "convite") return h("div", {}, passoConvite(), voltar);
  if (modo === "restaurar") return h("div", {}, passoRestaurar(), voltar);
  return escolha;
}

function passoCriar() {
  return h("section", { class: "passo" },
    h("h2", {}, "Criar o cofre"),
    h("p", {}, "Escolha uma frase longa que só você saiba (pelo menos 15 caracteres). Ela é a senha mestra. Ela nunca é enviada nem guardada em lugar nenhum: se você perder a senha e o código de recuperação, ninguém consegue abrir o cofre, nem nós."),
    campoTexto("c-nome", "Nome deste aparelho", { valor: "Meu computador" }),
    campoTexto("c-senha", "Senha mestra", { tipo: "password", autocomplete: "new-password", minimo: 15, dica: "Uma frase de 4 ou 5 palavras vale mais do que símbolos." }),
    campoTexto("c-senha2", "Repita a senha mestra", { tipo: "password", autocomplete: "new-password" }),
    acao("Criar cofre", async () => {
      const senha = val("c-senha");
      if (senha !== val("c-senha2")) return dizer("erro", "As duas senhas não são iguais.");
      const r = await V.criarCofre({ senha, nomeAparelho: val("c-nome").trim() || "Este aparelho" });
      S.estado = r.estado; S.sessao = r.sessao; S.recuperacaoNova = r.codigoRecuperacao; S.visao = "resumo";
      await gravarEstado(S);
      dizer(null); aposAbrir();
    }, { ocupadoTexto: "Criando (leva uns segundos)…" }));
}

function passoRestaurar() {
  return h("section", { class: "passo" },
    h("h2", {}, "Restaurar um backup completo"),
    h("p", {}, "Cole o texto do backup completo (começa com BK1.). Ele continua cifrado: depois de restaurar, você abre o cofre com a senha mestra ou, se não lembrar dela, com o código de recuperação (opção “Esqueci a senha”)."),
    areaTexto("bk-in", "Backup completo", { linhas: 4 }),
    h("p", { class: "pequeno suave" }, "Atenção: o backup traz a chave do cofre do dia em que foi feito. Se depois dele você revogou um aparelho ou trocou a senha, use o backup mais recente."),
    acao("Restaurar neste aparelho", async () => {
      const novo = V.lerBackupCompleto(val("bk-in"));
      S.estado = novo; S.modo = null;
      await gravarEstado(S, { modo: "substituir" });
      dizer("ok", "Backup restaurado. Abra o cofre com a senha mestra ou use “Esqueci a senha” com o código de recuperação.");
    }, { ocupadoTexto: "Restaurando…" }));
}

function passoPedir() {
  return h("section", { class: "passo" },
    h("h2", {}, "Pedir autorização"),
    h("ol", { class: "etapas" }, h("li", {}, "Aqui: dê um nome a este aparelho e gere o pedido."), h("li", {}, "No aparelho principal: cole o pedido, confira o código e autorize."), h("li", {}, "Aqui: cole a autorização e crie o código deste aparelho.")),
    campoTexto("p-nome", "Nome deste aparelho", { valor: "Meu celular" }),
    acao("Gerar pedido", async () => {
      const r = await V.criarPedido({ nomeAparelho: val("p-nome").trim() || "Aparelho novo" });
      S.pendente = r.pendente; S.ultimoPedido = { texto: r.pedido, conferencia: r.conferencia };
      await St.gravar("pendente", { ...r.pendente, pedido: r.pedido, conferencia: r.conferencia });
      S.pendente = await St.ler("pendente"); S.modo = null; dizer(null);
    }));
}

function telaAguardandoAutorizacao() {
  const p = S.pendente;
  return h("section", { class: "passo" },
    h("h2", {}, "Aguardando o usuário principal"),
    h("p", {}, "Leve este pedido ao aparelho principal (por mensagem, e-mail ou QR que você mesmo gerar). O pedido não é segredo: sozinho ele não abre nada."),
    areaTexto("ped-texto", "Pedido (copie e leve ao aparelho principal)", { somenteLeitura: true, valor: p.pedido, linhas: 4 }),
    h("div", { class: "acoes" }, botaoCopiar("ped-texto"), botaoBaixar(p.pedido, "pedido-aparelho.txt")),
    h("div", { class: "conferencia" }, h("p", { class: "pequeno suave" }, "Código de conferência (o aparelho principal deve mostrar o MESMO código):"), h("p", { class: "codigo-grande", "aria-label": "Código de conferência " + p.conferencia.split("").join(" ") }, p.conferencia)),
    h("h3", {}, "Quando o aparelho principal devolver a autorização"),
    areaTexto("aut-texto", "Cole aqui a autorização", { linhas: 4 }),
    campoTexto("aut-cod", "Crie o código deste aparelho", { tipo: "password", autocomplete: "new-password", minimo: 8, dica: "Mínimo de 8 caracteres. Você vai digitar este código toda vez que abrir o cofre aqui." }),
    h("div", { class: "acoes" },
      acao("Ativar este aparelho", async () => {
        const r = await V.aceitarAutorizacao(S.pendente, val("aut-texto"), val("aut-cod"));
        S.estado = r.estado; S.sessao = r.sessao; S.chaveAparelho = r.chaveAparelho; S.pendente = null; S.visao = "resumo";
        await gravarEstado(S); await St.gravar("chaveAparelho", S.chaveAparelho); await St.apagar("pendente");
        dizer("ok", "Aparelho ativado."); aposAbrir();
      }),
      h("button", { type: "button", class: "botao claro", onclick: async () => { await St.apagar("pendente"); S.pendente = null; dizer(null); ctx.renderizar(); } }, "Cancelar pedido")));
}

function passoConvite() {
  return h("section", { class: "passo" },
    h("h2", {}, "Usar um convite"),
    areaTexto("cv-texto", "Texto do convite", { linhas: 4 }),
    campoTexto("cv-cod", "Código de acesso do convite", { dica: "O aparelho principal mostra este código separado do texto. Não envie os dois pelo mesmo caminho." }),
    campoTexto("cv-apar", "Crie o código deste aparelho", { tipo: "password", autocomplete: "new-password", minimo: 8, dica: "Mínimo de 8 caracteres." }),
    acao("Entrar com o convite", async () => {
      const r = await V.aceitarConvite(val("cv-texto"), val("cv-cod"), val("cv-apar"));
      S.estado = r.estado; S.sessao = r.sessao; S.chaveAparelho = r.chaveAparelho; S.visao = "resumo"; S.modo = null;
      await gravarEstado(S); await St.gravar("chaveAparelho", S.chaveAparelho);
      dizer("ok", "Aparelho ativado."); aposAbrir();
    }, { ocupadoTexto: "Abrindo (leva uns segundos)…" }));
}

// ----- cofre existe, bloqueado -----
function telaBloqueada() {
  const e = S.estado;
  const espera = V.esperaRestanteMs(e);
  const aviso = espera > 0 ? h("div", { class: "aviso", role: "status" }, `Muitas tentativas erradas. Aguarde ${Math.ceil(espera / 1000)} segundos.`) : null;
  if (S.modo === "recuperar" && e.papel === "master") {
    return h("section", { class: "passo" }, h("h2", {}, "Esqueci a senha"),
      h("p", {}, "Use o código de recuperação que você anotou ao criar o cofre. Você vai definir uma senha nova e receber um código de recuperação novo."),
      campoTexto("r-cod", "Código de recuperação"), campoTexto("r-nova", "Senha mestra nova", { tipo: "password", autocomplete: "new-password", minimo: 15 }),
      h("div", { class: "acoes" },
        acao("Redefinir", async () => {
          const r = await V.redefinirComRecuperacao(e, val("r-cod"), val("r-nova"));
          S.estado = r.estado; S.sessao = r.sessao; S.recuperacaoNova = r.codigoRecuperacao; S.modo = null;
          await gravarEstado(S, { modo: "substituir" }); dizer(null); aposAbrir();
        }, { ocupadoTexto: "Redefinindo…" }),
        h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = null; dizer(null); ctx.renderizar(); } }, "Voltar")));
  }
  const ehMaster = e.papel === "master";
  return h("section", { class: "passo" },
    h("h2", {}, "Cofre bloqueado"), aviso,
    h("p", {}, ehMaster ? "Digite a senha mestra para abrir." : "Digite o código deste aparelho para abrir."),
    campoTexto("u-seg", ehMaster ? "Senha mestra" : "Código deste aparelho", { tipo: "password", autocomplete: "current-password" }),
    h("div", { class: "acoes" },
      acao("Abrir cofre", async () => {
        const guardado = await St.ler("estado"); // outra aba pode ter salvo ou trocado a senha desde que esta foi aberta
        if (guardado && guardado.vaultId === S.estado.vaultId) S.estado = guardado;
        const r = await V.desbloquear(S.estado, val("u-seg"), { tipo: ehMaster ? "master" : "aparelho", chaveAparelho: S.chaveAparelho });
        S.estado = r.estado; S.sessao = r.sessao; await gravarEstado(S, { modo: "seguranca" }); dizer(null); aposAbrir();
      }, { ocupadoTexto: "Abrindo…" }),
      ehMaster ? h("button", { type: "button", class: "botao claro", onclick: () => { S.modo = "recuperar"; dizer(null); ctx.renderizar(); } }, "Esqueci a senha") : null),
    h("details", {}, h("summary", {}, "Apagar este aparelho"),
      h("p", {}, "Remove o cofre cifrado e as chaves deste aparelho. Se for o único aparelho, só dá para recuperar com o backup completo e a senha mestra (ou o código de recuperação). O código de recuperação sozinho, sem o backup, não restaura nada."),
      acao("Apagar tudo deste aparelho", async () => { await St.apagarTudo(); S.estado = null; S.chaveAparelho = null; S.pendente = null; S.modo = null; dizer("ok", "Este aparelho foi apagado."); }, { classe: "botao perigo" })));
}

function telaRecuperacao() {
  return h("section", { class: "passo destaque-passo" },
    h("h2", {}, "Anote seu código de recuperação"),
    h("p", {}, "Este código aparece só agora. Ele abre o cofre se você esquecer a senha. Anote no papel e guarde longe do computador. Não tire foto, não mande por mensagem. Se esta página fechar antes de você anotar, não se preocupe: em Segurança dá para gerar um código novo."),
    h("p", { class: "codigo-grande", id: "cod-rec" }, S.recuperacaoNova),
    h("p", { class: "pequeno suave" }, "Se você perder a senha E este código, ninguém recupera seus dados: o fornecedor do sistema não tem chave nenhuma."),
    h("p", { class: "aviso" }, h("strong", {}, "O código sozinho não basta. "), "Se este aparelho for apagado, o código precisa de uma cópia do cofre para abrir. Em seguida, vá em Segurança → Backup completo e guarde o backup em outro lugar (outro aparelho, nuvem pessoal ou pen drive). Refaça o backup depois de trocar senha ou revogar um aparelho."),
    h("label", { class: "confirma" }, h("input", { type: "checkbox", id: "anotei" }), " Anotei o código em lugar seguro"),
    h("button", { type: "button", class: "botao", onclick: () => { if (!document.getElementById("anotei").checked) return dizer("erro", "Marque a caixa depois de anotar o código."), ctx.renderizar(); S.recuperacaoNova = null; dizer(null); ctx.renderizar(); } }, "Continuar"));
}

// ----- cofre aberto -----
function telaAberta() {
  const abas = [["resumo", "Resumo"], ["movimentos", "Meus movimentos"], ["aparelhos", "Aparelhos"], ["sincronizar", "Sincronizar"], ["seguranca", "Segurança"], ["historico", "Histórico"]];
  const ehMaster = S.sessao.papel === "master";
  const lista = abas.filter(([k]) => ehMaster || !["aparelhos"].includes(k));
  const nav = h("nav", { class: "abas", "aria-label": "Seções do cofre" }, lista.map(([k, nome]) =>
    h("button", { type: "button", "aria-current": S.visao === k ? "true" : null, class: "aba", onclick: () => { S.visao = k; dizer(null); ctx.renderizar(); } }, nome)));
  const vistas = { resumo: vResumo, movimentos: vMovimentos, aparelhos: vAparelhos, sincronizar: vSincronizar, seguranca: vSeguranca, historico: vHistorico };
  return h("div", {}, h("div", { class: "faixa-cofre" }, h("span", {}, `Cofre aberto neste aparelho como ${ehMaster ? "aparelho principal" : "aparelho autorizado"}.`),
    h("button", { type: "button", class: "botao claro", onclick: () => bloquearAgora() }, "Bloquear agora")), nav, (vistas[S.visao] || vResumo)());
}

function vResumo() {
  const d = S.sessao.dados, n = d.ledger.length;
  return h("section", { class: "passo" },
    h("h2", {}, d.nomeCofre),
    h("div", { class: "cartoes" },
      h("article", { class: "cartao" }, h("h3", {}, "Movimentos privados"), h("div", { class: "valor" }, String(n)), h("div", { class: "sub" }, "guardados só aqui, cifrados")),
      h("article", { class: "cartao" }, h("h3", {}, "Aparelhos ativos"), h("div", { class: "valor" }, String(d.aparelhos.filter((a) => a.status === "ativo").length)), h("div", { class: "sub" }, "com acesso a este cofre")),
      h("article", { class: "cartao" }, h("h3", {}, "Bloqueio automático"), h("div", { class: "valor" }, `${d.config.autoBloqueioMin} min`), h("div", { class: "sub" }, "sem uso"))),
    n ? h("div", { class: "acoes" }, h("a", { class: "botao", href: "#/extrato?perfil=meu" }, "Ver meu extrato privado"), h("a", { class: "botao claro", href: "#/privacidade" }, "O que o proprietário vê?"))
      : h("div", { class: "aviso" }, "Seu cofre está vazio. Em ", h("strong", {}, "Meus movimentos"), " você importa o seu arquivo de movimentos ou adiciona um por um; o extrato aparece na hora, calculado aqui."));
}

const MODELO_CSV = "id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\nP-001,meu,2024-12-31,abertura,100,10.00,USD,5.00,0.00\nP-002,meu,2025-01-15,aporte,10,10.10,USD,5.15,10.00";

function vMovimentos() {
  const d = S.sessao.dados;
  const importar = h("section", { class: "passo" },
    h("h2", {}, "Importar movimentos (CSV)"),
    h("p", { class: "suave" }, "Cole o conteúdo do arquivo ou escolha o arquivo (vírgula ou ponto e vírgula, como o Excel grava; datas como 15/06/2025 e números como 10,08 também servem). Ele é lido aqui e cifrado; não é enviado a lugar nenhum. As colunas são as mesmas do exemplo abaixo (a coluna perfil pode ter qualquer valor)."),
    areaTexto("imp-csv", "Conteúdo do CSV", { linhas: 6 }),
    h("div", { class: "campo" }, h("label", { for: "imp-arq" }, "…ou escolha o arquivo"), h("input", { id: "imp-arq", type: "file", accept: ".csv,text/csv,text/plain", onchange: async (ev) => { const f = ev.target.files[0]; if (f && f.size < 500000) document.getElementById("imp-csv").value = await f.text(); } })),
    h("details", {}, h("summary", {}, "Ver um exemplo de formato"), h("pre", { class: "codigo" }, MODELO_CSV)),
    acao("Importar", async () => {
      const problemasCSV = diagnosticarCSV(val("imp-csv"));
      if (problemasCSV.length) return dizer("erro", "Não importei nada, porque o arquivo tem problema de formato. " + problemasCSV.slice(0, 3).join(" ") + (problemasCSV.length > 3 ? ` (e mais ${problemasCSV.length - 3}.)` : ""));
      const rows = lerCSV(val("imp-csv"));
      if (!rows.length) return dizer("erro", "Não encontrei linhas. Confira se a primeira linha tem os nomes das colunas.");
      if (COLUNAS_MOVIMENTOS.some((c) => !(c in rows[0]))) return dizer("erro", "Faltam colunas. Esperado: " + COLUNAS_MOVIMENTOS.join(", ") + ".");
      const novos = rows.map(normalizarMovimentoImportado);
      const existentes = new Set(d.ledger.map((x) => x.id));
      const aAdicionar = novos.filter((r) => !existentes.has(r.id));
      const tudo = [...d.ledger, ...aAdicionar];
      const v = validarMeusMovimentos(tudo);
      if (!v.ok) return dizer("erro", "Não importei, pois há problemas: " + v.erros.slice(0, 4).join(" "));
      d.ledger = tudo; V_registrar("Movimentos importados", `${aAdicionar.length} novos`);
      await persistir(); carregarPrivado(); dizer("ok", `${aAdicionar.length} movimentos importados${novos.length - aAdicionar.length ? ` (${novos.length - aAdicionar.length} já existiam)` : ""}. Veja em Meu extrato privado.`);
    }, { ocupadoTexto: "Importando…" }));
  const dicaCot = h("p", { class: "pequeno suave", id: "m-dica", "aria-live": "polite" }, "Escreva a data e mostro a cotação de referência do mês.");
  const atualizarDica = () => {
    const iso = normalizarData(val("m-data")); const c = iso && ctx.D.cotacoes.find((x) => x.mes === iso.slice(0, 7));
    document.getElementById("m-dica").textContent = c ? `Cotação de referência do fim de ${nomeMes(iso.slice(0, 7))}: ${fmtUSD(c.preco)} por cota, dólar a R$ ${fmtCambio(c.cambio)}. Use os valores da sua nota, se tiver.` : "Sem cotação de referência para esta data.";
  };
  const campoData = campoTexto("m-data", "Data (dia/mês/ano)", { valor: "15/06/2025", dica: "Pode digitar 15/06/2025 ou 2025-06-15." });
  campoData.querySelector("input").addEventListener("input", atualizarDica);
  const manual = h("section", { class: "passo" },
    h("h2", {}, "Adicionar um movimento"),
    h("div", { class: "grade-campos" },
      campoData,
      h("div", { class: "campo" }, h("label", { for: "m-tipo" }, "O que aconteceu"), h("select", { id: "m-tipo" }, [["aporte", "Aporte (coloquei dinheiro)"], ["resgate", "Resgate (retirei dinheiro)"], ["taxa", "Taxa (cobrança avulsa)"], ["abertura", "Saldo de abertura (o que eu já tinha)"]].map(([t, n]) => h("option", { value: t }, n)))),
      campoTexto("m-qtd", "Cotas (número inteiro)", { valor: "10" }),
      campoTexto("m-preco", "Preço da cota (US$)", { valor: "10.00" }),
      campoTexto("m-cambio", "Câmbio aplicado", { valor: "5.00" }),
      campoTexto("m-tarifa", "Tarifa (US$)", { valor: "0.00" })),
    dicaCot,
    acao("Adicionar", async () => {
      const prox = idAleatorio();
      const data = normalizarData(val("m-data"));
      if (!data) return dizer("erro", "Não entendi a data. Escreva como 15/06/2025 ou 2025-06-15.");
      const r = { id: prox, perfil: "meu", data, tipo: val("m-tipo"), quantidade: normalizarNumero(val("m-qtd")), preco_unitario: normalizarNumero(val("m-preco")), moeda: "USD", cambio_aplicado: normalizarNumero(val("m-cambio")), tarifa: normalizarNumero(val("m-tarifa")) };
      for (const [c, nome, campo] of [["quantidade", "as cotas", "m-qtd"], ["preco_unitario", "o preço", "m-preco"], ["cambio_aplicado", "o câmbio", "m-cambio"], ["tarifa", "a tarifa", "m-tarifa"]]) {
        const cru = val(campo).trim();
        if (!cru) return dizer("erro", `Preencha ${nome}.`);
        if (/^-/.test(cru)) return dizer("erro", c === "quantidade" ? "A quantidade de cotas precisa ser maior que zero. Para retirar dinheiro, escolha “Resgate” em “O que aconteceu”." : `${nome[0].toUpperCase() + nome.slice(1)} não pode ser negativo${c === "tarifa" ? " (para não ter tarifa, digite 0)" : ""}.`);
        if (!/^\d+(\.\d{1,2})?$/.test(r[c]) || (c === "quantidade" && !/^\d+$/.test(r[c]))) return dizer("erro", c === "quantidade" ? "As cotas precisam ser um número inteiro, como 10 (não aceito frações de cota)." : `Confira ${nome}: use só números, com até 2 casas depois da vírgula.`);
      }
      const tudo = [...d.ledger, r]; const v = validarMeusMovimentos(tudo);
      if (!v.ok) return dizer("erro", "Não adicionei: " + v.erros.slice(0, 3).join(" "));
      d.ledger = tudo; V_registrar("Movimento adicionado", prox); await persistir(); carregarPrivado(); dizer("ok", "Movimento adicionado. Veja em Meu extrato → Meu cofre.");
    }));
  setTimeout(atualizarDica, 0);
  const lista = d.ledger.length ? h("section", { class: "passo" }, h("h2", {}, `Seus ${d.ledger.length} movimentos`),
    h("div", { class: "rolagem" }, h("table", {}, h("thead", {}, h("tr", {}, ["id", "data", "tipo", "cotas", "preço US$", "câmbio", "tarifa", "ação"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, d.ledger.map((r) => h("tr", {}, [r.id, r.data, r.tipo, r.quantidade, r.preco_unitario, r.cambio_aplicado, r.tarifa].map((c) => h("td", {}, c)), h("td", {}, acao("Remover", async () => { V.removerMovimentos(S.sessao, [r.id]); V_registrar("Movimento removido", r.id); await persistir(); carregarPrivado(); dizer("ok", `Movimento ${r.id} removido.`); }, { classe: "botao claro pequeno-botao", ocupadoTexto: "…" }))))))),
    h("details", {}, h("summary", {}, "Apagar todos os movimentos"), acao("Apagar movimentos do cofre", async () => { V.removerMovimentos(S.sessao, d.ledger.map((r) => r.id)); V_registrar("Movimentos apagados"); await persistir(); carregarPrivado(); dizer("ok", "Movimentos apagados."); }, { classe: "botao perigo" }))) : null;
  return h("div", {}, importar, manual, lista);
}
function V_registrar(evento, detalhe) { V.registrar(S.sessao, evento, detalhe); }

function vAparelhos() {
  const d = S.sessao.dados;
  const itens = h("ul", { class: "aparelhos" }, d.aparelhos.map((a) => h("li", { class: "aparelho " + a.status },
    h("div", {}, h("strong", {}, a.nome), " ", h("span", { class: "etiqueta" }, a.papel === "master" ? "principal" : nomeStatus[a.status]), h("div", { class: "pequeno suave" }, `desde ${quando(a.criadoEm)}${a.expiraEm ? ` · convite vale até ${quando(a.expiraEm)}` : ""}${a.id === S.sessao.aparelhoId ? " · este aparelho" : ""}`)),
    a.papel !== "master" && a.status !== "revogado" ? h("details", {}, h("summary", {}, "Revogar"),
      h("p", { class: "pequeno" }, "Revogar troca a chave do cofre: este aparelho perde o acesso ao que for gravado daqui para frente. Ele continua com a cópia que já tinha. Os outros aparelhos precisarão ser autorizados de novo, e você receberá um novo código de recuperação."),
      campoTexto("rv-" + a.id, "Senha mestra", { tipo: "password", autocomplete: "current-password" }),
      acao("Revogar este aparelho", async () => {
        if (!(await V.reautenticar(S.estado, val("rv-" + a.id)))) return dizer("erro", "Senha mestra incorreta.");
        const r = await V.revogarAparelho(S.estado, S.sessao, a.id);
        S.estado = r.estado; S.recuperacaoNova = r.codigoRecuperacao; await gravarEstado(S); dizer("ok", "Aparelho revogado e chave do cofre trocada.");
      }, { classe: "botao perigo", ocupadoTexto: "Revogando…" })) : null)));
  const autorizar = h("section", { class: "passo" }, h("h2", {}, "Autorizar um aparelho novo"),
    h("ol", { class: "etapas" }, h("li", {}, "No aparelho novo, escolha “Pedir autorização” e copie o pedido."), h("li", {}, "Cole o pedido aqui e confira se o código de conferência é igual nos dois aparelhos."), h("li", {}, "Digite a senha mestra e autorize; copie a autorização para o aparelho novo.")),
    areaTexto("ap-pedido", "Pedido do aparelho novo", { linhas: 3 }),
    acao("Ler pedido", async () => { S.leitura = await V.lerPedido(val("ap-pedido")); S.leitura.texto = val("ap-pedido"); dizer(null); }),
    S.leitura ? h("div", { class: "conferencia" }, h("p", {}, "Aparelho: ", h("strong", {}, S.leitura.nome)), h("p", { class: "pequeno suave" }, "Código de conferência. Compare com o que o aparelho novo mostra. Se for diferente, NÃO autorize:"), h("p", { class: "codigo-grande" }, S.leitura.conferencia),
      campoTexto("ap-senha", "Senha mestra (confirmação)", { tipo: "password", autocomplete: "current-password" }),
      acao("Os códigos são iguais: autorizar", async () => {
        if (!(await V.reautenticar(S.estado, val("ap-senha")))) return dizer("erro", "Senha mestra incorreta.");
        const r = await V.aprovarPedido(S.estado, S.sessao, S.leitura.texto);
        S.estado = r.estado; await gravarEstado(S); S.ultimaAutorizacao = r.autorizacao; S.leitura = null; dizer("ok", `Aparelho “${r.aparelho.nome}” autorizado. Copie a autorização abaixo para ele.`);
      }, { ocupadoTexto: "Autorizando…" })) : null,
    S.ultimaAutorizacao ? h("div", {}, areaTexto("ap-aut", "Autorização (leve ao aparelho novo)", { somenteLeitura: true, valor: S.ultimaAutorizacao, linhas: 4 }), h("div", { class: "acoes" }, botaoCopiar("ap-aut"), botaoBaixar(S.ultimaAutorizacao, "autorizacao.txt"))) : null);
  const convite = h("section", { class: "passo" }, h("h2", {}, "Ou criar um convite com código de acesso temporário"),
    h("p", { class: "suave" }, "Para preparar um aparelho com antecedência. Envie o texto do convite e o código por caminhos diferentes. Atenção: sem servidor, nada impede que o mesmo convite e código sejam usados em mais de um aparelho enquanto estiverem válidos, e a validade só é conferida pelo aparelho de quem usa. Entregue só a quem você confia e revogue qualquer aparelho que não reconhecer."),
    campoTexto("cv-nome", "Nome do aparelho convidado", { valor: "Tablet" }),
    h("div", { class: "campo" }, h("label", { for: "cv-min" }, "Validade"), h("select", { id: "cv-min" }, [[10, "10 minutos"], [60, "1 hora"], [1440, "1 dia"]].map(([v, t]) => h("option", { value: v }, t)))),
    campoTexto("cv-senha", "Senha mestra (confirmação)", { tipo: "password", autocomplete: "current-password" }),
    acao("Criar convite", async () => {
      if (!(await V.reautenticar(S.estado, val("cv-senha")))) return dizer("erro", "Senha mestra incorreta.");
      const r = await V.criarConvite(S.estado, S.sessao, { nomeAparelho: val("cv-nome").trim() || "Aparelho convidado", validadeMin: Number(val("cv-min")) });
      S.estado = r.estado; await gravarEstado(S); S.ultimoConvite = { texto: r.convite, codigo: r.codigo }; dizer("ok", "Convite criado.");
    }, { ocupadoTexto: "Criando…" }),
    S.ultimoConvite ? h("div", {}, areaTexto("cv-out", "Texto do convite", { somenteLeitura: true, valor: S.ultimoConvite.texto, linhas: 4 }), h("div", { class: "acoes" }, botaoCopiar("cv-out")), h("p", { class: "pequeno suave" }, "Código de acesso (envie por outro caminho):"), h("p", { class: "codigo-grande" }, S.ultimoConvite.codigo)) : null);
  return h("div", {}, h("section", { class: "passo" }, h("h2", {}, "Aparelhos deste cofre"), itens), autorizar, convite);
}

function vSincronizar() {
  const txt = V.exportarSnapshot(S.estado);
  return h("div", {}, h("section", { class: "passo" }, h("h2", {}, "Levar seus dados para outro aparelho"),
    h("p", { class: "suave" }, "Não há servidor, então a sincronização é por arquivo cifrado: você leva o texto abaixo (por mensagem, e-mail, nuvem pessoal ou pen drive). Só quem tem uma chave do cofre consegue ler. Ele inclui seus movimentos, cifrados."),
    areaTexto("sn-out", "Arquivo cifrado deste aparelho", { somenteLeitura: true, valor: txt, linhas: 4 }),
    h("div", { class: "acoes" }, botaoCopiar("sn-out"), botaoBaixar(txt, "cofre-cifrado.txt"))),
    h("section", { class: "passo" }, h("h2", {}, "Trazer dados de outro aparelho"),
      areaTexto("sn-in", "Cole o arquivo cifrado do outro aparelho", { linhas: 4 }),
      acao("Mesclar com este aparelho", async () => { await V.importarSnapshot(S.estado, S.sessao, val("sn-in")).then(async (novo) => { S.estado = novo; await gravarEstado(S); }); carregarPrivado(); dizer("ok", "Dados mesclados. Movimentos iguais não são duplicados."); })));
}

function secaoBackup() {
  const txt = V.exportarBackupCompleto(S.estado);
  return h("section", { class: "passo" }, h("h2", {}, "Backup completo"),
    h("p", { class: "suave" }, "É a cópia que permite restaurar o cofre se este aparelho for apagado ou perdido. Sem ela, o código de recuperação sozinho não restaura nada. Guarde o texto em outro lugar (outro aparelho, nuvem pessoal ou pen drive)."),
    areaTexto("bk-out", "Backup completo (cifrado)", { somenteLeitura: true, valor: txt, linhas: 4 }),
    h("div", { class: "acoes" }, botaoCopiar("bk-out"), botaoBaixar(txt, "cofre-backup-completo.txt")),
    h("ul", { class: "pequeno suave" },
      h("li", {}, "Ele continua cifrado, mas quem o tiver pode tentar adivinhar a senha mestra no computador dele. Por isso a senha precisa ser longa e só sua."),
      h("li", {}, "Refaça o backup depois de trocar a senha, revogar um aparelho ou adicionar muitos movimentos. Um backup antigo traz a chave e os dados daquele dia."),
      h("li", {}, "Para restaurar: aparelho limpo → Meu cofre → “Tenho um backup completo”.")));
}

function vSeguranca() {
  const ehMaster = S.sessao.papel === "master";
  const cfg = S.sessao.dados.config;
  return h("div", {},
    h("section", { class: "passo" }, h("h2", {}, "Bloqueio automático"),
      h("div", { class: "campo" }, h("label", { for: "sg-min" }, "Bloquear depois de"), h("select", { id: "sg-min", onchange: async (ev) => { cfg.autoBloqueioMin = Number(ev.target.value); V_registrar("Bloqueio automático alterado", `${cfg.autoBloqueioMin} min`); await persistir(); dizer("ok", "Salvo."); ctx.renderizar(); } }, [1, 2, 5, 15, 30].map((m) => h("option", { value: m, selected: m === cfg.autoBloqueioMin }, `${m} min sem usar`))))),
    ehMaster ? h("section", { class: "passo" }, h("h2", {}, "Código de recuperação"),
      h("p", {}, "Fechou a página sem anotar o código, ou perdeu o papel? Gere um novo. O código antigo deixa de valer. Backups completos feitos antes continuam com o código da época."),
      campoTexto("nc-senha", "Senha mestra", { tipo: "password", autocomplete: "current-password" }),
      acao("Gerar novo código de recuperação", async () => {
        if (!(await V.reautenticar(S.estado, val("nc-senha")))) return dizer("erro", "Senha mestra incorreta.");
        const r = await V.novoCodigoRecuperacao(S.estado, S.sessao);
        S.estado = r.estado; S.recuperacaoNova = r.codigoRecuperacao; await gravarEstado(S); dizer("ok", "Código novo gerado. Anote agora: ele só aparece uma vez.");
      }, { ocupadoTexto: "Gerando…" })) : null,
    ehMaster ? h("section", { class: "passo" }, h("h2", {}, "Trocar a senha mestra"),
      campoTexto("tp-atual", "Senha mestra atual", { tipo: "password", autocomplete: "current-password" }),
      campoTexto("tp-nova", "Senha mestra nova", { tipo: "password", autocomplete: "new-password", minimo: 15 }),
      acao("Trocar senha", async () => {
        if (!(await V.reautenticar(S.estado, val("tp-atual")))) return dizer("erro", "Senha atual incorreta.");
        S.estado = await V.trocarSenha(S.estado, S.sessao, val("tp-nova")); await gravarEstado(S); dizer("ok", "Senha trocada.");
      }, { ocupadoTexto: "Trocando…" })) : null,
    ehMaster ? secaoBackup() : h("section", { class: "passo" }, h("h2", {}, "Backup completo"),
      h("p", { class: "suave" }, "Este aparelho é autorizado, então não gera backup completo. Se ele for apagado, peça uma nova autorização ao usuário principal. Os seus movimentos continuam guardados no aparelho principal.")),
    h("section", { class: "passo" }, h("h2", {}, "Apagar este aparelho"),
      h("p", { class: "suave" }, "Remove o cofre cifrado e as chaves daqui. Outros aparelhos não são afetados. Sem backup completo ou outro aparelho autorizado, não dá para recuperar."),
      acao("Apagar tudo deste aparelho", async () => { bloquearAgora(); await St.apagarTudo(); S.estado = null; S.chaveAparelho = null; S.pendente = null; S.modo = null; dizer("ok", "Este aparelho foi apagado."); }, { classe: "botao perigo" })));
}

function vHistorico() {
  const a = [...S.sessao.dados.auditoria].reverse();
  return h("section", { class: "passo" }, h("h2", {}, "Histórico do cofre"),
    h("p", { class: "suave" }, "Registro de ações de segurança, guardado cifrado dentro do cofre. Só você o vê."),
    h("ul", { class: "historico" }, a.map((e) => h("li", {}, h("span", { class: "pequeno suave" }, quando(e.t)), " ", e.evento, e.aparelho ? h("span", { class: "pequeno suave" }, ` (${e.aparelho})`) : null))));
}
