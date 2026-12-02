# Teste "como uma pessoa": digita errado, usa teclado, celular pequeno, modo escuro, contraste, rótulos, voltar/recarregar.
# Uso: npm run serve (porta 8000) em outro terminal; CHROME=/caminho/chrome python3 tests/e2e_leigo.py
import os, sys, re
from playwright.sync_api import sync_playwright
B = os.environ.get("BASE", "http://localhost:8000/")
SENHA = "minha frase longa para o teste leigo"
problemas, avisos = [], []
def ok(c, m):
    print(("  ✓ " if c else "  ✗ ") + m)
    if not c: problemas.append(m)
def obs(pg, nome):
    pg.on("console", lambda m: avisos.append((nome, m.type, m.text)) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: avisos.append((nome, "pageerror", str(e))))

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
JS_ESTRUTURA = """() => {
  const out = {};
  out.h1 = document.querySelectorAll('main h1').length;
  out.rolagemLateral = document.documentElement.scrollWidth > window.innerWidth + 1;
  const semNome = [];
  for (const el of document.querySelectorAll('main input:not([type=hidden]), main select, main textarea')) {
    const id = el.id; const tem = (id && document.querySelector('label[for="'+id+'"]')) || el.getAttribute('aria-label') || el.closest('label');
    if (!tem) semNome.push(el.tagName + '#' + id);
  }
  out.semNome = semNome;
  const pequenos = [];
  for (const el of document.querySelectorAll('main button, main select, main input:not([type=radio]):not([type=checkbox]):not([type=file]), .topo nav a, .botao')) {
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    if (r.height < 43.5) pequenos.push(el.tagName + ' "' + (el.textContent || el.id).trim().slice(0,25) + '" ' + Math.round(r.height) + 'px');
  }
  out.pequenos = pequenos;
  return out;
}"""

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"])

    print("A) Varredura de telas: larguras 320/390/768/1280 × claro/escuro")
    paginas = ["inicio", "extrato?perfil=ana&mes=2025-03", "extrato?perfil=carla&mes=2025-10", "simule", "cofre", "privacidade", "confianca", "api"]
    contrastes = {}
    for esquema in ("light", "dark"):
        for w in (320, 390, 768, 1280):
            ctx = br.new_context(viewport={"width": w, "height": 800}, color_scheme=esquema); pg = ctx.new_page(); obs(pg, f"{esquema}{w}")
            for rota in paginas:
                pg.goto(B + "#/" + rota); pg.wait_for_timeout(450)
                e = pg.evaluate(JS_ESTRUTURA)
                if e["h1"] != 1: ok(False, f"{esquema} {w}px {rota}: {e['h1']} títulos h1 (deveria ser 1)")
                if e["rolagemLateral"]: ok(False, f"{esquema} {w}px {rota}: rolagem lateral")
                if e["semNome"]: ok(False, f"{esquema} {w}px {rota}: campos sem rótulo {e['semNome']}")
                if w <= 390 and e["pequenos"]: ok(False, f"{esquema} {w}px {rota}: alvos de toque pequenos {e['pequenos'][:4]}")
                if w == 1280 or w == 390:
                    for f in pg.evaluate(JS_CONTRASTE): contrastes.setdefault(f"{esquema} {rota}", set()).add(f)
            ctx.close()
    ok(not contrastes, "contraste de texto suficiente (WCAG AA) em todas as telas, claro e escuro")
    for k, v in contrastes.items():
        for f in sorted(v)[:6]: print("     contraste baixo:", k, f)

    print("B) Jornada do cofre como pessoa (teclado, erros de digitação, voltar, recarregar)")
    ctx = br.new_context(viewport={"width": 1100, "height": 900}); m = ctx.new_page(); obs(m, "pessoa")
    m.goto(B + "#/cofre?extras=1"); m.wait_for_timeout(500)
    m.focus("text=Criar meu cofre"); m.keyboard.press("Enter"); m.wait_for_timeout(200)
    m.fill("#c-nome", "Notebook"); m.type("#c-senha", "curta demais"); m.wait_for_timeout(100)
    ok("12 de 15" in m.inner_text("main"), "contador mostra quantos caracteres faltam ('12 de 15')")
    ok(m.get_attribute("#c-senha", "type") == "password", "senha começa oculta")
    m.click("text=Mostrar"); ok(m.get_attribute("#c-senha", "type") == "text" and "Ocultar" in m.inner_text("main"), "botão Mostrar revela a senha e vira Ocultar")
    m.fill("#c-senha2", "curta demais"); m.keyboard.press("Enter"); m.wait_for_timeout(500)
    ok("pelo menos 15" in m.inner_text("main"), "Enter envia o formulário e a senha curta é explicada")
    ok(m.input_value("#c-nome") == "Notebook", "o nome já digitado NÃO some depois do erro")
    m.fill("#c-senha", SENHA); m.fill("#c-senha2", SENHA + "x"); m.keyboard.press("Enter"); m.wait_for_timeout(400)
    ok("não são iguais" in m.inner_text("main"), "senhas diferentes: aviso claro")
    m.fill("#c-senha", SENHA); m.fill("#c-senha2", SENHA); m.keyboard.press("Enter"); m.wait_for_selector("#cod-rec", timeout=20000)
    ok(True, "Enter cria o cofre com senha válida")
    m.click("text=Continuar"); m.wait_for_timeout(200); ok("Marque a caixa" in m.inner_text("main"), "tentar continuar sem anotar o código é barrado com aviso")
    m.keyboard.press("Tab"); m.check("#anotei"); m.click("text=Continuar"); m.wait_for_timeout(300)
    m.locator("button.aba", has_text="Meus movimentos").click(); m.wait_for_timeout(200)

    def adicionar(data, tipo, qtd, preco, cambio, tarifa):
        m.fill("#m-data", data); m.select_option("#m-tipo", tipo); m.fill("#m-qtd", qtd); m.fill("#m-preco", preco); m.fill("#m-cambio", cambio); m.fill("#m-tarifa", tarifa)
        m.click("button:has-text('Adicionar')"); m.wait_for_timeout(500); return m.inner_text("main")
    t = adicionar("31/12/2024", "abertura", "100", "10,00", "5,00", "0,00"); ok("Movimento adicionado" in t, "data em dia/mês/ano e vírgula decimal são aceitas (abertura)")
    t = adicionar("15/06/2025", "aporte", "dez", "10,10", "5,15", "10,00"); ok("número inteiro" in t, "cotas escritas por extenso ('dez'): mensagem amigável")
    t = adicionar("31/02/2025", "aporte", "10", "10,10", "5,15", "10,00"); ok("não existe no calendário" in t, "31/02 é recusado explicando")
    t = adicionar("15/03/2026", "aporte", "10", "10,10", "5,15", "10,00"); ok("fora do período" in t, "data de 2026 é recusada (não some em silêncio)")
    t = adicionar("ontem", "aporte", "10", "10,10", "5,15", "10,00"); ok("Não entendi a data" in t, "data 'ontem': pede formato")
    t = adicionar("15/06/2025", "aporte", "10", "0", "5,15", "10,00"); ok("maior que zero" in t, "preço zero é recusado")
    t = adicionar("15/06/2025", "resgate", "5000", "10,10", "5,15", "10,00"); ok("mais cotas do que existem" in t, "resgate maior que a posição é recusado na hora")
    t = adicionar("15/06/2025", "aporte", "10", "10,10", "5,15", "10,00"); ok("Movimento adicionado" in t, "aporte válido entra")
    t = adicionar("20/09/2025", "resgate", "5", "10,50", "5,40", "10,00"); ok("Movimento adicionado" in t, "resgate válido entra")
    ok(m.locator("table tbody tr").count() == 3, "lista mostra 3 movimentos")
    m.locator("table tbody tr").nth(2).locator("button:has-text('Remover')").click(); m.wait_for_timeout(500)
    ok(m.locator("table tbody tr").count() == 2 and "removido" in m.inner_text("main"), "remover um movimento só")
    m.fill("#imp-csv", "id,perfil,data,tipo,quantidade,preco_unitario,moeda,cambio_aplicado,tarifa\nX1,a,2024-12-31,abertura,10,10.00,USD,5.00,0.00"); m.click("button:has-text('Importar')"); m.wait_for_timeout(500)
    ok("só pode haver uma" in m.inner_text("main"), "importar uma 2ª abertura: aviso claro, nada é gravado")
    m.goto(B + "#/extrato?perfil=meu&mes=2025-06"); m.wait_for_timeout(700)
    ok("A conta fecha" in m.inner_text("main") and "fecha ao centavo" in m.inner_text("main"), "extrato privado calculado e a conta fecha")
    m.go_back(); m.wait_for_timeout(500); ok("Cofre aberto" in m.inner_text("main"), "voltar do navegador mantém o cofre aberto")
    m.reload(); m.wait_for_timeout(700); ok("Cofre bloqueado" in m.inner_text("main"), "recarregar a página bloqueia o cofre")
    ok("P-" not in m.inner_text("body") and "Notebook" not in m.inner_text("body"), "com o cofre fechado nenhum dado privado aparece na tela")
    m.fill("#u-seg", "senha errada senha errada"); m.keyboard.press("Enter"); m.wait_for_timeout(1200); ok("incorreto" in m.inner_text("main").lower() or "incorreta" in m.inner_text("main").lower(), "senha errada: aviso e campo continua utilizável")
    for _ in range(4): m.fill("#u-seg", "outra errada outra errada"); m.keyboard.press("Enter"); m.wait_for_timeout(1000)
    ok("Aguarde" in m.inner_text("main") or "Muitas tentativas" in m.inner_text("main"), "depois de 5 erros há espera")
    m.fill("#u-seg", SENHA); m.keyboard.press("Enter"); m.wait_for_timeout(1500); ok("Muitas tentativas" in m.inner_text("main") or "Aguarde" in m.inner_text("main"), "mesmo a senha certa espera durante o bloqueio")
    ctx.close()

    print("C) Bloqueio automático e convite com validade (relógio acelerado)")
    ctx = br.new_context(viewport={"width": 1100, "height": 900}); a = ctx.new_page(); obs(a, "auto"); a.clock.install()
    a.goto(B + "#/cofre?extras=1"); a.wait_for_timeout(500)
    a.click("text=Criar meu cofre"); a.fill("#c-senha", SENHA); a.fill("#c-senha2", SENHA); a.keyboard.press("Enter"); a.wait_for_selector("#cod-rec", timeout=20000); a.check("#anotei"); a.click("text=Continuar"); a.wait_for_timeout(300)
    a.locator("button.aba", has_text="Segurança").click(); a.select_option("#sg-min", "1"); a.wait_for_timeout(600)
    a.clock.fast_forward("01:30"); a.wait_for_timeout(500); ok("Cofre bloqueado" in a.inner_text("main") and "inatividade" in a.inner_text("main"), "bloqueia sozinho após 1 min sem uso")
    a.fill("#u-seg", SENHA); a.keyboard.press("Enter"); a.wait_for_selector("text=Cofre aberto", timeout=20000)
    a.locator("button.aba", has_text="Aparelhos").click(); a.fill("#cv-senha", SENHA); a.select_option("#cv-min", "10"); a.click("text=Criar convite"); a.wait_for_selector("#cv-out", timeout=20000)
    convite = a.input_value("#cv-out"); codigo = a.locator("#cv-out").locator("xpath=following::*[contains(@class,'codigo-grande')][1]").inner_text()
    ctx2 = br.new_context(viewport={"width": 390, "height": 800}); n = ctx2.new_page(); obs(n, "convite"); n.clock.install()
    n.goto(B + "#/cofre?extras=1"); n.wait_for_timeout(500); n.click("text=Usar convite"); n.fill("#cv-texto", convite); n.fill("#cv-cod", "AAAA-BBBB-CCCC-DDDD"); n.fill("#cv-apar", "codigo do tablet 77"); n.click("text=Entrar com o convite"); n.wait_for_timeout(2500)
    ok("incorreto" in n.inner_text("main").lower() or "Código incorreto" in n.inner_text("main"), "convite com código errado é recusado")
    ok(n.input_value("#cv-texto") == convite, "o texto do convite colado não some após o erro")
    n.clock.fast_forward("14:00"); n.fill("#cv-cod", codigo); n.fill("#cv-apar", "codigo do tablet 77"); n.click("text=Entrar com o convite"); n.wait_for_timeout(1500)
    ok("expirou" in n.inner_text("main"), "convite vencido (11 min) é recusado")
    ctx2.close(); ctx.close()

    print("D) Simulador com entradas bagunçadas")
    ctx = br.new_context(viewport={"width": 390, "height": 800}); s = ctx.new_page(); obs(s, "simule"); s.goto(B + "#/simule"); s.wait_for_timeout(600)
    def valor(txt):
        s.fill("#c-valor", txt); s.wait_for_timeout(250); return s.inner_text("main")
    ok("Você leva 197 cotas" in valor("10.200,00"), "10.200,00 → 197 cotas (valor de referência)")
    ok("Você leva 197 cotas" in valor("10200"), "10200 → mesmo resultado")
    ok("Você leva 197 cotas" in valor("R$ 10.200,00"), "'R$ 10.200,00' com o símbolo também funciona")
    a1 = valor("1.000,50"); a2 = valor("1000.50"); ok(re.search(r"Você leva \d+ cotas", a1).group() == re.search(r"Você leva \d+ cotas", a2).group(), "1.000,50 e 1000.50 dão o mesmo")
    t = valor("mil"); ok("Você leva" not in t and "formato que eu entenda" in t, "'mil': não calcula e explica")
    t = valor(""); ok("Você leva" not in t, "campo vazio não inventa resultado")
    t = valor("-500"); ok("Você leva" not in t, "valor negativo não calcula")
    t = valor("5"); ok("não cobre a tarifa" in t.lower(), "valor muito pequeno explica o motivo")
    t = valor("99999999999999"); ok("Você leva" not in t and "limite" in t, "número gigante é barrado com explicação")
    ctx.close()
    print("E) Embutir em outra página (clickjacking) e duas abas ao mesmo tempo")
    ctx = br.new_context(viewport={"width": 1000, "height": 800}); q = ctx.new_page(); obs(q, "iframe")
    q.set_content(f'<iframe id="f" src="{B}#/cofre?extras=1" width="900" height="600"></iframe>'); q.wait_for_timeout(1200)
    fr = q.frame_locator("#f")
    ok(fr.locator("text=Abra o Saldo Explicado diretamente").count() == 1 and fr.locator("text=Criar meu cofre").count() == 0, "dentro de um iframe de outro site o cofre não aparece")
    ctx.close()
    ctx = br.new_context(viewport={"width": 1100, "height": 900}); t1 = ctx.new_page(); obs(t1, "aba1")
    t1.goto(B + "#/cofre?extras=1"); t1.wait_for_timeout(500); t1.click("text=Criar meu cofre"); t1.fill("#c-senha", SENHA); t1.fill("#c-senha2", SENHA); t1.keyboard.press("Enter"); t1.wait_for_selector("#cod-rec", timeout=20000); t1.check("#anotei"); t1.click("text=Continuar"); t1.wait_for_timeout(300)
    t2 = ctx.new_page(); obs(t2, "aba2"); t2.goto(B + "#/cofre?extras=1"); t2.wait_for_timeout(600); t2.fill("#u-seg", SENHA); t2.keyboard.press("Enter"); t2.wait_for_selector("text=Cofre aberto", timeout=20000)
    def add(pg, data, tipo, qtd, p_, c_, tf):
        pg.locator("button.aba", has_text="Meus movimentos").click(); pg.wait_for_timeout(150)
        pg.fill("#m-data", data); pg.select_option("#m-tipo", tipo); pg.fill("#m-qtd", qtd); pg.fill("#m-preco", p_); pg.fill("#m-cambio", c_); pg.fill("#m-tarifa", tf)
        pg.click("button:has-text('Adicionar')"); pg.wait_for_timeout(700)
    add(t1, "31/12/2024", "abertura", "100", "10.00", "5.00", "0"); add(t2, "15/06/2025", "aporte", "10", "10.10", "5.15", "10")
    t1.bring_to_front(); add(t1, "15/07/2025", "aporte", "3", "10.10", "5.20", "10")
    t1.locator("button.aba", has_text="Meus movimentos").click(); t1.wait_for_timeout(200)
    ok(t1.locator("table tbody tr").count() == 3, "duas abas gravando no mesmo cofre: os 3 movimentos sobrevivem (nada foi sobrescrito)")
    ctx.close()
    br.close()

print("\nAvisos do console:", avisos if avisos else "nenhum")
ok(not avisos, "console limpo")
print("\nPROBLEMAS:" if problemas else "\nTUDO CERTO", problemas if problemas else "")
sys.exit(1 if problemas else 0)
