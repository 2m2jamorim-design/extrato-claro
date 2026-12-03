"""Mais 30 pessoas simuladas (rodada 2): o "?" do bonequinho em cada campo do Simule, o botão Ajuda sempre visível no canto
(principalmente no celular) e conferências do glossário. Uso: servidor em :8000 e python3 tests/e2e_30pessoas_2.py"""
import re, sys, json
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas = []
JARGAO = ["FIFO", "lote", "reconciliação", "alíquota", "carência", "rentabilidade", "VET", "SHA-256", "idempot"]


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c:
        falhas.append(t)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def novo(w=390, h=844, toque=False, relogio=False, **kw):
        extra = {"is_mobile": True, "has_touch": True} if toque else {}
        c = br.new_context(viewport={"width": w, "height": h}, locale="pt-BR", **extra, **kw)
        pg = c.new_page()
        pg.erros = []
        pg.on("pageerror", lambda e: pg.erros.append(str(e)))
        pg.on("console", lambda m: pg.erros.append(m.text) if m.type == "error" else None)
        if relogio: pg.clock.install()
        return c, pg

    def ir(pg, rota, espera=500):
        pg.goto(B + rota); pg.wait_for_timeout(espera)

    def pessoa(n, nome, f, **kw):
        print(f"\n[{n:02d}] {nome}")
        c, pg = novo(**kw)
        try:
            f(pg)
            ok(not pg.erros, f"[{n:02d}] sem erro no console ({pg.erros[:1]})")
        except Exception as e:
            ok(False, f"[{n:02d}] {nome}: exceção {type(e).__name__}: {str(e)[:220]}")
        finally:
            c.close()

    def nivel(pg, v):
        pg.click(f"input[name=nivel][value={v}]", force=True); pg.wait_for_timeout(200)

    def abrir_ajuda(pg, rotulo_campo):
        cab = pg.locator(".campo-cab", has=pg.locator("label", has_text=rotulo_campo)).first
        cab.locator(".ajuda-btn").click(); pg.wait_for_timeout(350)
        return cab.locator("xpath=..").locator(".ajuda-painel")

    # 1
    def t1(pg):
        ir(pg, "#/simule")
        painel = abrir_ajuda(pg, "Quanto você envia")
        t = painel.inner_text()
        ok(painel.is_visible() and "único número" in t and "sobra" in t, f"'Quanto você envia' explica que é o único número e fala da sobra ({t[:60]!r})")
    pessoa(1, "Toca no bonequinho de 'Quanto você envia' (Fácil)", t1, toque=True)

    # 2
    def t2(pg):
        ir(pg, "#/simule")
        t = abrir_ajuda(pg, "Câmbio de referência").inner_text()
        ok("spread" in t and "dólar" in t, f"'Câmbio de referência' fala do dólar e da margem/spread ({t[:60]!r})")
    pessoa(2, "Toca no bonequinho do câmbio de referência", t2, toque=True)

    # 3
    def t3(pg):
        ir(pg, "#/simule"); nivel(pg, "dificil")
        esperado = {"Taxa de entrada": ["IOF"], "Margem do câmbio": ["Spread", "spread"], "Tarifa fixa": ["fixo"], "Preço da cota": ["cota"]}
        for campo, palavras in esperado.items():
            painel = abrir_ajuda(pg, campo)
            t = painel.inner_text()
            ok(painel.is_visible() and any(w in t for w in palavras) and len(t) > 60, f"'{campo}': explicação aparece e cita {palavras} ({t[:50]!r})")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
            ok(not painel.is_visible(), f"'{campo}': Esc fecha")
    pessoa(3, "Nível Difícil: abre e fecha os 4 campos avançados", t3)

    # 4
    def t4(pg):
        ir(pg, "#/simule"); nivel(pg, "dificil")
        abrir_ajuda(pg, "Quanto você envia"); abrir_ajuda(pg, "Taxa de entrada"); abrir_ajuda(pg, "Preço da cota")
        vis = pg.locator(".campo .ajuda-painel:visible").count()
        ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f"vários bonequinhos abertos ({vis}) não estouram a tela")
        ok(vis >= 1, "pelo menos o último continua à vista")
    pessoa(4, "Abre um bonequinho atrás do outro", t4, toque=True)

    # 5
    def t5(pg):
        ir(pg, "#/simule")
        pg.focus("#c-valor")
        pg.keyboard.press("Shift+Tab"); pg.keyboard.press("Shift+Tab")
        ativo = pg.evaluate("document.activeElement.className")
        for _ in range(4):
            if "ajuda-btn" in ativo: break
            pg.keyboard.press("Tab"); ativo = pg.evaluate("document.activeElement.className")
        ok("ajuda-btn" in ativo, "dá para chegar ao bonequinho do campo só com Tab")
        pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        ok(pg.locator(".campo .ajuda-painel:visible").count() == 1, "Enter abre a explicação")
        ok(pg.evaluate("document.activeElement.className").find("ajuda-btn") >= 0, "o foco continua no bonequinho")
    pessoa(5, "Só teclado: Tab até o bonequinho do campo", t5)

    # 6
    def t6(pg):
        ir(pg, "#/simule"); nivel(pg, "dificil")
        info = pg.evaluate("""[...document.querySelectorAll('.campo .ajuda-btn')].map(b=>({l:b.getAttribute('aria-label'),e:b.getAttribute('aria-expanded'),c:!!document.getElementById(b.getAttribute('aria-controls'))}))""")
        ok(len(info) == 7, f"os 7 campos (6 da conta + limite de custo) têm bonequinho ({len(info)})")
        ok(all(i["l"] and i["e"] == "false" and i["c"] for i in info), "todos têm nome falado (aria-label), estado fechado e ligação com o painel")
        ok(all(re.search(r"O que é", i["l"]) for i in info), "o nome falado diz 'O que é …?'")
    pessoa(6, "Leitor de tela: nomes e estados dos bonequinhos", t6)

    # 7
    def t7(pg):
        pg.set_viewport_size({"width": 320, "height": 568}); ir(pg, "#/simule"); nivel(pg, "dificil")
        for b in pg.locator(".campo .ajuda-btn").all(): b.click(); pg.wait_for_timeout(120)
        ok(pg.evaluate("document.documentElement.scrollWidth <= 321"), "320 px com os 6 painéis abertos: sem rolagem lateral")
    pessoa(7, "Celular pequeno (320 px) com todos os painéis abertos", t7, toque=True)

    # 8
    def t8(pg):
        ir(pg, "#/simule"); nivel(pg, "dificil")
        for _ in range(6):
            b = pg.locator("#btn-letra-mais")
            if b.is_enabled(): b.click()
        abrir_ajuda(pg, "Margem do câmbio")
        ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "letra no máximo + explicação aberta: sem rolagem lateral")
        cortado = pg.evaluate("(()=>{const p=[...document.querySelectorAll('.campo .ajuda-painel')].find(e=>!e.hidden); const r=p.getBoundingClientRect(); return r.left<0||r.right>innerWidth+1})()")
        ok(not cortado, "a explicação não fica cortada nas bordas")
    pessoa(8, "Letra no máximo com um bonequinho aberto", t8)

    # 9
    def t9(pg):
        ir(pg, "#/simule"); pg.click("text=Modo noite"); pg.wait_for_timeout(150); nivel(pg, "dificil")
        abrir_ajuda(pg, "Tarifa fixa")
        cr = pg.evaluate("""(()=>{const lum=c=>{const a=c.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]};
          const fundo=e=>{while(e){const b=getComputedStyle(e).backgroundColor;if(b&&!/rgba\\(.*,\\s*0\\)|transparent/.test(b))return b;e=e.parentElement}return 'rgb(0,0,0)'};
          const out=[];for(const e of [document.querySelector('.campo .ajuda-painel:not([hidden])'),document.querySelector('.ajudante-rotulo')]){const f=lum(getComputedStyle(e).color),g=lum(fundo(e));out.push((Math.max(f,g)+.05)/(Math.min(f,g)+.05))}return out})()""")
        ok(all(x >= 4.5 for x in cr), f"modo noite: contraste do painel e do botão Ajuda ≥ 4,5 ({[round(x,1) for x in cr]})")
    pessoa(9, "À noite: contraste do bonequinho aberto e do botão Ajuda", t9)

    # 10
    def t10(pg):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04", 300)
        r = pg.locator("#ajudante-boneco").bounding_box()
        ok(r is not None and r["x"] + r["width"] <= 391 and r["y"] + r["height"] <= 845 and r["width"] >= 44 and r["height"] >= 44, f"celular: o botão 'Ajuda' aparece logo ao abrir, dentro da tela e com 44 px ou mais ({r and [round(v) for v in r.values()]})")
    pessoa(10, "Celular (iPhone): o botão Ajuda já está na tela", t10, toque=True)

    # 11
    def t11(pg):
        ir(pg, "#/simule", 300)
        r = pg.locator("#ajudante-boneco").bounding_box()
        ok(r is not None and r["x"] + r["width"] <= 321 and r["y"] + r["height"] <= 569, f"320×568: botão dentro da tela ({r and [round(v) for v in r.values()]})")
        pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(200)
        ultimo = pg.evaluate("(()=>{const m=document.querySelector('main'); const f=[...m.querySelectorAll('p,td,li,button,a')].filter(e=>e.getBoundingClientRect().height>0).pop(); const a=document.querySelector('#ajudante-boneco').getBoundingClientRect(); const b=f.getBoundingClientRect(); return !(b.right>a.left&&b.left<a.right&&b.bottom>a.top&&b.top<a.bottom)})()")
        ok(ultimo, "no fim da página, o botão não cobre o último conteúdo")
    pessoa(11, "iPhone SE (320×568): botão e fim da página", t11, w=320, h=568, toque=True)

    # 12
    def t12(pg):
        ir(pg, "#/simule")
        pg.tap("#ajudante-boneco"); pg.wait_for_timeout(250)
        ok(pg.locator(".ajudante-opcao").count() == 5, "tocar em 'Ajuda' abre as 5 opções do Simule")
        pg.tap("#ajudante-fechar"); pg.wait_for_timeout(200)
        ok(pg.locator("#ajudante-balao").is_hidden() and pg.locator("#ajudante-boneco").is_visible(), "'Fechar' fecha o balão e o botão fica")
    pessoa(12, "Toca em Ajuda e em Fechar", t12, toque=True)

    # 13
    def t13(pg):
        ir(pg, "#/simule")
        pg.tap("#ajudante-boneco"); pg.tap("text=Entender cada campo da simulação"); pg.wait_for_timeout(800)
        ok(pg.locator(".campo .ajuda-painel:visible").count() == 1, "a opção abre o bonequinho do primeiro campo")
        top = pg.evaluate("document.querySelector('#c-valor').getBoundingClientRect().top")
        ok(0 <= top < 844, f"e o campo está à vista (topo a {int(top)} px)")
    pessoa(13, "Escolhe 'Entender cada campo da simulação'", t13, toque=True)

    # 14
    def t14(pg):
        ir(pg, "#/simule", 300); pg.tap("#ajudante-boneco"); pg.wait_for_timeout(250)
        g = pg.evaluate("(()=>{const r=document.querySelector('#ajudante').getBoundingClientRect(); return {t:r.top,b:r.bottom,l:r.left,r:r.right,vw:innerWidth,vh:innerHeight}})()")
        ok(g["t"] >= 0 and g["b"] <= g["vh"] + 1 and g["l"] >= 0 and g["r"] <= g["vw"] + 1, f"celular deitado (844×390): balão e botão cabem na tela {g}")
        ok(pg.locator("#ajudante-fechar").is_visible(), "dá para fechar")
    pessoa(14, "Celular deitado (844×390)", t14, w=844, h=390, toque=True)

    # 15
    def t15(pg):
        pg.goto(B + "#/simule"); pg.wait_for_timeout(400)
        pg.tap("#c-valor"); pg.fill("#c-valor", "5000"); pg.clock.fast_forward(5_000)
        pg.clock.fast_forward(15_000); pg.wait_for_timeout(400)
        ok(pg.locator("#ajudante-pergunta").count() == 1, "mesmo com o teclado do celular aberto, a pergunta aparece quando ele para de digitar")
    pessoa(15, "Digita o valor e deixa o cursor parado", t15, toque=True, relogio=True)

    # 16
    def t16(pg):
        pg.goto(B + "#/simule"); pg.wait_for_timeout(400); pg.clock.fast_forward(13_000); pg.wait_for_timeout(300)
        pg.tap("#ajudante-sim"); pg.tap("#ajudante-nunca"); pg.wait_for_timeout(200)
        pg.reload(); pg.wait_for_timeout(500); pg.clock.fast_forward(200_000); pg.wait_for_timeout(300)
        ok(pg.locator("#ajudante-pergunta").count() == 0 and pg.locator("#ajudante-boneco").is_visible(), "depois de 'Não perguntar mais' e F5: sem pergunta, mas o botão Ajuda continua")
    pessoa(16, "'Não perguntar mais' e atualiza a página", t16, toque=True, relogio=True)

    # 17
    def t17(pg):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04", 300)
        pg.tap("#ajudante-boneco"); n1 = pg.locator(".ajudante-opcao").count()
        pg.locator("a", has_text="Simule").first.tap(); pg.wait_for_timeout(500)
        pg.tap("#ajudante-boneco"); ops = [x.inner_text() for x in pg.locator(".ajudante-opcao").all()]
        ok(n1 == 5 and len(ops) == 5 and "Saber o que é uma cota" in ops, f"extrato tem as opções do extrato e o Simule tem as do Simule ({n1}, {ops[:2]})")
        ok(pg.locator("#ajudante").count() == 1, "só existe um ajudante na página")
    pessoa(17, "Troca de Extrato para Simule", t17, toque=True)

    # 18
    def t18(pg):
        for rota in ["#/", "#/confianca"]:
            ir(pg, rota, 250)
            ok(pg.locator("#ajudante").count() == 0, f"{rota}: sem botão Ajuda (só no Extrato e no Simule)")
    pessoa(18, "Início e Por que confiar? sem botão", t18, toque=True)

    # 19
    def t19(pg):
        ir(pg, "#/simule", 300); pg.emulate_media(media="print")
        ok(pg.evaluate("getComputedStyle(document.querySelector('#ajudante')).display") == "none", "ao imprimir, o botão Ajuda não sai no papel")
    pessoa(19, "Imprime a página", t19)

    # 20
    def t20(pg):
        ir(pg, "#/simule")
        for i in range(20):
            nivel(pg, ["facil", "medio", "dificil"][i % 3])
        ids = pg.evaluate("(()=>{const a=[...document.querySelectorAll('[id]')].map(e=>e.id); return a.length-new Set(a).size})()")
        ok(ids == 0, f"depois de trocar de nível 20 vezes não há id repetido ({ids})")
        ok(pg.locator(".grade-campos .campo .ajuda-btn").count() == 7, "continuam 7 bonequinhos de campo")
    pessoa(20, "Troca Fácil/Médio/Difícil sem parar", t20)

    # 21
    def t21(pg):
        for rota in ["#/simule", "#/extrato?perfil=carla&mes=2025-06", "#/", "#/confianca"]:
            ir(pg, rota, 300)
            dup = pg.evaluate("(()=>{const a=[...document.querySelectorAll('[id]')].map(e=>e.id); return a.filter((x,i)=>a.indexOf(x)!==i)})()")
            quebrado = pg.evaluate("[...document.querySelectorAll('[aria-controls]')].filter(e=>!document.getElementById(e.getAttribute('aria-controls'))).length")
            ok(not dup and quebrado == 0, f"{rota}: ids únicos e aria-controls válidos ({dup[:2]}, {quebrado})")
    pessoa(21, "Leitor de tela: ids e ligações em todas as telas", t21)

    # 22
    def t22(pg):
        ir(pg, "#/simule"); nivel(pg, "dificil")
        antes = pg.evaluate("[...document.querySelectorAll('.grade-campos input')].map(e=>e.value)")
        for b in pg.locator(".campo .ajuda-btn").all(): b.click(); pg.wait_for_timeout(80)
        depois = pg.evaluate("[...document.querySelectorAll('.grade-campos input')].map(e=>e.value)")
        ok(antes == depois, f"tocar nos bonequinhos não muda os números digitados ({antes} → {depois})")
        ok("197 cotas" in pg.inner_text("main"), "e o resultado continua 197 cotas")
    pessoa(22, "Toca em todos os bonequinhos e confere se nada mudou", t22)

    # 23
    def t23(pg):
        ir(pg, "#/simule")
        abrir_ajuda(pg, "Quanto você envia")
        pg.fill("#c-valor", "12000"); pg.wait_for_timeout(200)
        ok(pg.locator(".campo .ajuda-painel:visible").count() == 1, "digitar com a explicação aberta não a fecha")
        ok("cotas" in pg.inner_text("main") and RUIM_OK(pg), "o resultado atualiza")
    def RUIM_OK(pg): return not re.search(r"NaN|undefined|Infinity", pg.inner_text("main"))
    pessoa(23, "Digita com o bonequinho aberto", t23)

    # 24
    def t24(pg):
        ir(pg, "#/simule")
        painel = abrir_ajuda(pg, "Quanto você envia")
        pg.locator("#c-valor").click(); pg.wait_for_timeout(150)
        pg.mouse.click(5, 300); pg.wait_for_timeout(150)
        ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "tocar fora não quebra a tela")
    pessoa(24, "Toca fora dos campos", t24, toque=True)

    # 25
    def t25(pg):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        vazios = 0; n = pg.locator("article.cartao .ajuda-btn").count()
        for b in pg.locator("article.cartao .ajuda-btn").all():
            b.click(); pg.wait_for_timeout(120)
        textos = pg.evaluate("[...document.querySelectorAll('article.cartao .ajuda-painel')].map(e=>e.innerText.trim().length)")
        ok(n == 5 and all(t > 40 for t in textos), f"os 5 cartões do extrato têm explicação com texto ({textos})")
    pessoa(25, "Extrato: toca no bonequinho dos 5 cartões", t25)

    # 26 e 27 e 28: glossário
    g = json.load(open("data/glossario.json", encoding="utf-8"))["termos"]
    print("\n[26] Glossário: sem palavra técnica solta")
    ruins = {k: [j for j in JARGAO if j.lower() in (v["curto"] + " " + v["longo"]).lower()] for k, v in g.items()}
    ruins = {k: v for k, v in ruins.items() if v}
    ok(not ruins, f"nenhum termo do glossário usa palavra técnica ({ruins})")
    print("\n[27] Glossário: tamanho e repetição")
    longos = [k for k, v in g.items() if len(v["curto"]) + len(v["longo"]) > 420]
    repetidos = [k for k, v in g.items() if v["curto"].rstrip(".").lower() in v["longo"].lower()]
    ok(not longos and not repetidos, f"explicações curtas e sem repetir a frase ({longos}, {repetidos})")
    print("\n[28] Glossário: todo termo usado no código existe")
    codigo = open("src/app.js", encoding="utf-8").read() + open("src/analise.js", encoding="utf-8").read()
    usados = set(re.findall(r'ajuda\("([a-z_]+)"\)', codigo)) | set(re.findall(r'termoComAjuda\([^)]*?,\s*"([a-z_]+)"\)', codigo)) | set(re.findall(r'cartao\("[^"]+",\s*"([a-z_]+)"', codigo)) | set(re.findall(r'campo\("[^"]+",\s*"[^"]+",\s*campos\.\w+,\s*"([a-z_]+)"\)', codigo))
    faltam = sorted(k for k in usados if k not in g)
    ok(len(usados) >= 12 and not faltam, f"{len(usados)} termos usados, todos no glossário (faltam: {faltam})")

    # 29
    def t29(pg):
        for rota in ["#/", "#/extrato?perfil=bruno&mes=2025-12", "#/simule", "#/confianca"]:
            ir(pg, rota, 300)
            for b in pg.locator("button.ajuda-btn, button.boneco-btn, #ajudante-boneco").all()[:8]:
                try: b.click(timeout=1200); pg.wait_for_timeout(60)
                except Exception: pass
            pg.keyboard.press("Escape")
        ok(True, "percorreu 4 telas tocando em bonequinhos")
    pessoa(29, "Passeio geral tocando em tudo", t29)

    # 30
    def t30(pg):
        ir(pg, "#/simule", 300)
        for _ in range(30):
            pg.click("#ajudante-boneco"); pg.wait_for_timeout(30)
        ok(pg.locator("#ajudante").count() == 1, "30 toques rápidos no botão Ajuda: continua um só ajudante")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
        ok(pg.locator("#ajudante-boneco").is_visible(), "e o botão continua visível")
    pessoa(30, "Toca no botão Ajuda 30 vezes seguidas", t30)

    br.close()

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
sys.exit(1 if falhas else 0)
