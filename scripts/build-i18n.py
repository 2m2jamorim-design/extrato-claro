"""Monta src/i18n-en.js a partir de i18n/pt_modelos.json (frases-modelo em português, numeradas) e i18n/en_*.tsv
("número<TAB>tradução"), mais i18n/extra.tsv ("modelo em português<TAB>tradução", para frases colhidas depois).
Confere que cada tradução usa exatamente os mesmos marcadores {0}, {1}... que o original. Uso: python3 scripts/build-i18n.py"""
import json, re, glob, sys

pt = json.load(open("i18n/pt_modelos.json", encoding="utf-8"))
dic, erros = {}, []
marc = lambda s: sorted(re.findall(r"\{\d+\}", s))

for arq in sorted(glob.glob("i18n/en_*.tsv")):
    for n, linha in enumerate(open(arq, encoding="utf-8").read().splitlines(), 1):
        if not linha.strip(): continue
        i, en = linha.split("\t", 1)
        modelo = pt[int(i)]["modelo"]
        if marc(modelo) != marc(en): erros.append(f"{arq}:{n} marcadores diferentes: {modelo!r} -> {en!r}")
        dic[modelo] = en
try:
    for n, linha in enumerate(open("i18n/extra.tsv", encoding="utf-8").read().splitlines(), 1):
        if not linha.strip() or linha.startswith("#"): continue
        modelo, en = linha.split("\t", 1)
        if marc(modelo) != marc(en): erros.append(f"extra.tsv:{n} marcadores diferentes: {modelo!r} -> {en!r}")
        dic[modelo] = en
except FileNotFoundError:
    pass

if erros:
    print("\n".join(erros)); sys.exit(1)
cab = "// GERADO por scripts/build-i18n.py a partir de i18n/. Não edite à mão.\n// Frases-modelo em português (números viram {0}, {1}...) → inglês.\n"
open("src/i18n-en.js", "w", encoding="utf-8").write(cab + "export default " + json.dumps(dic, ensure_ascii=False, indent=0, sort_keys=True) + ";\n")
faltam = [x["modelo"] for x in pt if x["modelo"] not in dic]
print(f"{len(dic)} traduções; sem tradução na base: {len(faltam)}")
for f in faltam: print("  -", f[:90])
