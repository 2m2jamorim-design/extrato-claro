# Verificação de interface (manual): npm run serve em outro terminal (porta 8000) e ajuste B abaixo; requer playwright + Chrome.
# Confere: 5 respostas, reconciliação, frases com fonte, botão "?" (Esc, 44px), simulador A/B, recibo -> extrato, confiança, celular sem rolagem lateral.
import json, sys
from playwright.sync_api import sync_playwright
B="http://localhost:8000/"
erros=[]
with sync_playwright() as p:
    br=p.chromium.launch(executable_path=__import__("os").environ.get("CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
    ctx=br.new_context(viewport={"width":1100,"height":900})
    pg=ctx.new_page()
    pg.on("console",lambda m: erros.append(("console",m.type,m.text)) if m.type in("error","warning") else None)
    pg.on("pageerror",lambda e: erros.append(("pageerror",str(e))))
    def ir(h):
        pg.goto(B+"#/"+h); pg.wait_for_timeout(700)
    ir("inicio"); pg.screenshot(path="/tmp/shots/inicio.png")
    ir("extrato?perfil=ana&mes=2025-03")
    print("h1:",pg.inner_text("h1"))
    print("cards:",pg.locator(".cartao").count())
    print("reconc:",pg.inner_text(".recon").replace("\n"," | "))
    print("selo:",pg.inner_text(".selo-ok"))
    print("frases:");[print("  -",t.replace("\n"," / ")) for t in pg.locator(".frases li").all_inner_texts()]
    print("linhas tabela:",pg.locator("table.tabela-cartoes tbody tr").count())
    # ajuda
    b=pg.locator(".ajuda-btn").first
    b.click(); print("aria-expanded após clique:",b.get_attribute("aria-expanded"))
    pg.keyboard.press("Escape"); print("após Esc:",b.get_attribute("aria-expanded"),"foco no botão:",pg.evaluate("document.activeElement.classList.contains('ajuda-btn')"))
    box=b.bounding_box(); print("tamanho botão ?:",box["width"],box["height"])
    pg.screenshot(path="/tmp/shots/extrato_desktop.png",full_page=True)
    # mes sem movimentos / negativo
    ir("extrato?perfil=bruno&mes=2025-02"); print("bruno fev frase 2:",pg.locator(".frases li").nth(1).inner_text())
    print("negativos h3:",pg.locator("h3:has-text('Por que alguns meses')").count())
    # simule
    ir("simule"); pg.wait_for_timeout(300)
    print("simule:",pg.inner_text(".resultado-grande"))
    pg.check("input[value=dificil]",force=True); pg.wait_for_timeout(200)
    print("passos:",pg.locator("table.passos tbody tr").count())
    pg.click("text=E se o câmbio fosse"); pg.wait_for_timeout(200); print("cenário B:",pg.inner_text(".resultado-grande"))
    pg.fill("#c-cambio","5,00"); pg.wait_for_timeout(200)
    pg.click("text=Ver como isso aparece"); pg.wait_for_timeout(300)
    print("extrato visitante:",[t.replace("\n"," ") for t in pg.locator(".cartao .valor").all_inner_texts()])
    pg.fill("#c-valor","30,00"); pg.wait_for_timeout(200); print("valor pequeno:",pg.inner_text(".caixa-erro"))
    pg.screenshot(path="/tmp/shots/simule.png",full_page=True)
    ir("confianca"); pg.wait_for_timeout(300); print("confiança:",[t for t in pg.locator("h2 + ul li, ul li").all_inner_texts()][:3]); print("hash:",pg.locator("dd code").count())
    pg.screenshot(path="/tmp/shots/confianca.png",full_page=True)
    ir("api"); print("api links:",pg.locator(".lista-api a").count())
    # mobile
    m=br.new_context(viewport={"width":375,"height":780}); mp=m.new_page()
    mp.on("pageerror",lambda e: erros.append(("pageerror-m",str(e))))
    mp.goto(B+"#/extrato?perfil=carla&mes=2025-06"); mp.wait_for_timeout(700)
    mp.screenshot(path="/tmp/shots/extrato_mobile.png",full_page=True)
    ov=mp.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth")
    print("scroll horizontal no celular:",ov)
    br.close()
print("ERROS:",erros)
