"""Abre o sistema com dados inventados, numa pasta temporária. Não lê nem grava o seu gastos.db.

docker compose run --rm -p 127.0.0.1:8766:8765 app python demo/demo.py  ->  http://localhost:8766
"""
import random
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app  # noqa: E402

FATURAS = [f"2026-{m:02}" for m in range(7, 13)]
sorteio = random.Random(7)  # sempre os mesmos dados

# título, categoria, subtipo, menor e maior valor em reais, vezes por fatura, lugar
LOJAS = [
    ("Supermercado Ipe Amarelo", "Mercado", "Supermercado", 60, 310, 4, "mercado"),
    ("Padaria Pao Dourado", "Alimentação", "Padaria", 12, 38, 5, "padaria"),
    ("Cantina Dona Aurora", "Alimentação", "Restaurante", 48, 160, 2, "cantina"),
    ("Ifood *Ifood", "Alimentação", "iFood", 32, 95, 4, "casa"),
    ("Posto Tres Marias", "Viagem / Transporte", "Combustível", 90, 220, 2, "posto"),
    ("Uber *Trip", "Viagem / Transporte", "Uber", 11, 42, 3, "trabalho"),
    ("Farmacia Boa Hora", "Saúde / Cuidados", "Farmácia", 18, 120, 1, "farmacia"),
    ("Cine Lumiere", "Lazer / Eventos", "Cinema", 36, 78, 1, "cinema"),
    ("Livraria Pagina Um", "Educação", "Livros", 39, 130, 1, "cinema"),
]
ASSINATURAS = [("Streaming Filmes Ja", "Streaming", 3990), ("Musica Sem Fim", "Música", 2190), ("Academia Movimento", "Academia", 11990)]
# título, categoria, subtipo, parcela em centavos, parcelas, fatura da 1ª, observação
PARCELADAS = [
    ("Loja Tecno Norte", "Compras / Assinaturas", "Eletrônicos", 24990, 12, 0, "Notebook do trabalho"),
    ("Moveis Bela Casa", "Compras / Assinaturas", "Casa", 18950, 10, 2, "Sofá da sala"),
    ("Viagens Horizonte", "Viagem / Transporte", "Passagens", 31240, 6, 3, "Passagens das férias"),
    ("Otica Bom Olhar", "Saúde / Cuidados", "Ótica", 12900, 4, 4, None),
]
# Belo Horizonte, em pontos turísticos: nada aqui é endereço de alguém
LUGARES = {
    "casa": (-19.9320, -43.9380, "INFERRED_HOME"), "trabalho": (-19.9191, -43.9386, "INFERRED_WORK"),
    "mercado": (-19.9227, -43.9433, "UNKNOWN"), "padaria": (-19.9353, -43.9345, "UNKNOWN"),
    "cantina": (-19.9386, -43.9330, "UNKNOWN"), "posto": (-19.9245, -43.9300, "UNKNOWN"),
    "farmacia": (-19.9290, -43.9410, "UNKNOWN"), "cinema": (-19.9270, -43.9360, "UNKNOWN"),
}


def compras(fatura, escala):
    """Compras do mês anterior ao vencimento: (data, título, centavos, momento, lugar)."""
    ano, mes = map(int, fatura.split("-"))
    inicio = datetime(ano, mes - 1, 1)
    for titulo, _, _, menor, maior, vezes, lugar in LOJAS:
        for _ in range(max(1, vezes + sorteio.randint(-1, 1))):
            quando = inicio + timedelta(days=sorteio.randint(0, 27), hours=sorteio.randint(9, 20), minutes=sorteio.randint(0, 59))
            yield quando, titulo, round(sorteio.uniform(menor, maior) * escala * 100), lugar


def semear(con):
    regras = [{"contem": t, "categoria": c, "subtipo": s} for t, c, s, *_ in LOJAS + PARCELADAS]
    regras += [{"contem": t, "categoria": "Compras / Assinaturas", "subtipo": s, "assinatura": True} for t, s, _ in ASSINATURAS]
    app.gravar_regras({"ignorar": ["pagamento recebido"], "regras": regras})
    preparadas = app.preparar(app.ler_regras()[0])
    ids = {}

    def lancar(perfil, fatura, cartao, quando, titulo, valor, momento):
        return con.execute(
            "INSERT INTO lancamentos (perfil_id, fatura, cartao, data, titulo, valor, momento, categoria, subtipo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (perfil, fatura, cartao, quando.strftime("%Y-%m-%d"), titulo, valor, momento, *app.classificar(titulo, preparadas))).lastrowid

    for perfil, nome, cartoes, escala in ((1, "Ana", ("Nubank", "Mercado Pago"), 1), (2, "Bruno", ("Nubank",), 0.8)):
        app.criar_perfil(con, {"nome": nome})
        for i, fatura in enumerate(FATURAS):
            mes = datetime(2026, int(fatura[5:]) - 1, 5)
            for quando, titulo, valor, lugar in compras(fatura, escala):
                cartao = cartoes[-1] if sorteio.random() < 0.3 else cartoes[0]
                lancar(perfil, fatura, cartao, quando, titulo, valor, quando.strftime("%Y-%m-%d %H:%M"))
                lat, lon, tipo = LUGARES[lugar]
                t = int(quando.replace(tzinfo=timezone(timedelta(hours=-3))).timestamp())
                con.execute("INSERT INTO visitas VALUES (?, ?, ?, ?, ?, ?, ?)", (perfil, t - 1200, t + 1500, lat, lon, f"demo-{lugar}", tipo))
            for titulo, _, valor in ASSINATURAS[:4 - perfil]:
                lancar(perfil, fatura, cartoes[0], mes, titulo, valor, None)
            for titulo, _, _, valor, total, primeira, _ in PARCELADAS if perfil == 1 else []:
                if 0 <= i - primeira < total:
                    compra = datetime(2026, 6 + primeira, 12, 15, 30)
                    ids[titulo] = lancar(perfil, fatura, cartoes[1] if titulo.startswith("Moveis") else cartoes[0], mes, f"{titulo} - Parcela {i - primeira + 1}/{total}", valor, compra.strftime("%Y-%m-%d %H:%M"))
            for cartao in cartoes:
                con.execute("INSERT INTO arquivos (perfil_id, fatura, cartao, nome, conteudo) VALUES (?, ?, ?, ?, '')",
                            (perfil, fatura, cartao, f"{cartao.lower().replace(' ', '-')}-{fatura}.ofx"))
        lancar(perfil, FATURAS[-1], cartoes[0], datetime(2026, 11, 21), "Zp*Cafe Do Beco", 2750, "2026-11-21 16:40")
    for titulo, *_, obs in PARCELADAS:
        if obs:
            app.observar(con, {"id": ids[titulo], "texto": obs})
    app.transferir(con, {"perfil": 1, "para": 2, "percentual": 50, "id": ids["Viagens Horizonte"]})


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as pasta:
        app.PASTA = Path(pasta)
        app.criar_tabelas()
        con = app.conectar()
        with con:
            semear(con)
        con.close()
        print("Demonstração com dados inventados na porta", app.PORTA, flush=True)
        try:
            ThreadingHTTPServer((app.HOST, app.PORTA), app.Servidor).serve_forever()
        except KeyboardInterrupt:
            pass
