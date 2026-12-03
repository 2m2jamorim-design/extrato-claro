"""Modo dia/noite, tamanho da letra (A− / A+), visual arredondado e ajudante que aparece no canto da tela a cada 1–2 minutos."""
import sys
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"
SHOTS = len(sys.argv) > 1 and sys.argv[1] == "--prints"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
LUM = """(c) => { const m = c.match(/[\\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); }"""
def contraste(pg, sel):
    return pg.evaluate("""([sel, lum]) => { const L = eval(lum); const e = document.querySelector(sel); const cs = getComputedStyle(e);
      let bg = null, x = e; while (x) { const b = getComputedStyle(x).backgroundColor; if (b && !/rgba\\(.*, 0\\)|transparent/.test(b)) { bg = b; break; } x = x.parentElement; }
      const a = L(cs.color), b = L(bg || 'rgb(255,255,255)'); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }""", [sel, LUM])
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    erros = []
    def novo(**kw):
        c = br.new_context(locale="pt-BR", **({"viewport": {"width": 390, "height": 800}} | kw)); pg = c.new_page()
        pg.on("pageerror", lambda e: erros.append(str(e))); pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None)
        return c, pg
    # ---------- modo dia / noite ----------
    c, pg = novo(color_scheme="light")
    pg.goto(B + "#/inicio"); pg.wait_for_selector("#btn-tema")
    ok(pg.evaluate("document.documentElement.dataset.tema") == "claro" and "Modo noite" in pg.text_content("#btn-tema"), "aparelho claro: começa no modo dia e o botão oferece 'Modo noite'")
    bg_claro = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    pg.click("#btn-tema"); pg.wait_for_timeout(150)
    bg_escuro = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    ok(pg.evaluate("document.documentElement.dataset.tema") == "escuro" and bg_claro != bg_escuro and "Modo dia" in pg.text_content("#btn-tema"), f"clicar liga o modo noite: fundo {bg_claro} → {bg_escuro}, e o botão passa a oferecer 'Modo dia'")
    ok(pg.evaluate("localStorage.getItem('saldo_tema')") == "escuro", "a escolha fica guardada neste aparelho")
    pg.reload(); pg.wait_for_selector("#btn-tema")
    ok(pg.evaluate("document.documentElement.dataset.tema") == "escuro", "ao recarregar, continua no modo noite")
    for rota, sel in [("#/inicio", ".ajudante-nome"), ("#/extrato", ".leitura-mes"), ("#/simule", ".dica-cota")]:
        pg.goto(B + rota); pg.wait_for_selector(sel); pg.wait_for_timeout(200)
        ok(contraste(pg, "#btn-tema") >= 4.5 and contraste(pg, "#nivel-letra") >= 4.5 and contraste(pg, ".topo nav a[aria-current=page]") >= 4.5, f"modo noite {rota}: contraste dos botões do topo ≥ 4,5")
    pg.click("#btn-tema"); pg.wait_for_timeout(100)
    ok(pg.evaluate("document.documentElement.dataset.tema") == "claro" and contraste(pg, "#nivel-letra") >= 4.5 and contraste(pg, "#btn-tema") >= 4.5, "voltar ao modo dia funciona e o contraste continua bom")
    c.close()
    c, pg = novo(color_scheme="dark")
    pg.goto(B + "#/inicio"); pg.wait_for_selector("#btn-tema")
    ok(pg.evaluate("document.documentElement.dataset.tema") == "escuro", "aparelho escuro: começa no modo noite")
    pg.click("#btn-tema"); pg.wait_for_timeout(100)
    ok(pg.evaluate("document.documentElement.dataset.tema") == "claro" and pg.evaluate("getComputedStyle(document.body).backgroundColor") == bg_claro, "mesmo com o aparelho escuro, a pessoa pode escolher o modo dia")
    pg.reload(); pg.wait_for_selector("#btn-tema"); ok(pg.evaluate("document.documentElement.dataset.tema") == "claro", "a escolha manual vale mais que a do aparelho")
    c.close()
    # ---------- tamanho da letra ----------
    c, pg = novo()
    pg.goto(B + "#/extrato"); pg.wait_for_selector("#btn-letra-mais")
    px = lambda: pg.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    p0 = px(); ok(pg.inner_text("#nivel-letra") == "Letra 100%", f"começa em 'Letra 100%' ({p0:.1f}px)")
    pg.click("#btn-letra-mais"); pg.wait_for_timeout(100); p1 = px()
    ok(p1 > p0 and pg.inner_text("#nivel-letra") == "Letra 115%", f"A+ aumenta a letra ({p0:.1f} → {p1:.1f}px) e mostra o nível")
    pg.click("#btn-letra-menos"); pg.click("#btn-letra-menos"); pg.wait_for_timeout(100)
    ok(px() < p0 and pg.is_disabled("#btn-letra-menos"), "A− diminui, e o botão desliga no menor tamanho")
    for _ in range(5): pg.click("#btn-letra-mais")
    ok(pg.is_disabled("#btn-letra-mais") and pg.inner_text("#nivel-letra") == "Letra 175%", "A+ desliga no maior tamanho (175%)")
    ok(pg.evaluate("localStorage.getItem('saldo_escala')") == "1.75", "o tamanho fica guardado neste aparelho")
    pg.reload(); pg.wait_for_selector("#btn-letra-mais"); ok(pg.inner_text("#nivel-letra") == "Letra 175%", "ao recarregar, mantém o tamanho da letra")
    c.close()
    for w in (320, 390):
        c, pg = novo(viewport={"width": w, "height": 800})
        pg.goto(B + "#/inicio"); pg.wait_for_selector("#btn-letra-mais")
        for _ in range(4): pg.click("#btn-letra-mais")
        for rota in ["#/inicio", "#/extrato?perfil=ana&mes=2025-04", "#/simule", "#/confianca"]:
            pg.goto(B + rota); pg.wait_for_selector("main h1"); pg.wait_for_timeout(250)
            ok(pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"{w}px com letra 175%: {rota.split('?')[0]} sem rolagem lateral")
        c.close()
    # ---------- alvos de toque ----------
    c, pg = novo()
    pg.goto(B + "#/extrato"); pg.wait_for_selector("#sel-perfil")
    pequenos = pg.evaluate("""() => [...document.querySelectorAll('.topo a, .ajuste, #sel-perfil, #sel-mes')].filter(e => e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5).map(e => e.id || e.textContent)""")
    ok(not pequenos, f"menu, A−/A+, modo noite e filtros têm pelo menos 44 px ({pequenos})")
    # ---------- visual arredondado ----------
    r = pg.evaluate("""() => ({ secao: parseFloat(getComputedStyle(document.querySelector('main section')).borderTopLeftRadius), cartao: parseFloat(getComputedStyle(document.querySelector('.cartao')).borderTopLeftRadius), tabela: parseFloat(getComputedStyle(document.querySelector('table')).borderTopLeftRadius), campo: parseFloat(getComputedStyle(document.querySelector('#sel-perfil')).borderTopLeftRadius), topo: parseFloat(getComputedStyle(document.querySelector('.topo')).borderBottomLeftRadius) })""")
    ok(all(v >= 12 for v in r.values()), f"cartões, tabelas, campos e o cabeçalho têm cantos arredondados: {r}")
    c.close()
    # ---------- ajudante do canto (relógio simulado) ----------
    def com_relogio(rota, **kw):
        c, pg = novo(**kw); pg.clock.install(); pg.goto(B + rota); pg.wait_for_selector("main h1"); pg.wait_for_timeout(300); return c, pg
    pergunta = lambda pg: pg.locator("#ajudante-pergunta").count() == 1
    balao_vazio = lambda pg: pg.locator("#ajudante-balao").is_hidden()
    c, pg = com_relogio("#/extrato?perfil=ana&mes=2025-04")
    ok(pg.locator("#ajudante-boneco").is_visible() and "Ajuda" in pg.inner_text("#ajudante"), "o botão 'Ajuda' com o bonequinho já está no canto, sem esperar (também no celular)")
    ok(balao_vazio(pg), "a pergunta ainda não apareceu")
    pg.clock.fast_forward(8_000); pg.wait_for_timeout(100); ok(not pergunta(pg), "nem antes de uns 12 segundos")
    foco_antes = pg.evaluate("document.activeElement.tagName")
    pg.clock.fast_forward(6_000); pg.wait_for_timeout(500)
    ok(pergunta(pg) and "Está precisando de ajuda?" in pg.inner_text("#ajudante"), "a primeira pergunta aparece uns 12 segundos depois de a pessoa chegar")
    ok(pg.evaluate("document.activeElement.tagName") == foco_antes, "ele aparece sem roubar o foco de quem está lendo")
    g = pg.evaluate("(() => { const r = document.querySelector('#ajudante').getBoundingClientRect(); return { dir: innerWidth - r.right, baixo: innerHeight - r.bottom, w: r.width, h: r.height }; })()")
    ok(0 <= g["dir"] < 40 and 0 <= g["baixo"] < 40 and g["w"] <= 390 - 8, f"fica no canto inferior direito, dentro da tela {g}")
    if SHOTS: pg.screenshot(path="/tmp/ajudante1.png")
    ok(pg.locator("#ajudante-sim").count() == 1 and pg.locator("#ajudante-nao").count() == 1, "oferece 'Sim, preciso' e 'Agora não'")
    pg.click("#ajudante-sim"); pg.wait_for_timeout(200)
    ops = [x.inner_text() for x in pg.locator(".ajudante-opcao").all()]
    ok(len(ops) == 5 and "Ver como ler o gráfico" in ops, f"ao aceitar, mostra as opções de ajuda do extrato: {ops}")
    ok(pg.evaluate("document.activeElement.id") == "ajudante-titulo", "o foco vai para o título das opções (leitor de tela acompanha)")
    if SHOTS: pg.screenshot(path="/tmp/ajudante2.png")
    pg.click("text=Ver como ler o gráfico"); pg.wait_for_timeout(900)
    ok(pg.locator("#doll-grafico .boneco-btn[aria-expanded=true]").count() == 1, "escolher uma opção leva ao gráfico e abre a explicação do boneco")
    ok(pg.locator("#doll-grafico .balao:visible").count() == 1 and pg.evaluate("document.querySelector('#h-graf').getBoundingClientRect().top") < 400, "a seção do gráfico fica à vista")
    ok(balao_vazio(pg) and pg.locator("#ajudante-boneco").is_visible(), "o balão some depois de ajudar, mas o botão 'Ajuda' continua no canto")
    pg.clock.fast_forward(125_000); pg.wait_for_timeout(500)
    ok(not pergunta(pg), "enquanto uma explicação de boneco está aberta, ele não interrompe")
    pg.keyboard.press("Escape"); pg.clock.fast_forward(15_000); pg.wait_for_timeout(400)
    ok(pergunta(pg), "com a explicação fechada, ele volta no próximo ciclo")
    pg.click("#ajudante-nao"); pg.wait_for_timeout(300); ok(balao_vazio(pg), "'Agora não' fecha a pergunta")
    pg.clock.fast_forward(125_000); pg.wait_for_timeout(400); ok(pergunta(pg), "'Agora não' não desliga: ele pergunta de novo no ciclo seguinte (1 a 2 minutos)")
    pg.clock.fast_forward(41_000); pg.wait_for_timeout(300); ok(balao_vazio(pg) and pg.locator("#ajudante-boneco").is_visible(), "se ninguém responde, a pergunta some sozinha (~40 s) e o botão fica")
    pg.focus("#ajudante-boneco"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
    ok(pg.locator(".ajudante-opcao").count() == 5, "tocar no botão 'Ajuda' abre as opções na hora (teclado: Enter)")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300); ok(balao_vazio(pg), "Esc fecha o balão")
    pg.click("#ajudante-boneco"); pg.wait_for_timeout(150); pg.click("#ajudante-nunca"); pg.wait_for_timeout(300)
    ok(balao_vazio(pg), "'Não perguntar mais' fecha")
    pg.clock.fast_forward(400_000); pg.wait_for_timeout(400); ok(balao_vazio(pg) and pg.locator("#ajudante-boneco").is_visible(), "ele não pergunta mais nesta visita, mas o botão 'Ajuda' continua")
    pg.goto(B + "#/simule"); pg.wait_for_timeout(300); pg.clock.fast_forward(400_000); pg.wait_for_timeout(300)
    ok(balao_vazio(pg) and pg.locator("#ajudante-boneco").is_visible(), "vale também no Simule")
    c.close()
    # Simule: digitando ele espera; parado com o cursor no campo (como no celular) ele aparece
    c, pg = com_relogio("#/simule")
    pg.click("#c-valor"); pg.clock.fast_forward(11_000); pg.fill("#c-valor", "5000"); pg.clock.fast_forward(1_500); pg.wait_for_timeout(300)
    ok(not pergunta(pg), "enquanto a pessoa está digitando (teclas há poucos segundos), ele espera")
    pg.clock.fast_forward(12_000); pg.wait_for_timeout(400)
    ok(pergunta(pg), "com o cursor parado no campo (teclado do celular ainda aberto), ele aparece depois de uns segundos sem digitar")
    pg.click("#ajudante-sim"); pg.wait_for_timeout(200)
    ops = [x.inner_text() for x in pg.locator(".ajudante-opcao").all()]
    ok(ops == ["Saber o que é uma cota", "Entender cada campo da simulação", "Mudar o valor que eu envio", "Saber se a minha simulação está boa", "Ver para onde foi cada real"], f"opções do Simule: {ops}")
    pg.click("text=Entender cada campo da simulação"); pg.wait_for_timeout(700)
    ok(pg.locator(".campo .ajuda-painel:visible").count() == 1, "a opção abre o bonequinho do primeiro campo")
    pg.keyboard.press("Escape")
    pg.click("#ajudante-boneco"); pg.wait_for_timeout(150); pg.click("text=Saber se a minha simulação está boa"); pg.wait_for_timeout(900)
    ok(pg.locator(".fala-bloco .balao:visible").count() == 1 and "custo" in pg.inner_text(".fala-bloco .balao:visible"), "a opção abre o boneco do dinheiro, que avalia a simulação")
    c.close()
    # Início e outras telas: sem ajudante
    c, pg = com_relogio("#/inicio")
    pg.clock.fast_forward(400_000); pg.wait_for_timeout(300); ok(pg.locator("#ajudante").count() == 0, "no Início não aparece (só no Extrato e no Simule)")
    pg.goto(B + "#/extrato"); pg.wait_for_selector("main h1"); pg.goto(B + "#/confianca"); pg.wait_for_selector(".razoes"); pg.clock.fast_forward(400_000); pg.wait_for_timeout(300)
    ok(pg.locator("#ajudante").count() == 0, "trocar de tela tira o ajudante da tela anterior")
    c.close()
    # celular pequeno, letra grande: não cobre a tela
    c, pg = com_relogio("#/extrato?perfil=ana&mes=2025-04", viewport={"width": 320, "height": 640})
    for _ in range(4): pg.click("#btn-letra-mais")
    pg.clock.fast_forward(15_000); pg.wait_for_timeout(500); pg.click("#ajudante-sim"); pg.wait_for_timeout(300)
    g = pg.evaluate("(() => { const r = document.querySelector('#ajudante').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight, rolagem: document.documentElement.scrollWidth > innerWidth + 1 }; })()")
    ok(g["l"] >= 0 and g["t"] >= 0 and g["r"] <= g["vw"] + 1 and g["b"] <= g["vh"] + 1 and not g["rolagem"], f"320px com letra 175%: o ajudante cabe na tela e não cria rolagem {g}")
    ok(pg.evaluate("document.querySelector('.ajudante-balao').scrollHeight > 0") and pg.locator("#ajudante-fechar").is_visible(), "dá para fechar mesmo com letra grande")
    c.close()
    # movimento reduzido: aparece sem animar
    c, pg = com_relogio("#/simule", reduced_motion="reduce")
    pg.clock.fast_forward(15_000); pg.wait_for_timeout(500)
    ok(pergunta(pg) and pg.evaluate("getComputedStyle(document.querySelector('#ajudante .boneco')).opacity") == "1", "com 'reduzir movimento', aparece parado e visível")
    c.close()
    # o botão não bloqueia o toque ao lado dele e a última linha da página fica livre
    c, pg = com_relogio("#/extrato?perfil=ana&mes=2025-04", viewport={"width": 390, "height": 844})
    r = pg.evaluate("(() => { const a = document.querySelector('#ajudante').getBoundingClientRect(); const x = a.left - 20, y = a.bottom - 10; const e = document.elementFromPoint(x, y); return { id: e && (e.id || e.tagName), pad: parseFloat(getComputedStyle(document.querySelector('main')).paddingBottom) }; })()")
    ok(r["id"] != "ajudante" and r["pad"] >= 96, f"a área ao lado do botão deixa o toque passar e a página tem folga no fim {r}")
    c.close()
    ok(not erros, f"console limpo {erros[:3]}")
    br.close()
print("\nTUDO CERTO" if not falhas else f"\n{len(falhas)} FALHA(S): " + "; ".join(falhas))
sys.exit(1 if falhas else 0)
