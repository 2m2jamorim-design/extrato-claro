// Ajudante do canto da tela (Meu extrato e Simule): a cada 1 a 2 minutos um bonequinho aparece, pergunta se a pessoa precisa de ajuda e,
// se ela clicar, mostra opções que levam ao trecho (e ao boneco) certo. Regras para não atrapalhar:
//  - nunca tira o foco de onde a pessoa está, nunca cobre a tela inteira e some sozinho se ninguém responder;
//  - não aparece enquanto a aba está escondida, enquanto a pessoa digita ou enquanto uma explicação de boneco está aberta;
//  - "Agora não" volta no próximo ciclo; "Não aparecer mais" vale até fechar a aba (só guarda uma marca nesta aba).
import { h } from "./dom.js";
import { boneco } from "./bonecos.js";

const MIN_MS = 60_000, MAX_MS = 120_000, SOME_SOZINHO_MS = 25_000, SOME_COM_OPCOES_MS = 60_000;
const CHAVE = "saldo_sem_ajudante";
const desligado = () => { try { return sessionStorage.getItem(CHAVE) === "1"; } catch { return false; } };
const desligar = () => { try { sessionStorage.setItem(CHAVE, "1"); } catch { /* sem armazenamento: só vale até a próxima tela */ } };

let tela = null, opcoes = [], timer = null, auto = null, el = null;
const sorteio = () => MIN_MS + Math.random() * (MAX_MS - MIN_MS);
function agendar(ms = sorteio()) { clearTimeout(timer); timer = setTimeout(tentar, ms); }

function ocupado() {
  const a = document.activeElement;
  const digitando = a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|password|search|email|tel|url)$/.test(a.type)));
  return document.hidden || digitando || !!document.querySelector('.boneco-btn[aria-expanded="true"]');
}
function tentar() {
  timer = null;
  if (!tela || desligado() || el) return;
  if (ocupado()) { agendar(8000); return; }
  mostrar();
}

export function esconderAjudante({ reagendar = true } = {}) {
  clearTimeout(auto); auto = null;
  const velho = el; el = null;
  if (velho) { velho.classList.add("saindo"); setTimeout(() => velho.remove(), 260); }
  if (reagendar && tela && !desligado()) agendar();
}

function armarSumico(ms) { clearTimeout(auto); auto = setTimeout(() => esconderAjudante(), ms); }

function mostrar() {
  const aviso = h("p", { class: "so-leitor", role: "status" });
  const balao = h("div", { class: "ajudante-balao", id: "ajudante-balao" });
  const svg = boneco("duvida");
  const btn = h("button", { type: "button", class: "ajudante-boneco", id: "ajudante-boneco", "aria-label": "Ajudante: toque para ver como ele pode ajudar" }, svg);
  const caixa = h("aside", { class: "ajudante-flutuante", id: "ajudante", "aria-label": "Ajudante" }, aviso, balao, btn);
  el = caixa;

  const perguntar = () => {
    balao.replaceChildren(
      h("p", { class: "ajudante-fala", id: "ajudante-pergunta" }, "Oi! Está precisando de ajuda?"),
      h("div", { class: "ajudante-botoes" },
        h("button", { type: "button", class: "botao", id: "ajudante-sim", onclick: abrirOpcoes }, "Sim, preciso"),
        h("button", { type: "button", class: "botao claro", id: "ajudante-nao", onclick: () => esconderAjudante() }, "Agora não")));
    armarSumico(SOME_SOZINHO_MS);
  };
  function abrirOpcoes() {
    const titulo = h("p", { class: "ajudante-fala", id: "ajudante-titulo", tabindex: "-1" }, "Com o que eu posso ajudar?");
    balao.replaceChildren(titulo,
      h("ul", { class: "ajudante-opcoes" }, opcoes.map((o, i) => h("li", {}, h("button", { type: "button", class: "botao claro ajudante-opcao", id: "ajudante-op-" + i, onclick: () => { esconderAjudante(); setTimeout(o.acao, 60); } }, o.rotulo)))),
      h("div", { class: "ajudante-botoes" },
        h("button", { type: "button", class: "link-botao", id: "ajudante-fechar", onclick: () => esconderAjudante() }, "Fechar"),
        h("button", { type: "button", class: "link-botao", id: "ajudante-nunca", onclick: () => { desligar(); esconderAjudante({ reagendar: false }); } }, "Não aparecer mais")));
    titulo.focus();
    armarSumico(SOME_COM_OPCOES_MS);
  }
  btn.addEventListener("click", () => { if (document.getElementById("ajudante-titulo")) esconderAjudante(); else abrirOpcoes(); });
  caixa.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); esconderAjudante(); } });
  caixa.addEventListener("pointerdown", () => { if (auto) armarSumico(SOME_COM_OPCOES_MS); });

  perguntar();
  document.body.append(caixa);
  setTimeout(() => { aviso.textContent = "Apareceu um ajudante no canto da tela. Ele pergunta se você precisa de ajuda."; }, 150);
}

/** Chamado a cada desenho de tela. tela = "extrato" | "simule" | null (outras telas não têm ajudante). opcs = [{ rotulo, acao }]. */
export function atualizarAjudante(novaTela, opcs = []) {
  opcoes = opcs;
  if (novaTela === tela) return;
  tela = novaTela;
  esconderAjudante({ reagendar: false });
  clearTimeout(timer); timer = null;
  if (tela && !desligado()) agendar();
}
