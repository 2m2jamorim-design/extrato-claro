"""Rodada 5 de pessoas simuladas (véspera do prazo): foco no que mudou por último — idioma BR | US, pílula dia/noite, abertura sempre
em português — e em quem usa de um jeito diferente (só teclado, letra grande, celular pequeno, tradução automática, histórico/voltar,
links velhos). Uso: servidor em :8000 e python3 tests/e2e_30pessoas_5.py"""
import re
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas = []
RUIM = re.compile(r"NaN|undefined|Infinity|\[object|\$\{|\bnull\b")
PT = re.compile(r"\b(você|não|para|uma|meses|cotas|saldo|seu|sua|dólar|câmbio|custo|taxa|tarifa|sobra|resgate|aporte|período|valor enviado)\b", re.I)


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)


def sem_rolagem(pg):
    return pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def novo(w=390, h=844, idioma=None, **kw):
        kw.setdefault("locale", "pt-BR")
        c = br.new_context(viewport={"width": w, "height": h}, **kw)
        if idioma:
            c.add_init_script(f"try {{ sessionStorage.setItem('saldo_idioma', '{idioma}'); }} catch (e) {{}}")
        pg = c.new_page(); pg.erros = []; pg.falhou = []
        pg.on("pageerror", lambda e: pg.erros.append(str(e)))
        pg.on("console", lambda m: pg.erros.append(m.text) if m.type == "error" else None)
        pg.on("response", lambda r: pg.falhou.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        return c, pg

    def ir(pg, rota, espera=700):
        pg.goto(B + rota); pg.wait_for_timeout(espera)

    def pessoa(n, nome, f, **kw):
        print(f"\n[{n:02d}] {nome}")
        c, pg = novo(**kw)
        try:
            f(pg, c)
            ok(not pg.erros, f"[{n:02d}] sem erro no console ({pg.erros[:1]})")
            ok(not pg.falhou, f"[{n:02d}] nenhum arquivo falhou ({pg.falhou[:2]})")
        except Exception as e:
            ok(False, f"[{n:02d}] {nome}: exceção {type(e).__name__}: {str(e)[:220]}")
        finally:
            c.close()

    # 1 — quem usou a versão de ontem (idioma salvo em localStorage) ainda abre em português
    def t1(pg, c):
        pg.add_init_script("try { localStorage.setItem('saldo_idioma', 'en'); } catch (e) {}")
        ir(pg, "")
        ok("Quanto" in pg.inner_text("main") or "Saldo Explicado" in pg.inner_text("main"), "abre com texto em português")
        ok(pg.get_attribute("#lang-pt", "aria-pressed") == "true" and pg.evaluate("document.documentElement.lang") == "pt-BR", "BR marcado, lang pt-BR")
    pessoa(1, "Usou ontem e ficou 'en' guardado do jeito antigo", t1)

    # 2 — navegador do gringo em inglês: ainda abre em português (decisão do projeto: padrão BR)
    def t2(pg, c):
        ir(pg, "")
        ok(pg.get_attribute("#lang-pt", "aria-pressed") == "true", "mesmo com navegador em inglês, abre em BR")
        pg.click("#lang-en"); pg.wait_for_load_state("load"); pg.wait_for_timeout(800)
        ok("statement" in pg.inner_text("header").lower() or "My statement" in pg.inner_text("body"), "troca para inglês ao clicar em US")
    pessoa(2, "Turista com navegador em inglês", t2, locale="en-US")

    # 3 — nova aba depois de escolher US numa aba: volta ao português
    def t3(pg, c):
        ir(pg, "#/simule"); pg.click("#lang-en"); pg.wait_for_load_state("load"); pg.wait_for_timeout(700)
        ok("Simulate before you send" in pg.inner_text("main"), "aba 1 em inglês")
        outra = c.new_page(); outra.goto(B + "#/simule"); outra.wait_for_timeout(900)
        ok("Simule antes de enviar" in outra.inner_text("main"), "aba nova abre em português")
    pessoa(3, "Abre o site em duas abas", t3)

    # 4 — fluxo completo em inglês: extrato, mudança de mês, simulador, volta
    def t4(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        ok("How much do I have?" in pg.inner_text("main"), "extrato em inglês")
        pg.click("#mes-ant"); pg.wait_for_timeout(500)
        t = pg.inner_text("main")
        ok("March 2025" in t and not RUIM.search(t), "mês anterior em inglês, sem lixo")
        pg.locator("a", has_text="Simulate").first.click(); pg.wait_for_timeout(600)
        pg.fill("#c-valor", "5,000.00"); pg.wait_for_timeout(200)
        t = pg.inner_text("main")
        ok(re.search(r"You get \d+ shares", t) and not RUIM.search(t), "simulador responde em inglês")
        pg.go_back(); pg.wait_for_timeout(500)
        ok("How much do I have?" in pg.inner_text("main"), "botão voltar do navegador mantém inglês")
    pessoa(4, "Americano usa extrato, mês, simulador e volta", t4, idioma="en", locale="en-US")

    # 5 — só teclado: chega no US, ativa com Enter
    def t5(pg, c):
        ir(pg, "")
        pg.focus("#lang-pt")
        pg.keyboard.press("Tab")
        ok(pg.evaluate("document.activeElement.id") == "lang-en", "Tab vai de BR para US")
        pg.keyboard.press("Enter"); pg.wait_for_load_state("load"); pg.wait_for_timeout(800)
        ok(pg.get_attribute("#lang-en", "aria-pressed") == "true", "Enter em US troca o idioma")
        pg.focus("#btn-tema"); a = pg.evaluate("document.documentElement.dataset.tema")
        pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        ok(pg.evaluate("document.documentElement.dataset.tema") != a, "Enter na pílula sol/lua troca o tema")
        ok(pg.evaluate("getComputedStyle(document.activeElement).outlineStyle") != "none" or pg.evaluate("getComputedStyle(document.activeElement).boxShadow") != "none", "o foco aparece na pílula")
    pessoa(5, "Só usa teclado", t5)

    # 6 — leitor de tela: nomes falados nos dois idiomas
    def t6(pg, c):
        ir(pg, "")
        for lang, esperado in (("pt", ("Português (Brasil)", "English", "modo")), ("en", ("Português (Brasil)", "English", "mode"))):
            if lang == "en":
                pg.click("#lang-en"); pg.wait_for_load_state("load"); pg.wait_for_timeout(700)
            nomes = pg.evaluate("[...document.querySelectorAll('#ajustes button')].map(b => b.getAttribute('aria-label') || b.textContent.trim())")
            ok(all(n for n in nomes) and len(nomes) >= 5, f"[{lang}] todo botão do topo tem nome ({nomes})")
            ok(any(esperado[2] in n.lower() for n in nomes), f"[{lang}] botão de tema falado em {lang}")
    pessoa(6, "Leitor de tela", t6)

    # 7 — celular pequeno em inglês: sem rolagem lateral nas 3 telas e no máximo de letra
    def t7(pg, c):
        for rota in ("", "#/extrato?perfil=ana&mes=2025-04", "#/simule"):
            ir(pg, rota, 600)
            ok(sem_rolagem(pg), f"320 px inglês sem rolagem lateral ({rota or 'início'})")
        for _ in range(4): pg.click("#btn-letra-mais")
        for rota in ("#/extrato?perfil=ana&mes=2025-04", "#/simule"):
            ir(pg, rota, 600)
            ok(sem_rolagem(pg), f"320 px inglês com letra grande sem rolagem lateral ({rota})")
    pessoa(7, "Celular pequeno, inglês, letra grande", t7, w=320, h=640, idioma="en")

    # 8 — noite em inglês: contraste dos textos principais
    def t8(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        if pg.evaluate("document.documentElement.dataset.tema") != "escuro": pg.click("#btn-tema")
        pg.wait_for_timeout(300)
        f = pg.evaluate("""(() => { const lum = c => { const [r,g,b] = c.match(/\\d+/g).slice(0,3).map(Number).map(v => { v/=255; return v<=0.03928 ? v/12.92 : ((v+0.055)/1.055)**2.4; }); return .2126*r+.7152*g+.0722*b; };
          const efetivo = e => { while (e) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\\(.*, 0\\)|transparent/.test(c)) return c; e = e.parentElement; } return getComputedStyle(document.body).backgroundColor; }; let pior = 99, quem = '';
          for (const e of document.querySelectorAll('main p, main h1, main h2, main li, main td, .faixa, nav a, #ajustes button')) {
            if (!e.textContent.trim() || e.offsetParent === null) continue; const cor = getComputedStyle(e).color;
            const a = lum(cor), b = lum(efetivo(e)), r = (Math.max(a,b)+.05)/(Math.min(a,b)+.05); if (r < pior) { pior = r; quem = e.textContent.trim().slice(0,30); } }
          return [pior, quem]; })()""")
        ok(f[0] >= 4.0, f"modo noite em inglês: pior contraste contra o fundo da página {f[0]:.1f} ({f[1]!r}) — mínimo 4,0 (fundo efetivo de cada texto)")
    pessoa(8, "Lê à noite, em inglês", t8, idioma="en")

    # 9 — imprimir em inglês
    def t9(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        pg.emulate_media(media="print"); pg.wait_for_timeout(200)
        ok(not pg.locator("#ajustes").is_visible() or pg.evaluate("getComputedStyle(document.querySelector('#ajustes')).display") == "none", "impressão esconde botões de idioma/tema")
        ok("How much do I have?" in pg.inner_text("main"), "impressão mantém o texto em inglês")
    pessoa(9, "Imprime o extrato em inglês", t9, idioma="en")

    # 10 — troca rápida de idioma várias vezes
    def t10(pg, c):
        ir(pg, "#/simule")
        for i in range(5):
            alvo = "#lang-en" if i % 2 == 0 else "#lang-pt"
            pg.click(alvo); pg.wait_for_load_state("load"); pg.wait_for_timeout(500)
        ok(pg.get_attribute("#lang-en", "aria-pressed") == "true" and "Simulate" in pg.inner_text("main"), "depois de 5 trocas está em inglês e responde")
        pg.fill("#c-valor", "1,000.00"); pg.wait_for_timeout(200)
        ok(re.search(r"You get \d+ shares", pg.inner_text("main")) is not None, "simulador funciona depois das trocas")
    pessoa(10, "Brinca de trocar idioma sem parar", t10)

    # 11 — link de simulação compartilhado abre certo nos dois idiomas
    def t11(pg, c):
        ir(pg, "#/simule?valor=10200")
        t = pg.inner_text("main")
        ok("197" in t or "Você leva" in t, "link com valor abre calculado em português")
        pg.click("#lang-en"); pg.wait_for_load_state("load"); pg.wait_for_timeout(700)
        ok(re.search(r"You get 197 shares", pg.inner_text("main")) is not None or "197" in pg.inner_text("main"), "mesmo link em inglês")
    pessoa(11, "Recebe link de simulação de um amigo", t11)

    # 12 — rota inválida e links velhos em inglês
    def t12(pg, c):
        for r in ("#/nao-existe", "#/extrato?perfil=zzz", "#/extrato?perfil=ana&mes=1999-01", "#/simule?valor=abc", "#/simule?valor=-5"):
            ir(pg, r, 500)
            t = pg.inner_text("main")
            ok(len(t) > 40 and not RUIM.search(t), f"em inglês, {r} não quebra")
    pessoa(12, "Links velhos e quebrados em inglês", t12, idioma="en")

    # 13 — ajudante em inglês
    def t13(pg, c):
        ir(pg, "#/simule", 900)
        pg.click("#ajudante-boneco"); pg.wait_for_timeout(500)
        t = pg.inner_text("#ajudante")
        ok(not PT.search(t) and len(t) > 10, f"ajudante abre em inglês ({t[:60]!r})")
        if pg.locator("#ajudante-op-0").count():
            pg.click("#ajudante-op-0"); pg.wait_for_timeout(900)
            t = pg.inner_text("#ajudante")
            ok(not PT.search(t) and not RUIM.search(t), f"resposta do ajudante em inglês ({t[:60]!r})")
    pessoa(13, "Pede ajuda ao bonequinho em inglês", t13, idioma="en")

    # 14 — resgate (venda) em inglês com valores extremos
    def t14(pg, c):
        ir(pg, "#/simule")
        if pg.locator("#c-resgate").count():
            for v in ("0", "1", "999,999,999.00", "abc"):
                pg.fill("#c-resgate", v); pg.wait_for_timeout(150)
                t = pg.inner_text("main")
                ok(not RUIM.search(t), f"resgate '{v}' em inglês não mostra lixo")
        else:
            ok(True, "(sem campo de resgate nesta tela)")
    pessoa(14, "Testa o resgate com números esquisitos em inglês", t14, idioma="en")

    # 15 — taxa gigante em inglês
    def t15(pg, c):
        ir(pg, "#/simule")
        pg.click("input[name=nivel][value=dificil]"); pg.wait_for_timeout(200)
        campos = pg.evaluate("[...document.querySelectorAll('main input')].map(i => i.id)")
        ok(len(campos) >= 2, f"campos da simulação existem ({campos})")
        taxa = next((i for i in campos if "taxa" in i or "desc" in i), None)
        if taxa:
            for v in ("100", "250", "-3"):
                pg.fill("#" + taxa, v); pg.wait_for_timeout(150)
                t = pg.inner_text("main")
                ok(not RUIM.search(t) and "∞" not in t, f"taxa {v}% em inglês sem lixo")
    pessoa(15, "Digita taxa absurda em inglês", t15, idioma="en")

    # 16-20 — celular pequeno em português, três perfis, nenhuma rolagem lateral e nada cortado
    for n, perfil in enumerate(("ana", "bruno", "carla"), start=16):
        def t(pg, c, perfil=perfil):
            ir(pg, f"#/extrato?perfil={perfil}&mes=2025-04", 800)
            ok(sem_rolagem(pg), f"perfil {perfil} em 320 px sem rolagem lateral")
            ok(not RUIM.search(pg.inner_text("main")), f"perfil {perfil} sem lixo no texto")
            cortado = pg.evaluate("[...document.querySelectorAll('main *')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'visible' && e.getBoundingClientRect().right > innerWidth + 1).length")
            ok(cortado == 0, f"perfil {perfil}: nada passa da borda direita ({cortado})")
        pessoa(n, f"Perfil {perfil} no celular pequeno", t, w=320, h=640)

    br.close()

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
raise SystemExit(1 if falhas else 0)
