// Ajudante do canto da tela (Meu extrato e Simule). Dois jeitos de achar:
//  1) um botão pequeno com o bonequinho e a palavra "Ajuda" fica SEMPRE no canto (no celular também): tocou, abrem as opções;
//  2) de vez em quando o ajudante se adianta e pergunta se a pessoa precisa de ajuda: a primeira vez uns 12 segundos depois de a
//     pessoa chegar na tela, as seguintes a cada 1 a 2 minutos.
// Regras para não atrapalhar:
//  - nunca tira o foco de onde a pessoa está e nunca cobre a tela inteira; a pergunta some sozinha se ninguém responder (o botão fica);
//  - a pergunta não aparece enquanto a aba está escondida, enquanto a pessoa está DIGITANDO (não basta o cursor estar num campo)
//    ou enquanto uma explicação de boneco está aberta;
//  - "Agora não" volta no próximo ciclo; "Não perguntar mais" vale até fechar a aba (só guarda uma marca nesta aba) e desliga só a
//    pergunta automática: o botão "Ajuda" continua lá para quem quiser.
import { h } from "./dom.js";
import { boneco } from "./bonecos.js";

const PRIMEIRA_MS = 12_000, MIN_MS = 60_000, MAX_MS = 120_000, SOME_SOZINHO_MS = 40_000, SOME_COM_OPCOES_MS = 60_000, DIGITANDO_MS = 3_000;
const CHAVE = "saldo_sem_ajudante";
const desligado = () => { try { return sessionStorage.getItem(CHAVE) === "1"; } catch { return false; } };
const desligar = () => { try { sessionStorage.setItem(CHAVE, "1"); } catch { /* sem armazenamento: só vale até a próxima tela */ } };

let tela = null, opcoes = [], timer = null, auto = null, caixa = null, balao = null, aviso = null, ultimaDigitacao = -Infinity;
const sorteio = () => MIN_MS + Math.random() * (MAX_MS - MIN_MS);
function agendar(ms = sorteio()) { clearTimeout(timer); timer = setTimeout(tentar, ms); }
// "Digitando" = apertou uma tecla há pouco. Só o cursor parado num campo (comum no celular depois de digitar) não conta.
document.addEventListener("input", () => { ultimaDigitacao = Date.now(); }, true);

const balaoAberto = () => !!balao && !balao.hidden;
function ocupado() {
  const a = document.activeElement;
  const campo = a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|password|search|email|tel|url)$/.test(a.type)));
  const digitando = campo && Date.now() - ultimaDigitacao < DIGITANDO_MS;
  return document.hidden || digitando || !!document.querySelector('.boneco-btn[aria-expanded="true"]');
}
function tentar() {
  timer = null;
  if (!tela || !caixa) return;
  if (desligado()) return;
  if (balaoAberto()) { agendar(8000); return; }
  if (ocupado()) { agendar(5000); return; }
  perguntar();
}

/** Fecha só o balão (pergunta ou opções); o botão "Ajuda" continua no canto. */
export function esconderAjudante({ reagendar = true } = {}) {
  clearTimeout(auto); auto = null;
  if (balao) { balao.replaceChildren(); balao.hidden = true; }
  if (reagendar && tela && !desligado()) agendar();
}
function armarSumico(ms) { clearTimeout(auto); auto = setTimeout(() => esconderAjudante(), ms); }

function perguntar() {
  balao.hidden = false;
  balao.replaceChildren(
    h("p", { class: "ajudante-fala", id: "ajudante-pergunta" }, "Oi! Está precisando de ajuda?"),
    h("div", { class: "ajudante-botoes" },
      h("button", { type: "button", class: "botao", id: "ajudante-sim", onclick: abrirOpcoes }, "Sim, preciso"),
      h("button", { type: "button", class: "botao claro", id: "ajudante-nao", onclick: () => esconderAjudante() }, "Agora não")));
  aviso.textContent = "";
  setTimeout(() => { if (aviso) aviso.textContent = "O ajudante do canto da tela pergunta se você precisa de ajuda."; }, 150);
  armarSumico(SOME_SOZINHO_MS);
}
function abrirOpcoes() {
  balao.hidden = false;
  const titulo = h("p", { class: "ajudante-fala", id: "ajudante-titulo", tabindex: "-1" }, "Com o que eu posso ajudar?");
  balao.replaceChildren(titulo,
    h("ul", { class: "ajudante-opcoes" }, opcoes.map((o, i) => h("li", {}, h("button", { type: "button", class: "botao claro ajudante-opcao", id: "ajudante-op-" + i, onclick: () => { esconderAjudante(); setTimeout(o.acao, 60); } }, o.rotulo)))),
    h("div", { class: "ajudante-botoes" },
      h("button", { type: "button", class: "link-botao", id: "ajudante-fechar", onclick: () => esconderAjudante() }, "Fechar"),
      h("button", { type: "button", class: "link-botao", id: "ajudante-nunca", onclick: () => { desligar(); esconderAjudante({ reagendar: false }); } }, "Não perguntar mais")));
  titulo.focus();
  armarSumico(SOME_COM_OPCOES_MS);
}

function montar() {
  aviso = h("p", { class: "so-leitor", role: "status" });
  balao = h("div", { class: "ajudante-balao", id: "ajudante-balao", hidden: true });
  const btn = h("button", { type: "button", class: "ajudante-boneco", id: "ajudante-boneco", "aria-label": "Ajuda: toque para ver como o ajudante pode ajudar" },
    boneco("duvida"), h("span", { class: "ajudante-rotulo", "aria-hidden": "true" }, "Ajuda"));
  caixa = h("aside", { class: "ajudante-flutuante", id: "ajudante", "aria-label": "Ajudante" }, aviso, balao, btn);
  btn.addEventListener("click", () => { if (balaoAberto() && document.getElementById("ajudante-titulo")) esconderAjudante(); else abrirOpcoes(); });
  caixa.addEventListener("keydown", (e) => { if (e.key === "Escape" && balaoAberto()) { e.stopPropagation(); esconderAjudante(); btn.focus(); } });
  caixa.addEventListener("pointerdown", () => { if (auto) armarSumico(SOME_COM_OPCOES_MS); });
  document.body.append(caixa);
  document.body.classList.add("com-ajudante");
}
function desmontar() {
  clearTimeout(auto); auto = null; clearTimeout(timer); timer = null;
  caixa?.remove(); caixa = balao = aviso = null;
  document.body.classList.remove("com-ajudante");
}

/** Chamado a cada desenho de tela. tela = "extrato" | "simule" | null (outras telas não têm ajudante). opcs = [{ rotulo, acao }]. */
export function atualizarAjudante(novaTela, opcs = []) {
  opcoes = opcs;
  if (novaTela === tela) return;
  tela = novaTela;
  desmontar();
  if (!tela) return;
  montar();
  if (!desligado()) agendar(PRIMEIRA_MS);
}
