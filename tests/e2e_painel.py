"""O extrato como painel (BI): clicar no gráfico, nos cartões e no período muda o que aparece; nada deixa de fechar."""
import sys, re
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 1100, "height": 900}, locale="pt-BR"); pg = c.new_page()
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e))); pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None)
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-12"); pg.wait_for_selector("#col-2025-04")
    pg.click("#col-2025-04"); pg.wait_for_timeout(200)
    ok("abril de 2025" in pg.inner_text("#h-cinco").lower() and "mes=2025-04" in pg.url, "clicar numa coluna do gráfico troca o mês em toda a página e na URL")
    ok("conciliação de abril de 2025" in pg.inner_text("main").lower().replace("reconciliação","conciliação"), "a conciliação também mudou para abril")
    # teclado
    pg.focus("#col-2025-06"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    ok("junho de 2025" in pg.inner_text("#h-cinco").lower() and pg.evaluate("document.activeElement.id") == "col-2025-06", "teclado: Enter numa coluna seleciona o mês e o foco continua nela")
    # anterior / próximo
    pg.click("#mes-ant"); pg.wait_for_timeout(200); ok("maio de 2025" in pg.inner_text("#h-cinco").lower(), "← Mês anterior")
    pg.click("#mes-seg"); pg.click("#mes-seg"); pg.wait_for_timeout(200); ok("julho de 2025" in pg.inner_text("#h-cinco").lower(), "Próximo mês →")
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-01"); pg.wait_for_selector("#mes-ant"); ok(pg.is_disabled("#mes-ant"), "em janeiro, 'Mês anterior' fica desligado")
    ok("Primeiro mês" in pg.inner_text(".cartoes.cinco"), "janeiro: avisa que não há mês anterior")
    # cartão -> série
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-08"); pg.wait_for_selector(".cartoes.cinco")
    pg.click("article:has-text('Quanto isso custou?') .ver-grafico"); pg.wait_for_timeout(200)
    ok(pg.input_value("#sel-serie") == "custos" and "serie=custos" in pg.url, "cartão 'Quanto isso custou?' leva o gráfico para Custos")
    ok(re.search(r"agosto de 2025: R\$ 49[,.]50", pg.inner_text(".leitura-mes")) is not None, "a leitura do mês bate com o cartão (R$ 49,50)")
    # período
    pg.locator("label:has-text('3 meses até aqui')").click(); pg.wait_for_timeout(200)
    ok("Somando 3 meses" in pg.inner_text("#h-per") and "Somando os 3 meses" in pg.inner_text("#h-comp + p"), "período de 3 meses muda o bloco somado e a composição")
    pg.locator("label:has-text('Só este mês')").click(); pg.wait_for_timeout(200)
    ok("Somando vários meses" in pg.inner_text("#h-per"), "'Só este mês' não duplica os cartões")
    # todas as séries desenham e respondem
    for k in ["resultado", "saldo", "colocou", "retirou", "custos", "cota", "dolar"]:
        pg.select_option("#sel-serie", k); pg.wait_for_timeout(120)
        ok(pg.locator("section[aria-labelledby=h-graf] .grafico .hit").count() == 12 and bool(pg.inner_text("section[aria-labelledby=h-graf] .leitura-mes")), f"gráfico '{k}': 12 colunas clicáveis e leitura do mês")
    # tudo fecha, em todos os perfis, meses e períodos
    ruins = []
    for perfil in ["ana", "bruno", "carla"]:
        for mes in ["2025-02", "2025-06", "2025-12"]:
            for per in ["mes", "tri", "ano"]:
                pg.goto(B + f"#/extrato?perfil={perfil}&mes={mes}&periodo={per}"); pg.wait_for_selector("#h-comp"); pg.wait_for_timeout(80)
                if pg.locator("main .caixa-erro").count() or "A soma fecha ao centavo" not in pg.inner_text("main"): ruins.append((perfil, mes, per))
    ok(not ruins, f"27 combinações perfil × mês × período: composição fecha sem erro {ruins[:3]}")
    # mercado: números do mês batem com as cotações
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-04"); pg.wait_for_selector("table.mercado")
    t = pg.inner_text("table.mercado")
    ok("US$ 9,80" in t and "US$ 9,60" in t and "R$ 5,30" in t and "R$ 5,20" in t, "tabela da cota e do dólar de abril confere com as cotações")
    # celular
    m = br.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="pt-BR"); q = m.new_page()
    for k in ["resultado", "cota"]:
        q.goto(B + f"#/extrato?perfil=carla&mes=2025-10&serie={k}&periodo=tri"); q.wait_for_selector("#h-graf"); q.wait_for_timeout(250)
        sw = q.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); ok(sw[0] <= sw[1], f"celular 390px, série {k}: sem rolagem lateral {sw}")
    q.goto(B + "#/extrato?perfil=carla&mes=2025-10"); q.wait_for_selector("#col-2025-03"); q.locator("#col-2025-03").dispatch_event("click"); q.wait_for_timeout(200)
    ok("março de 2025" in q.inner_text("#h-cinco").lower(), "celular: tocar numa coluna troca o mês")
    ok(not erros, f"console limpo {erros[:2]}")
    br.close()
print("\nTUDO CERTO" if not falhas else f"\nFALHAS: {falhas}"); sys.exit(1 if falhas else 0)
