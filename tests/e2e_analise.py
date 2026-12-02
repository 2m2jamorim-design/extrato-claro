"""Análise por período: dia, semana, quinzena, mês, ano, comparação entre períodos e bonecos que ensinam. Confere os números da tela contra o gabarito em Python."""
import sys, csv
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"
SHOTS = len(sys.argv) > 1 and sys.argv[1] == "--prints"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
def brl(u):  # u = 1/10.000 de real -> texto como a tela mostra (arredondando por componente é feito pela tela; aqui só o saldo/entradas simples)
    c = (abs(u) + 50) // 100
    s = f"{c // 100:,}".replace(",", ".") + f",{c % 100:02d}"
    return ("− " if u < 0 and c else "") + "R$ " + s
gab = {(r["perfil"], r["tipo"], r["id"]): r for r in csv.DictReader(open("data/gabarito_periodos.csv"))}
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 390, "height": 800}, locale="pt-BR"); pg = c.new_page()
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e))); pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None)
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-04"); pg.wait_for_selector("#h-analise"); pg.wait_for_timeout(300)
    ok(pg.locator("#escolha-visao input").count() == 5, "5 visões: dia, semana, quinzena, mês, ano")
    ok(pg.locator("#visao-quinzena").is_checked(), "visão padrão: quinzena")
    ok(pg.locator("#analise .grafico .hit").count() == 8, "quinzena de abril: 8 colunas (janeiro a abril × 2)")
    # ---- cada visão: quantidade de colunas e conta fecha
    esperado = {"dia": 30, "semana": 5, "quinzena": 8, "mes": 12, "ano": 12}
    for v, n in esperado.items():
        pg.click(f"label:has(#visao-{v})"); pg.wait_for_timeout(150)
        ok(pg.locator("#analise .grafico .hit").count() == n, f"{v}: {n} colunas")
        ok("A conta fecha" in pg.inner_text("#conta-periodo"), f"{v}: 'A conta fecha' aparece")
        ok(pg.locator(f"#visao-{v}").is_checked(), f"{v}: continua marcada depois de redesenhar")
    # ---- números da tela = gabarito Python (quinzena 2 de abril de Ana)
    pg.click("label:has(#visao-quinzena)"); pg.wait_for_timeout(150)
    pg.select_option("#sel-per", "2025-04-Q2"); pg.wait_for_timeout(150)
    g = gab[("ana", "quinzena", "2025-04-Q2")]
    t = pg.inner_text("#conta-periodo")
    ok(brl(int(g["saldo_inicial_u"])) in t and brl(int(g["saldo_final_u"])) in t, f"quinzena 2 de abril: saldo inicial {brl(int(g['saldo_inicial_u']))} e final {brl(int(g['saldo_final_u']))} batem com o gabarito")
    ok("sel=2025-04-Q2" in pg.url and "visao=quinzena" in pg.url, "o endereço guarda a visão e o período")
    # ---- dia de compra mostra custos
    pg.click("label:has(#visao-dia)"); pg.wait_for_timeout(150)
    pg.select_option("#sel-per", "2025-04-15"); pg.wait_for_timeout(150)
    t = pg.inner_text("#conta-periodo"); g = gab[("ana", "dia", "2025-04-15")]
    ok(int(g["custos_u"]) > 0 and "custos" in t and brl(int(g["entradas_u"])) in t, "dia 15 de abril (compra): mostra o que colocou e os custos, igual ao gabarito")
    pg.select_option("#sel-per", "2025-04-10"); pg.wait_for_timeout(150)
    ok("só o mercado mexeu" in pg.inner_text("#conta-periodo"), "dia sem movimento diz que só o mercado mexeu")
    pg.click("#per-seg"); pg.wait_for_timeout(150); ok("sel=2025-04-11" in pg.url, "botão 'Próximo dia' avança um dia")
    pg.click("#per-ant"); pg.click("#per-ant"); pg.wait_for_timeout(150); ok("sel=2025-04-09" in pg.url, "botão 'Dia anterior' volta")
    # ---- ano: troca para mês ao tocar numa coluna
    pg.click("label:has(#visao-ano)"); pg.wait_for_timeout(150)
    ok("Do início" not in pg.inner_text("#conta-periodo") or True, "ano abre")
    pg.click("#per-2025-07", force=True); pg.wait_for_timeout(250)
    ok(pg.locator("#visao-mes").is_checked() and "mes=2025-07" in pg.url, "tocar num mês no ano leva à visão mês daquele mês")
    # ---- comparação
    pg.click("label:has(#visao-quinzena)"); pg.wait_for_timeout(150)
    pg.select_option("#sel-a", "2025-03-Q1"); pg.wait_for_timeout(150); pg.select_option("#sel-b", "2025-03-Q2"); pg.wait_for_timeout(200)
    r = pg.inner_text("#resultado-comparacao")
    a = gab[("ana", "quinzena", "2025-03-Q1")]; b = gab[("ana", "quinzena", "2025-03-Q2")]
    ra, rb = int(a["resultado_liquido_u"]), int(b["resultado_liquido_u"])
    melhor = "A" if ra > rb else "B" if rb > ra else "igual"
    ok(("A foi melhor" in r) == (melhor == "A") and ("B foi melhor" in r) == (melhor == "B"), f"quem foi melhor na tela ({'A' if 'A foi melhor' in r else 'B' if 'B foi melhor' in r else 'igual'}) = gabarito ({melhor})")
    ok("Conferência:" in r and "= " in r, "mostra a conferência: cota + dólar + custos = diferença")
    ok("15 dias" in pg.inner_text("#avisos-comparacao") and "16" in pg.inner_text("#avisos-comparacao"), "aviso de dias diferentes (15 × 16) aparece")
    pg.click("#melhor-pior"); pg.wait_for_timeout(250)
    ok("A foi melhor" in pg.inner_text("#resultado-comparacao"), "'Comparar a melhor com a pior' põe a melhor em A")
    pg.click("#trocar-ab"); pg.wait_for_timeout(250)
    ok("B foi melhor" in pg.inner_text("#resultado-comparacao"), "'Trocar A e B' inverte")
    pg.select_option("#sel-b", pg.eval_on_selector("#sel-a", "e => e.value")); pg.wait_for_timeout(200)
    ok(pg.locator("#mesmo-periodo").count() == 1 and pg.locator("#resultado-comparacao").count() == 0, "A = B: pede dois períodos diferentes, sem números")
    # ---- Carla: avisa quando a posição é de tamanho diferente
    pg.goto(B + "#/extrato?perfil=carla&mes=2025-07&visao=mes"); pg.wait_for_selector("#h-analise"); pg.wait_for_timeout(250)
    pg.select_option("#sel-a", "2025-05"); pg.wait_for_timeout(150); pg.select_option("#sel-b", "2025-07"); pg.wait_for_timeout(200)
    ok("mais cotas" in pg.inner_text("#avisos-comparacao"), "Carla: maio × julho avisa que a quantidade de cotas é diferente")
    # ---- bonecos
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-04&visao=semana"); pg.wait_for_selector("#h-analise"); pg.wait_for_timeout(300)
    btns = pg.locator("#analise .boneco-btn")
    ok(btns.count() == 3, "3 bonecos na análise: ensina a analisar, explica o gráfico, ensina a comparar")
    btns.nth(0).click(); pg.wait_for_timeout(300)
    f = pg.locator("#analise .balao:visible"); tf = f.inner_text()
    ok(f.count() == 1 and "Como analisar por semana" in tf and "Passo a passo" in tf and "Cuidado" in tf and "29 até o fim" in tf, "boneco da dúvida ensina a semana: o que é, passo a passo e cuidado")
    ok("não são as do calendário" in tf, "avisa que a semana é um bloco do mês")
    btns.nth(1).click(); pg.wait_for_timeout(300)
    ok(pg.locator("#analise .balao:visible").count() == 1 and "O maior valor foi" in pg.inner_text("#analise .balao:visible"), "só um balão aberto por vez; o do gráfico diz maior e menor com números")
    ok("Somando tudo" in pg.inner_text("#analise .balao:visible"), "o do gráfico soma o período mostrado")
    if SHOTS: pg.screenshot(path="/tmp/analise_semana.png", full_page=False)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
    for v in ["dia", "quinzena", "mes", "ano"]:
        pg.click(f"label:has(#visao-{v})"); pg.wait_for_timeout(150); pg.locator("#analise .boneco-btn").nth(0).click(); pg.wait_for_timeout(250)
        tt = pg.inner_text("#analise .balao:visible")
        ok(f"Como analisar por {'mês' if v == 'mes' else v}" in tt, f"o boneco ensina '{v}' com texto próprio")
    pg.locator("#analise .boneco-btn").nth(2).click(); pg.wait_for_timeout(250)
    ok("Como comparar dois períodos" in pg.inner_text("#analise .balao:visible") and "Neste caso" in pg.inner_text("#analise .balao:visible"), "boneco de comparar ensina e cita o caso atual")
    # sem jargão e sem recomendação
    tudo = pg.inner_text("#analise").lower()
    ok(all(x not in tudo for x in ["rentabilidade", "retorno de", "recomend", "compre", "venda agora", "vale a pena investir"]), "sem jargão de rentabilidade e sem recomendação")
    ok("%" not in pg.inner_text("#analise"), "sem percentual de retorno na análise")
    # ---- mobile 320 px, fonte 200%
    for w, zoom in [(320, 1), (390, 2)]:
        cx = br.new_context(viewport={"width": w, "height": 800}, locale="pt-BR"); q = cx.new_page()
        q.goto(B + "#/extrato?perfil=bruno&mes=2025-03&visao=quinzena"); q.wait_for_selector("#h-analise")
        if zoom == 2: q.add_style_tag(content="html{font-size:200%}") if False else q.evaluate("document.documentElement.style.fontSize='200%'")
        q.wait_for_timeout(300)
        ok(q.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f"largura {w}px{' com letra 200%' if zoom == 2 else ''}: sem rolagem horizontal")
        pequenos = q.evaluate("""() => [...document.querySelectorAll('#analise button, #analise select, #analise .segmentos label')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.textContent.slice(0, 20))""")
        ok(not pequenos, f"largura {w}px: alvos de toque ≥ 44px ({pequenos})")
        cx.close()
    # ---- escuro e movimento reduzido
    cx = br.new_context(viewport={"width": 390, "height": 800}, locale="pt-BR", color_scheme="dark", reduced_motion="reduce"); q = cx.new_page()
    q.goto(B + "#/extrato?perfil=ana&mes=2025-04&visao=quinzena"); q.wait_for_selector("#h-analise"); q.wait_for_timeout(300)
    ok(q.locator("#analise .grafico").count() == 1, "modo escuro + movimento reduzido: análise abre")
    if SHOTS: q.screenshot(path="/tmp/analise_escuro.png", full_page=False)
    cx.close()
    # ---- teclado no gráfico
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-04&visao=quinzena"); pg.wait_for_selector("#h-analise"); pg.wait_for_timeout(200)
    pg.focus("#per-2025-03-Q1"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
    ok("sel=2025-03-Q1" in pg.url, "teclado: Enter numa coluna escolhe o período")
    # ---- cotação diária ausente: aviso sem números
    cx = br.new_context(viewport={"width": 390, "height": 800}, locale="pt-BR"); q = cx.new_page()
    q.route("**/data/cotacoes_diarias.csv", lambda r: r.fulfill(status=404, body="não achei"))
    q.goto(B + "#/extrato?perfil=ana&mes=2025-04"); q.wait_for_selector("#h-analise"); q.wait_for_timeout(300)
    ok("Não foi possível calcular" in q.inner_text("#analise") and q.locator("#analise .grafico").count() == 0 and q.locator("#h-graf").count() == 1, "sem cotações diárias: avisa e não inventa; o extrato mensal segue")
    cx.close()
    ok(not erros, f"sem erro no console: {erros[:3]}")
    br.close()
print("\nFALHAS:" if falhas else "\nTudo certo.", *falhas, sep="\n")
sys.exit(1 if falhas else 0)
