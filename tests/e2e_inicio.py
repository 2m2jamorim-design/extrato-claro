"""Tela inicial com perguntas clicáveis, 3 telas visíveis, escolha de investidor, cota no Simule e página de confiança em linguagem simples."""
import sys
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"
SHOTS = len(sys.argv) > 1 and sys.argv[1] == "--prints"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 390, "height": 800}, locale="pt-BR"); pg = c.new_page()
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e))); pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None)
    pg.goto(B + "#/inicio"); pg.wait_for_selector(".pergunta")
    nav = [a.inner_text() for a in pg.locator(".topo nav a").all()]
    ok(nav == ["Meu extrato", "Simule"], f"menu só com Meu extrato e Simule (a marca leva ao Início): {nav}")
    ok(pg.locator("footer").count() == 0, "sem rodapé")
    t = pg.inner_text("main")
    ok("Três pessoas fictícias" not in t and "Todos os números são inventados" not in t, "sem a lista de pessoas e sem o aviso amarelo no Início")
    ok(pg.locator("h1").inner_text() == "Seu extrato, sem mistério." and pg.locator(".heroi .botao").count() == 3, "título e 3 botões continuam")
    ok(pg.locator(".pergunta").count() == 9, "9 perguntas")
    ok(pg.locator(".resposta:visible").count() == 0, "todas as respostas começam fechadas")
    pg.click("text=Quanto custa uma cota?"); pg.wait_for_timeout(100)
    r = pg.locator(".resposta:visible"); ok(r.count() == 1 and "US$ 10,00" in r.inner_text() and "US$ 11,20" in r.inner_text(), "clicar em 'Quanto custa uma cota?' abre a resposta com os valores dos dados")
    ok(pg.locator(".pergunta[aria-expanded=true]").count() == 1, "aria-expanded marca a pergunta aberta")
    if SHOTS: pg.screenshot(path="/tmp/inicio.png", full_page=True)
    pg.click("text=Quanto custa uma cota?"); ok(pg.locator(".resposta:visible").count() == 0, "clicar de novo fecha")
    pg.focus("button.pergunta:has-text(\"Quanto isso custou?\")"); pg.keyboard.press("Enter"); pg.wait_for_timeout(100)
    ok("Taxa de entrada" in pg.inner_text(".resposta:visible"), "teclado abre; 'Quanto isso custou?' lista as taxas vindas das regras")
    pg.click(".resposta:visible a"); pg.wait_for_timeout(300); ok("serie=custos" in pg.url and pg.locator("#escolha-perfil").count() == 1, "o link da resposta leva ao extrato já no gráfico de custos")
    # escolha de investidor
    leg = pg.inner_text("#escolha-perfil legend"); ok(leg == "Escolha um investidor", "legenda 'Escolha um investidor'")
    ok(pg.locator("#escolha-perfil input[type=radio]").count() == 3 and pg.locator("#escolha-perfil .avatar").count() == 3, "3 investidores com avatar")
    pg.click("#escolha-perfil label:has-text('Bruno')"); pg.wait_for_timeout(300)
    ok("perfil=bruno" in pg.url and "Bruno" in pg.inner_text("main") and pg.is_checked("#perfil-bruno"), "escolher o Bruno troca o extrato e a URL")
    pg.focus("#perfil-bruno"); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(300)
    ok("perfil=carla" in pg.url and pg.evaluate("document.activeElement.id") == "perfil-carla", "seta do teclado troca de investidor e o foco permanece")
    if SHOTS: pg.screenshot(path="/tmp/extrato.png")
    # Simule
    pg.goto(B + "#/simule"); pg.wait_for_selector(".dica-cota")
    ok("1 cota custa US$ 10,00, cerca de R$ 51,00" in pg.inner_text(".dica-cota"), "Simule explica a cota e mostra o valor de 1 cota (US$ 10,00 ≈ R$ 51,00 no câmbio aplicado)")
    pg.fill("#c-cambio", "5,50"); pg.wait_for_timeout(200)
    ok("R$ 56,10" in pg.inner_text(".dica-cota"), "o valor da cota acompanha o câmbio digitado")
    if SHOTS: pg.screenshot(path="/tmp/simule.png")
    # Confiança
    pg.goto(B + "#/inicio"); pg.click("text=Por que confiar?"); pg.wait_for_selector(".razoes")
    t = pg.inner_text("main")
    ok("Por que confiar nos números" in t and "Por que confiar na plataforma" in t, "Confiança tem as duas partes")
    for termo in ["SHA", "livro", "id repetido", "pull request", "CSP"]:
        ok(termo not in pg.locator("main").evaluate("m => { const d = m.querySelector('details'); const c = m.cloneNode(true); c.querySelector('details')?.remove(); return c.innerText }"), f"sem termo técnico fora da área 'técnico': {termo}")
    if SHOTS: pg.screenshot(path="/tmp/confianca.png", full_page=True)
    # telas escondidas continuam existindo
    for rota, trecho in [("cofre", "Meu cofre"), ("privacidade", "Privacidade"), ("api", "Dados abertos")]:
        pg.goto(B + "#/" + rota); pg.wait_for_timeout(500)
        ok(trecho in pg.inner_text("main"), f"a tela '{rota}' continua existindo por endereço direto (só não aparece no menu)")
    pg.goto(B + "#/inicio"); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "sem rolagem lateral no celular (390px)")
    ok(not erros, f"console limpo {erros}")
    br.close()
print("\nTUDO CERTO" if not falhas else f"\n{len(falhas)} FALHA(S)")
sys.exit(1 if falhas else 0)
