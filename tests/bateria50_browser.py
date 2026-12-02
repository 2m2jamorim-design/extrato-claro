# Bateria de 50 testes (parte 2: 7 testes no navegador). A parte 1 (43 testes) está em bateria50_node.mjs.
# Uso: npm run serve (porta 8000) em outro terminal; python3 tests/bateria50_browser.py [saida.json]
import os, sys, json, hashlib, random, re, time
from playwright.sync_api import sync_playwright
B = os.environ.get("BASE", "http://localhost:8000/")
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + "/"
SENHA = "frase longa e secreta do teste 2026"
SAIDA = sys.argv[1] if len(sys.argv) > 1 else "/tmp/resultados_browser.json"
resultados = []
JS_CONTRASTE = """() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({r,g,b}) => { const f = (v) => { v/=255; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4); }; return .2126*f(r)+.7152*f(g)+.0722*f(b); };
  const fundo = (el) => { while (el) { const c = parse(getComputedStyle(el).backgroundColor); if (c && c.a > .9) return c; el = el.parentElement; } return {r:255,g:255,b:255,a:1}; };
  const falhas = []; const vistos = new Set();
  const alvos = document.querySelectorAll('main *, header *, footer *, .faixa');
  for (const el of alvos) {
    const tem = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!tem) continue;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.visibility === 'hidden' || cs.display === 'none' || r.width === 0 || r.height === 0) continue;
    const isSvg = el instanceof SVGElement; const cor = parse(isSvg ? cs.fill : cs.color); if (!cor) continue;
    const bg = fundo(el); const L1 = lum(cor), L2 = lum(bg); const ratio = (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
    const px = parseFloat(cs.fontSize); const negrito = parseInt(cs.fontWeight) >= 700; const grande = px >= 24 || (px >= 18.66 && negrito);
    const min = grande ? 3 : 4.5;
    if (ratio < min) { const k = el.tagName + el.textContent.trim().slice(0,30); if (!vistos.has(k)) { vistos.add(k); falhas.push(ratio.toFixed(2) + ' ' + el.tagName + '.' + el.className + ' "' + el.textContent.trim().slice(0,40) + '"'); } }
  }
  return falhas;
}"""

def teste(n, grupo, titulo, objetivo, metodo, esperado):
    def deco(fn):
        t0 = time.time(); veredito = "PASSOU"
        try: observado = fn()
        except AssertionError as e: veredito, observado = "FALHOU", "Falha: " + str(e)
        except Exception as e: veredito, observado = "FALHOU", "Erro inesperado: " + repr(e)[:600]
        resultados.append(dict(id=f"T{n:02d}", grupo=grupo, titulo=titulo, objetivo=objetivo, metodo=metodo, esperado=esperado, observado=observado, veredito=veredito, ms=round((time.time() - t0) * 1000)))
        print(("✓ " if veredito == "PASSOU" else "✗ ") + f"T{n:02d} {titulo}")
        if veredito == "FALHOU": print("    " + observado[:700])
        return fn
    return deco

def novo_contexto(br, **kw):
    ctx = br.new_context(viewport=kw.pop("viewport", {"width": 1100, "height": 900}), **kw)
    erros = []
    pg = ctx.new_page()
    pg.on("console", lambda m: erros.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: erros.append("pageerror: " + str(e)))
    pg.on("dialog", lambda d: (erros.append("DIALOGO: " + d.message), d.dismiss()))
    return ctx, pg, erros

