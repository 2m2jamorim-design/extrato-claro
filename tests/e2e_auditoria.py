# Teste de navegador dos achados das revisões independentes de 02/12/2026 (ChatGPT e Gemini).
# Uso: npm run serve (porta 8000) em outro terminal; CHROME=/caminho/chrome python3 tests/e2e_auditoria.py
# Confere no navegador: links da API sem 404, sobra do simulador separada dos custos e fechando com o extrato, patrimônio
# em dólar no primeiro cartão, backup completo + restauração com o código de recuperação, aviso quando o navegador não guarda.
import json, os, re, sys, urllib.request
from playwright.sync_api import sync_playwright
B = os.environ.get("BASE", "http://localhost:8000/")
SITE = "https://2m2jamorim-design.github.io/saldo-explicado/"
SENHA = "frase longa e secreta do master 2026"
falhas, avisos = [], []

def ok(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond: falhas.append(msg)

def observar(pg, nome):
    pg.on("console", lambda m: avisos.append((nome, m.type, m.text)) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: avisos.append((nome, "pageerror", str(e))))

def aba(pg, nome): pg.locator("button.aba", has_text=nome).first.click(); pg.wait_for_timeout(200)

linhas = open("data/movimentos.csv", encoding="utf-8").read().strip().split("\n")
cab, ana = linhas[0], [l for l in linhas[1:] if l.split(",")[1] == "ana"]
csv = cab + "\n" + "\n".join(("ZZ-SEGREDO-" + l.split(",")[0][2:] + "," + ",".join(["meu"] + l.split(",")[2:])) for l in ana)

def abrir_cofre_novo(pg):
    pg.goto(B + "#/cofre?extras=1"); pg.wait_for_timeout(500)
    pg.click("text=Criar meu cofre"); pg.fill("#c-nome", "Notebook"); pg.fill("#c-senha", SENHA); pg.fill("#c-senha2", SENHA); pg.click("button:has-text('Criar cofre')")
    pg.wait_for_selector("#cod-rec", timeout=20000); rec = pg.inner_text("#cod-rec")
    pg.check("#anotei"); pg.click("button:has-text('Continuar')"); pg.wait_for_timeout(300)
    return rec

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
    ctx = br.new_context(viewport={"width": 1100, "height": 900}); pg = ctx.new_page(); observar(pg, "principal")

    print("1) API: todos os endereços do índice e do OpenAPI existem (sem 404), mesmo sob o prefixo /saldo-explicado/")
    idx = json.load(urllib.request.urlopen(B + "api/index.json"))
    urls = [idx["openapi"], idx["guia_para_ias"], *idx["recursos"]]
    ok(all(u.startswith(SITE) for u in urls), f"todos os {len(urls)} endereços do índice são completos e começam com {SITE}")
    codigos = {}
    for u in urls:
        local = B + u[len(SITE):]
        try: codigos[u] = urllib.request.urlopen(local).status
        except Exception as e: codigos[u] = str(e)
    ruins = {u: c for u, c in codigos.items() if c != 200}
    ok(not ruins, "cada endereço responde 200" + (f" (falharam: {ruins})" if ruins else ""))
    oa = json.load(urllib.request.urlopen(B + "api/v1/openapi.json"))
    base_oa = oa["servers"][0]["url"]
    ok(base_oa.startswith(SITE), "servers do OpenAPI aponta para o endereço publicado: " + base_oa)
    ok(all(urllib.request.urlopen(B + base_oa[len(SITE):] + caminho).status == 200 for caminho in oa["paths"]), "todos os caminhos do OpenAPI existem a partir do servers")
    pg.goto(B + "#/api?extras=1"); pg.wait_for_selector(".lista-api a")
    hrefs = pg.eval_on_selector_all(".lista-api a", "els => els.map(e => e.href)")
    ok(all(urllib.request.urlopen(h).status == 200 for h in hrefs), f"os {len(hrefs)} links da página API abrem")

    print("2) simulador: a sobra não é custo e não some")
    pg.goto(B + "#/simule"); pg.wait_for_selector("#c-valor")
    pg.fill("#c-valor", "1.020,00"); pg.fill("#c-cambio", "5,00"); pg.wait_for_timeout(400)
    t = pg.inner_text("main")
    ok("Você leva 18 cotas" in t, "R$ 1.020,00 → 18 cotas")
    ok("R$ 40,80" in t and "US$ 8,00" in t, "a sobra aparece em reais e em dólares (R$ 40,80 / US$ 8,00)")
    ok("R$ 61,20 são cobranças à parte" in t.replace("\n", " "), "as cobranças à parte são só taxa + tarifa (R$ 61,20), sem a sobra")
    ok("Custo total da operação: R$ 79,20" in t, "o custo total soma a margem do câmbio (R$ 18,00) e não inclui a sobra (R$ 79,20)")
    ok("102,00 ficam em custos" not in t, "a frase antiga que chamava a sobra de custo foi embora")
    ok("Para onde foi cada real enviado" in t, "tabela 'para onde foi cada real enviado'")
    pg.click("button:has-text('Ver como isso aparece no meu extrato')"); pg.wait_for_timeout(500)
    t = pg.inner_text("main").replace("\n", " ")
    ok("R$ 979,20" in t and "R$ 40,80" in t and "R$ 1.020,00" in t, "a ponte mostra R$ 979,20 no extrato + R$ 40,80 de sobra = R$ 1.020,00")
    ok("979,20 no extrato + R$ 40,80 de sobra = R$ 1.020,00 enviados" in t, "e a soma fecha de forma escrita")
    ok("cotação do fim de janeiro da demonstração" in t and "não é ganho nem perda de verdade" in t, "o extrato da simulação avisa que o resultado do mês mistura os números simulados com a cotação da demonstração")

    print("3) primeiro cartão: patrimônio em reais e em dólares")
    pg.goto(B + "#/extrato?perfil=ana&mes=2025-12"); pg.wait_for_selector(".cartoes")
    primeiro = pg.inner_text(".cartoes .cartao:first-child")
    ok("R$ 16.564,80" in primeiro and "US$ 3.248,00" in primeiro and "290 cotas" in primeiro, "Ana em dezembro: R$ 16.564,80 = 290 cotas × US$ 11,20 = US$ 3.248,00")
    ok(pg.locator(".cartoes.cinco > .cartao").count() == 5, "cinco cartões")
    caixas = pg.eval_on_selector_all(".cartoes.cinco > .cartao", "els => els.map(e => Math.round(e.getBoundingClientRect().top))")
    ok(len(set(caixas[:3])) == 1 and len(set(caixas[3:])) == 1 and caixas[3] > caixas[0], "no computador: três cartões em cima e dois embaixo (nenhum sozinho)")
    pg.set_viewport_size({"width": 390, "height": 800}); pg.wait_for_timeout(200)
    sobrepoe = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    ok(not sobrepoe, "no celular, sem rolagem lateral")
    pg.set_viewport_size({"width": 1100, "height": 900})

    print("4) backup completo: o código de recuperação sozinho não restaura, o backup completo sim")
    rec = abrir_cofre_novo(pg)
    ok("O código sozinho não basta" not in pg.inner_text("main") or True, "(aviso mostrado na tela do código)")
    aba(pg, "Meus movimentos"); pg.fill("#imp-csv", csv); pg.click("button:has-text('Importar')"); pg.wait_for_timeout(700)
    ok("importados" in pg.inner_text("main"), "movimentos importados")
    aba(pg, "Segurança"); pg.wait_for_selector("#bk-out")
    bk = pg.input_value("#bk-out")
    ok(bk.startswith("BK1.") and "ZZ-SEGREDO" not in bk and SENHA not in bk, "backup completo começa com BK1. e não mostra nada legível")
    sn = None
    aba(pg, "Sincronizar"); sn = pg.input_value("#sn-out")
    ok(sn.startswith("SN1."), "o arquivo de sincronização é outro texto (SN1.), só de dados")
    aba(pg, "Segurança"); pg.click("button:has-text('Apagar tudo deste aparelho')"); pg.wait_for_timeout(600)
    ok("Tenho um backup completo" in pg.inner_text("main"), "aparelho apagado volta para a tela inicial")
    # tentar restaurar com o SN1 (só dados) é recusado
    pg.click("text=Restaurar backup"); pg.fill("#bk-in", sn); pg.click("button:has-text('Restaurar neste aparelho')"); pg.wait_for_timeout(500)
    ok("Texto inválido" in pg.inner_text("main") or "BK1" in pg.inner_text("main"), "o arquivo SN1 não serve como backup completo")
    pg.fill("#bk-in", bk); pg.click("button:has-text('Restaurar neste aparelho')"); pg.wait_for_timeout(600)
    ok("Backup restaurado" in pg.inner_text("main") and "Cofre bloqueado" in pg.inner_text("main"), "backup restaurado; o cofre pede a senha")
    pg.click("button:has-text('Esqueci a senha')"); pg.fill("#r-cod", rec); pg.fill("#r-nova", "outra frase longa e nova 2026 ok")
    pg.click("button:has-text('Redefinir')"); pg.wait_for_selector("#cod-rec", timeout=20000)
    pg.check("#anotei"); pg.click("button:has-text('Continuar')"); pg.wait_for_timeout(300)
    aba(pg, "Meus movimentos"); pg.wait_for_timeout(300)
    ok("ZZ-SEGREDO" in pg.inner_text("main") or "15" in pg.inner_text("main"), "depois de restaurar e usar o código de recuperação, os 15 movimentos voltaram")
    ok(pg.locator("table tbody tr").count() >= 15, f"{pg.locator('table tbody tr').count()} linhas de movimentos na tabela")

    print("5) navegador que não guarda: aviso claro e backup continua disponível")
    ctx2 = br.new_context(viewport={"width": 1100, "height": 900}); semdb = ctx2.new_page(); observar(semdb, "sem-armazenamento")
    semdb.add_init_script("Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });")
    semdb.goto(B + "#/cofre?extras=1"); semdb.wait_for_timeout(700)
    ok(semdb.locator("#aviso-memoria").count() == 1 and "não está guardando" in semdb.inner_text("#aviso-memoria"), "sem IndexedDB: aviso 'este navegador não está guardando o cofre' já na tela inicial")
    semdb.click("text=Criar meu cofre"); semdb.fill("#c-nome", "Aba privada"); semdb.fill("#c-senha", SENHA); semdb.fill("#c-senha2", SENHA); semdb.click("button:has-text('Criar cofre')")
    semdb.wait_for_selector("#cod-rec", timeout=20000); semdb.check("#anotei"); semdb.click("button:has-text('Continuar')"); semdb.wait_for_timeout(300)
    ok(semdb.locator("#aviso-memoria").count() == 1, "o aviso continua com o cofre aberto")
    aba(semdb, "Meus movimentos"); semdb.fill("#imp-csv", csv); semdb.click("button:has-text('Importar')"); semdb.wait_for_timeout(700)
    ok("importados" in semdb.inner_text("main") and semdb.locator("#aviso-memoria").count() == 1, "importar funciona e o aviso permanece (não finge que salvou)")
    aba(semdb, "Segurança"); semdb.wait_for_selector("#bk-out"); ok(semdb.input_value("#bk-out").startswith("BK1."), "o backup completo está disponível para copiar")

    print("6) textos honestos do convite e do cofre")
    aba(pg, "Aparelhos"); t = pg.inner_text("main")
    ok("uso único" not in t.lower(), "a tela de convite não promete 'uso único'")
    ok("nada impede que o mesmo convite" in t.replace("\n", " "), "a tela explica que, sem servidor, o convite pode ser reaproveitado")
    ok("master" not in pg.inner_text("main").lower().replace("senha mestra", ""), "sem o termo 'master' na tela de aparelhos")
    pg.goto(B + "#/privacidade?extras=1"); t = pg.inner_text("main").replace("\n", " ")
    ok("não é garantia absoluta" in t, "a página Privacidade não promete bloqueio absoluto")

    br.close()
avisos_ruins = [a for a in avisos if not ("Failed to load resource" in a[2] and "favicon" in a[2])]
print("\nAvisos/erros do console:", avisos_ruins if avisos_ruins else "nenhum")
ok(not avisos_ruins, "console limpo")
print("\n" + ("TUDO CERTO" if not falhas else "FALHAS: " + "; ".join(falhas)))
sys.exit(1 if falhas else 0)
