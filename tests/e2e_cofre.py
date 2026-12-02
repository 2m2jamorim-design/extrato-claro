# Teste de ponta a ponta do cofre com DOIS aparelhos (dois contextos de navegador separados).
# Uso: npm run serve (porta 8000) em outro terminal; CHROME=/caminho/chrome python3 tests/e2e_cofre.py
# Confere: criar cofre, importar movimentos, autorizar aparelho novo com código de conferência, abrir no 2º aparelho,
# nenhum envio de rede (só GET do próprio site), nada legível no IndexedDB, bloqueio some com os dados privados.
import json, os, sys
from playwright.sync_api import sync_playwright
B = os.environ.get("BASE", "http://localhost:8000/")
SENHA = "frase longa e secreta do master 2026"
CODIGO_APARELHO = "codigo do celular 99"
falhas, avisos, reqs = [], [], []

def ok(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond: falhas.append(msg)

linhas = open("data/movimentos.csv", encoding="utf-8").read().strip().split("\n")
cab, ana = linhas[0], [l for l in linhas[1:] if l.split(",")[1] == "ana"]
csv = cab + "\n" + "\n".join(("ZZ-SEGREDO-" + l.split(",")[0][2:] + "," + ",".join(["meu"] + l.split(",")[2:])) for l in ana)

DUMP = """async () => { const out = []; const dbs = await indexedDB.databases(); for (const d of dbs) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); }); for (const n of db.objectStoreNames) { const tx = db.transaction(n); const st = tx.objectStore(n); const all = await new Promise((r) => { const q = st.getAll(); q.onsuccess = () => r(q.result); }); out.push(JSON.stringify(all)); } db.close(); } return out.join('\\n'); }"""

def observar(pg, nome):
    pg.on("console", lambda m: avisos.append((nome, m.type, m.text)) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: avisos.append((nome, "pageerror", str(e))))
    pg.on("request", lambda r: reqs.append((nome, r.method, r.url)))

def aba(pg, nome): pg.locator("button.aba", has_text=nome).first.click(); pg.wait_for_timeout(200)

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])
    A = br.new_context(viewport={"width": 1100, "height": 900}); Bc = br.new_context(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
    m = A.new_page(); d = Bc.new_page(); observar(m, "master"); observar(d, "celular")

    print("1) master cria o cofre")
    m.goto(B + "#/cofre?extras=1"); m.wait_for_timeout(600)
    m.click("text=Criar meu cofre"); m.fill("#c-nome", "Notebook"); m.fill("#c-senha", "curta"); m.fill("#c-senha2", "curta"); m.click("text=Criar cofre"); m.wait_for_timeout(500)
    ok("pelo menos 15" in m.inner_text("main"), "senha curta é recusada com explicação")
    m.fill("#c-senha", SENHA); m.fill("#c-senha2", SENHA); m.click("text=Criar cofre"); m.wait_for_selector("#cod-rec", timeout=20000)
    rec = m.inner_text("#cod-rec"); ok(len(rec) == 24 and rec.count("-") == 4, "código de recuperação mostrado: " + rec[:4] + "-…")
    m.screenshot(path="/tmp/shots/cofre_recuperacao.png")
    m.click("text=Continuar"); m.wait_for_timeout(200); ok("marque a caixa" in m.inner_text("main").lower() or "Anote" in m.inner_text("main"), "exige confirmar que anotou o código")
    m.check("#anotei"); m.click("text=Continuar"); m.wait_for_timeout(300)
    ok("Cofre aberto" in m.inner_text("main"), "cofre aberto como master")

    print("2) importar movimentos privados")
    aba(m, "Meus movimentos"); m.fill("#imp-csv", csv); m.click("button:has-text('Importar')"); m.wait_for_timeout(600)
    ok("movimentos importados" in m.inner_text("main"), "importou " + str(len(ana)) + " movimentos")
    m.fill("#imp-csv", "id,perfil\nx,y"); m.click("button:has-text('Importar')"); m.wait_for_timeout(400); ok("Faltam colunas" in m.inner_text("main"), "CSV com colunas faltando é recusado")
    m.goto(B + "#/extrato?perfil=meu&mes=2025-06"); m.wait_for_timeout(700)
    ok(m.locator("#escolha-perfil label", has_text="Meu cofre").count() == 1, "perfil 'Meu cofre' aparece no extrato")
    ok(m.locator("h2", has_text="De onde vem o seu saldo").count() == 1 and "fecha ao centavo" in m.inner_text("main"), "análise 'De onde vem o seu saldo?' presente e fechando")
    print("   saldo:", m.locator(".cartao .valor").first.inner_text())
    m.screenshot(path="/tmp/shots/extrato_privado.png", full_page=True)

    print("3) celular pede autorização")
    d.goto(B + "#/cofre?extras=1"); d.wait_for_timeout(600); d.click("text=Pedir autorização"); d.fill("#p-nome", "Celular do Marcos"); d.click("text=Gerar pedido"); d.wait_for_selector("#ped-texto")
    pedido = d.input_value("#ped-texto"); conf_d = d.inner_text(".codigo-grande"); ok(pedido.startswith("EC1."), "pedido gerado; conferência no celular: " + conf_d)
    d.screenshot(path="/tmp/shots/cofre_celular_pedido.png", full_page=True)

    print("4) master confere o código e autoriza")
    m.goto(B + "#/cofre?extras=1"); m.wait_for_timeout(500); aba(m, "Aparelhos"); m.fill("#ap-pedido", pedido); m.click("text=Ler pedido"); m.wait_for_timeout(300)
    conf_m = m.locator(".conferencia .codigo-grande").inner_text(); ok(conf_m == conf_d, "o código de conferência é o mesmo nos dois aparelhos")
    m.fill("#ap-senha", "senha errada de teste 123"); m.click("text=os códigos são iguais"); m.wait_for_timeout(2500); ok("incorreta" in m.inner_text("main"), "senha mestra errada impede a autorização")
    m.fill("#ap-senha", SENHA); m.click("text=os códigos são iguais"); m.wait_for_selector("#ap-aut", timeout=20000)
    aut = m.input_value("#ap-aut"); ok(aut.startswith("AU1."), "autorização gerada")
    m.screenshot(path="/tmp/shots/cofre_aparelhos.png", full_page=True)

    print("5) celular ativa e vê os dados")
    d.fill("#aut-texto", aut); d.fill("#aut-cod", "123"); d.click("text=Ativar este aparelho"); d.wait_for_timeout(500); ok("pelo menos 8" in d.inner_text("main"), "código de aparelho fraco é recusado")
    d.fill("#aut-cod", CODIGO_APARELHO); d.click("text=Ativar este aparelho"); d.wait_for_selector("text=Cofre aberto", timeout=20000)
    ok("Cofre aberto neste aparelho como aparelho autorizado" in d.inner_text("main"), "celular aberto como aparelho autorizado (não master)")
    ok(d.locator("button.aba", has_text="Aparelhos").count() == 0, "celular não vê a aba de autorizar aparelhos")
    ok(d.locator(".cartao .valor").first.inner_text() == str(len(ana)), "celular recebeu os " + str(len(ana)) + " movimentos")
    d.goto(B + "#/extrato?perfil=meu&mes=2025-06"); d.wait_for_timeout(600)
    m.goto(B + "#/extrato?perfil=meu&mes=2025-06"); m.wait_for_timeout(600)
    ok(m.locator(".cartao .valor").first.inner_text() == d.locator(".cartao .valor").first.inner_text(), "mesmo saldo nos dois aparelhos")
    d.screenshot(path="/tmp/shots/extrato_privado_celular.png", full_page=True)
    ok(d.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "celular sem rolagem lateral")

    print("6) reabrir o celular exige o código do aparelho")
    d.goto(B + "#/cofre?extras=1"); d.reload(); d.wait_for_timeout(700)
    ok("Cofre bloqueado" in d.inner_text("main"), "depois de recarregar, o cofre está bloqueado")
    d.fill("#u-seg", "codigo errado 000"); d.click("text=Abrir cofre"); d.wait_for_timeout(1500); ok("incorreto" in d.inner_text("main"), "código errado não abre")
    d.fill("#u-seg", CODIGO_APARELHO); d.click("text=Abrir cofre"); d.wait_for_selector("text=Cofre aberto", timeout=20000); ok(True, "código certo abre")

    print("7) nada legível guardado e nada enviado")
    for nome, pg in (("master", m), ("celular", d)):
        dump = pg.evaluate(DUMP)
        ok(len(dump) > 500 and "ZZ-SEGREDO" not in dump and SENHA not in dump and CODIGO_APARELHO not in dump and rec not in dump and "Celular do Marcos" not in dump and "Notebook" not in dump, f"IndexedDB do {nome} sem nenhum dado legível ({len(dump)} bytes cifrados)")
    ok(all(r[1] == "GET" for r in reqs), "todas as requisições foram GET (nenhum envio de dados)")
    ok(all(r[2].startswith(B) or r[2].startswith("data:") for r in reqs), "todas as requisições foram para o próprio site (" + str(len(reqs)) + " no total)")

    print("8) revogar e bloquear")
    m.goto(B + "#/cofre?extras=1"); m.wait_for_timeout(500); aba(m, "Aparelhos"); m.locator("details", has_text="Revogar").first.locator("summary").click()
    m.locator("input[id^=rv-]").first.fill(SENHA); m.click("text=Revogar este aparelho"); m.wait_for_selector("text=Anote seu código de recuperação", timeout=20000); ok(True, "revogação gera novo código de recuperação")
    m.check("#anotei"); m.click("text=Continuar"); m.wait_for_timeout(300); aba(m, "Aparelhos"); ok("revogado" in m.inner_text("main"), "aparelho aparece como revogado")
    aba(m, "Histórico"); ok("Aparelho revogado" in m.inner_text("main") and "Aparelho autorizado" in m.inner_text("main"), "histórico cifrado registra autorização e revogação")
    m.click("text=Bloquear agora"); m.wait_for_timeout(400); ok("Cofre bloqueado" in m.inner_text("main"), "bloquear agora")
    m.goto(B + "#/extrato?perfil=meu"); m.wait_for_timeout(600); ok(m.locator("#escolha-perfil label", has_text="Meu cofre").count() == 0, "com o cofre fechado, os dados privados somem da memória e do extrato")
    m.goto(B + "#/cofre?extras=1"); m.wait_for_timeout(300); m.fill("#u-seg", SENHA); m.click("text=Abrir cofre"); m.wait_for_selector("text=Cofre aberto", timeout=20000); ok(True, "master reabre com a senha mestra depois da revogação")

    print("9) privacidade e telas")
    for nome, pg in (("master", m),):
        pg.goto(B + "#/privacidade?extras=1"); pg.wait_for_timeout(400); pg.click("text=Mostrar o que esta página pediu"); pg.wait_for_timeout(200)
        ok("de outros endereços" in pg.inner_text("#lista-recursos") and " 0 de outros" in pg.inner_text("#lista-recursos"), "página Privacidade confirma 0 arquivos de outros endereços")
        pg.screenshot(path="/tmp/shots/privacidade.png", full_page=True)
    escuro = br.new_context(viewport={"width": 1100, "height": 900}, color_scheme="dark"); e = escuro.new_page(); observar(e, "escuro")
    for rota in ("inicio", "extrato?perfil=ana&mes=2025-03", "cofre", "privacidade"):
        e.goto(B + "#/" + rota); e.wait_for_timeout(500); e.screenshot(path="/tmp/shots/escuro_" + rota.split("?")[0] + ".png", full_page=True)
    br.close()

print("\nAvisos/erros do console:", avisos if avisos else "nenhum")
ok(not avisos, "console limpo")
print("FALHAS:" if falhas else "TUDO CERTO", falhas if falhas else "")
sys.exit(1 if falhas else 0)
