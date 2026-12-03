"""Percorre as telas em muitos estados e junta todos os textos visíveis ou falados (nós de texto e aria-label/title/placeholder/alt),
já como frases-modelo (números viram {0}, {1}...), usando a mesma função do site (src/i18n.js).
Uso: servidor em :8000; python3 tests/i18n_coletar.py [pt|en] saida.json
Em 'en', o site roda em inglês e a lista mostra o que ficou sem tradução."""
import json, sys
from playwright.sync_api import sync_playwright

B = "http://localhost:8000/"
LANG = sys.argv[1] if len(sys.argv) > 1 else "pt"
SAIDA = sys.argv[2] if len(sys.argv) > 2 else "/tmp/i18n_modelos.json"

COLETA = """async () => {
  const { modelar } = await import('/src/i18n.js');
  const out = [];
  const add = (t, onde) => { if (!t) return; const n = t.trim(); if (!n || !/[A-Za-zÀ-ú]/.test(n)) return; const m = modelar(n); out.push([m.modelo, n, onde]); };
  const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let x = w.nextNode();
  while (x) {
    if (x.nodeType === 3) { const p = x.parentNode; if (p && !['SCRIPT','STYLE','NOSCRIPT','TEXTAREA'].includes(p.nodeName) && !(p.closest && p.closest('#__cursor'))) add(x.nodeValue, 'texto'); }
    else for (const a of ['aria-label','title','placeholder','alt','aria-description']) { const v = x.getAttribute(a); if (v) add(v, a); }
    x = w.nextNode();
  }
  add(document.title, 'title');
  return out;
}"""

