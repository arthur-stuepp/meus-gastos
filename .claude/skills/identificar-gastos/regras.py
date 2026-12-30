"""Uso: regras.py pendentes | simular | gravar  (os dois últimos leem uma lista JSON de regras do stdin)"""
import json
import re
import sqlite3
import sys
from datetime import datetime, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(RAIZ))
import app  # noqa: E402

acao = sys.argv[1] if len(sys.argv) == 2 else ""
if acao not in ("pendentes", "simular", "gravar"):
    sys.exit(__doc__)
con = sqlite3.connect(f"file:{RAIZ / 'gastos.db'}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
lancs = con.execute("SELECT perfil_id, data, titulo, valor, categoria, subtipo, momento FROM lancamentos ORDER BY data")
lancs = [tuple(r) for r in lancs]

try:
    dados, _ = app.ler_regras()
    if acao == "pendentes":
        regras = app.preparar(dados)
        print("Categorias:", *sorted({f"{r['categoria']} > {r['subtipo']}" for r in dados["regras"]}), sep="\n  ")

        def quando(l):
            return datetime.fromisoformat(l[6] or l[1])

        for l in lancs:
            perfil, dia, titulo, valor, momento = *l[:4], l[6]
            if app.classificar(titulo, regras) != app.SEM_REGRA:
                continue
            # parcela sem horário traz a data da fatura, não a da compra
            perto = sorted((v for v in lancs if v[0] == perfil and v is not l and (v[6] or not re.search(r"parcela \d", v[2], re.I))
                            and abs(quando(v) - quando(l)) <= timedelta(days=1)), key=quando)
            print(f"\n{titulo} | R$ {valor / 100:.2f} | {momento or dia + ' (sem hora)'} | perfil {perfil}")
            local = app.local_em(con, perfil, momento)
            if local:
                casa = (local["tipo"] or "").startswith("INFERRED")
                print(f"  estava em: {local['tipo'] if casa else (local['lat'], local['lon'], local['tipo'])}")
            print(*[f"  {v[6] or v[1]} {v[2]}" for v in perto] or ["  nada perto"], sep="\n")
        sys.exit()

    for nova in json.load(sys.stdin):
        chave = app.normalizar(nova["contem"])
        igual = next((r for r in dados["regras"] if app.normalizar(r["contem"]) == chave), None)
        if igual:
            igual.update(nova)
        else:
            dados["regras"].append(nova)
    dados = app.validar_regras(dados)
except (app.Erro, ValueError, KeyError, TypeError) as e:
    sys.exit(f"Erro: {e}")

regras, resta = app.preparar(dados), 0
for _, dia, titulo, valor, *atual, _ in lancs:
    novo = app.classificar(titulo, regras)
    if novo != tuple(atual):
        print(f"{dia} {titulo} R$ {valor / 100:.2f}: {' > '.join(map(str, atual))}  ->  {' > '.join(map(str, novo))}")
    if novo == app.SEM_REGRA:
        resta += valor
print(f"Continua sem regra: R$ {resta / 100:.2f}")
if acao == "gravar":
    app.gravar_regras(dados)
    print("regras.json gravado")
