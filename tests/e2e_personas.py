"""Regressões nascidas dos testes com pessoas reais (02/12/2026). Uso: servir a pasta em http://localhost:8000 e rodar este arquivo."""
import sys
from playwright.sync_api import sync_playwright
B = "http://localhost:8000/"; SENHA = "frase longa e secreta para persona 2026"
falhas = []
def ok(c, t):
    print(("  ✓ " if c else "  ✗ ") + t)
    if not c: falhas.append(t)
def abrir(pg, senha=SENHA):
    pg.fill("#u-seg", senha); pg.click("button:has-text('Abrir cofre')"); pg.wait_for_selector("text=Cofre aberto", timeout=30000)
def aba(pg, t): pg.locator("button.aba", has_text=t).first.click(); pg.wait_for_timeout(150)
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    c = br.new_context(viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True, locale="pt-BR"); pg = c.new_page()
    pg.goto(B); pg.wait_for_timeout(600)
    y = pg.evaluate("document.querySelector('.ajudante-nome').getBoundingClientRect().bottom")
    ok(y <= 740, f"celular 360x740: os três bonecos da Início aparecem na primeira tela (fim em {y:.0f}px)"); c.close()
    c = br.new_context(viewport={"width": 1100, "height": 900}, locale="pt-BR"); pg = c.new_page()
    pg.goto(B + "#/simule"); pg.wait_for_selector("#c-valor"); pg.wait_for_timeout(300)
    ok(not pg.is_visible("#c-cota") and not pg.is_visible("#c-tarifa"), "modo Fácil esconde de verdade os campos avançados")
    pg.fill("#c-valor", ""); pg.wait_for_timeout(100); ok("Preencha o campo" in pg.inner_text(".caixa-erro"), "campo vazio: 'Preencha o campo …'")
    pg.fill("#c-valor", "0"); pg.wait_for_timeout(100); ok("maior que zero" in pg.inner_text(".caixa-erro"), "zero: 'precisa ser maior que zero'")
    pg.fill("#c-valor", "mil"); pg.wait_for_timeout(100); ok("10.200,00" in pg.inner_text(".caixa-erro"), "texto: mostra exemplo do campo valor")
    pg.fill("#c-valor", "50"); pg.fill("#c-cambio", "5,00"); pg.wait_for_timeout(100); ok("mínimo para levar 1 cota" in pg.inner_text(".caixa-erro"), "valor pequeno: diz o mínimo")
    # cofre: criar, recarregar sem anotar o código, gerar um novo
    pg.goto(B + "#/cofre?extras=1"); pg.wait_for_timeout(400); pg.click("text=Criar meu cofre"); pg.fill("#c-nome", "PC"); pg.fill("#c-senha", SENHA); pg.fill("#c-senha2", SENHA)
    pg.click("button:has-text('Criar cofre')"); pg.wait_for_selector("#cod-rec", timeout=30000); velho = pg.inner_text("#cod-rec"); pg.reload(); pg.wait_for_timeout(700); abrir(pg)
    aba(pg, "Segurança"); pg.fill("#nc-senha", SENHA); pg.click("button:has-text('Gerar novo código')"); pg.wait_for_selector("#cod-rec", timeout=20000)
    ok(pg.inner_text("#cod-rec") != velho, "quem não anotou o código gera outro em Segurança")
    pg.check("#anotei"); pg.click("button:has-text('Continuar')"); pg.wait_for_timeout(300)
    aba(pg, "Meus movimentos")
    def add(q):
        pg.fill("#m-data", "15/06/2025"); pg.fill("#m-qtd", q); pg.fill("#m-preco", "10,00"); pg.fill("#m-cambio", "5,00"); pg.fill("#m-tarifa", "10,00"); pg.click("button:has-text('Adicionar')"); pg.wait_for_timeout(500); return pg.inner_text(".caixa-erro,.caixa-ok")
    ok("maior que zero" in add("-5") and "Resgate" in pg.inner_text(".caixa-erro"), "quantidade negativa: explica e aponta o tipo Resgate")
    ok("Preencha as cotas" in add(""), "quantidade vazia: pede para preencher")
    ok("adicionado" in add("10"), "movimento válido entra")
    # CSV com aspas abertas
    pg.fill("#imp-csv", 'id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\nP-9,meu,2025-08-15,aporte,10,10.00,USD,5.00,"10.00'); pg.click("button:has-text('Importar')"); pg.wait_for_timeout(400)
    ok("aspas" in pg.inner_text(".caixa-erro") and "linha 2" in pg.inner_text(".caixa-erro"), "CSV com aspas abertas é recusado com o número da linha")
    # API não lista extrato privado com o cofre aberto
    pg.goto(B + "#/api?extras=1"); pg.wait_for_timeout(300)
    ok(not [a for a in pg.eval_on_selector_all("main a", "els=>els.map(e=>e.getAttribute('href'))") if "meu.json" in a], "API não lista extrato/meu.json")
    # duas abas
    aba_b = None
    pg.goto(B + "#/cofre?extras=1"); pg.wait_for_timeout(500); pg.click("button:has-text('Bloquear agora')"); pg.wait_for_timeout(300)
    b = c.new_page(); b.goto(B + "#/cofre?extras=1"); b.wait_for_timeout(700)
    abrir(pg); aba(pg, "Meus movimentos"); add_msg = None
    pg.fill("#m-data", "16/08/2025"); pg.fill("#m-qtd", "3"); pg.fill("#m-preco", "10,00"); pg.fill("#m-cambio", "5,00"); pg.fill("#m-tarifa", "10,00"); pg.click("button:has-text('Adicionar')"); pg.wait_for_timeout(600)
    n_a = pg.evaluate("document.querySelectorAll('main table tbody tr').length")
    abrir(b); aba(b, "Meus movimentos"); b.wait_for_timeout(300); n_b = b.evaluate("document.querySelectorAll('main table tbody tr').length")
    b.reload(); b.wait_for_timeout(600); abrir(b); aba(b, "Meus movimentos"); b.wait_for_timeout(300); n_b2 = b.evaluate("document.querySelectorAll('main table tbody tr').length")
    ok(n_a == n_b == n_b2 and n_a >= 2, f"duas abas: A={n_a}, B ao abrir={n_b}, B após recarregar={n_b2} (iguais)")
    # link do extrato privado com cofre fechado
    c2 = br.new_context(viewport={"width": 1100, "height": 900}, locale="pt-BR"); q = c2.new_page(); q.goto(B + "#/extrato?perfil=meu&mes=2025-03&extras=1"); q.wait_for_timeout(700)
    ok("cofre está fechado" in q.inner_text("main"), "link para o extrato privado com cofre fechado avisa em vez de trocar para Ana em silêncio")
    br.close()
print("\nTUDO CERTO" if not falhas else f"\nFALHAS: {falhas}"); sys.exit(1 if falhas else 0)
