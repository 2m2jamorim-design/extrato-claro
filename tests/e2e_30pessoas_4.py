"""Rodada 4 de 30 pessoas simuladas (avaliação final): jornadas completas de quem usa de verdade, do primeiro clique ao fim,
mais condições que as rodadas anteriores não cobriram (fuso horário, idioma do navegador, links velhos, impressão, arquivos
que não carregam, API inteira, sessão longa). Uso: servidor em :8000 e python3 tests/e2e_30pessoas_4.py"""
import re, sys, json, time
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas = []
RUIM = re.compile(r"NaN|undefined|Infinity|\[object|\$\{|\bnull\b")


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def novo(w=390, h=844, **kw):
        kw.setdefault("locale", "pt-BR")
        c = br.new_context(viewport={"width": w, "height": h}, **kw)
        pg = c.new_page(); pg.erros = []; pg.falhou = []
        pg.on("pageerror", lambda e: pg.erros.append(str(e)))
        pg.on("console", lambda m: pg.erros.append(m.text) if m.type == "error" else None)
        pg.on("requestfailed", lambda r: pg.falhou.append(r.url))
        pg.on("response", lambda r: pg.falhou.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        return c, pg

    def ir(pg, rota, espera=600):
        pg.goto(B + rota); pg.wait_for_timeout(espera)

    def pessoa(n, nome, f, **kw):
        print(f"\n[{n:02d}] {nome}")
        c, pg = novo(**kw)
        try:
            f(pg, c)
            ok(not pg.erros, f"[{n:02d}] sem erro no console ({pg.erros[:1]})")
            ok(not pg.falhou, f"[{n:02d}] nenhum arquivo deixou de carregar ({pg.falhou[:2]})")
        except Exception as e:
            ok(False, f"[{n:02d}] {nome}: exceção {type(e).__name__}: {str(e)[:220]}")
        finally:
            c.close()

    # 1 — primeira visita: acha quanto tem em até 3 toques
    def t1(pg, c):
        ir(pg, "")
        pg.locator("a", has_text="Meu extrato").first.click(); pg.wait_for_timeout(400)
        t = pg.inner_text("main")
        ok("Quanto eu tenho?" in t and re.search(r"R\$ [\d.]+,\d{2}", t), "do Início ao saldo com 1 toque no menu")
    pessoa(1, "Primeira visita, quer saber quanto tem", t1)

    # 2 — todas as perguntas do Início têm resposta com conteúdo
    def t2(pg, c):
        ir(pg, "")
        perguntas = pg.locator("button.pergunta, .perguntas button")
        n = perguntas.count(); vazias = []
        for i in range(n):
            b = perguntas.nth(i); rot = b.inner_text()[:30]; b.click(); pg.wait_for_timeout(120)
            vis = pg.locator(".resposta:visible")
            txt = vis.first.inner_text() if vis.count() else ""
            if len(txt) < 40 or RUIM.search(txt): vazias.append(rot)
        ok(n >= 5 and not vazias, f"{n} perguntas do Início, todas com resposta clara ({vazias})")
    pessoa(2, "Clica em todas as perguntas do Início", t2)

    # 3 — título da aba muda com a tela (quem tem várias abas abertas)
    def t3(pg, c):
        titulos = {}
        for rota in ["", "#/extrato", "#/simule", "#/confianca"]:
            ir(pg, rota, 350); titulos[rota] = pg.title()
        ok(len(set(titulos.values())) == 4 and all("Saldo Explicado" in t for t in titulos.values()), f"cada tela tem um título de aba próprio ({titulos})")
    pessoa(3, "Tem várias abas abertas e se perde", t3)

    # 4 — endereço errado ou velho
    def t4(pg, c):
        res = {}
        for rota in ["#/qualquercoisa", "#/extrato?perfil=ze&mes=2030-01", "#/extrato?perfil=ana&mes=abc", "#/simule?valor=-5", "#////", "#/extrato?perfil=ana&mes=2024-12"]:
            ir(pg, rota, 350); t = pg.inner_text("main")
            res[rota] = len(t) > 100 and not RUIM.search(t)
        ok(all(res.values()), f"links errados ou velhos abrem uma tela útil, sem texto quebrado ({[k for k, v in res.items() if not v]})")
    pessoa(4, "Abre um link velho ou digitado errado", t4)

    # 5 — Carla: o mês do resgate
    def t5(pg, c):
        ir(pg, "#/extrato?perfil=carla&mes=2025-06"); t = pg.inner_text("main").lower()
        ok("retir" in t and ("não é perda" in t or "não significa" in t or "porque você retirou" in t or "por causa da retirada" in t), "no mês do resgate a tela explica que o saldo caiu pela retirada")
    pessoa(5, "Carla vê o saldo cair no mês do resgate", t5)

    # 6 — mês negativo
    def t6(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04"); t = pg.inner_text("main")
        ok("O mês foi negativo" in t, "abril de 2025 da Ana: diz que o mês foi negativo")
        ok(re.search(r"cota|dólar", t[t.find("O mês foi negativo"):][:250]) is not None, "e diz por quê (cota e dólar)")
    pessoa(6, "Vê um mês negativo", t6)

    # 7 — linhas de origem e 'Mostre a conta'
    def t7(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        s = pg.locator("summary", has_text=re.compile("linhas de origem|Mostre a conta", re.I))
        n = s.count()
        for i in range(min(n, 8)): s.nth(i).click(); pg.wait_for_timeout(50)
        t = pg.inner_text("main")
        ok(n >= 2 and re.search(r"\bM-\d{3}\b", t) and not RUIM.search(t), f"abre {n} 'linhas de origem/Mostre a conta' e vê ids das linhas (M-…)")
    pessoa(7, "Quer ver de onde vem cada número", t7)

    # 8 — roteiro de teste do edital: 'com R$ 1.000, quantas cotas?'
    def t8(pg, c):
        ir(pg, "#/simule"); pg.fill("#c-valor", "1000"); pg.wait_for_timeout(150)
        t = pg.inner_text("main")
        # conta à mão: taxa 10; 990/5,10 = US$ 194,11; − 10 = 184,11 → 18 cotas
        ok("Você leva 18 cotas" in t, "R$ 1.000 → 18 cotas (990 ÷ 5,10 − 10 = US$ 184,11)")
        ok("Custo total da operação" in t, "no nível Fácil o custo total já aparece, sem abrir nada")
    pessoa(8, "Roteiro do testador: R$ 1.000 vira quantas cotas?", t8)

    # 9 — todas as opções do botão Ajuda funcionam
    def t9(pg, c):
        ruins = []
        for rota in ["#/extrato?perfil=bruno&mes=2025-05", "#/simule"]:
            ir(pg, rota, 400)
            pg.click("#ajudante-boneco"); pg.wait_for_timeout(150)
            n = pg.locator(".ajudante-opcao").count()
            for i in range(n):
                if i: pg.click("#ajudante-boneco"); pg.wait_for_timeout(120)
                rot = pg.locator(".ajudante-opcao").nth(i).inner_text()
                pg.locator(".ajudante-opcao").nth(i).click(); pg.wait_for_timeout(700)
                aberto = pg.locator(".boneco-btn[aria-expanded=true], .ajuda-btn[aria-expanded=true], details[open]").count()
                foco = pg.evaluate("(() => { const e = document.activeElement; if (!e || e === document.body || e.closest('#ajudante')) return false; const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })()")
                if not (aberto or foco): ruins.append(rot)
                pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
        ok(not ruins, f"as 10 opções do botão Ajuda abrem uma explicação ou levam o foco ao lugar certo, à vista ({ruins})")
    pessoa(9, "Usa cada opção do botão Ajuda", t9)

    # 10 — todos os '?' do extrato têm texto, nos 3 investidores
    def t10(pg, c):
        vazios = []
        for perfil in ("ana", "bruno", "carla"):
            ir(pg, f"#/extrato?perfil={perfil}&mes=2025-08", 400)
            for b in pg.locator(".ajuda-btn").all():
                pid = b.get_attribute("aria-controls"); t = pg.evaluate("(id) => document.getElementById(id)?.textContent || ''", pid)
                if len(t.strip()) < 30: vazios.append((perfil, b.get_attribute("aria-label")))
        ok(not vazios, f"todo bonequinho de dúvida do extrato tem explicação ({vazios[:3]})")
    pessoa(10, "Toca em todos os '?' dos 3 investidores", t10)

    # 11 — impressão
    def t11(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-12"); pg.emulate_media(media="print")
        nav = pg.evaluate("getComputedStyle(document.querySelector('.topo nav')).display")
        aj = pg.evaluate("getComputedStyle(document.querySelector('#ajudante')).display")
        ok(aj == "none" and "Quanto eu tenho?" in pg.inner_text("main"), f"ao imprimir: o extrato sai e o botão Ajuda não (menu: {nav})")
        pdf = pg.pdf(format="A4"); ok(len(pdf) > 20000, f"gera PDF pelo navegador ({len(pdf)//1024} KB)")
    pessoa(11, "Imprime o extrato para guardar", t11)

    # 12 — página bem feita para quem compartilha ou busca
    def t12(pg, c):
        ir(pg, "")
        info = pg.evaluate("({lang: document.documentElement.lang, vp: !!document.querySelector('meta[name=viewport]'), desc: document.querySelector('meta[name=description]')?.content || '', ico: !!document.querySelector('link[rel~=icon]')})")
        ok(info["lang"].lower().startswith("pt") and info["vp"] and len(info["desc"]) > 30, f"idioma pt-BR, ajuste para celular e descrição da página ({info})")
    pessoa(12, "Manda o link no WhatsApp", t12)

    # 13 — peso da página (internet cara)
    def t13(pg, c):
        total = [0]
        pg.on("response", lambda r: total.__setitem__(0, total[0] + len(r.body() or b"")) if r.ok else None)
        ir(pg, "#/extrato?perfil=ana&mes=2025-04", 1200)
        ok(total[0] < 900_000, f"abrir o extrato baixa menos de 900 KB ({total[0]//1024} KB)")
    pessoa(13, "Plano de celular com pouca internet", t13)

    # 14 — sessão longa: 60 trocas de tela
    def t14(pg, c):
        ir(pg, "")
        rotas = ["#/extrato?perfil=ana&mes=2025-0%d" % (1 + i % 9) for i in range(20)] + ["#/simule", "#/", "#/confianca"] * 13 + ["#/extrato?perfil=carla&mes=2025-11"]
        t0 = time.time()
        for r in rotas[:60]: pg.evaluate(f"location.hash = {json.dumps(r)}"); pg.wait_for_timeout(40)
        pg.wait_for_timeout(400)
        ok(pg.locator("#ajudante").count() == 1 and pg.locator("main h1").count() == 1, "depois de 60 trocas de tela: um ajudante e um título só")
        ok(not RUIM.search(pg.inner_text("main")), f"tela final sem texto quebrado ({time.time()-t0:.1f} s)")
    pessoa(14, "Fica uma hora mexendo em tudo", t14)

    # 15 — volta tudo com o botão Voltar
    def t15(pg, c):
        caminho = ["", "#/extrato?perfil=ana&mes=2025-03", "#/extrato?perfil=bruno&mes=2025-03", "#/simule", "#/confianca"]
        for r in caminho: ir(pg, r, 250)
        vistos = []
        for _ in range(4):
            pg.go_back(); pg.wait_for_timeout(300); vistos.append(pg.url.split("#")[-1] if "#" in pg.url else "")
        ok(vistos[:3] == ["/simule", "/extrato?perfil=bruno&mes=2025-03", "/extrato?perfil=ana&mes=2025-03"], f"o Voltar refaz o caminho na ordem ({vistos})")
    pessoa(15, "Volta tudo com o botão Voltar", t15)

    # 16 — navegador em inglês
    def t16(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04"); t = pg.inner_text("main")
        ok("abril de 2025" in t.lower() and re.search(r"R\$ [\d.]+,\d{2}", t) and not re.search(r"R\$ \d{1,3},\d{3}\.\d{2}", t), "com o navegador em inglês, datas e reais continuam no formato brasileiro")
    pessoa(16, "Celular configurado em inglês", t16, locale="en-US")

    # 17 — fuso do Japão
    def t17(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-01"); t = pg.inner_text("main")
        ok("janeiro de 2025" in t.lower() and "dezembro de 2024" not in t.split("Quanto eu tenho?")[0][-200:].lower(), "num fuso adiantado (Tóquio) o mês não escorrega")
        ir(pg, "#/simule"); ok("197 cotas" in pg.inner_text("main"), "e o Simule dá o mesmo resultado")
    pessoa(17, "Brasileiro morando no Japão", t17, timezone_id="Asia/Tokyo")

    # 18 — fuso do Havaí
    def t18(pg, c):
        ir(pg, "#/extrato?perfil=carla&mes=2025-12"); t = pg.inner_text("main")
        ok("dezembro de 2025" in t.lower(), "num fuso atrasado (Havaí) o mês também não muda")
    pessoa(18, "Viajando no Havaí", t18, timezone_id="Pacific/Honolulu")

    # 19 — alto contraste do Windows
    def t19(pg, c):
        ir(pg, "#/simule")
        bordas = pg.evaluate("[...document.querySelectorAll('button')].filter(b=>b.offsetParent).slice(0,15).map(b=>{const s=getComputedStyle(b); return s.borderStyle!=='none' || s.outlineStyle!=='none' || b.classList.contains('link-botao') || b.classList.contains('ajuda-btn') || b.classList.contains('boneco-btn')})")
        ok(all(bordas) and "197 cotas" in pg.inner_text("main"), "com alto contraste ligado, os botões continuam com contorno e a conta aparece")
    pessoa(19, "Usa o alto contraste do Windows", t19, forced_colors="active")

    # 20 — movimento reduzido em todas as telas
    def t20(pg, c):
        rodando = {}
        for r in ["", "#/extrato?perfil=ana&mes=2025-04", "#/simule"]:
            ir(pg, r, 1500)
            rodando[r] = pg.evaluate("document.getAnimations().filter(a => a.playState === 'running' && (a.effect?.getComputedTiming?.().duration || 0) > 300).length")
        ok(all(v == 0 for v in rodando.values()), f"com 'reduzir movimento' nada fica se mexendo ({rodando})")
    pessoa(20, "Fica enjoada com animação", t20, reduced_motion="reduce")

    # 21 — cola o valor copiado de outro lugar
    def t21(pg, c):
        ir(pg, "#/simule"); pg.focus("#c-valor"); pg.keyboard.press("Control+A")
        pg.evaluate("navigator.clipboard.writeText('R$ 10.200,00')"); pg.keyboard.press("Control+V"); pg.wait_for_timeout(200)
        ok("197 cotas" in pg.inner_text("main"), f"colar 'R$ 10.200,00' funciona ({pg.input_value('#c-valor')!r})")
    pessoa(21, "Cola o valor que copiou do banco", t21, permissions=["clipboard-read", "clipboard-write"])

    # 22 — duas abas com simulações diferentes
    def t22(pg, c):
        ir(pg, "#/simule"); pg.fill("#c-valor", "5000")
        p2 = c.new_page(); p2.goto(B + "#/simule"); p2.wait_for_timeout(500); p2.fill("#c-valor", "20000"); p2.wait_for_timeout(150)
        pg.bring_to_front(); pg.wait_for_timeout(150)
        ok(pg.input_value("#c-valor") == "5000" and "Você leva 96 cotas" in pg.inner_text("main") and "Você leva 387 cotas" in p2.inner_text("main"), "cada aba guarda a sua simulação (R$ 5.000 → 96 cotas, R$ 20.000 → 387 cotas)")
    pessoa(22, "Compara em duas abas", t22)

    # 23 — API inteira de pé
    def t23(pg, c):
        idx = pg.request.get(B + "api/index.json").json()
        urls = {u.split("/saldo-explicado/")[-1] for u in re.findall(r'https://[^"]+/api/v1/[^"]+\.json', json.dumps(idx))}
        ruins = []
        for u in urls:
            r = pg.request.get(B + u)
            try: r.json()
            except Exception: ruins.append(u)
            if not r.ok: ruins.append(u)
        ok(len(urls) >= 5 and not ruins, f"os {len(urls)} endereços da API abrem e são JSON válido ({ruins[:2]})")
    pessoa(23, "Desenvolvedor testa a API aberta", t23)

    # 24 — links do README e da documentação existem
    print("\n[24] Links internos do README e dos documentos")
    import os
    quebrados = []
    for arq in ["README.md", "SECURITY.md", "CONTRIBUTING.md", "AI_USE.md"] + ["docs/" + f for f in os.listdir("docs") if f.endswith(".md")]:
        for alvo in re.findall(r"\]\(([^)#]+)\)", open(arq, encoding="utf-8").read()):
            if alvo.startswith("http"): continue
            if not os.path.exists(os.path.join(os.path.dirname(arq), alvo)): quebrados.append((arq, alvo))
        for alvo in re.findall(r"`((?:src|data|tests|docs|scripts)/[\w./-]+\.\w+)`", open(arq, encoding="utf-8").read()):
            if not os.path.exists(alvo): quebrados.append((arq, alvo))
    ok(not quebrados, f"todo arquivo citado na documentação existe ({quebrados[:3]})")

    # 25 — scripts do package.json apontam para arquivos que existem
    print("\n[25] Comandos do package.json")
    pk = json.load(open("package.json"))["scripts"]
    falt = [(k, f) for k, v in pk.items() for f in re.findall(r"((?:tests|scripts)/[\w./-]+)", v) if not os.path.exists(f)]
    ok(not falt, f"todos os comandos apontam para arquivos que existem ({falt})")

    # 26 — sem palavra ofensiva e sem dado pessoal em nada que é publicado
    print("\n[26] Varredura final de palavras ofensivas e dados pessoais")
    import subprocess
    arqs = subprocess.run(["git", "ls-files"], capture_output=True, text=True).stdout.split() + ["tests/e2e_30pessoas_4.py"]
    import base64  # a lista fica codificada de propósito: o próprio código não deve conter as palavras que procura
    rx = re.compile(r"\b(" + base64.b64decode("cG9ycmF8Y2FyYWxoXHcqfG1lcmRhfGJvc3RhfHB1dGFyaWF8Zm9kYVx3KnxjYWNldGV8YnVjZXRhfHZpYWRvfGFycm9tYmFkXHcqfGZ1Y2tcdyp8c2hpdFx3KnxiaXRjaFx3Knxhc3Nob2xlfGN1bnQ=").decode() + r")\b", re.I)
    titular = re.sub(r".*Copyright \(c\) \d{4} ", "", open("LICENSE", encoding="utf-8").read().split("\n")[2]).split()
    pessoal = re.compile(r"[\w.+-]+@(?!users\.noreply\.github\.com|anthropic\.com)[\w-]+\.[\w.]+|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|" + "|".join(r"\b" + re.escape(w) + r"\b" for w in titular if len(w) > 3))
    achou = []
    for a in arqs:
        if a.endswith((".png", ".ico", ".svg", ".pdf", ".mp4", ".jpg")) or not os.path.exists(a): continue
        t = open(a, encoding="utf-8", errors="ignore").read()
        if a != "tests/e2e_30pessoas_4.py" and rx.search(t): achou.append((a, rx.search(t).group(0)))
        if a != "LICENSE" and pessoal.search(t): achou.append((a, pessoal.search(t).group(0)))
    ok(not achou, f"{len(arqs)} arquivos sem palavrão e sem e-mail/CPF/nome pessoal ({achou[:3]})")

    # 27 — teclado no Início até o extrato
    def t27(pg, c):
        ir(pg, "")
        for _ in range(30):
            pg.keyboard.press("Tab")
            if pg.evaluate("document.activeElement.textContent.trim()") == "Meu extrato": break
        pg.keyboard.press("Enter"); pg.wait_for_timeout(400)
        ok("Quanto eu tenho?" in pg.inner_text("main"), "só com Tab e Enter, do Início ao extrato")
        ok(pg.evaluate("document.activeElement && document.activeElement !== document.body"), "depois de trocar de tela o foco não se perde (vai para o conteúdo)")
    pessoa(27, "Só teclado, do começo", t27)

    # 28 — tablet deitado
    def t28(pg, c):
        for r in ["", "#/extrato?perfil=carla&mes=2025-06", "#/simule?nivel=dificil"]:
            ir(pg, r, 350)
            if not pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"): ok(False, f"tablet deitado: rolagem lateral em {r}")
        ok(True, "tablet deitado (1024×768) nas 3 telas")
    pessoa(28, "Usa no tablet deitado", t28, w=1024, h=768, has_touch=True)

    # 29 — monitor grande
    def t29(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        largura = pg.evaluate("document.querySelector('main').getBoundingClientRect().width")
        ok(largura <= 1400, f"em tela de 2560 px o texto não fica esticado demais (conteúdo com {int(largura)} px)")
    pessoa(29, "Monitor enorme", t29, w=2560, h=1440)

    # 30 — jornada inteira do roteiro de teste do edital (as 3 tarefas)
    def t30(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-12"); t = pg.inner_text("main")
        tem = re.search(r"Quanto eu tenho\?\s*\n?.*?R\$ [\d.]+,\d{2}", t, re.S) and re.search(r"Quanto eu coloquei\?", t)
        ir(pg, "#/extrato?perfil=ana&mes=2025-04"); neg = "O mês foi negativo" in pg.inner_text("main")
        ir(pg, "#/simule"); pg.fill("#c-valor", "1000"); pg.wait_for_timeout(120); s = "18 cotas" in pg.inner_text("main")
        ok(bool(tem) and neg and s, "as 3 tarefas do roteiro do testador (saldo e quanto colocou, mês ruim e por quê, R$ 1.000 → cotas) têm resposta na tela")
    pessoa(30, "Faz as 3 tarefas do roteiro do testador", t30)

    br.close()

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
sys.exit(1 if falhas else 0)
