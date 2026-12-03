"""Rodada 3 de 30 pessoas simuladas: confere as CONTAS e as FALAS dos bonecos contra uma conta independente (Python + API),
o custo total com a margem do câmbio, o caminho do dinheiro, o link da simulação, o alerta de custo, o resgate, os documentos
fictícios e a ponte Simule → extrato. Uso: servidor em :8000 e python3 tests/e2e_30pessoas_3.py"""
import re, sys, json, csv, random
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
falhas = []
RUIM = re.compile(r"NaN|undefined|Infinity|\[object|\$\{")
random.seed(20261203)


def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)


def reais(txt):  # "R$ 1.234,56" -> centavos (int); aceita sinal
    m = re.search(r"([−-])?\s?R\$\s?([\d.]+,\d{2})", txt)
    if not m: return None
    v = int(m.group(2).replace(".", "").replace(",", ""))
    return -v if m.group(1) else v


def todos_reais(txt): return [int(x.replace(".", "").replace(",", "")) for x in re.findall(r"R\$\s?([\d.]+,\d{2})", txt)]


# ---------- conta independente do simulador (regras publicadas), em inteiros ----------
def sim(valor, ref=500, desc=100, marg=200, tarifa=1000, cota=1000):
    taxa = (valor * desc + 5000) // 10000
    liq = valor - taxa
    apl = (ref * (10000 + marg) + 5000) // 10000
    usd = (liq * 100) // apl
    inv = usd - tarifa
    if inv < cota: return None
    cotas = inv // cota
    sobra_usd = inv - cotas * cota
    tarifa_brl = (tarifa * apl) // 100
    cotas_brl = (cotas * cota * apl) // 100
    sobra = valor - taxa - tarifa_brl - cotas_brl
    cotas_ref = (cotas * cota * ref) // 100
    margem = cotas_brl - cotas_ref
    return dict(taxa=taxa, apl=apl, cotas=cotas, sobra=sobra, sobra_usd=sobra_usd, tarifa=tarifa_brl, cotas_brl=cotas_brl, cotas_ref=cotas_ref, margem=margem, total=taxa + tarifa_brl + margem)


def regua(pct_dec, sobra_dec):
    n = "bom" if pct_dec <= 40 else "medio" if pct_dec <= 80 else "alto"
    return "medio" if n == "bom" and sobra_dec > 50 else n


