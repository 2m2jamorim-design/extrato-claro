"""30 pessoas simuladas, montadas a partir do que as pessoas reclamam de extratos e de investimento em dólar
(saldo que cai sem a pessoa fazer nada, não saber se ganhou ou perdeu, custo total que ninguém explica,
IOF/spread, efeito do dólar, resgate parecendo perda, vocabulário difícil) e do que o Desafio 3 e o Desafio 2 pedem.
Cada pessoa tem uma tarefa e um jeito de usar; o teste confere o que ela veria. Uso: servidor em :8000 e python3 tests/e2e_30pessoas.py"""
import re, sys, time
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas, achados = [], []
RUIM = re.compile(r"NaN|undefined|Infinity|\[object|\bnull\b|\$\{")
# nome do titular lido da LICENSE (assim o nome não fica escrito no teste)
TITULAR = [w for w in re.sub(r".*Copyright \(c\) \d{4} ", "", open("LICENSE", encoding="utf-8").read().split("\n")[2]).split() if len(w) > 3]
JARGAO = ["FIFO", "lote", "reconciliação", "alíquota", "carência", "rentabilidade", "custódia", "VET", "SHA-256", "u =", "idempot"]


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c:
        falhas.append(t)


def achado(t):
    achados.append(t)
    print("  ! achado: " + t)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def novo(w=360, h=800, **kw):
        c = br.new_context(viewport={"width": w, "height": h}, locale="pt-BR", **kw)
        pg = c.new_page()
        erros = []
        pg.on("pageerror", lambda e: erros.append(str(e)))
        pg.on("console", lambda m: erros.append(m.text) if m.type == "error" else None)
        pg.erros = erros
        return c, pg

    def ir(pg, rota, espera=500):
        pg.goto(B + rota)
        pg.wait_for_timeout(espera)
        return pg.inner_text("main")

    def pessoa(n, nome, f):
        print(f"\n[{n:02d}] {nome}")
        c, pg = novo()
        try:
            f(pg, c)
            ok(not pg.erros, f"[{n:02d}] sem erro de JavaScript no console ({pg.erros[:1]})")
        except Exception as e:  # um teste quebrado vira falha, não derruba os outros
            ok(False, f"[{n:02d}] {nome}: exceção {type(e).__name__}: {str(e)[:200]}")
        finally:
            c.close()

    # 1 — "meu saldo caiu e eu não fiz nada" (reclamação mais comum)
    def t1(pg, c):
        t = ir(pg, "#/")
        ok("Por que o saldo muda se eu não fiz nada?" in t, "a pergunta está na primeira tela, com as palavras da pessoa")
        pg.locator("text=Por que o saldo muda se eu não fiz nada?").first.click(); pg.wait_for_timeout(200)
        t = pg.inner_text("main")
        ok(("cota" in t.lower() and "dólar" in t.lower()), "a resposta fala do preço da cota e do dólar")
    pessoa(1, "Saldo caiu e a pessoa não mexeu em nada", t1)

    # 2 — Carla: o saldo despenca por causa do resgate; a pessoa acha que perdeu
    def t2(pg, c):
        t = ir(pg, "#/extrato?perfil=carla&mes=2025-06")
        ok("retirou" in t.lower() and "R$ 5.884,80" in t, "mostra quanto foi retirado no mês")
        i = t.find("Quanto eu tenho?"); trecho = t[i:i + 500]
        ok(re.search(r"retir", trecho, re.I) is not None or "não é perda" in t.lower() or "não significa" in t.lower(),
           "perto do saldo que caiu diz que o motivo foi o resgate (não parecer perda)")
    pessoa(2, "Carla: saldo cai porque ela retirou", t2)

    # 3 — "ganhei ou perdi?"
    def t3(pg, c):
        t = ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        i = t.find("O que mudou?"); trecho = t[i:i + 400]
        ok(re.search(r"ganh|perd|subiu|caiu|positivo|negativo|aument|diminu", trecho, re.I) is not None,
           "o cartão 'O que mudou?' usa palavra de gente (ganhou/perdeu/subiu/caiu), não só o sinal")
    pessoa(3, "Pessoa quer saber 'ganhei ou perdi?'", t3)

    # 4 — idoso: letra no máximo + modo noite
    def t4(pg, c):
        ir(pg, "#/extrato?perfil=bruno&mes=2025-03")
        for _ in range(6):
            b = pg.locator("button", has_text="A+")
            if b.count() and b.first.is_enabled(): b.first.click(); pg.wait_for_timeout(60)
        n = pg.locator("button", has_text=re.compile("Modo noite")).first
        if n.count(): n.click(); pg.wait_for_timeout(150)
        sw = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        ok(sw, "letra grande + modo noite: sem rolagem para o lado em 360 px")
        ok(pg.locator("main").inner_text() != "", "tela continua com conteúdo")
    pessoa(4, "Pessoa mais velha: letra grande e modo noite", t4)

    # 5 — celular pequeno 320 px: alvos de toque
    def t5(pg, c):
        pg.set_viewport_size({"width": 320, "height": 640}); ir(pg, "#/extrato")
        peq = pg.evaluate("""[...document.querySelectorAll('button, a, select, input, label')].filter(e=>{if(e.tagName==='INPUT'&&e.type==='radio'&&e.closest('label')) return false; if(e.tagName==='LABEL'&&!e.querySelector('input[type=radio]')) return false; const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&(r.height<24||r.width<24)&&getComputedStyle(e).visibility!=='hidden'}).map(e=>(e.innerText||e.id||e.tagName).slice(0,20))""")
        ok(len(peq) == 0, f"nenhum botão/campo menor que 24 px (WCAG 2.2 AA): {peq[:5]}")
        ok(pg.evaluate("document.documentElement.scrollWidth <= 321"), "sem rolagem lateral em 320 px")
    pessoa(5, "Celular pequeno (320 px)", t5)

    # 6 — só teclado
    def t6(pg, c):
        ir(pg, "#/simule")
        pg.keyboard.press("Tab")
        visiveis = 0
        for _ in range(12):
            pg.keyboard.press("Tab")
            f = pg.evaluate("(()=>{const e=document.activeElement; if(!e||e===document.body) return null; const s=getComputedStyle(e); return {t:e.tagName, o:s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0, b:s.boxShadow!=='none'}})()")
            if f and (f["o"] or f["b"]): visiveis += 1
        ok(visiveis >= 8, f"o foco do teclado aparece em quase todos os 12 itens ({visiveis}/12)")
        pg.fill("#c-valor", "1000"); pg.keyboard.press("Enter"); pg.wait_for_timeout(150)
        ok("Você leva" in pg.inner_text("main"), "digitar e apertar Enter mostra o resultado")
    pessoa(6, "Só usa o teclado", t6)

    # 7 — leitor de tela (estrutura): títulos, regiões, rótulos
    def t7(pg, c):
        for rota in ["#/", "#/extrato", "#/simule", "#/confianca"]:
            ir(pg, rota)
            h = pg.evaluate("[...document.querySelectorAll('h1,h2,h3,h4')].map(e=>+e.tagName[1])")
            pulo = any(b - a > 1 for a, b in zip(h, h[1:]))
            ok(not pulo and h.count(1) <= 1, f"{rota}: títulos em ordem, no máximo um h1 ({h[:8]})")
            sem = pg.evaluate("[...document.querySelectorAll('input,select,textarea')].filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')&&e.type!=='hidden').map(e=>e.id)")
            ok(not sem, f"{rota}: todo campo tem rótulo ({sem})")
            semalt = pg.evaluate("[...document.querySelectorAll('img')].filter(e=>!e.hasAttribute('alt')).length")
            ok(semalt == 0, f"{rota}: toda imagem tem alt")
    pessoa(7, "Leitor de tela (estrutura da página)", t7)

    # 8 — Desafio 2: R$ 10.000, e o vocabulário que a pessoa viu na internet: IOF, spread, VET
    def t8(pg, c):
        ir(pg, "#/simule"); pg.fill("#c-valor", "10000"); pg.wait_for_timeout(120)
        t = pg.inner_text("main")
        ok("Você leva" in t and "cotas" in t, "R$ 10.000 dá uma resposta em cotas")
        tem_iof = re.search(r"IOF", t) is not None
        tem_spread = re.search(r"spread", t, re.I) is not None
        if not (tem_iof and tem_spread):
            achado("Simule não usa as palavras que a pessoa já viu na internet (IOF, spread); 'taxa de entrada' e 'margem do câmbio' podem não ser reconhecidas")
        ok(tem_iof and tem_spread, "a tela liga 'taxa de entrada' a IOF e 'margem do câmbio' a spread")
    pessoa(8, "Quem leu sobre IOF e spread e procura essas palavras", t8)

    # 9 — digita valor do jeito dela
    def t9(pg, c):
        ir(pg, "#/simule")
        res = {}
        for v in ["10.000,00", "R$ 10.000", "10000,00", "10 000", "10000.00", "dez mil"]:
            pg.fill("#c-valor", v); pg.wait_for_timeout(80)
            t = pg.inner_text("main")
            res[v] = ("Você leva" in t, pg.locator(".caixa-erro").count() > 0)
        ok(all(a or b for a, b in res.values()), "todo jeito de digitar dá resposta ou aviso claro")
        ok(res["10.000,00"][0] and res["R$ 10.000"][0] and res["10000,00"][0], "formatos brasileiros comuns (10.000,00 / R$ 10.000 / 10000,00) são aceitos")
        if not res["10 000"][0]: achado("'10 000' (com espaço) não é aceito: aviso em vez de resposta")
        if not res["10000.00"][0]: achado("'10000.00' (ponto decimal) não é aceito")
    pessoa(9, "Digita o valor de vários jeitos", t9)

    # 10 — valor pequeno demais para uma cota
    def t10(pg, c):
        ir(pg, "#/simule"); pg.fill("#c-valor", "100"); pg.wait_for_timeout(120)
        t = pg.inner_text("main")
        ok(("Você leva 0" in t or pg.locator(".caixa-erro").count() > 0) and not RUIM.search(t), "R$ 100 não vira cota e explica sem assustar")
        ok(re.search(r"não\s+(dá|é possível|chega|compra|cobre)|menos de uma cota|nenhuma cota|0 cotas|mínimo para levar", t, re.I) is not None, "diz em palavras simples por que não comprou cota")
    pessoa(10, "Tenta com pouco dinheiro", t10)

    # 11 — comparar dois cenários (Desafio 2 pede ao menos dois)
    def t11(pg, c):
        ir(pg, "#/simule"); pg.click("input[name=nivel][value=medio]"); pg.wait_for_timeout(200)
        t = pg.inner_text("main")
        ok("Dois cenários lado a lado" in t and "197" in t and "179" in t, "o Simule mostra os dois cenários (197 e 179 cotas) lado a lado, sem precisar clicar")
        ok(pg.evaluate("document.documentElement.scrollWidth <= 361"), "comparação cabe na tela de 360 px")
    pessoa(11, "Compara dois cenários de câmbio", t11)

    # 12 — da simulação para o extrato e volta
    def t12(pg, c):
        ir(pg, "#/simule")
        b = pg.locator("text=Ver como isso aparece no meu extrato").first; b.click(); pg.wait_for_timeout(500)
        t = pg.inner_text("main")
        ok("simula" in t.lower() and "Quanto eu tenho?" in t, "o extrato da simulação abre e avisa que é simulado")
        pg.go_back(); pg.wait_for_timeout(300)
        ok(pg.locator("#c-valor").count() == 1 and "No extrato de janeiro" not in pg.inner_text("main"), "o botão Voltar do navegador fecha o extrato simulado e continua no Simule")
        ok("simule" in pg.url, "o Voltar não sai do site")
    pessoa(12, "Vai da simulação ao extrato e volta", t12)

    # 13 — toca em todos os '?' e bonecos
    def t13(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        qs = pg.locator("button[aria-label*='dúvida' i], button.ajuda, .duvida button, button:has-text('?')")
        n = min(qs.count(), 10)
        for i in range(n):
            try: qs.nth(i).click(timeout=1500); pg.wait_for_timeout(80)
            except Exception: pass
        ok(pg.evaluate("document.documentElement.scrollWidth <= 361"), f"depois de tocar {n} '?' nada estoura a tela")
        ok(not RUIM.search(pg.inner_text("main")), "nenhum texto estranho depois dos toques")
    pessoa(13, "Toca em todos os '?'", t13)

    # 14 — vai e volta pelo menu e usa o botão Voltar
    def t14(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-05")
        pg.locator("a", has_text="Simule").first.click(); pg.wait_for_timeout(300)
        pg.go_back(); pg.wait_for_timeout(300)
        t = pg.inner_text("main")
        ok("Quanto eu tenho?" in t and "maio de 2025" in t.lower(), "Voltar do Simule leva ao extrato de maio de 2025, do jeito que estava")
        pg.locator("a", has_text="Saldo Explicado").first.click(); pg.wait_for_timeout(300)
        pg.go_back(); pg.wait_for_timeout(300)
        ok("Quanto eu tenho?" in pg.inner_text("main"), "Voltar do Início também")
    pessoa(14, "Vai e volta pelo menu e usa o botão Voltar", t14)

    # 15 — manda o link para um parente
    def t15(pg, c):
        ir(pg, "#/extrato?perfil=carla&mes=2025-09")
        url = pg.url
        c2, pg2 = novo(390, 844)
        pg2.goto(url); pg2.wait_for_timeout(600)
        t = pg2.inner_text("main")
        ok("Carla" in t and "setembro de 2025" in t.lower(), "o link compartilhado abre o mesmo investidor e mês")
        c2.close()
    pessoa(15, "Compartilha o link com outra pessoa", t15)

    # 16 — F5
    def t16(pg, c):
        ir(pg, "#/extrato?perfil=bruno&mes=2025-07")
        pg.reload(); pg.wait_for_timeout(600)
        ok("Bruno" in pg.inner_text("main") and "julho de 2025" in pg.inner_text("main").lower(), "atualizar a página mantém investidor e mês")
    pessoa(16, "Atualiza a página (F5)", t16)

    # 17 — Bruno: mês sem movimento
    def t17(pg, c):
        t = ir(pg, "#/extrato?perfil=bruno&mes=2025-03")
        ok(re.search(r"nada|nenhum|sem movimento|não (colocou|retirou|mexeu)", t, re.I) is not None, "mês sem movimento diz com palavras que a pessoa não colocou nem retirou")
        ok(not RUIM.search(t), "sem texto estranho")
    pessoa(17, "Bruno: mês em que não fez nada", t17)

    # 18 — os 36 meses: lê a primeira tela e só
    def t18(pg, c):
        falhou = []
        for per in ["ana", "bruno", "carla"]:
            for m in range(1, 13):
                t = ir(pg, f"#/extrato?perfil={per}&mes=2025-{m:02d}", 120)
                if RUIM.search(t) or "Quanto eu tenho?" not in t: falhou.append((per, m))
        ok(not falhou, f"36 meses sem texto estranho e com as cinco respostas ({falhou[:3]})")
    pessoa(18, "Abre os 36 meses um por um", t18)

    # 19 — 30 segundos: o saldo aparece sem rolar?
    def t19(pg, c):
        ir(pg, "#/extrato?perfil=ana&mes=2025-04", 700)
        y = pg.evaluate("(()=>{const e=[...document.querySelectorAll('*')].find(x=>x.children.length===0&&x.textContent.trim()==='Quanto eu tenho?'); if(!e) return null; return e.getBoundingClientRect().top})()")
        if y is not None and y > 800: achado(f"No celular (360×800) o cartão 'Quanto eu tenho?' começa a {int(y)} px do topo: a pessoa precisa rolar antes de ver o saldo")
        ok(y is not None and y < 800, f"o saldo começa dentro da primeira tela do celular (topo a {y} px)")
    pessoa(19, "Quer a resposta em 30 segundos, no celular", t19)

    # 20 — sem JavaScript
    def t20(pg, c):
        c2 = br.new_context(java_script_enabled=False, locale="pt-BR"); p2 = c2.new_page(); p2.goto(B); p2.wait_for_timeout(300)
        t = p2.inner_text("body")
        ok(re.search(r"JavaScript", t) is not None and len(t) > 20, "sem JavaScript aparece um aviso em português, não página em branco")
        c2.close()
    pessoa(20, "Navegador sem JavaScript", t20)

    # 21 — celular lento (CPU 4x mais lenta + rede 3G)
    def t21(pg, c):
        cdp = c.new_cdp_session(pg)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        cdp.send("Network.enable"); cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 150, "downloadThroughput": 250 * 1024, "uploadThroughput": 100 * 1024})
        t0 = time.time(); pg.goto(B + "#/extrato?perfil=ana&mes=2025-04", wait_until="load")
        pg.wait_for_selector("text=Quanto eu tenho?", timeout=20000); dt = time.time() - t0
        ok(dt < 6, f"celular simples em 3G mostra o extrato em {dt:.1f} s (limite 6 s)")
    pessoa(21, "Celular lento, internet fraca", t21)

    # 22 — o que a pessoa envia pela rede (privacidade)
    def t22(pg, c):
        reqs = []
        pg.on("request", lambda r: reqs.append((r.method, r.url)))
        ir(pg, "#/simule"); pg.fill("#c-valor", "12345"); pg.wait_for_timeout(200)
        ir(pg, "#/extrato?perfil=ana&mes=2025-04"); ir(pg, "#/confianca"); ir(pg, "#/")
        fora = [r for r in reqs if not r[1].startswith(B) and not r[1].startswith("data:")]
        posts = [r for r in reqs if r[0] != "GET"]
        ok(not fora, f"nenhuma chamada a outro endereço ({fora[:2]})")
        ok(not posts, f"nenhum envio (POST/PUT) ({posts[:2]})")
        ok(not any("12345" in u for _, u in reqs), "o valor digitado não aparece em nenhum endereço")
    pessoa(22, "Quer saber se algo dela sai do aparelho", t22)

    # 23 — avaliador curioso: procura dado pessoal do autor em qualquer tela e na API
    def t23(pg, c):
        achou = []
        for rota in ["#/", "#/extrato", "#/simule", "#/confianca", "#/privacidade", "#/api", "#/cofre"]:
            t = ir(pg, rota, 250)
            for pad in [re.escape(n) for n in TITULAR] + [r"@[A-Za-z0-9.-]+\.[a-z]{2,}", r"\(?\d{2}\)?\s?9?\d{4}-?\d{4}", r"\d{3}\.\d{3}\.\d{3}-\d{2}"]:
                if re.search(pad, t): achou.append((rota, pad))
        ok(not achou, f"nenhuma tela mostra nome, e-mail, telefone ou CPF do autor ({achou})")
        corpo = ""
        for u in ["api/index.json", "llms.txt", "README.md", "AI_USE.md", "SECURITY.md", ".well-known/security.txt", "CONTRIBUTING.md"]:
            r = pg.request.get(B + u)
            if r.ok: corpo += r.text()
        ok(not re.search(r"@[A-Za-z0-9.-]+\.[a-z]{2,}", corpo.replace("users.noreply.github.com", "")), "arquivos públicos de texto sem e-mail")
        if any(n in corpo for n in TITULAR): achado("O nome do titular aparece em arquivo público de texto (README/AI_USE/etc.)")
    pessoa(23, "Avaliador curioso procura dados pessoais do autor", t23)

    # 24 — aba anônima / armazenamento bloqueado
    def t24(pg, c):
        c2, p2 = novo()
        p2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('bloqueado')}});Object.defineProperty(window,'sessionStorage',{get(){throw new Error('bloqueado')}});")
        p2.goto(B + "#/extrato?perfil=ana&mes=2025-04"); p2.wait_for_timeout(700)
        ok("Quanto eu tenho?" in p2.inner_text("main"), "com armazenamento bloqueado o extrato abre")
        p2.goto(B + "#/simule"); p2.wait_for_timeout(300); p2.fill("#c-valor", "10200"); p2.wait_for_timeout(100)
        ok("197 cotas" in p2.inner_text("main"), "e o Simule calcula 197 cotas")
        ok(not [e for e in p2.erros if "bloqueado" in e], "sem erro por causa do bloqueio")
        c2.close()
    pessoa(24, "Aba anônima com armazenamento bloqueado", t24)

    # 25 — sem internet depois de abrir
    def t25(pg, c):
        ir(pg, "#/simule"); ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        c.set_offline(True)
        pg.select_option("#sel-mes", "2025-08"); pg.wait_for_timeout(300)
        ok("agosto de 2025" in pg.inner_text("main").lower(), "trocar de mês funciona sem internet")
        pg.locator("a", has_text="Simule").first.click(); pg.wait_for_timeout(300)
        pg.fill("#c-valor", "10200"); pg.wait_for_timeout(100)
        ok("197 cotas" in pg.inner_text("main"), "Simule funciona sem internet")
        c.set_offline(False)
    pessoa(25, "Perde a internet depois de abrir", t25)

    # 26 — zoom 400% (reflow)
    def t26(pg, c):
        pg.set_viewport_size({"width": 320, "height": 256}); ir(pg, "#/extrato?perfil=ana&mes=2025-04")
        ok(pg.evaluate("document.documentElement.scrollWidth <= 321"), "320×256 (zoom 400%): sem rolagem lateral no extrato")
        ir(pg, "#/simule")
        ok(pg.evaluate("document.documentElement.scrollWidth <= 321"), "320×256: sem rolagem lateral no Simule")
    pessoa(26, "Zoom de 400% no computador", t26)

    # 27 — contraste no modo noite em todas as telas
    def t27(pg, c):
        ir(pg, "#/")
        n = pg.locator("button", has_text=re.compile("Modo noite")).first
        if n.count(): n.click(); pg.wait_for_timeout(150)
        ruins = []
        for rota in ["#/", "#/extrato?perfil=ana&mes=2025-04", "#/simule", "#/confianca"]:
            ir(pg, rota, 300)
            r = pg.evaluate("""(()=>{
              const lum=c=>{const a=c.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]};
              const fundo=e=>{while(e){const b=getComputedStyle(e).backgroundColor; if(b&&!/rgba\\(.*,\\s*0\\)|transparent/.test(b)) return b; e=e.parentElement} return 'rgb(255,255,255)'};
              const ruins=[];
              for(const e of document.querySelectorAll('main p, main li, main td, main th, main button, main label, main h1, main h2, main h3, main a')){
                if(!e.childNodes.length||![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())) continue;
                const s=getComputedStyle(e); if(s.visibility==='hidden'||s.display==='none') continue;
                const f=lum(s.color), g=lum(fundo(e)); const cr=(Math.max(f,g)+0.05)/(Math.min(f,g)+0.05);
                const gr=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&+s.fontWeight>=700);
                if(cr<(gr?3:4.5)) ruins.push((e.innerText||'').slice(0,25)+' '+cr.toFixed(2));
              } return ruins.slice(0,4)})()""")
            if r: ruins.append((rota, r))
        ok(not ruins, f"contraste AA no modo noite em 4 telas ({ruins[:2]})")
    pessoa(27, "Usa à noite (modo noite)", t27)

    # 28 — vocabulário difícil na primeira tela do extrato e do início
    def t28(pg, c):
        achou = {}
        for rota in ["#/", "#/extrato?perfil=ana&mes=2025-04", "#/simule"]:
            t = ir(pg, rota)
            vis = pg.evaluate("[...document.querySelectorAll('main')].map(m=>{const c=m.cloneNode(true); c.querySelectorAll('details').forEach(d=>d.remove()); return c.innerText})[0]")
            ruins = [j for j in JARGAO if j.lower() in vis.lower() and not (j == "custódia" and re.search(r"guarda[^.]{0,40}custódia", vis, re.I))]
            if ruins: achou[rota] = ruins
        ok(not achou, f"nenhuma palavra técnica solta fora dos blocos 'técnico' ({achou})")
    pessoa(28, "Pessoa que trava em palavra difícil", t28)

    # 29 — nenhuma saída para fora do site nas telas da pessoa leiga
    def t29(pg, c):
        ext = []
        for rota in ["#/", "#/extrato", "#/simule", "#/confianca"]:
            ir(pg, rota, 250)
            ext += pg.evaluate("[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')).filter(h=>/^(https?:)?\\/\\//.test(h)||h.startsWith('api/')||h.endsWith('.json')||h.endsWith('.csv'))")
        ok(not ext, f"as telas da pessoa leiga não levam a GitHub, JSON ou CSV ({ext[:3]})")
    pessoa(29, "Pessoa leiga clica em tudo que é link", t29)

    # 30 — toda a bateria de uso rápido: três perfis, Simule 3 níveis, sem erro e sem rolagem lateral
    def t30(pg, c):
        for w in (320, 360, 390, 768, 1280):
            pg.set_viewport_size({"width": w, "height": 800})
            for rota in ["#/", "#/extrato?perfil=carla&mes=2025-06", "#/simule"]:
                ir(pg, rota, 200)
                if not pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"):
                    ok(False, f"{w}px {rota}: rolagem lateral")
        ok(True, "5 larguras × 3 telas sem rolagem lateral")
    pessoa(30, "Qualquer tamanho de tela", t30)

    br.close()

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
print(f"ACHADOS: {len(achados)}")
for a in achados: print("  - " + a)
sys.exit(1 if falhas else 0)
