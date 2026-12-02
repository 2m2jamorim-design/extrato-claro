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
    # telas guardadas: fora da vista para quem usa, só abrem em modo extras
    for rota, trecho in [("cofre", "Meu cofre"), ("privacidade", "Privacidade"), ("api", "Dados abertos")]:
        pg.goto(B + "#/inicio"); pg.goto(B + "#/" + rota); pg.wait_for_timeout(500)
        ok(pg.url.endswith("#/inicio") and "Tire suas dúvidas" in pg.inner_text("main"), f"'{rota}' não aparece: o endereço direto leva ao Início")
    pg.goto(B + "#/cofre?extras=1"); pg.wait_for_timeout(500)
    ok("Meu cofre" in pg.inner_text("main"), "com ?extras=1 (uso de quem desenvolve) a tela guardada ainda abre: o código não foi excluído")
    pg.evaluate("sessionStorage.removeItem('saldo_extras')")
    # ---- bonequinhos ----
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-12"); pg.wait_for_selector(".fala-linha .boneco-btn")
    n = pg.locator(".ajuda-btn .boneco-duvida").count(); ok(n >= 5, f"os pontos de interrogação viraram o boneco da dúvida ({n} no extrato)")
    pg.locator(".ajuda-btn").nth(0).click(); pg.locator(".ajuda-btn").nth(1).click(); pg.wait_for_timeout(100)
    ok(pg.locator(".boneco-btn[aria-expanded=true]").count() == 1, "abrir uma fala fecha a outra: nunca ficam duas abertas, uma sobre a outra")
    pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(300)
    ok(pg.locator(".boneco-btn[aria-expanded=true]").count() == 1 and pg.locator(".balao:visible").count() == 1, "o boneco do gráfico fecha a fala do boneco da dúvida e abre a sua")
    t = pg.inner_text(".balao:visible"); ok("O maior valor foi em" in t and "Somando os" in t, "o boneco do gráfico explica os números do gráfico atual")
    geo = pg.evaluate("""() => { const b = document.querySelector('.balao:not([hidden])'); const r = b.getBoundingClientRect(); const l = b.previousElementSibling.getBoundingClientRect(); const nx = b.parentElement.nextElementSibling.getBoundingClientRect(); return { abaixoDoBoneco: r.top >= l.bottom - 1, proximoDepois: nx.top >= r.bottom - 1, pos: getComputedStyle(b).position }; }""")
    ok(geo["abaixoDoBoneco"] and geo["proximoDepois"] and geo["pos"] == "relative", f"a fala fica no fluxo da página, abaixo do boneco e acima do resto: nada fica por cima de nada {geo}")
    pg.select_option("#sel-serie", "cota"); pg.wait_for_timeout(200); pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(200)
    ok("preço de uma cota" in pg.inner_text(".balao:visible"), "trocar o gráfico muda a explicação do boneco")
    pg.keyboard.press("Escape"); ok(pg.locator(".balao:visible").count() == 0, "Esc fecha a fala")
    pg.goto(B + "#/simule"); pg.wait_for_selector(".fala-linha .boneco-btn"); pg.fill("#c-valor", "300,00"); pg.wait_for_timeout(200)
    pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(200)
    t = pg.inner_text(".balao:visible"); ok("Não está boa: custo alto" in t and "Com o dobro" in t and "não é recomendação" in t, "boneco do dinheiro: R$ 300,00 = custo alto, mostra o que melhora e avisa que não é recomendação")
    pg.fill("#c-valor", "10.200,00"); pg.wait_for_timeout(200); pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(200)
    ok("Está boa: custo baixo" in pg.inner_text(".balao:visible"), "boneco do dinheiro: R$ 10.200,00 = custo baixo")
    # humor: a cara do boneco acompanha o que ele diz
    pg.fill("#c-valor", "300,00"); pg.wait_for_timeout(200); pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelector('.fala-linha .boneco').classList.contains('humor-triste')") and pg.evaluate("+getComputedStyle(document.querySelector('.fala-linha .boca-triste')).opacity") == 1, "custo alto: o boneco fica preocupado (boca triste, gota de suor)")
    pg.locator(".fala-linha .boneco-btn").first.click(); ok(not pg.evaluate("[...document.querySelector('.fala-linha .boneco').classList].some(c => c.startsWith('humor-'))"), "ao fechar a fala, a cara volta ao normal")
    pg.fill("#c-valor", "10.200,00"); pg.wait_for_timeout(200); pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelector('.fala-linha .boneco').classList.contains('humor-feliz')") and pg.evaluate("+getComputedStyle(document.querySelector('.fala-linha .olhos-cifrao')).opacity") == 1, "custo baixo: o boneco fica feliz (olhos de cifrão)")
    # entrada com 'pop' e some/aparece (puff) ao estilo dos emoticons do MSN
    pg.goto(B + "#/inicio"); pg.goto(B + "#/simule"); pg.wait_for_selector(".fala-linha .boneco"); pg.locator(".fala-linha").first.evaluate("e => e.scrollIntoView({block:'center'})"); pg.wait_for_timeout(250)
    ok(pg.evaluate("document.querySelector('.fala-linha .boneco').getAnimations({subtree:true}).length") > 0, "ao entrar na tela, o boneco aparece com um 'pop' animado")
    pg.wait_for_timeout(1500)
    pg.evaluate("import('./src/bonecos.js').then(m => { window.__p = m.tocar(document.querySelector('.fala-linha .boneco'), 'puff'); })")
    ops = []
    for _ in range(14):
        pg.wait_for_timeout(120); ops.append(pg.evaluate("+getComputedStyle(document.querySelector('.fala-linha .boneco')).opacity"))
    ok(min(ops) < 0.3 and ops[-1] == 1, f"o boneco some e reaparece (opacidade mínima {min(ops):.2f}, no fim {ops[-1]})")
    ok(pg.evaluate("document.querySelector('.fala-linha .boneco').closest('button').getBoundingClientRect().height") > 40, "durante o some/aparece o botão continua no lugar (a página não pula)")
    # movimento sob controle: com 'reduzir movimento' tudo fica parado e visível
    c2 = br.new_context(viewport={"width": 390, "height": 800}, locale="pt-BR", reduced_motion="reduce"); q = c2.new_page(); q.goto(B + "#/simule"); q.wait_for_selector(".boneco")
    q.locator(".fala-linha").first.evaluate("e => e.scrollIntoView({block:'center'})"); q.wait_for_timeout(1500)
    ok(q.evaluate("document.querySelector('.fala-linha .boneco').getAnimations({subtree:true}).length") == 0 and q.evaluate("getComputedStyle(document.querySelector('.fala-linha .boneco')).opacity") == "1", "com 'reduzir movimento' ligado, os bonecos ficam parados e visíveis")
    q.locator(".fala-linha .boneco-btn").first.click(); q.wait_for_timeout(300)
    ok(q.evaluate("document.querySelector('.fala-linha .boneco').getAnimations({subtree:true}).length") == 0 and q.locator(".balao:visible").count() == 1, "com 'reduzir movimento', tocar abre a fala sem animação")
    q.close(); c2.close()
    pg.goto(B + "#/inicio"); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "sem rolagem lateral no celular (390px)")
    ok(not erros, f"console limpo {erros}")
    br.close()
print("\nTUDO CERTO" if not falhas else f"\n{len(falhas)} FALHA(S)")
sys.exit(1 if falhas else 0)
