"""Idioma BR/US e botão dia/noite em pílula. (1) Botões: trocar para US e voltar para BR, escolha lembrada, dia/noite alterna,
cabem numa linha no celular. (2) Inglês: valores digitados no formato dos EUA são lidos certo. (3) Varredura: percorre todos os
estados com o site em inglês (tests/i18n_coletar.py) e falha se sobrar frase em português; e em português não pode haver 'null' solto.
Uso: servidor em :8000; python3 tests/e2e_ingles.py"""
import json, re, subprocess, sys
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas = []


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 1280, "height": 800}, locale="pt-BR")
    pg = c.new_page(); erros = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-04"); pg.wait_for_timeout(700)
    ok(pg.get_attribute("#lang-pt", "aria-pressed") == "true" and "Quanto eu tenho?" in pg.inner_text("main"), "começa em português, com BR marcado")
    pg.click("#lang-en"); pg.wait_for_load_state("load"); pg.wait_for_timeout(900)
    ok(pg.get_attribute("#lang-en", "aria-pressed") == "true" and "How much do I have?" in pg.inner_text("main"), "US troca a tela para inglês")
    ok(pg.evaluate("document.documentElement.lang") == "en" and "statement" in pg.title().lower(), "idioma da página e título da aba em inglês")
    ok("abril de 2025" not in pg.inner_text("main").lower() and "April 2025" in pg.inner_text("main"), "meses em inglês (April 2025)")
    ok("R$ 10.483,20" in pg.inner_text("main") and "Brazilian format" in pg.inner_text(".faixa"), "valores continuam no formato brasileiro, com aviso no topo")
    pg.goto(B + "#/simule"); pg.wait_for_timeout(700)
    res = {}
    for v, n in (("10,200.00", 197), ("10,200", 197), ("10.200,00", 197), ("1,000.50", 18)):
        pg.fill("#c-valor", v); pg.wait_for_timeout(120); res[v] = f"You get {n} shares." in pg.inner_text("main")
    ok(all(res.values()), f"em inglês, 10,200.00 / 10,200 / 10.200,00 / 1,000.50 são lidos certo ({res})")
    pg.reload(); pg.wait_for_timeout(700)
    ok("Simulate before you send" in pg.inner_text("main"), "a escolha de idioma fica lembrada ao recarregar")
    tema0 = pg.evaluate("document.documentElement.dataset.tema")
    pg.click("#btn-tema"); pg.wait_for_timeout(150)
    tema1 = pg.evaluate("document.documentElement.dataset.tema")
    ok(tema0 != tema1 and pg.locator("#btn-tema .ativo").count() == 1, "a pílula sol/lua alterna dia e noite e marca o lado ativo")
    ok("mode" in (pg.get_attribute("#btn-tema", "aria-label") or ""), "o botão de tema tem nome falado em inglês")
    pg.click("#btn-tema")
    pg.click("#lang-pt"); pg.wait_for_load_state("load"); pg.wait_for_timeout(800)
    ok("Simule antes de enviar" in pg.inner_text("main") and pg.evaluate("document.documentElement.lang") == "pt-BR", "BR volta para português")
    pg.fill("#c-valor", "10.200,00"); pg.wait_for_timeout(120)
    ok("Você leva 197 cotas." in pg.inner_text("main"), "em português nada mudou na conta")
    for w in (320, 390):
        pg.set_viewport_size({"width": w, "height": 800}); pg.wait_for_timeout(200)
        topos = pg.evaluate("[...document.querySelectorAll('#ajustes > *')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })")
        ok(max(topos) - min(topos) <= 6 and pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"{w} px: idioma, dia/noite e letra numa linha só, sem rolagem lateral ({topos})")
    ok(not erros, f"sem erro de JavaScript ({erros[:1]})")
    # Tradução automática do navegador brigando com a nossa (o que travou a aba no Edge em 03/12): a página não pode travar.
    ADV = """(() => { const volta = new Map([["How much do I have?","Quanto eu tenho?"],["My statement","Meu extrato"],["What changed?","O que mudou?"],["Help","Ajuda"]]);
      window.__briga = 0; const ligar = () => new MutationObserver(l => { for (const m of l) { const lista = []; if (m.type === 'characterData') lista.push(m.target);
        for (const n of m.addedNodes) { if (n.nodeType === 3) lista.push(n); else if (n.nodeType === 1) { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let x; while ((x = w.nextNode())) lista.push(x); } }
        for (const t of lista) { const v = volta.get((t.nodeValue || '').trim()); if (v) { window.__briga++; setTimeout(() => { t.nodeValue = v; }, 0); } } } })
      .observe(document.documentElement, { subtree: true, childList: true, characterData: true });
      if (document.documentElement) ligar(); else document.addEventListener('readystatechange', ligar, { once: true }); })();"""
    c2 = br.new_context(viewport={"width": 1280, "height": 800}); c2.add_init_script("sessionStorage.setItem('saldo_idioma','en')"); c2.add_init_script(ADV)
    p2 = c2.new_page(); p2.goto(B + "#/extrato?perfil=ana&mes=2025-04"); p2.wait_for_timeout(3000)
    b1 = p2.evaluate("window.__briga"); p2.wait_for_timeout(2500); b2 = p2.evaluate("window.__briga")
    ok(0 < b1 == b2 and b1 < 100, f"com um tradutor automático brigando, a troca para sozinha e a página não trava ({b1} → {b2})")
    ok(p2.evaluate("document.documentElement.getAttribute('translate')") == "no", "em inglês a página pede ao navegador para não traduzir de novo")
    c2.close()
    br.close()

