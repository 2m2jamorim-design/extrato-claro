#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gera os dados FICTÍCIOS do projeto e o gabarito mensal.

- data/cotacoes.csv       : preço da cota (USD) e câmbio de referência (BRL/USD) no fim de cada mês.
- data/movimentos.csv     : movimentos de 3 perfis fictícios durante 12 meses.
- data/cotacoes_diarias.csv: cotação FICTÍCIA de todos os dias do calendário (31/12/2024 a 31/12/2025). O último dia de cada
                            mês é exatamente a cotação mensal e o dia 15 é exatamente a cotação usada nos aportes/resgates;
                            entre esses pontos a série sobe ou desce em linha reta com uma oscilação pequena e repetível.
- data/gabarito_periodos.csv: gabarito (frações exatas, implementação independente do motor) de todos os dias, semanas,
                            quinzenas, meses e do ano, para os 3 perfis.
- data/gabarito_mensal.csv: gabarito calculado por implementação INDEPENDENTE do motor em JavaScript
                            (aqui com frações exatas), usado nos testes para conferir o motor.

Nada aqui é dado real. Valores em unidades inteiras: preço em centavos de dólar, câmbio em centésimos
de real por dólar, dinheiro em "u" = 1/10.000 de real (1 real = 10000 u), sem ponto flutuante.
"""
import calendar
import csv
import datetime
import json
import os
import zlib
from fractions import Fraction

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(RAIZ, "data")

# (mês, preço em centavos de dólar, câmbio em centésimos de real por dólar)
MARCAS = [
    ("2024-12", 1000, 500),
    ("2025-01", 1020, 510),
    ("2025-02", 1035, 505),
    ("2025-03", 980, 530),
    ("2025-04", 960, 520),
    ("2025-05", 1010, 500),
    ("2025-06", 1050, 480),
    ("2025-07", 1050, 480),
    ("2025-08", 1070, 490),
    ("2025-09", 1030, 515),
    ("2025-10", 1065, 500),
    ("2025-11", 1100, 495),
    ("2025-12", 1120, 510),
]
MESES = [m for m, _, _ in MARCAS[1:]]
U = 10000  # 1 real = 10000 u


def meio_acima(x: Fraction) -> int:
    """Arredonda para o inteiro mais próximo; empate vai para cima (valores positivos)."""
    return int((x + Fraction(1, 2)) // 1)


def marca(mes):
    for m, p, c in MARCAS:
        if m == mes:
            return p, c
    raise KeyError(mes)


def mes_anterior(mes):
    i = [m for m, _, _ in MARCAS].index(mes)
    return MARCAS[i - 1][0]


def cotacao_dia15(mes):
    """Preço e câmbio de referência no dia 15: média das marcas do mês anterior e do mês (arredondada)."""
    p0, c0 = marca(mes_anterior(mes))
    p1, c1 = marca(mes)
    return meio_acima(Fraction(p0 + p1, 2)), meio_acima(Fraction(c0 + c1, 2))


def cambio_aplicado(mes, tipo):
    _, ref = cotacao_dia15(mes)
    margem = Fraction(102, 100) if tipo == "aporte" else Fraction(98, 100)
    return meio_acima(ref * margem)


def dec(v, casas):
    s = str(int(v))
    neg = s.startswith("-")
    s = s.lstrip("-").rjust(casas + 1, "0")
    out = s[:-casas] + "." + s[-casas:]
    return ("-" if neg else "") + out


def montar_movimentos():
    linhas = []  # (perfil, data, tipo, qtd, preco_cents, moeda, cambio_h, tarifa_cents)

    def abertura(perfil, qtd):
        p, c = marca("2024-12")
        linhas.append((perfil, "2024-12-31", "abertura", qtd, p, "USD", c, 0))

    def op(perfil, mes, tipo, qtd):
        p, _ = cotacao_dia15(mes)
        linhas.append((perfil, mes + "-15", tipo, qtd, p, "USD", cambio_aplicado(mes, tipo), 1000))

    def taxa(perfil, mes, valor_cents_brl):
        linhas.append((perfil, mes + "-28", "taxa", 1, valor_cents_brl, "BRL", 100, 0))

    # Ana: aporta todo mês (grande aporte em março, com o ativo em queda)
    abertura("ana", 100)
    for m in MESES:
        op("ana", m, "aporte", 80 if m == "2025-03" else 10)
    taxa("ana", "2025-06", 2500)
    taxa("ana", "2025-12", 2500)
    # Bruno: só mantém a posição
    abertura("bruno", 250)
    taxa("bruno", "2025-06", 2500)
    taxa("bruno", "2025-12", 2500)
    # Carla: aporte em fevereiro e dois resgates parciais
    abertura("carla", 300)
    op("carla", "2025-02", "aporte", 50)
    op("carla", "2025-06", "resgate", 120)
    op("carla", "2025-10", "resgate", 40)
    taxa("carla", "2025-06", 2500)
    taxa("carla", "2025-12", 2500)
    ordem = {"ana": 0, "bruno": 1, "carla": 2}
    linhas.sort(key=lambda l: (ordem[l[0]], l[1]))
    return linhas


def gabarito(linhas):
    """Cálculo independente (frações exatas) com as mesmas convenções documentadas em docs/CONVENCOES.md."""
    saida = []
    for perfil in ("ana", "bruno", "carla"):
        qtd_abertura = [l for l in linhas if l[0] == perfil and l[2] == "abertura"][0][3]
        qtd = qtd_abertura
        for mes in MESES:
            pp, cp = marca(mes_anterior(mes))
            pc, cc = marca(mes)
            mov = sorted([l for l in linhas if l[0] == perfil and l[1][:7] == mes and l[2] != "abertura"],
                         key=lambda l: l[1])
            lotes = [[qtd, Fraction(pp), Fraction(cp)]]  # qtd, preço base, câmbio base
            aportes = resgates = custos_entrada = custos_saida = Fraction(0)
            efeito_ativo = efeito_cambio = Fraction(0)
            for (_, data, tipo, q, pr, moeda, cam, tar) in mov:
                if tipo == "aporte":
                    aportes += q * pr * cam
                    custos_entrada += tar * cam
                    lotes.append([q, Fraction(pr), Fraction(cam)])
                elif tipo == "resgate":
                    resgates += q * pr * cam
                    custos_saida += tar * cam
                    falta = q
                    for lote in lotes:
                        if falta == 0:
                            break
                        usa = min(falta, lote[0])
                        if usa:
                            efeito_ativo += usa * (pr - lote[1]) * lote[2]
                            efeito_cambio += usa * pr * (cam - lote[2])
                            lote[0] -= usa
                            falta -= usa
                    assert falta == 0, "resgate maior que a posição"
                elif tipo == "taxa":
                    custos_entrada += q * pr * cam  # taxas avulsas são pagas do bolso
            for lote in lotes:
                if lote[0]:
                    efeito_ativo += lote[0] * (pc - lote[1]) * lote[2]
                    efeito_cambio += lote[0] * pc * (cc - lote[2])
            qtd_final = sum(l[0] for l in lotes)
            saldo_inicial = qtd * pp * cp
            saldo_final = qtd_final * pc * cc
            custos = custos_entrada + custos_saida
            entradas = aportes + custos_entrada
            saidas = resgates - custos_saida
            resultado = efeito_ativo + efeito_cambio - custos
            assert saldo_inicial + entradas - saidas + resultado == saldo_final
            saida.append({
                "perfil": perfil, "mes": mes, "qtd_inicial": qtd, "qtd_final": qtd_final,
                "saldo_inicial_u": int(saldo_inicial), "entradas_u": int(entradas), "saidas_u": int(saidas),
                "custos_u": int(custos), "efeito_ativo_u": int(efeito_ativo), "efeito_cambio_u": int(efeito_cambio),
                "resultado_liquido_u": int(resultado), "saldo_final_u": int(saldo_final),
            })
            qtd = qtd_final
    return saida


# ---------- cotações diárias fictícias ----------
AMPL_PRECO = 5   # oscilação máxima de um dia, em centavos de dólar
AMPL_CAMBIO = 2  # oscilação máxima de um dia, em centésimos de real


def _ruido(data, sal, amplitude, envelope):
    h = Fraction((zlib.crc32((sal + data).encode()) % 2001) - 1000, 1000)  # entre -1 e 1, sempre o mesmo para a mesma data
    return meio_acima_sinal(amplitude * h * envelope)


def meio_acima_sinal(x: Fraction) -> int:
    return int((x + Fraction(1, 2)) // 1)


def _trecho(a, b, ya, yb, d):
    """Valor em linha reta entre (a, ya) e (b, yb) no dia d."""
    return ya + (yb - ya) * Fraction(d - a, b - a)


def cotacoes_diarias():
    """[(data, preço_centavos, câmbio_centésimos)] de 2024-12-31 a 2025-12-31."""
    saida = [("2024-12-31",) + marca("2024-12")]
    for mes in MESES:
        ano, m = int(mes[:4]), int(mes[5:])
        n = calendar.monthrange(ano, m)[1]
        p0, c0 = marca(mes_anterior(mes))
        p15, c15 = cotacao_dia15(mes)
        p1, c1 = marca(mes)
        for d in range(1, n + 1):
            data = "%s-%02d" % (mes, d)
            if d == 15:
                p, c = p15, c15
            elif d == n:
                p, c = p1, c1
            else:
                a, b = (0, 15) if d < 15 else (15, n)
                env = Fraction(min(d - a, b - d) * 2, b - a)  # 0 nas pontas, 1 no meio do trecho
                pa, ca, pb, cb = (p0, c0, p15, c15) if d < 15 else (p15, c15, p1, c1)
                p = meio_acima_sinal(_trecho(a, b, pa, pb, d)) + _ruido(data, "P", AMPL_PRECO, env)
                c = meio_acima_sinal(_trecho(a, b, ca, cb, d)) + _ruido(data, "C", AMPL_CAMBIO, env)
            saida.append((data, p, c))
    return saida


# ---------- gabarito por período (independente do motor em JavaScript) ----------
def _datas(ini, fim):
    a, b = datetime.date.fromisoformat(ini), datetime.date.fromisoformat(fim)
    while a <= b:
        yield a.isoformat()
        a += datetime.timedelta(days=1)


def periodos_do_ano():
    """[(tipo, id, ini, fim)] na mesma definição do site: dia, semana (1-7, 8-14, 15-21, 22-28, 29-fim), quinzena, mês, ano."""
    out = []
    for d in _datas("2025-01-01", "2025-12-31"):
        out.append(("dia", d, d, d))
    for mes in MESES:
        ano, m = int(mes[:4]), int(mes[5:])
        n = calendar.monthrange(ano, m)[1]
        for i, (a, b) in enumerate([(1, 7), (8, 14), (15, 21), (22, 28), (29, n)], 1):
            if a <= n:
                out.append(("semana", "%s-S%d" % (mes, i), "%s-%02d" % (mes, a), "%s-%02d" % (mes, min(b, n))))
        out.append(("quinzena", mes + "-Q1", mes + "-01", mes + "-15"))
        out.append(("quinzena", mes + "-Q2", mes + "-16", "%s-%02d" % (mes, n)))
        out.append(("mes", mes, mes + "-01", "%s-%02d" % (mes, n)))
    out.append(("ano", "2025", "2025-01-01", "2025-12-31"))
    return out


def gabarito_periodos(linhas, diarias):
    cot = {d: (Fraction(p), Fraction(c)) for d, p, c in diarias}
    saida = []
    for perfil in ("ana", "bruno", "carla"):
        minhas = [l for l in linhas if l[0] == perfil]
        for tipo, pid, ini, fim in periodos_do_ano():
            dia_antes = (datetime.date.fromisoformat(ini) - datetime.timedelta(days=1)).isoformat()
            pp, cp = cot[dia_antes]
            pc, cc = cot[fim]
            qtd0 = sum(l[3] for l in minhas if l[2] == "abertura") \
                + sum(l[3] if l[2] == "aporte" else -l[3] for l in minhas if l[2] in ("aporte", "resgate") and l[1] < ini)
            mov = sorted([l for l in minhas if l[2] != "abertura" and ini <= l[1] <= fim], key=lambda l: l[1])
            lotes = [[qtd0, pp, cp]]
            aportes = resgates = custos_entrada = custos_saida = Fraction(0)
            ef_ativo = ef_cambio = Fraction(0)
            for (_, data, t, q, pr, moeda, cam, tar) in mov:
                if t == "aporte":
                    aportes += q * pr * cam
                    custos_entrada += tar * cam
                    lotes.append([q, Fraction(pr), Fraction(cam)])
                elif t == "resgate":
                    resgates += q * pr * cam
                    custos_saida += tar * cam
                    falta = q
                    for lote in lotes:
                        usa = min(falta, lote[0])
                        if usa:
                            ef_ativo += usa * (pr - lote[1]) * lote[2]
                            ef_cambio += usa * pr * (cam - lote[2])
                            lote[0] -= usa
                            falta -= usa
                    assert falta == 0
                elif t == "taxa":
                    custos_entrada += q * pr * cam
            for lote in lotes:
                if lote[0]:
                    ef_ativo += lote[0] * (pc - lote[1]) * lote[2]
                    ef_cambio += lote[0] * pc * (cc - lote[2])
            qtd_fim = sum(l[0] for l in lotes)
            saldo_ini, saldo_fim = qtd0 * pp * cp, qtd_fim * pc * cc
            custos = custos_entrada + custos_saida
            entradas, saidas = aportes + custos_entrada, resgates - custos_saida
            res = ef_ativo + ef_cambio - custos
            assert saldo_ini + entradas - saidas + res == saldo_fim, (perfil, pid)
            saida.append({"perfil": perfil, "tipo": tipo, "id": pid, "ini": ini, "fim": fim, "qtd_inicial": qtd0, "qtd_final": qtd_fim,
                          "saldo_inicial_u": int(saldo_ini), "entradas_u": int(entradas), "saidas_u": int(saidas), "custos_u": int(custos),
                          "efeito_ativo_u": int(ef_ativo), "efeito_cambio_u": int(ef_cambio), "resultado_liquido_u": int(res), "saldo_final_u": int(saldo_fim)})
    return saida


def main():
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, "cotacoes.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "mes", "preco_cota_usd", "cambio_referencia"])
        for m, p, c in MARCAS:
            w.writerow(["C-" + m, m, dec(p, 2), dec(c, 2)])
    linhas = montar_movimentos()
    with open(os.path.join(DATA, "movimentos.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "perfil", "data", "tipo", "quantidade", "preco_unitario", "moeda", "cambio_aplicado", "tarifa"])
        for i, (perfil, data, tipo, q, pr, moeda, cam, tar) in enumerate(linhas, 1):
            w.writerow(["M-%03d" % i, perfil, data, tipo, q, dec(pr, 2), moeda, dec(cam, 2), dec(tar, 2)])
    gab = gabarito(linhas)
    with open(os.path.join(DATA, "gabarito_mensal.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        cols = list(gab[0].keys())
        w.writerow(cols)
        for g in gab:
            w.writerow([g[c] for c in cols])
    diarias = cotacoes_diarias()
    for d, p, c in diarias:  # os pontos de ancoragem têm de bater exatamente com as cotações mensais e com o dia 15 dos movimentos
        if d[8:] == "15" and d[:7] in MESES:
            assert (p, c) == cotacao_dia15(d[:7]), d
        n = calendar.monthrange(int(d[:4]), int(d[5:7]))[1]
        if int(d[8:]) == n and d[:7] in MESES:
            assert (p, c) == marca(d[:7]), d
    with open(os.path.join(DATA, "cotacoes_diarias.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "data", "preco_cota_usd", "cambio_referencia"])
        for d, p, c in diarias:
            w.writerow(["D-" + d, d, dec(p, 2), dec(c, 2)])
    gp = gabarito_periodos(linhas, diarias)
    with open(os.path.join(DATA, "gabarito_periodos.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        cols = list(gp[0].keys())
        w.writerow(cols)
        for g in gp:
            w.writerow([g[c] for c in cols])
    print("linhas de movimento:", len(linhas), "| meses x perfis no gabarito:", len(gab), "| dias:", len(diarias), "| períodos no gabarito:", len(gp))


if __name__ == "__main__":
    main()