extratos = {p: json.load(open(f"api/v1/extrato/{p}.json", encoding="utf-8"))["meses"] for p in ("ana", "bruno", "carla")}
cot = {r["mes"]: r for r in csv.DictReader(open("data/cotacoes.csv", encoding="utf-8"))}
ids_validos = {r["id"] for r in csv.DictReader(open("data/movimentos.csv", encoding="utf-8"))} | {r["id"] for r in csv.DictReader(open("data/cotacoes.csv", encoding="utf-8"))}

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def novo(w=390, h=844, **kw):
        c = br.new_context(viewport={"width": w, "height": h}, locale="pt-BR", **kw)
        pg = c.new_page(); pg.erros = []
        pg.on("pageerror", lambda e: pg.erros.append(str(e)))
        pg.on("console", lambda m: pg.erros.append(m.text) if m.type == "error" else None)
        return c, pg

    def ir(pg, rota, espera=600):
        pg.goto(B + rota); pg.wait_for_timeout(espera)

    def pessoa(n, nome, f, **kw):
        print(f"\n[{n:02d}] {nome}")
        c, pg = novo(**kw)
        try:
            f(pg, c)
            ok(not pg.erros, f"[{n:02d}] sem erro no console ({pg.erros[:1]})")
        except Exception as e:
            ok(False, f"[{n:02d}] {nome}: exceção {type(e).__name__}: {str(e)[:220]}")
        finally:
            c.close()

    def valor(pg, v):
        pg.fill("#c-valor", v); pg.wait_for_timeout(120)

    # 1 — "quanto eu paguei de custo?" (teste com leigo do guia do Desafio 2)
    def t1(pg, c):
        ir(pg, "#/simule")
        t = pg.inner_text("#custo-total"); v = todos_reais(t)
        ok(v[0] == 35000 and v[1:] == [10200, 5100, 19700], f"R$ 10.200: custo total R$ 350,00 = taxa 102 + tarifa 51 + margem 197 ({v})")
        ok(v[1] + v[2] + v[3] == v[0], "as três parcelas somam o custo total")
        ok("3,4%" in t, "mostra a porcentagem do valor enviado (3,4%)")
    pessoa(1, "Leigo pergunta: quanto eu paguei de custo?", t1)

    # 2 — 12 valores sorteados: tela = conta independente (cotas, total, partição do caminho do dinheiro)
    def t2(pg, c):
        ir(pg, "#/simule"); erros = []
        for v in [30000, 102000, 1020000] + [random.randint(10400, 5_000_000) for _ in range(9)]:
            valor(pg, f"{v // 100},{v % 100:02d}")
            e = sim(v); t = pg.inner_text("main")
            if e is None: erros.append((v, "sem resultado esperado")); continue
            leva = re.search(r"Você leva (\d+) cotas?", t)
            tot = reais(pg.inner_text("#custo-total"))
            leg = todos_reais(pg.inner_text(".caminho-legenda"))
            if not leva or int(leva.group(1)) != e["cotas"] or tot != e["total"] or sum(leg) != v:
                erros.append((v, leva and leva.group(1), e["cotas"], tot, e["total"], sum(leg)))
        ok(not erros, f"12 valores: cotas, custo total e caminho do dinheiro batem com a conta independente e somam o valor enviado ({erros[:2]})")
    pessoa(2, "Testa 12 valores diferentes e confere a conta", t2)

    # 3 — boneco do dinheiro: veredito segue a régua publicada, sobre o custo total
    def t3(pg, c):
        ir(pg, "#/simule"); errados = []
        for v in [30000, 100000, 300000, 500000, 1020000, 2000000]:
            valor(pg, f"{v // 100},00")
            pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(150)
            t = pg.inner_text(".fala-bloco .balao:visible")
            e = sim(v); dec = (e["total"] * 1000 + v // 2) // v; sdec = (e["sobra"] * 1000 + v // 2) // v
            nivel = "bom" if "custo baixo" in t else "medio" if "custo médio" in t else "alto" if "custo alto" in t else "?"
            vals = todos_reais(t)
            if nivel != regua(dec, sdec) or e["total"] not in vals or e["margem"] not in vals: errados.append((v, nivel, regua(dec, sdec), vals[:4]))
            pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(80)
        ok(not errados, f"6 valores: o boneco do dinheiro dá o veredito da régua e cita custo total e margem corretos ({errados[:2]})")
    pessoa(3, "Pergunta ao boneco do dinheiro se está bom", t3)

    # 4 — "com o dobro" que o boneco promete é verdade
    def t4(pg, c):
        ir(pg, "#/simule"); valor(pg, "300,00")
        pg.locator(".fala-linha .boneco-btn").first.click(); pg.wait_for_timeout(150)
        t = pg.inner_text(".fala-bloco .balao:visible")
        m = re.search(r"Com o dobro \(R\$ ([\d.]+,\d{2})\), o custo cairia para ([\d,]+)% e você levaria (\d+) cotas?", t)
        e = sim(60000)
        ok(m and m.group(1) == "600,00" and int(m.group(3)) == e["cotas"] and m.group(2).replace(",", "") == str((e["total"] * 1000 + 30000) // 60000), f"'com o dobro' confere com a conta (R$ 600: {e['cotas']} cotas, {(e['total']*1000+30000)//60000/10}%) — {m and m.groups()}")
    pessoa(4, "Confere a dica 'com o dobro' do boneco", t4)

    # 5 e 6 — boneco do gráfico: maior/menor e comparação com o mês anterior, para 3 perfis × 7 gráficos
    SER = {"resultado": "resultadoLiquido", "saldo": "saldoFinal", "colocou": "entradas", "retirou": "saidas", "custos": "custos"}
    def serie_val(perfil, s, m):
        if s in SER: return m["exibicao_centavos"][SER[s]]
        r = cot[m["mes"]]
        return round(float(r["preco_cota_usd"]) * 100) if s == "cota" else round(float(r["cambio_referencia"]) * 100)
    def t5(pg, c):
        errados = []
        for perfil in ("ana", "bruno", "carla"):
            for s in ("resultado", "saldo", "colocou", "retirou", "custos", "cota", "dolar"):
                ir(pg, f"#/extrato?perfil={perfil}&mes=2025-07&serie={s}", 350)
                pg.locator("#doll-grafico .boneco-btn").click(); pg.wait_for_timeout(120)
                t = pg.inner_text("#doll-grafico .balao")
                vals = [(m["mes"], serie_val(perfil, s, m)) for m in extratos[perfil]]
                mx = max(v for _, v in vals); mn = min(v for _, v in vals)
                meses_mx = {re.sub(r"^\w", lambda x: x.group(0), nm) for nm, v in vals if v == mx}
                mm = re.search(r"O maior valor foi em ([a-zç]+ de \d{4}) \(([^)]+)\) e o menor em ([a-zç]+ de \d{4}) \(([^)]+)\)", t)
                nomes = {"janeiro": "01", "fevereiro": "02", "março": "03", "abril": "04", "maio": "05", "junho": "06", "julho": "07", "agosto": "08", "setembro": "09", "outubro": "10", "novembro": "11", "dezembro": "12"}
                if mx == mn:
                    if "sempre" not in t: errados.append((perfil, s, "deveria dizer 'sempre'"))
                    continue
                if not mm: errados.append((perfil, s, t[:80])); continue
                m_mx = "2025-" + nomes[mm.group(1).split()[0]]; m_mn = "2025-" + nomes[mm.group(3).split()[0]]
                dv = dict(vals)
                if dv.get(m_mx) != mx or dv.get(m_mn) != mn: errados.append((perfil, s, mm.groups(), mx, mn))
                # comparação com o mês anterior (junho → julho)
                d = dv["2025-07"] - dv["2025-06"]
                if d == 0 and "igual ao mês anterior" not in t: errados.append((perfil, s, "igual"))
                if d != 0 and (("acima" if d > 0 else "abaixo") not in t): errados.append((perfil, s, "acima/abaixo", d))
        ok(not errados, f"21 gráficos: o boneco do gráfico diz o maior, o menor e a comparação com o mês anterior certos ({errados[:3]})")
    pessoa(5, "Pede ao boneco do gráfico para explicar 21 gráficos", t5)

    # 7 — os cinco cartões de 36 meses = API
    def t7(pg, c):
        errados = []
        for perfil in ("ana", "bruno", "carla"):
            for m in extratos[perfil]:
                ir(pg, f"#/extrato?perfil={perfil}&mes={m['mes']}", 150)
                cards = [reais(x.inner_text()) for x in pg.locator("#h-cinco >> xpath=.. >> article.cartao .valor").all()]
                e = m["exibicao_centavos"]
                esp = [e["saldoFinal"], e["entradas"], e["saidas"], e["resultadoLiquido"], e["custos"]]
                if cards != esp: errados.append((perfil, m["mes"], cards, esp))
        ok(not errados, f"36 meses × 5 cartões iguais à API ({errados[:2]})")
    pessoa(7, "Confere os 5 cartões dos 36 meses", t7)

    # 8 — "a conta fecha": saldo inicial + entrou − saiu + resultado = saldo final, na tabela da tela
    def t8(pg, c):
        errados = []
        for perfil in ("ana", "carla"):
            for mes in ("2025-03", "2025-06", "2025-10", "2025-12"):
                ir(pg, f"#/extrato?perfil={perfil}&mes={mes}", 250)
                e = next(m for m in extratos[perfil] if m["mes"] == mes)["exibicao_centavos"]
                if e["saldoInicial"] + e["entradas"] - e["saidas"] + e["resultadoLiquido"] + e.get("ajuste", 0) != e["saldoFinal"]: errados.append((perfil, mes))
                nm = {"03": "março", "06": "junho", "10": "outubro", "12": "dezembro"}[mes[5:]]
                t = pg.locator("table.recon", has_text=f"A conta de {nm} de 2025").first.inner_text()
                if reais(t.split("Saldo no fim")[-1]) != e["saldoFinal"]: errados.append((perfil, mes, "tela"))
        ok(not errados, f"8 meses: a tabela da conta fecha e o saldo final da tela é o da API ({errados[:2]})")
    pessoa(8, "Confere se a conta fecha", t8)

    # 9 — origem de cada frase
    print("\n[09] Toda frase aponta para linhas que existem")
    ruins = [(p, m["mes"], f["texto"][:40]) for p, ms in extratos.items() for m in ms for f in m["frases"] if not set(f["linhas_fonte"]) <= ids_validos]
    ok(not ruins, f"todas as frases citam ids que existem nos dados ({ruins[:2]})")

    # 10 — link da simulação
    def t10(pg, c):
        ir(pg, "#/simule"); pg.click("input[name=nivel][value=dificil]", force=True); pg.wait_for_timeout(150)
        valor(pg, "7.777,77"); pg.fill("#c-cambio", "5,37"); pg.fill("#c-margem", "1,50"); pg.wait_for_timeout(150)
        leva = re.search(r"Você leva \d+ cotas?", pg.inner_text("main")).group(0); tot = pg.inner_text("#custo-total")
        pg.click("#copiar-link-sim"); pg.wait_for_timeout(200)
        url = pg.locator(".link-sim").input_value()
        c2, p2 = novo(360, 780); p2.goto(url); p2.wait_for_timeout(700)
        ok(leva in p2.inner_text("main") and p2.inner_text("#custo-total") == tot, f"quem abre o link vê a mesma simulação ({leva})")
        ok(p2.locator("input[name=nivel][value=dificil]").is_checked() and p2.input_value("#c-margem") == "1,50", "o link guarda o nível e os campos do Difícil")
        c2.close()
    pessoa(10, "Copia o link da simulação e manda para a irmã", t10, permissions=["clipboard-read", "clipboard-write"])

    # 11 — link adulterado
    def t11(pg, c):
        ir(pg, "#/simule?valor=<img src=x onerror=alert(1)>&cambio=abc&nivel=zzz&limite=99999999999999999999999")
        t = pg.inner_text("main")
        ok("197 cotas" in t and not RUIM.search(t), "valores estranhos no link são ignorados e volta o exemplo (197 cotas)")
        ok(pg.locator("img[src=x]").count() == 0, "nada do link vira código na página")
    pessoa(11, "Recebe um link mexido por alguém", t11)

    # 12 — alerta de custo
    def t12(pg, c):
        ir(pg, "#/simule"); pg.click("input[name=nivel][value=dificil]", force=True); pg.wait_for_timeout(150)
        casos = {"3,00": "passou", "4,00": "dentro", "3,43": "dentro", "3,42": "passou", "0": "passou", "abc": "formato"}
        res = {}
        for lim, esp in casos.items():
            pg.fill("#c-limite", lim); pg.wait_for_timeout(100)
            t = pg.inner_text("main"); res[lim] = esp in t
        ok(all(res.values()), f"alerta: 3% avisa, 4% ok, 3,43% ok, 3,42% avisa, 0 avisa, 'abc' explica ({res})")
        ok("197 cotas" in pg.inner_text("main"), "o limite não muda a conta")
    pessoa(12, "Define um limite de custo", t12)

    # 13 — resgate
    def t13(pg, c):
        ir(pg, "#/simule"); pg.click("input[name=nivel][value=dificil]", force=True); pg.wait_for_timeout(150)
        t = pg.inner_text("main")
        ok("Você recebe R$ 9.604,00" in t, "197 cotas voltam como R$ 9.604,00 (1.960 × 4,90, conta à mão)")
        ok("R$ 596,00" in t, "ida e volta: R$ 10.200,00 − R$ 9.604,00 = R$ 596,00")
        res = {}
        for v, esp in {"10": "Você recebe R$ 441,00", "0": "pelo menos 1", "1,5": "número inteiro", "1": "não cobre a tarifa", "abc": "número inteiro", "999999": "limite"}.items():
            pg.fill("#c-resgate", v); pg.wait_for_timeout(80); res[v] = esp in pg.inner_text("main")
        ok(all(res.values()), f"resgate de 10 cotas = (100 − 10) × 4,90 = R$ 441,00; entradas erradas explicadas ({res})")
    pessoa(13, "Simula a volta (resgate)", t13)

    # 14 — documentos fictícios separados da conta
    def t14(pg, c):
        ir(pg, "#/simule"); antes = (re.search(r"Você leva \d+", pg.inner_text("main")).group(0), pg.inner_text("#custo-total"))
        res = {}
        for caso, esp in {"falta": "⏳ Pendente", "inconsistente": "⚠ Precisa de revisão", "completo": "Os 3 documentos foram recebidos"}.items():
            pg.click(f"input[name=kyc][value={caso}]", force=True); pg.wait_for_timeout(100)
            t = pg.inner_text("#h-kyc >> xpath=..")
            res[caso] = esp in t and "não muda nenhum número" in t and "FICTÍCIO" in t
        depois = (re.search(r"Você leva \d+", pg.inner_text("main")).group(0), pg.inner_text("#custo-total"))
        ok(all(res.values()), f"3 casos de documentos com status e orientação ({res})")
        ok(antes == depois, "mudar o caso dos documentos não muda nenhum número")
        ok(not re.search(r"\d{3}\.\d{3}\.\d{3}-\d{2}", pg.inner_text("main")), "nenhum CPF na tela")
    pessoa(14, "Olha os documentos fictícios", t14)

    # 15 — tabela de parâmetros acompanha a simulação
    def t15(pg, c):
        ir(pg, "#/simule"); pg.click("text=Tabela de parâmetros desta simulação"); pg.wait_for_timeout(100)
        a = "A (dólar a R$ 5,00)" in pg.inner_text(".parametros")
        pg.fill("#c-cambio", "5,50"); pg.wait_for_timeout(120); pg.click("text=Tabela de parâmetros desta simulação"); pg.wait_for_timeout(100)
        b = "B (dólar a R$ 5,50)" in pg.inner_text(".parametros")
        pg.fill("#c-cambio", "5,23"); pg.wait_for_timeout(120); pg.click("text=Tabela de parâmetros desta simulação")
        cc = "Personalizado" in pg.inner_text(".parametros")
        t = pg.inner_text(".parametros")
        ok(a and b and cc, f"a tabela diz o cenário certo: A, B ou personalizado ({a}, {b}, {cc})")
        ok("sobre a cotação" in t and "sobre o valor em reais" in t and "não se somam" in t, "mostra a base de cada percentual e avisa que não se somam")
    pessoa(15, "Abre a tabela de parâmetros", t15)

    # 16 — comparação A × B com custo total
    def t16(pg, c):
        ir(pg, "#/simule")
        t = pg.inner_text("#h-cenarios >> xpath=..")
        ok("R$ 350,00" in t and "R$ 355,00" in t, "cenários lado a lado mostram custo total A R$ 350,00 e B R$ 355,00 (B: 102 + 56,10 + 196,90)")
        ok("18 cotas a menos" in t, "e diz que no B se leva 18 cotas a menos")
    pessoa(16, "Compara A e B", t16)

    # 17 — ponte Simule → extrato
    def t17(pg, c):
        ir(pg, "#/simule"); pg.click("text=Ver como isso aparece no meu extrato"); pg.wait_for_timeout(400)
        t = pg.inner_text("main"); i = t.find("No extrato de janeiro")
        sub = t[i:]
        cust = reais(sub[sub.find("Quanto isso custou?"):])
        ok(cust == 15300, f"no extrato simulado os custos do mês são as cobranças à parte, R$ 153,00 ({cust})")
        ok("✓ R$ 10.200,00 no extrato + R$ 0,00 de sobra = R$ 10.200,00 enviados" in sub, "a ponte fecha: extrato + sobra = enviado")
    pessoa(17, "Vê a simulação no extrato", t17)

    # 18 — bonequinhos das linhas do recibo
    def t18(pg, c):
        ir(pg, "#/simule")
        btns = pg.locator("table.passos").first.locator(".ajuda-btn")
        n = btns.count(); textos = []
        for i in range(n):
            btns.nth(i).click(); pg.wait_for_timeout(100)
            vis = pg.locator("table.passos").first.locator(".ajuda-painel:visible")
            textos.append(vis.first.inner_text() if vis.count() else "")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(60)
        ok(n == 5 and all(len(x) > 40 for x in textos), f"as 5 linhas do recibo têm bonequinho com explicação ({n}, {[len(x) for x in textos]})")
    pessoa(18, "Toca no bonequinho de cada linha do recibo", t18)

    # 19 — bonequinho do custo total
    def t19(pg, c):
        ir(pg, "#/simule"); pg.locator("#custo-total .ajuda-btn").click(); pg.wait_for_timeout(120)
        t = pg.inner_text("#custo-total")
        ok("spread" in t and "sobra" in t.lower(), "o bonequinho do custo total explica que a margem (spread) entra e a sobra não")
        ok(pg.evaluate("(() => { const b = document.querySelector('#custo-total .ajuda-btn'); return !!document.getElementById(b.getAttribute('aria-controls')); })()"), "o botão está ligado ao painel certo")
    pessoa(19, "Pergunta o que é custo total", t19)

    # 20 — regras publicadas coerentes com os extratos
    def t20(pg, c):
        ir(pg, "#/confianca"); pg.click("text=Para quem quer conferir em detalhe"); pg.wait_for_timeout(100)
        t = pg.inner_text("main")
        ok("versão 4" in t and "Simule" in t.split("TAX-1.1")[1][:200], "a regra TAX-1.1 diz que a taxa de entrada vale na remessa simulada (versão 4)")
        sem_taxa = all(r["tipo"] != "taxa" or float(r["preco_unitario"]) == 25 for r in csv.DictReader(open("data/movimentos.csv", encoding="utf-8")))
        ok(sem_taxa, "nos extratos de exemplo só há taxa de custódia (R$ 25), como a regra diz")
    pessoa(20, "Lê as regras e confere com os extratos", t20)

    # 21 — Por que confiar: números ditos são verdade
    def t21(pg, c):
        ir(pg, "#/confianca"); t = pg.inner_text("main")
        n_frases = sum(len(m["frases"]) for ms in extratos.values() for m in ms)
        m = re.search(r"(\d+) de (\d+) frases", t)
        ok(m and int(m.group(1)) == int(m.group(2)) == n_frases, f"'X de Y frases têm origem' bate com a API ({m and m.groups()}, {n_frases})")
    pessoa(21, "Confere o que a página 'Por que confiar?' afirma", t21)

    # 22 — Início: 'Quanto custa uma cota?'
    def t22(pg, c):
        ir(pg, "#/"); pg.click("text=Quanto custa uma cota?"); pg.wait_for_timeout(150)
        t = pg.inner_text(".resposta:visible")
        ult = cot[max(cot)]; preco = float(ult["preco_cota_usd"]); camb = float(ult["cambio_referencia"])
        esperado = f"{int(round(preco * camb * 100)) // 100:,}".replace(",", ".")
        ok(f"US$ {preco:.2f}".replace(".", ",") in t and esperado in t, f"a resposta usa a última cotação: US$ {preco:.2f} × R$ {camb:.2f} ≈ R$ {preco*camb:.2f}")
    pessoa(22, "Pergunta quanto custa uma cota", t22)

    # 23 — Início: 'Quanto isso custou?' fala também do câmbio
    def t23(pg, c):
        ir(pg, "#/"); pg.click("text=Quanto isso custou?"); pg.wait_for_timeout(150)
        t = pg.inner_text(".resposta:visible")
        ok("câmbio" in t.lower() and ("margem" in t.lower() or "spread" in t.lower()), "a resposta lembra que a margem do câmbio também é custo")
    pessoa(23, "Pergunta quanto custou", t23)

    # 24 — análise por período: o boneco do gráfico de períodos aponta o maior e o menor certos (gabarito independente)
    gp = [r for r in csv.DictReader(open("data/gabarito_periodos.csv", encoding="utf-8"))]
    NM = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
    def t24(pg, c):
        errados = []
        for perfil in ("ana", "bruno", "carla"):
            ir(pg, f"#/extrato?perfil={perfil}&mes=2025-06&visao=mes&sel=2025-06", 600)
            pg.locator("button[aria-label*='gráfico de períodos']").first.click(); pg.wait_for_timeout(150)
            t = pg.locator("button[aria-label*='gráfico de períodos'] >> xpath=ancestor::*[contains(@class,'fala-bloco')][1]").inner_text()
            meses = [(r["id"], int(r["resultado_liquido_u"])) for r in gp if r["perfil"] == perfil and r["tipo"] == "mes"]
            mx = max(v for _, v in meses); mn = min(v for _, v in meses)
            mm = re.search(r"O maior valor foi em ([a-zç]+)[^(]*\(([^)]+)\) e o menor em ([a-zç]+)", t)
            if not mm: errados.append((perfil, t[:90])); continue
            id_mx = f"2025-{NM.index(mm.group(1)) + 1:02d}"; id_mn = f"2025-{NM.index(mm.group(3)) + 1:02d}"
            d = dict(meses)
            if d.get(id_mx) != mx or d.get(id_mn) != mn: errados.append((perfil, mm.groups(), mx, mn))
        ok(not errados, f"3 perfis: o boneco da análise por mês aponta o maior e o menor resultado iguais ao gabarito independente ({errados[:2]})")
    pessoa(24, "Usa a análise por período", t24)

    # 25 — celular, nível Difícil inteiro aberto
    def t25(pg, c):
        ir(pg, "#/simule?nivel=dificil")
        pg.click("text=Tabela de parâmetros desta simulação")
        for b in pg.locator(".ajuda-btn").all()[:12]:
            try: b.click(timeout=800)
            except Exception: pass
        ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "360 px com tudo aberto: sem rolagem lateral")
    pessoa(25, "Celular pequeno com tudo aberto", t25, w=360, h=740)

    # 26 — modo noite: contraste das novidades
    def t26(pg, c):
        ir(pg, "#/simule?nivel=dificil"); pg.click("text=Modo noite"); pg.wait_for_timeout(200); pg.fill("#c-limite", "1"); pg.wait_for_timeout(100)
        r = pg.evaluate("""(()=>{const lum=c=>{const a=c.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]};
          const fundo=e=>{while(e){const b=getComputedStyle(e).backgroundColor;if(b&&!/rgba\\(.*,\\s*0\\)|transparent/.test(b))return b;e=e.parentElement}return 'rgb(0,0,0)'};
          return ['#custo-total strong','#alerta-limite','.caminho-legenda li','.kyc-item strong','.kyc-status','.resultado-medio'].map(s=>{const e=document.querySelector(s); const f=lum(getComputedStyle(e).color),g=lum(fundo(e)); return [s,+((Math.max(f,g)+.05)/(Math.min(f,g)+.05)).toFixed(2)]})})()""")
        ruins = [x for x in r if x[1] < 4.5]
        ok(not ruins, f"modo noite: contraste ≥ 4,5 no custo total, alerta, legenda, documentos e resgate ({ruins})")
    pessoa(26, "Usa à noite", t26)

    # 27 — teclado nas novidades
    def t27(pg, c):
        ir(pg, "#/simule")
        pg.focus("input[name=kyc][value=completo]"); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(100)
        ok("⏳ Pendente" in pg.inner_text("main"), "setas do teclado trocam o caso dos documentos")
        pg.focus("#copiar-link-sim"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        ok("Link copiado" in pg.inner_text("main") or pg.locator(".link-sim").is_visible(), "Enter no botão copia o link (ou mostra para copiar)")
    pessoa(27, "Só teclado nas partes novas", t27)

    # 28 — nada sai do aparelho
    def t28(pg, c):
        reqs = []; pg.on("request", lambda r: reqs.append(r.url))
        ir(pg, "#/simule?nivel=dificil"); valor(pg, "4.321,00"); pg.fill("#c-resgate", "12"); pg.click("#copiar-link-sim"); pg.click("input[name=kyc][value=falta]", force=True); pg.wait_for_timeout(300)
        fora = [u for u in reqs if not u.startswith(B)]
        ok(not fora and not any("4321" in u or "4.321" in u for u in reqs), f"nenhum pedido para fora e o valor não vai em nenhum endereço ({fora[:2]})")
    pessoa(28, "Desconfiada: quer saber se algo sai do celular", t28, permissions=["clipboard-read", "clipboard-write"])

    # 29 — leitor de tela nas novidades
    def t29(pg, c):
        ir(pg, "#/simule?nivel=dificil")
        lab = pg.evaluate("[...document.querySelectorAll('#c-limite,#c-resgate,input[name=kyc]')].map(e=>!!(e.labels&&e.labels.length))")
        img = pg.evaluate("document.querySelector('.caminho-barra').getAttribute('aria-label')")
        ok(all(lab), "campo de limite, campo de resgate e opções de documentos têm rótulo")
        ok(img and "Cotas" in img and "R$" in img, "a barra do caminho do dinheiro tem descrição falada com os valores")
        dup = pg.evaluate("(()=>{const a=[...document.querySelectorAll('[id]')].map(e=>e.id); return a.filter((x,i)=>a.indexOf(x)!==i)})()")
        quebrado = pg.evaluate("[...document.querySelectorAll('[aria-controls]')].filter(e=>!document.getElementById(e.getAttribute('aria-controls'))).length")
        ok(not dup and quebrado == 0, f"ids únicos e ligações válidas ({dup[:3]}, {quebrado})")
    pessoa(29, "Leitor de tela nas partes novas", t29)

    # 30 — passeio de 20 valores digitados como gente (vírgula, ponto, R$, espaço) sem texto estranho
    def t30(pg, c):
        ir(pg, "#/simule?nivel=dificil"); ruins = []
        for v in ["1.000", "R$ 2.500,50", "3000,1", "  4500 ", "10.200,00", "50,00", "103,03", "103,02", "99999,99", "10000000,00"] + [f"{random.randint(100, 900000)},{random.randint(0, 99):02d}" for _ in range(10)]:
            valor(pg, v); t = pg.inner_text("main")
            if RUIM.search(t) or not (("Você leva" in t) or pg.locator(".caixa-erro").count()): ruins.append(v)
        ok(not ruins, f"20 valores digitados de vários jeitos: sempre resposta clara ({ruins})")
    pessoa(30, "Digita 20 valores do jeito dela", t30)

    br.close()

print("\n" + "=" * 70)
print(f"FALHAS: {len(falhas)}")
for f in falhas: print("  - " + f)
sys.exit(1 if falhas else 0)