modelos = {}

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = br.new_context(viewport={"width": 1280, "height": 900}, locale="pt-BR")
    ctx.add_init_script(f"try {{ sessionStorage.setItem('saldo_idioma', '{LANG}'); }} catch (e) {{}}")
    pg = ctx.new_page()
    pg.clock.install()
    erros = []
    pg.on("pageerror", lambda e: erros.append(str(e)))

    def colher(rotulo):
        for modelo, exemplo, onde in pg.evaluate(COLETA):
            r = modelos.setdefault(modelo, {"exemplo": exemplo, "onde": onde, "telas": set()})
            r["telas"].add(rotulo)

    def ir(rota, espera=500):
        pg.goto(B + rota); pg.wait_for_timeout(espera)

    def abrir_tudo(sel=".boneco-btn, .ajuda-btn, summary", limite=60):
        loc = pg.locator(sel)
        for i in range(min(loc.count(), limite)):
            try:
                el = loc.nth(i)
                if el.is_visible():
                    el.click(timeout=800); pg.wait_for_timeout(60); colher("aberto")
            except Exception:
                pass

    # Início
    ir("#/"); colher("inicio")
    for b in pg.locator(".pergunta, .perguntas button").all():
        try: b.click(timeout=800); pg.wait_for_timeout(50)
        except Exception: pass
    colher("inicio"); abrir_tudo();
    # Confiança
    ir("#/confianca"); colher("confianca"); abrir_tudo()
    # Extrato: 3 perfis × 12 meses (+ abertura)
    for perfil in ("ana", "bruno", "carla"):
        for m in ["2024-12"] + [f"2025-{i:02d}" for i in range(1, 13)]:
            ir(f"#/extrato?perfil={perfil}&mes={m}", 250); colher(f"extrato {perfil} {m}")
    # séries, períodos e bonecos
    for serie in ("resultado", "saldo", "colocou", "retirou", "custos", "cota", "dolar"):
        for periodo in ("mes", "tri", "ano"):
            ir(f"#/extrato?perfil=carla&mes=2025-06&serie={serie}&periodo={periodo}", 300); colher("serie")
        pg.locator("#doll-grafico .boneco-btn").click(); pg.wait_for_timeout(120); colher("serie boneco")
    for perfil, mes in (("ana", "2025-04"), ("bruno", "2025-03"), ("carla", "2025-06"), ("ana", "2025-01"), ("carla", "2025-12")):
        ir(f"#/extrato?perfil={perfil}&mes={mes}", 500); abrir_tudo(limite=90)
    # análise por período: todas as visões
    for visao in ("dia", "semana", "quinzena", "mes", "ano"):
        for perfil in ("ana", "carla"):
            ir(f"#/extrato?perfil={perfil}&mes=2025-06&visao={visao}", 600); colher("analise")
            bloco = pg.locator("#h-analise >> xpath=..")
            for b in bloco.locator(".boneco-btn, .ajuda-btn, summary").all()[:20]:
                try: b.click(timeout=800); pg.wait_for_timeout(60); colher("analise aberto")
                except Exception: pass
            for sel in bloco.locator("select").all():
                try:
                    opts = sel.locator("option").all()
                    for o in opts[:3] + opts[-2:]:
                        sel.select_option(o.get_attribute("value")); pg.wait_for_timeout(120); colher("analise sel")
                except Exception: pass
            for r in bloco.locator("input[type=radio]").all():
                try: r.check(force=True, timeout=800); pg.wait_for_timeout(150); colher("analise radio")
                except Exception: pass
    # Simule: níveis, valores certos e errados, campos avançados, documentos, resgate, link, ponte
    ruins = ["", "abc", "0", "-5", "100", "10,00", "103,02", "103,03", "99999999999", "1.5.5", "10.200,00", "R$ 300", "5000", "1e5"]
    for nivel in ("facil", "medio", "dificil"):
        ir(f"#/simule?nivel={nivel}", 600); colher("simule")
        for v in ruins:
            pg.fill("#c-valor", v); pg.wait_for_timeout(90); colher("simule valor")
        pg.fill("#c-valor", "10.200,00")
        if nivel == "dificil":
            for campo, vals in (("#c-cambio", ["0", "abc", "5,50", "5,00"]), ("#c-desc", ["100", "abc", "1,00"]), ("#c-margem", ["100", "abc", "2,00"]),
                                ("#c-tarifa", ["99999", "abc", "10,00"]), ("#c-cota", ["0", "abc", "10,00"]), ("#c-limite", ["1", "abc", "5,00"])):
                for v in vals:
                    pg.fill(campo, v); pg.wait_for_timeout(90); colher("simule dificil")
            for v in ["10", "0", "1,5", "1", "abc", "999999", "197"]:
                pg.fill("#c-resgate", v); pg.wait_for_timeout(90); colher("resgate")
        for caso in ("falta", "inconsistente", "completo"):
            pg.click(f"input[name=kyc][value={caso}]", force=True); pg.wait_for_timeout(80); colher("kyc")
        pg.click("text=Tabela de parâmetros desta simulação") if LANG == "pt" else None
        colher("parametros")
        abrir_tudo(limite=40)
        try:
            pg.click("#copiar-link-sim"); pg.wait_for_timeout(150); colher("link")
        except Exception: pass
        b = pg.locator("#ver-extrato-sim, button:has-text('Ver como isso aparece no meu extrato'), button:has-text('See how')").first
        try: b.click(timeout=1500); pg.wait_for_timeout(400); colher("ponte"); abrir_tudo(limite=30)
        except Exception: pass
    # boneco do dinheiro: os três vereditos e o dobro
    ir("#/simule", 500)
    for v in ["300", "1000", "2500", "5000", "10200", "50000", "103,10"]:
        pg.fill("#c-valor", v); pg.wait_for_timeout(120)
        try:
            b = pg.locator(".fala-linha .boneco-btn").first; b.click(timeout=800); pg.wait_for_timeout(120); colher("dinheiro"); b.click(timeout=800)
        except Exception: pass
    # modo noite ligado e letra no máximo
    ir("#/extrato", 300); pg.clock.fast_forward(3000); pg.click("#btn-tema"); pg.wait_for_timeout(100); colher("tema")
    for _ in range(6):
        try: pg.click("#btn-letra-mais", timeout=500)
        except Exception: pass
    colher("letra"); pg.clock.fast_forward(3000); pg.click("#btn-tema"); pg.wait_for_timeout(100)
    # ajudante: pergunta e opções nas duas telas
    for rota in ("#/extrato?perfil=ana&mes=2025-04", "#/simule"):
        ir(rota, 400); pg.clock.fast_forward(14_000); pg.wait_for_timeout(300); colher("ajudante")
        try:
            pg.click("#ajudante-sim"); pg.wait_for_timeout(150); colher("ajudante opcoes")
        except Exception: pass
    # rotas estranhas
    for rota in ("#/qualquer", "#/extrato?perfil=ze&mes=2030-01", "#/extrato?perfil=meu"):
        ir(rota, 400); colher("rota")
    # tela embutida/sem dados não testáveis aqui
    br.close()

lista = sorted(({"modelo": k, "exemplo": v["exemplo"], "onde": v["onde"], "telas": sorted(v["telas"])[:3]} for k, v in modelos.items()), key=lambda x: x["modelo"])
json.dump(lista, open(SAIDA, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(lista), "frases-modelo;", "erros:", erros[:3])
