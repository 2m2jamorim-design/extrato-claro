"""Estresse: entradas estranhas no Simule, endereços estranhos, todas as combinações de perfil × mês × visão e comparações sortidas.
Procura: erro de JavaScript, 'NaN', 'undefined', 'Infinity', '[object', rolagem lateral e tela vazia."""
import sys, random, re
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
RUIM = re.compile(r"NaN|undefined|Infinity|\[object|\bnull\b|\$\{")
random.seed(20261203)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 360, "height": 800}, locale="pt-BR"); pg = c.new_page()
    erros = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None)
    def limpo(rot):
        t = pg.inner_text("main")
        m = RUIM.search(t)
        if m: ok(False, f"{rot}: texto suspeito '{m.group(0)}' ... {t[max(0, m.start()-40):m.end()+40]!r}")
        return m is None
    # ---------- 1) Simule: valores estranhos
    pg.goto(B + "#/simule"); pg.wait_for_selector("#c-valor"); pg.wait_for_timeout(200)
    estranhos = ["", " ", "0", "-5", "abc", "1e5", "1,5,5", "10.200,00", "10200", "10 200", " 10200,5 ", "99999999999999999999", "99999999999999999999,99",
                 "10000000,00", "10000000,01", "0,001", "٣٠٠", "１０００", "1_000", "+500", ",50", "50,", "R$ 1.000,00", "1.000", "1.000.000", "1,000.50", "0x10", "Infinity", "NaN", "<b>5</b>", "'; DROP", "5%", "10200.", ".5", "00000010200", "1e400"]
    bons = 0
    for v in estranhos:
        pg.fill("#c-valor", v); pg.wait_for_timeout(40)
        t = pg.inner_text("main")
        resposta_ok = ("Você leva" in t) or pg.locator(".caixa-erro").count() > 0
        if not resposta_ok or RUIM.search(t): ok(False, f"Simule valor {v!r}: sem resposta clara ou texto suspeito")
        else: bons += 1
    ok(bons == len(estranhos), f"Simule: {len(estranhos)} valores estranhos no campo 'Quanto você envia' → sempre resposta clara ou erro em português ({bons}/{len(estranhos)})")
    pg.fill("#c-valor", "10200"); pg.wait_for_timeout(60)
    ok("197 cotas" in pg.inner_text("main"), "volta ao valor normal: 197 cotas")
    # ---------- 2) Simule difícil: cada campo com valores estranhos
    pg.click("input[name=nivel][value=dificil]"); pg.wait_for_timeout(100)
    outros = ["", "0", "-1", "abc", "1,5,5", "99999", "0,001", "1e3", "5,555", "100", "1000000"]
    totais = 0; bons = 0
    for campo in ["#c-cambio", "#c-desc", "#c-margem", "#c-tarifa", "#c-cota"]:
        orig = pg.input_value(campo)
        for v in outros:
            pg.fill(campo, v); pg.wait_for_timeout(30); totais += 1
            t = pg.inner_text("main")
            if (("Você leva" in t) or pg.locator(".caixa-erro").count() > 0) and not RUIM.search(t): bons += 1
            else: ok(False, f"Simule difícil {campo} = {v!r}: resposta confusa")
        pg.fill(campo, orig); pg.wait_for_timeout(30)
    ok(bons == totais, f"Simule difícil: {totais} combinações estranhas nos 5 campos → resposta clara ({bons}/{totais})")
    # taxa 100% e margem enorme: não pode dar cota negativa nem texto estranho
    pg.fill("#c-desc", "100"); pg.wait_for_timeout(60); t = pg.inner_text("main")
    ok(("Você leva" not in t or "Você leva 0" in t) and not RUIM.search(t) and pg.locator(".caixa-erro").count() > 0, "taxa de 100%: não compra nada e explica")
    pg.fill("#c-desc", "1"); pg.fill("#c-margem", "100000"); pg.wait_for_timeout(60); t = pg.inner_text("main")
    ok(not RUIM.search(t) and (pg.locator(".caixa-erro").count() > 0 or "Você leva" in t), "margem de 1000%: resposta clara")
    # ---------- 3) Endereços estranhos
    rotas = ["#/", "#", "#/xyz", "#/extrato?perfil=zzz", "#/extrato?mes=1999-01", "#/extrato?mes=abc&perfil=ana", "#/extrato?perfil=ana&mes=2025-04&visao=zzz&sel=nada",
             "#/extrato?visao=dia&sel=2025-02-30", "#/extrato?visao=quinzena&sel=2025-04-Q3", "#/extrato?perfil=ana&mes=2025-13", "#/simule?x=<script>", "#/confianca", "#/inicio/extra",
             "#/extrato?perfil=ana&mes=2025-04&visao=ano&sel=2025", "#/extrato?mes=2025-01&visao=semana&sel=2025-01-S9", "#/%E0%A4%A", "#//extrato", "#/EXTRATO"]
    bons = 0
    for r in rotas:
        pg.goto(B + r); pg.wait_for_timeout(250)
        t = pg.inner_text("main")
        if len(t.strip()) > 40 and not RUIM.search(t): bons += 1
        else: ok(False, f"endereço {r!r}: tela vazia ou com texto suspeito")
    ok(bons == len(rotas), f"{len(rotas)} endereços estranhos → sempre uma tela útil ({bons}/{len(rotas)})")
    # ---------- 4) Todas as combinações perfil × mês × visão
    meses = [f"2025-{m:02d}" for m in range(1, 13)]
    n = 0; ruins = 0; largura = 0
    for perfil in ["ana", "bruno", "carla"]:
        for mes in meses:
            pg.goto(B + f"#/extrato?perfil={perfil}&mes={mes}"); pg.wait_for_selector("#h-analise", timeout=8000); pg.wait_for_timeout(60)
            for v in ["dia", "semana", "quinzena", "mes", "ano"]:
                pg.click(f"label:has(#visao-{v})"); pg.wait_for_timeout(40)
                n += 1
                t = pg.inner_text("main")
                if RUIM.search(t) or "A conta fecha" not in pg.inner_text("#conta-periodo") if pg.locator("#conta-periodo").count() else True:
                    ruins += 1; print("    ruim:", perfil, mes, v)
                if pg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1"): largura += 1; print("    largura:", perfil, mes, v)
    ok(ruins == 0, f"{n} combinações perfil × mês × visão: sem texto suspeito e a conta de cada período fecha (ruins: {ruins})")
    ok(largura == 0, f"{n} combinações a 360 px: sem rolagem lateral (com problema: {largura})")
    # ---------- 5) Comparações sortidas
    bons = 0; tot = 0
    for _ in range(40):
        perfil = random.choice(["ana", "bruno", "carla"]); mes = random.choice(meses); v = random.choice(["semana", "quinzena", "mes"])
        pg.goto(B + f"#/extrato?perfil={perfil}&mes={mes}"); pg.wait_for_selector("#h-analise"); pg.click(f"label:has(#visao-{v})"); pg.wait_for_timeout(60)
        if pg.locator("#sel-a").count() == 0: continue
        opcoes = pg.eval_on_selector_all("#sel-a option", "o => o.map(x => x.value)")
        a, b = random.sample(opcoes, 2) if len(opcoes) >= 2 else (opcoes[0], opcoes[0])
        pg.select_option("#sel-a", a); pg.select_option("#sel-b", b); pg.wait_for_timeout(60); tot += 1
        t = pg.inner_text("#comparacao") if pg.locator("#comparacao").count() else pg.inner_text("main")
        conf = re.search(r"Conferência: .* = ", t)
        if not RUIM.search(t) and (conf or "diferentes" in t): bons += 1
        else: print("    comparação ruim:", perfil, mes, v, a, b)
    ok(tot > 20 and bons == tot, f"{tot} comparações sorteadas: sem texto suspeito e com a conferência das parcelas ({bons}/{tot})")
    ok(not erros, f"nenhum erro de JavaScript ou aviso no console em todo o roteiro ({len(erros)} ocorrências)" + ("" if not erros else " — " + "; ".join(erros[:3])))
    br.close()
print("\nTUDO CERTO" if not falhas else f"\n{len(falhas)} FALHA(S)")
sys.exit(1 if falhas else 0)