print("\nVarredura em inglês (todos os estados)...")
subprocess.run([sys.executable, "tests/i18n_coletar.py", "en", "/tmp/i18n_en.json"], check=True)
l = json.load(open("/tmp/i18n_en.json", encoding="utf-8"))
PT = re.compile(r"\b(você|não|que|para|com|uma|mês|meses|dos|das|cota|cotas|saldo|seu|sua|ao|é|está|dia|dias|ano|dólar|câmbio|custo|custos|taxa|tarifa|sobra|sobram|modo|fundo|resgate|aporte|período|semana|quinzena|ganho|perda|conta|toque|ver|valor|enviado)\b", re.I)
PERMITIDO = re.compile(r"Pessoa Fictícia da Silva|Rua Inventada|Cidade Exemplo|Saldo Explicado|Português \(Brasil\)|movimentos\.csv|cotacoes\.csv|Idioma / Language")
sobra = [x["exemplo"] for x in l if PT.search(PERMITIDO.sub("", x["exemplo"]))]
ok(len(l) > 600 and not sobra, f"{len(l)} textos em inglês; nenhum sobrou em português ({sobra[:3]})")
ok(not [x for x in l if x["exemplo"] in ("null", "undefined", "NaN")], "nenhum 'null', 'undefined' ou 'NaN' solto")

print("\nVarredura em português...")
subprocess.run([sys.executable, "tests/i18n_coletar.py", "pt", "/tmp/i18n_pt.json"], check=True)
lp = json.load(open("/tmp/i18n_pt.json", encoding="utf-8"))
ok(not [x for x in lp if x["exemplo"] in ("null", "undefined", "NaN")], "em português, nenhum 'null', 'undefined' ou 'NaN' solto")
base = {x["modelo"] for x in json.load(open("i18n/pt_modelos.json", encoding="utf-8"))}
extra = {ln.split("\t")[0] for ln in open("i18n/extra.tsv", encoding="utf-8").read().splitlines() if "\t" in ln and not ln.startswith("#")}
novos = [x["modelo"] for x in lp if x["modelo"] not in base and x["modelo"] not in extra and not re.fullmatch(r"[\w{}]+", x["modelo"])]
ok(not novos, f"todo texto em português tem tradução cadastrada ({novos[:3]})")

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
sys.exit(1 if falhas else 0)
