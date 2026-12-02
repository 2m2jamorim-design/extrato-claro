// Roda antes da página aparecer, para o tema e o tamanho da letra escolhidos já estarem valendo (sem piscar claro e depois escuro).
// Arquivo à parte, e não script dentro da página, porque a política de segurança (CSP) do site não aceita script embutido.
(function () {
  var r = document.documentElement, tema = null, escala = null;
  try { tema = localStorage.getItem("saldo_tema"); escala = parseFloat(localStorage.getItem("saldo_escala")); } catch (e) { /* sem armazenamento: usa o padrão do aparelho */ }
  if (tema !== "claro" && tema !== "escuro") tema = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro";
  r.setAttribute("data-tema", tema);
  if (escala >= 0.8 && escala <= 2) r.style.setProperty("--escala", String(escala));
})();