ROTAS = ["#/", "#/extrato", "#/simule", "#/confianca", "#/privacidade?extras=1", "#/api?extras=1", "#/cofre?extras=1"]
HOSTIS = ["#/naoexiste", "#/<img src=x onerror=window.__xss=1>", "#/extrato?perfil=<script>window.__xss=1</script>&mes=9999-99", "#/extrato?perfil=zzz&mes=abc", "#/../../etc/passwd", "#/extrato?perfil=ana&mes=2030-01", "#/extrato?perfil=ana&mes=2025-00", "#/simule?valor=-1&cambio=abc", "#/%00%ff", "#/" + "a" * 5000]

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])

    @teste(44, "H. Navegador", "Todas as páginas abrem sem erro, e endereços malucos não quebram nada",
           "Garantir que nenhuma rota (nem inventada, nem com lixo/HTML/script na URL) gera erro, janela de alerta ou execução de código.",
           "Abre as 7 páginas e 10 endereços hostis (rota inexistente, <img onerror>, <script> no parâmetro, mês 9999-99, ../../etc/passwd, bytes nulos, 5.000 caracteres...) e confere erros de console, alertas, variável __xss, título h1 e texto na tela.",
           "0 erros, 0 alertas, __xss indefinido; páginas inválidas caem na tela inicial.")
    def _():
        ctx, pg, erros = novo_contexto(br); linhas = []
        pg.goto(B); pg.wait_for_selector("main h1")
        for r in ROTAS + HOSTIS:
            pg.evaluate("(h) => { location.hash = h; }", r[1:]) if False else pg.goto(B + r); pg.wait_for_timeout(250)
            h1 = pg.locator("main h1").count(); txt = pg.inner_text("main"); xss = pg.evaluate("window.__xss")
            assert xss is None, f"{r[:40]}: código executou"
            assert h1 == 1, f"{r[:40]}: {h1} títulos h1"
            assert len(txt.strip()) > 20, f"{r[:40]}: tela vazia"
            linhas.append(f"{r[:60]:60s} → h1 \"{pg.inner_text('main h1')[:40]}\"")
        assert not erros, "erros: " + "; ".join(erros[:3])
        ctx.close()
        return f"{len(ROTAS)} páginas + {len(HOSTIS)} endereços hostis; 0 erros no console, 0 alertas, window.__xss indefinido.\n" + "\n".join(linhas)

    @teste(45, "H. Navegador", "Teclado e estrutura: foco visível, nomes acessíveis, idioma, título por página",
           "Garantir que quem usa só o teclado ou leitor de tela consegue navegar (acessibilidade básica, WCAG 2.2).",
           "Em cada página: idioma, título único, 1 main/nav/header, imagens com alt, todo campo/botão/link com nome. Depois pressiona Tab até 60 vezes na página inicial e mede se cada elemento focado mostra contorno visível.",
           "Estrutura correta e 100% dos focos visíveis.")
    def _():
        ctx, pg, erros = novo_contexto(br); titulos = {}; linhas = []
        for r in ROTAS:
            pg.goto(B + r); pg.wait_for_selector("main h1"); pg.wait_for_timeout(200)
            info = pg.evaluate("""() => { const nome = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent || el.textContent || el.value || el.getAttribute('title') || (el.id && document.querySelector('label[for="'+el.id+'"]')?.textContent) || el.closest('label')?.textContent || '').trim();
              const sem = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea')].filter(e => !nome(e)).map(e => e.tagName + '#' + e.id);
              return { lang: document.documentElement.lang, titulo: document.title, main: document.querySelectorAll('main').length, nav: document.querySelectorAll('nav').length, header: document.querySelectorAll('header').length, semAlt: [...document.querySelectorAll('img:not([alt])')].length, semNome: sem, rolagem: document.documentElement.scrollWidth > innerWidth + 1 }; }""")
            assert info["lang"] == "pt-BR", r; assert info["main"] == 1 and info["nav"] >= 1 and info["header"] >= 1, f"{r}: marcos {info}"
            assert info["semAlt"] == 0 and not info["semNome"], f"{r}: sem nome {info['semNome']}"
            titulos[r] = info["titulo"]; linhas.append(f"{r:14s} título \"{info['titulo']}\"; main={info['main']} nav={info['nav']} header={info['header']}; sem nome acessível: 0")
        assert len(set(titulos.values())) == len(ROTAS), "títulos repetidos: " + str(titulos)
        pg.goto(B + "#/"); pg.wait_for_selector("main h1"); pg.mouse.click(5, 5); vistos = []; semfoco = []
        for i in range(60):
            pg.keyboard.press("Tab")
            f = pg.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); const visivel = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none'; return { desc: e.tagName + (e.id ? '#' + e.id : '') + ' ' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 25), visivel }; }""")
            if not f: continue
            if not vistos or vistos[-1] != f["desc"]: vistos.append(f["desc"])
            if not f["visivel"]: semfoco.append(f["desc"])
        assert vistos, "Tab não focou nada"; assert not semfoco, "foco invisível em: " + str(semfoco[:5])
        assert not erros, erros[:2]; ctx.close()
        return "\n".join(linhas) + f"\nTab na página inicial: {len(vistos)} elementos diferentes focados em sequência ({', '.join(vistos[:6])}…); todos com contorno de foco visível."

    @teste(46, "H. Navegador", "Texto ampliado 200% em tela de celular e modo escuro: sem rolagem lateral e com contraste",
           "Garantir que quem aumenta a letra ou usa o modo escuro continua lendo tudo (WCAG 1.4.4, 1.4.10 e 1.4.3).",
           "Largura 320 px com a letra em 200%, em 7 páginas: mede rolagem lateral. Depois ativa o modo escuro e mede a razão de contraste de todo texto visível nas 7 páginas (mínimo 4,5:1; 3:1 para texto grande).",
           "Zero rolagem lateral e zero falhas de contraste.")
    def _():
        ctx, pg, erros = novo_contexto(br, viewport={"width": 320, "height": 700}); linhas = []; lateral = []
        for r in ROTAS:
            pg.goto(B + r); pg.wait_for_selector("main h1"); pg.evaluate("document.documentElement.style.setProperty('font-size', '200%', 'important')"); pg.wait_for_timeout(200)
            if pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1"): lateral.append(r)
        assert not lateral, "rolagem lateral com letra 200%: " + str(lateral); linhas.append(f"Largura 320 px + letra 200%: {len(ROTAS)} páginas sem rolagem lateral.")
        ctx.close()
        for esquema in ["light", "dark"]:
            ctx, pg, erros = novo_contexto(br, viewport={"width": 1100, "height": 900}, color_scheme=esquema); falhas = []
            for r in ROTAS:
                pg.goto(B + r); pg.wait_for_selector("main h1"); pg.wait_for_timeout(150)
                falhas += [f"{r}: {x}" for x in pg.evaluate(JS_CONTRASTE)]
            assert not falhas, f"contraste ({esquema}): " + "; ".join(falhas[:4])
            linhas.append(f"Modo {'escuro' if esquema == 'dark' else 'claro'}: {len(ROTAS)} páginas, 0 textos abaixo do contraste mínimo.")
            ctx.close()
        return "\n".join(linhas)

    @teste(47, "H. Navegador", "Simulador na tela = motor: 30 valores digitados por uma 'pessoa'",
           "Garantir que o que a pessoa vê (e formata) é exatamente o que o motor calcula, sem diferença de arredondamento na interface.",
           "Digita 30 pares valor/câmbio sorteados (inclui formatos 1.020,00, 1020, R$ 1.020,00), lê 'Você leva N cotas' e a sobra na tela e compara com simular() executado dentro da própria página.",
           "30 de 30 iguais.")
    def _():
        ctx, pg, erros = novo_contexto(br); pg.goto(B + "#/simule"); pg.wait_for_selector("#c-valor"); rnd = random.Random(11); linhas = []
        for i in range(30):
            valor = rnd.choice([rnd.randint(2000, 9999999) for _ in range(1)]); cambio = rnd.randint(300, 900)
            reais, cent = divmod(valor, 100); milhar = f"{reais:,}".replace(",", ".")
            forma = rnd.choice([f"{milhar},{cent:02d}", f"R$ {milhar},{cent:02d}", f"{reais}.{cent:02d}"])
            cam = f"{cambio // 100},{cambio % 100:02d}"
            pg.fill("#c-valor", forma); pg.fill("#c-cambio", cam); pg.wait_for_timeout(120)
            esp = pg.evaluate("async ([v, c]) => { const E = await import('/src/engine.js'); const s = E.simular({ valorBRL: v, cambioRef: c }); return s.ok ? { cotas: s.cotas, sobra: E.fmtCentavosBRL(s.sobraBRL), ok: true } : { ok: false }; }", [valor, cambio])
            txt = pg.inner_text("main").replace("\n", " ")
            if esp["ok"]:
                m = re.search(r"Você leva (\d+) cotas?", txt); assert m, f"[{forma}/{cam}] sem 'Você leva': {txt[:120]}"
                assert int(m.group(1)) == esp["cotas"], f"[{forma} / {cam}] tela {m.group(1)} × motor {esp['cotas']}"
                if esp["cotas"] and esp["sobra"] != "R$ 0,00": assert esp["sobra"] in txt, f"sobra {esp['sobra']} não aparece na tela"
                linhas.append(f"{forma:>18s} a {cam}: tela {m.group(1)} cotas = motor {esp['cotas']} (sobra {esp['sobra']})")
            else:
                linhas.append(f"{forma:>18s} a {cam}: valor não cobre tarifa + 1 cota; tela: \"{txt[txt.find('Não') if 'Não' in txt else 0:][:60]}\"")
        assert not erros, erros[:2]; ctx.close()
        return f"30 de 30 simulações digitadas coincidem com o motor.\n" + "\n".join(linhas[:30])

    @teste(48, "H. Navegador", "Extrato na tela = API (36 meses) e impressão digital da página 'Confiança' = SHA-256 real",
           "Garantir que o site, a API e os arquivos de dados contam a mesma história, e que a 'impressão digital' mostrada é verdadeira.",
           "Abre os 36 extratos (3 perfis × 12 meses), compara o valor do saldo no primeiro cartão com o da API formatado; calcula SHA-256 dos arquivos de dados no computador e compara com os códigos da página Confiança.",
           "36 saldos iguais; 2 hashes iguais.")
    def _():
        ctx, pg, erros = novo_contexto(br); n = 0
        pg.goto(B); pg.wait_for_selector("main h1")
        for perfil in ["ana", "bruno", "carla"]:
            api = json.load(open(RAIZ + f"api/v1/extrato/{perfil}.json"))
            for m in api["meses"]:
                pg.goto(B + f"#/extrato?perfil={perfil}&mes={m['mes']}"); pg.wait_for_selector(".cartoes .cartao"); pg.wait_for_timeout(60)
                esp = pg.evaluate("async (u) => { const E = await import('/src/engine.js'); return E.fmtBRL(u); }", m["saldo_final_u"])
                tela = pg.inner_text(".cartoes .cartao:first-child")
                assert esp in tela, f"{perfil} {m['mes']}: esperado {esp}, tela: {tela[:80]!r}"; n += 1
        pg.goto(B + "#/confianca"); pg.click("summary:has-text('conferir em detalhe')"); pg.wait_for_selector("dl code"); pg.wait_for_function("document.querySelectorAll('dl code').length >= 2 && document.querySelector('dl code').textContent.length >= 60")
        mostrados = [c.strip() for c in pg.locator("dl code").all_inner_texts()]
        reais = [hashlib.sha256(open(RAIZ + f, "rb").read()).hexdigest() for f in ["data/movimentos.csv", "data/cotacoes.csv"]]
        assert mostrados[:2] == reais, f"hash da página {mostrados[:2]} ≠ calculado {reais}"
        assert not erros, erros[:2]; ctx.close()
        return f"{n} saldos finais de mês conferidos (tela × API): todos iguais.\nSHA-256 mostrado em Confiança = calculado aqui:\n  movimentos.csv {reais[0]}\n  cotacoes.csv   {reais[1]}"

    @teste(49, "H. Navegador", "Cofre: XSS, bloqueio, armazenamento e rede (o que o proprietário NÃO vê)",
           "Provar no navegador real que dados privados não vazam: nem para a tela depois de bloquear, nem para o disco legível, nem para a rede, nem executam código.",
           "Cria cofre com nome de aparelho malicioso (<img onerror>), importa movimentos com marcador secreto e um id hostil, bloqueia, e confere: nenhum código executou, id hostil recusado, marcador some da tela, localStorage/cookies vazios, IndexedDB sem nada legível, todas as requisições são GET ao próprio site.",
           "Tudo isolado; 0 requisições externas ou de envio.")
    def _():
        ctx, pg, erros = novo_contexto(br); reqs = []
        pg.on("request", lambda r: reqs.append((r.method, r.url)))
        pg.goto(B + "#/cofre?extras=1"); pg.wait_for_timeout(500); pg.click("text=Criar meu cofre")
        mau = "<img src=x onerror=window.__xss=1>Notebook"
        pg.fill("#c-nome", mau); pg.fill("#c-senha", SENHA); pg.fill("#c-senha2", SENHA); pg.click("button:has-text('Criar cofre')")
        pg.wait_for_selector("#cod-rec", timeout=20000); rec = pg.inner_text("#cod-rec"); pg.check("#anotei"); pg.click("button:has-text('Continuar')"); pg.wait_for_timeout(300)
        pg.locator("button.aba", has_text="Meus movimentos").first.click(); pg.wait_for_timeout(200)
        csv = "id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\nZZ-SEGREDO-1,meu,2024-12-31,abertura,100,10.00,USD,5.00,0.00\nZZ-SEGREDO-2,meu,2025-03-10,aporte,5,10.40,USD,5.30,10.00\n"
        pg.fill("#imp-csv", '<img src=x onerror=window.__xss=1>,meu,2025-03-10,aporte,5,10.40,USD,5.30,10.00\n'.join(["id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\n", ""]))
        pg.click("button:has-text('Importar')"); pg.wait_for_timeout(500); msg_hostil = pg.inner_text("main")
        assert "não é aceito" in msg_hostil or "Não importei" in msg_hostil, "id hostil não foi recusado: " + msg_hostil[:200]
        pg.fill("#imp-csv", csv); pg.click("button:has-text('Importar')"); pg.wait_for_timeout(600)
        assert "importados" in pg.inner_text("main")
        assert pg.evaluate("window.__xss") is None, "código executou"; assert pg.locator("main img").count() == 0, "apareceu <img> vindo de texto"
        pg.locator("button.aba", has_text="Meus movimentos").first.click(); assert "ZZ-SEGREDO" in pg.inner_text("main")
        pg.click("button:has-text('Bloquear agora')"); pg.wait_for_timeout(500)
        tela = pg.content()
        assert "ZZ-SEGREDO" not in tela and "Notebook" not in pg.inner_text("main"), "dados privados continuam no DOM depois de bloquear"
        armaz = pg.evaluate("() => ({ ls: localStorage.length, ss: Object.keys(sessionStorage).filter((k) => k !== 'saldo_extras').length, ck: document.cookie })")
        assert armaz["ls"] == 0 and armaz["ss"] == 0 and armaz["ck"] == "", str(armaz)
        dump = pg.evaluate("""async () => { const out = []; const dbs = await indexedDB.databases(); for (const d of dbs) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); }); for (const n of db.objectStoreNames) { const st = db.transaction(n).objectStore(n); const all = await new Promise((r) => { const q = st.getAll(); q.onsuccess = () => r(q.result); }); out.push(JSON.stringify(all)); } db.close(); } return out.join('\\n'); }""")
        for proibido in ["ZZ-SEGREDO", SENHA, rec, "Notebook", "onerror"]: assert proibido not in dump, f"IndexedDB legível: {proibido}"
        origem = B.rstrip("/")
        externas = [r for r in reqs if not r[1].startswith(origem) and not r[1].startswith("data:") and not r[1].startswith("blob:")]; nao_get = [r for r in reqs if r[0] != "GET"]
        assert not externas and not nao_get, f"externas {externas[:3]} / não-GET {nao_get[:3]}"
        assert not [e for e in erros if "DIALOGO" in e], erros; ctx.close()
        return (f"Nome de aparelho <img onerror> virou texto inofensivo (0 <img> na tela; window.__xss indefinido). Id hostil recusado: \"{msg_hostil[msg_hostil.find('Não importei'):][:110]}\".\n"
                f"Depois de 'Bloquear agora': nenhum marcador secreto no DOM. localStorage={armaz['ls']}, sessionStorage={armaz['ss']}, cookies vazios.\n"
                f"IndexedDB: {len(dump)} bytes cifrados; nenhuma das 5 palavras procuradas (marcador, senha, código de recuperação, nome do aparelho, 'onerror').\n"
                f"Rede: {len(reqs)} requisições, todas GET para {origem}; 0 externas, 0 de envio (POST/PUT).")

    @teste(50, "H. Navegador", "Peso da página e funcionamento sem internet depois de carregada",
           "Medir o custo de carregar (importante em celular com plano de dados) e provar que o cálculo é local: sem internet, depois de aberto, tudo continua funcionando.",
           "Carrega a página inicial medindo requisições e bytes; desliga a rede do navegador; navega por todas as páginas, faz uma simulação e abre um extrato.",
           "Peso total abaixo de 600 KB e todas as funções sem rede.")
    def _():
        ctx, pg, erros = novo_contexto(br); resp = []
        pg.on("response", lambda r: resp.append((r.url, len(r.body()) if r.ok else 0)))
        t0 = time.time(); pg.goto(B); pg.wait_for_selector("main h1"); pg.wait_for_load_state("networkidle"); dt = time.time() - t0
        total = sum(b for _, b in resp); maiores = sorted(resp, key=lambda x: -x[1])[:4]
        assert total < 600_000, f"{total} bytes"
        ctx.set_offline(True); linhas = []
        for r in ROTAS + ["#/extrato?perfil=bruno&mes=2025-07"]:
            pg.evaluate("(h) => { location.hash = h; }", r[1:]); pg.wait_for_timeout(200); assert len(pg.inner_text("main").strip()) > 20, f"offline: {r} vazia"
        pg.evaluate("location.hash='/simule'"); pg.wait_for_selector("#c-valor"); pg.fill("#c-valor", "10.200,00"); pg.fill("#c-cambio", "5,00"); pg.wait_for_timeout(250)
        assert "197 cotas" in pg.inner_text("main"), "simulação offline falhou"
        assert not erros, erros[:2]; ctx.close()
        return (f"Carregamento: {len(resp)} requisições, {total / 1024:.0f} KB no total em {dt * 1000:.0f} ms (rede local). Maiores: " + "; ".join(f"{u.replace(B, '/')} {b / 1024:.0f} KB" for u, b in maiores) + ".\n"
                "Sem internet (rede desligada depois do carregamento): 8 telas abriram e a simulação de R$ 10.200,00 a 5,00 devolveu 197 cotas (valor oficial do cenário A).")

    br.close()

json.dump(resultados, open(SAIDA, "w"), indent=1, ensure_ascii=False)
print(f"\n{sum(r['veredito'] == 'PASSOU' for r in resultados)}/{len(resultados)} passaram")
