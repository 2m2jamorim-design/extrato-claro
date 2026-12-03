// Idioma da tela: BR (português, padrão) ou US (inglês). A escolha fica só neste aparelho.
// Como funciona: o site é escrito em português. Em inglês, um tradutor percorre a página e troca cada texto usando um dicionário
// de "frases-modelo" (src/i18n-en.js). Números, valores em dinheiro, porcentagens, datas e meses viram marcadores antes da busca e
// voltam iguais depois; os meses são traduzidos. Assim uma mesma frase-modelo serve para todos os meses e investidores.
// Os valores continuam no formato brasileiro (R$ 1.234,56): a moeda é o real e a conta não muda com o idioma.
// O que não estiver no dicionário fica em português (o teste tests/e2e_ingles.py acusa se isso acontecer nas telas principais).

const CHAVE = "saldo_idioma";
export const IDIOMAS = { pt: "BR", en: "US" };

// A escolha vale só para a aba aberta (sessionStorage): quem abre o site de novo sempre começa em português (BR).
export function idiomaAtual() {
  try { return sessionStorage.getItem(CHAVE) === "en" ? "en" : "pt"; } catch { return "pt"; }
}
export function definirIdioma(l) {
  try { sessionStorage.setItem(CHAVE, l === "en" ? "en" : "pt"); } catch { /* sem armazenamento: não dá para lembrar a escolha */ }
  try { localStorage.removeItem(CHAVE); } catch { /* versão antiga guardava aqui */ }
  location.reload();
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MES_RX = MESES.join("|");
// Ordem importa: primeiro o que é mais específico.
const TOKENS = new RegExp([
  `(?:${MES_RX}) de \\d{4}`,                                   // abril de 2025
  `(?:[+−-]\\s?)?(?:R\\$|US\\$)\\s?\\d[\\d.]*(?:,\\d+)?`,       // R$ 1.234,56 / − US$ 10,00
  `(?:[+−-]\\s?)?\\d[\\d.]*(?:,\\d+)?%`,                        // 3,4%
  `\\d{2}/\\d{2}/\\d{4}`,                                       // 15/06/2025
  `\\d{4}-\\d{2}(?:-\\d{2})?`,                                  // 2025-04 / 2025-04-15
  `(?:[+−-]\\s?)?\\d[\\d.]*(?:,\\d+)?`,                         // 210 / 5,10
  `\\b(?:${MES_RX})\\b`,                                        // junho
].join("|"), "gi");

function traduzToken(tk) {
  const my = tk.match(new RegExp(`^(${MES_RX}) de (\\d{4})$`, "i"));
  if (my) return `${MONTHS[MESES.indexOf(my[1].toLowerCase())]} ${my[2]}`;
  const i = MESES.indexOf(tk.toLowerCase());
  if (i >= 0) return MONTHS[i];
  return tk;
}

/** Texto → { modelo, tokens }. Ex.: "Você tem R$ 10,00 (2 cotas)." → { modelo: "Você tem {0} ({1} cotas).", tokens: [...] } */
export function modelar(texto) {
  const tokens = [];
  const modelo = texto.replace(TOKENS, (m) => { tokens.push(m); return `{${tokens.length - 1}}`; });
  return { modelo, tokens };
}

let DIC = null;
// Trava contra ciclos: se outro programa (por exemplo, a tradução automática do navegador) desfizer a tradução, o mesmo
// texto não é traduzido de novo sem parar. Cada nó e cada atributo pode ser trocado no máximo LIMITE vezes em JANELA_MS;
// mudanças normais (como clicar no botão de tema várias vezes) continuam sendo traduzidas.
const LIMITE = 4, JANELA_MS = 2000;
const vezes = new WeakMap();
const pode = (no, chave) => {
  const agora = Date.now(), m = vezes.get(no) || {}, r = m[chave] && agora - m[chave].t0 < JANELA_MS ? m[chave] : { n: 0, t0: agora };
  r.n += 1; m[chave] = r; vezes.set(no, m); return r.n <= LIMITE;
};
export function traduzirTexto(texto) {
  if (!DIC || !texto) return texto;
  const ini = texto.match(/^\s*/)[0], fim = texto.match(/\s*$/)[0];
  const nucleo = texto.slice(ini.length, texto.length - fim.length);
  if (!nucleo || !/[A-Za-zÀ-ú]/.test(nucleo)) return texto;
  const { modelo, tokens } = modelar(nucleo);
  const alvo = Object.prototype.hasOwnProperty.call(DIC, modelo) ? DIC[modelo] : null;
  if (alvo === null) return texto;
  return ini + alvo.replace(/\{(\d+)\}/g, (_, n) => traduzToken(tokens[+n] ?? "")) + fim;
}

const ATRIBUTOS = ["aria-label", "title", "placeholder", "alt", "aria-description"];
const PULAR = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT"]);

function traduzirNo(no) {
  if (no.nodeType === 3) {
    const p = no.parentNode;
    if (p && PULAR.has(p.nodeName)) return;
    const novo = traduzirTexto(no.nodeValue);
    if (novo !== no.nodeValue && pode(no, "#t")) no.nodeValue = novo;
    return;
  }
  if (no.nodeType !== 1 || PULAR.has(no.nodeName) && no.nodeName !== "INPUT") {
    if (no.nodeType === 1 && no.nodeName === "INPUT") traduzirAtributos(no);
    return;
  }
  if (no.closest && no.closest("[data-sem-traducao]")) return;
  traduzirAtributos(no);
  const w = document.createTreeWalker(no, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === 3) traduzirNo(n);
    else if (!PULAR.has(n.nodeName) || n.nodeName === "INPUT") traduzirAtributos(n);
    n = w.nextNode();
  }
}
function traduzirAtributos(el) {
  for (const a of ATRIBUTOS) {
    const v = el.getAttribute && el.getAttribute(a);
    if (v) { const t = traduzirTexto(v); if (t !== v && pode(el, a)) el.setAttribute(a, t); }
  }
}

/** Chamado uma vez, antes da primeira tela. Em português não faz nada. */
export async function iniciarIdioma() {
  const l = idiomaAtual();
  document.documentElement.lang = l === "en" ? "en" : "pt-BR";
  if (l !== "en") return;
  // Em inglês, pede ao navegador que não traduza a página de novo (a tradução automática desfaria a nossa e as duas brigariam).
  document.documentElement.setAttribute("translate", "no");
  const meta = document.createElement("meta"); meta.name = "google"; meta.content = "notranslate"; document.head.append(meta);
  try { DIC = (await import("./i18n-en.js")).default; } catch { DIC = null; return; }
  traduzirNo(document.documentElement);
  const faixa = document.querySelector(".faixa");
  if (faixa) faixa.append(" Amounts use the Brazilian format: R$ 1.234,56 = one thousand two hundred thirty-four reais and fifty-six cents.");
  document.title = traduzirTexto(document.title);
  new MutationObserver((lista) => {
    for (const m of lista) {
      if (m.type === "childList") m.addedNodes.forEach(traduzirNo);
      else if (m.type === "characterData") traduzirNo(m.target);
      else if (m.type === "attributes") traduzirAtributos(m.target);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  // document.title é trocado a cada tela
  const t = document.querySelector("title");
  if (t) new MutationObserver(() => { const n = traduzirTexto(document.title); if (n !== document.title) document.title = n; }).observe(t, { childList: true, characterData: true, subtree: true });
}
