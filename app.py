"""Controle de gastos local. Rodar: docker compose up -d  ->  http://localhost:8765"""
import base64
import csv
import hashlib
import html
import io
import json
import math
import os
import re
import sqlite3
import unicodedata
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

PASTA = Path(__file__).resolve().parent
WEB = Path(os.environ.get("WEB", PASTA / "web" / "dist"))  # tela já compilada
TIPOS = {".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2"}
HOST = os.environ.get("HOST", "127.0.0.1")
PORTA = 8765
SEM_REGRA = ("Sem regra", "Sem regra")


class Erro(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def conectar():
    con = sqlite3.connect(PASTA / "gastos.db")
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def criar_tabelas():
    con = conectar()
    con.executescript("""
        CREATE TABLE IF NOT EXISTS perfis (
            id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE COLLATE NOCASE);
        -- valor em centavos; categoria NULL = ignorado (pagamento da fatura)
        CREATE TABLE IF NOT EXISTS lancamentos (
            id INTEGER PRIMARY KEY,
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            fatura TEXT NOT NULL, data TEXT NOT NULL, titulo TEXT NOT NULL,
            valor INTEGER NOT NULL, categoria TEXT, subtipo TEXT);
        CREATE TABLE IF NOT EXISTS arquivos (
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            fatura TEXT NOT NULL, cartao TEXT NOT NULL, conta TEXT, nome TEXT NOT NULL, conteudo TEXT NOT NULL,
            PRIMARY KEY (perfil_id, fatura, cartao));
        -- Linha do Tempo do Google Maps; horários em segundos unix
        CREATE TABLE IF NOT EXISTS visitas (
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            inicio INTEGER NOT NULL, fim INTEGER NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
            place_id TEXT, tipo TEXT);
        CREATE INDEX IF NOT EXISTS idx_visitas ON visitas (perfil_id, inicio);
        CREATE TABLE IF NOT EXISTS pontos (
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            quando INTEGER NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL);
        -- nomes que a pessoa corrigiu; valem para tudo que foi comprado no mesmo lugar
        CREATE TABLE IF NOT EXISTS nomes_editados (
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            lat REAL NOT NULL, lon REAL NOT NULL, place_id TEXT, nome TEXT NOT NULL);
        -- compra (ou parcelamento inteiro) passada para outro perfil. Guarda a identidade da compra, não o id:
        -- continua valendo se a fatura for reimportada e alcança as parcelas das próximas faturas.
        -- parcelas NULL = compra à vista; no parcelamento, fatura é a da 1ª parcela
        CREATE TABLE IF NOT EXISTS transferencias (
            id INTEGER PRIMARY KEY,
            de INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            para INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            percentual INTEGER NOT NULL, cartao TEXT NOT NULL, titulo TEXT NOT NULL, parcelas INTEGER,
            fatura TEXT NOT NULL, data TEXT, momento TEXT, valor INTEGER NOT NULL, vez INTEGER NOT NULL);
        -- anotação da pessoa numa compra; mesma identidade das transferências, então vale para todas as parcelas
        CREATE TABLE IF NOT EXISTS observacoes (
            id INTEGER PRIMARY KEY, perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            texto TEXT NOT NULL, cartao TEXT NOT NULL, titulo TEXT NOT NULL, parcelas INTEGER,
            fatura TEXT NOT NULL, data TEXT, momento TEXT, valor INTEGER NOT NULL, vez INTEGER NOT NULL);
        -- lista de lugares do OpenStreetMap, baixada por região inteira
        CREATE TABLE IF NOT EXISTS osm_regioes (chave TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS osm_lugares (
            lat REAL NOT NULL, lon REAL NOT NULL, nome TEXT NOT NULL, area TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_osm ON osm_lugares (area, lat, lon);
        CREATE INDEX IF NOT EXISTS idx_pontos ON pontos (perfil_id, quando);
        CREATE INDEX IF NOT EXISTS idx_lanc ON lancamentos (perfil_id, fatura);
    """)
    if "ativo" not in [c["name"] for c in con.execute("PRAGMA table_info(perfis)")]:
        con.execute("ALTER TABLE perfis ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1")
        con.commit()
    # data e hora reais da compra ('2026-01-31 10:00'), só quando a fatura veio em OFX
    if "momento" not in [c["name"] for c in con.execute("PRAGMA table_info(lancamentos)")]:
        con.execute("ALTER TABLE lancamentos ADD COLUMN momento TEXT")
        con.commit()
    # antes de haver mais de um cartão só dava para importar Nubank
    if "cartao" not in [c["name"] for c in con.execute("PRAGMA table_info(lancamentos)")]:
        con.execute("ALTER TABLE lancamentos ADD COLUMN cartao TEXT NOT NULL DEFAULT 'Nubank'")
        con.commit()
    if "cartao" not in [c["name"] for c in con.execute("PRAGMA table_info(arquivos)")]:
        velhos = [(r["perfil_id"], r["fatura"], "Nubank", conta_do_ofx(r["conteudo"]), r["nome"], r["conteudo"])
                  for r in con.execute("SELECT * FROM arquivos")]
        con.execute("BEGIN")
        con.execute("DROP TABLE arquivos")
        con.execute("""CREATE TABLE arquivos (
            perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE,
            fatura TEXT NOT NULL, cartao TEXT NOT NULL, conta TEXT, nome TEXT NOT NULL, conteudo TEXT NOT NULL,
            PRIMARY KEY (perfil_id, fatura, cartao))""")
        con.executemany("INSERT INTO arquivos VALUES (?, ?, ?, ?, ?, ?)", velhos)
        con.commit()
    # em PDF, conteudo é o texto extraído pelo navegador e original é o arquivo em si
    if "original" not in [c["name"] for c in con.execute("PRAGMA table_info(arquivos)")]:
        con.execute("ALTER TABLE arquivos ADD COLUMN original BLOB")
        con.commit()
    con.close()


# ---------- regras ----------

def normalizar(texto):
    texto = unicodedata.normalize("NFD", texto.lower())
    texto = "".join(c for c in texto if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^a-z0-9]+", " ", texto).split())


def ler_regras():
    """Lido do disco a cada uso: editar regras.json não exige reiniciar."""
    try:
        bruto = (PASTA / "regras.json").read_bytes()
        dados = validar_regras(json.loads(bruto))
    except (OSError, ValueError) as e:
        raise Erro(f"regras.json inválido: {e}")
    return dados, hashlib.sha256(bruto).hexdigest()


def validar_regras(dados):
    try:
        ignorar = [str(t).strip() for t in dados["ignorar"]]
        regras = [{**{c: str(r[c]).strip() for c in ("contem", "categoria", "subtipo")},
                   **({"assinatura": True} if r.get("assinatura") is True else {})} for r in dados["regras"]]
    except (KeyError, TypeError, AttributeError) as e:
        raise Erro(f"Regras em formato inválido: {e!r}")
    vistos = set()
    for texto in ignorar + [r["contem"] for r in regras]:
        chave = normalizar(texto)
        if not chave:
            raise Erro("Há uma regra sem texto para procurar")
        if chave in vistos:
            raise Erro(f'Já existe uma regra para "{texto}"')
        vistos.add(chave)
    if not all(r["categoria"] and r["subtipo"] for r in regras):
        raise Erro("Toda regra precisa de categoria e subtipo")
    return {"ignorar": ignorar, "regras": regras}


def gravar_regras(dados):
    """Uma regra por linha, para continuar fácil de editar à mão."""
    linha = lambda x: "    " + json.dumps(x, ensure_ascii=False)
    texto = ('{\n  "ignorar": [\n' + ",\n".join(map(linha, dados["ignorar"])) +
             '\n  ],\n  "regras": [\n' + ",\n".join(map(linha, dados["regras"])) + "\n  ]\n}\n")
    temp = PASTA / "regras.json.tmp"
    temp.write_text(texto, encoding="utf-8")
    temp.replace(PASTA / "regras.json")


def preparar(dados):
    # o texto mais longo vence: "petlove saud" ganha de "petlove" em qualquer ordem
    regras = [(normalizar(r["contem"]), r["categoria"], r["subtipo"]) for r in dados["regras"]]
    return [normalizar(t) for t in dados["ignorar"]], sorted(regras, key=lambda r: -len(r[0]))


def classificar(titulo, regras):
    ignorar, lista = regras
    t = normalizar(titulo)
    if any(i in t for i in ignorar):
        return None, None
    for contem, categoria, subtipo in lista:
        if contem in t:
            return categoria, subtipo
    return SEM_REGRA


# ---------- faturas (csv, ofx e pdf) ----------

def centavos(texto):
    """Aceita '1.234,56', '- 500,00', '48.00'."""
    t = re.sub(r"[^\d,.\-]", "", texto)
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    return round(float(t) * 100)


def ler_csv(texto):
    leitor = csv.DictReader(io.StringIO(texto.lstrip("\ufeff")))
    if not {"date", "title", "amount"} <= set(leitor.fieldnames or []):
        raise Erro("O CSV precisa ter as colunas date, title e amount (fatura do Nubank)")
    linhas = []
    for r in leitor:
        try:
            linhas.append((r["date"], r["title"].strip(), centavos(r["amount"]), None))
        except (ValueError, AttributeError, TypeError):
            raise Erro(f"Não consegui ler a linha {leitor.line_num} do CSV")
    if not linhas:
        raise Erro("O CSV está vazio")
    return linhas


def momento_da_compra(fitid, data, titulo):
    """O Nubank não documenta, mas os 8 primeiros dígitos do FITID são o horário (unix, em hexa)
    em que a compra foi criada. Só aceita quando é coerente com a data do lançamento."""
    if not re.match(r"[0-9a-f]{8}-", fitid):
        return None
    m = datetime.fromtimestamp(int(fitid[:8], 16), timezone(timedelta(hours=-3)))
    dias = (datetime.strptime(data, "%Y-%m-%d").date() - m.date()).days
    # parcela guarda a compra original; cobrança automática antiga não diz quando foi
    limite = 3 * 366 if re.search(r"parcela \d+/\d+", titulo, re.I) else 5
    return m.strftime("%Y-%m-%d %H:%M") if 0 <= dias <= limite else None


def ler_ofx(texto):
    nubank = "NU PAGAMENTOS" in texto.upper()
    linhas = []
    for n, bloco in enumerate(re.findall(r"<STMTTRN>(.*?)</STMTTRN>", texto, re.S | re.I), 1):
        t = {k.upper(): html.unescape(v).strip() for k, v in re.findall(r"<(\w+)>([^<\r\n]*)", bloco)}
        try:
            data = datetime.strptime(t["DTPOSTED"][:8], "%Y%m%d").strftime("%Y-%m-%d")
            titulo = t.get("MEMO") or t["NAME"]
            momento = momento_da_compra(t.get("FITID", ""), data, titulo) if nubank else None
            linhas.append((data, titulo, -centavos(t["TRNAMT"]), momento))  # no OFX gasto é negativo
        except (KeyError, ValueError):
            raise Erro(f"Não consegui ler o lançamento {n} do OFX")
    if not linhas:
        raise Erro("O OFX não tem lançamentos")
    return linhas


PDF = "PDF\n"  # a tela põe esta linha antes do texto que extraiu do PDF; colunas separadas por tab


def data_iso(texto):
    return datetime.strptime(texto, "%d/%m/%Y").date()


def vencimento_do_pdf(texto):
    m = re.search(r"^Vencimento: (\d\d/\d\d/\d{4})$", texto, re.M)
    if "Mercado Pago" not in texto or not m:
        raise Erro("Só sei ler PDF da fatura do cartão Mercado Pago")
    return data_iso(m[1])


def ler_pdf(texto):
    """Fatura do Mercado Pago. Os totais impressos conferem a leitura: se não baterem, não importa."""
    vencimento = vencimento_do_pdf(texto)

    def valor_de(rotulo):
        m = re.search(rf"(?:^|\t){rotulo}\t(-?\s*R\$ [\d.,]+)", texto, re.M)
        if not m:
            raise Erro(f'Não achei "{rotulo}" no PDF')
        return centavos(m[1])

    m = re.search(r"Consumos de (\d\d/\d\d) a \d\d/\d\d", texto)
    if not m:
        raise Erro("Não achei o período da fatura no PDF")
    inicio = data_iso(f"{m[1]}/{vencimento.year}")
    if inicio > vencimento:
        inicio = inicio.replace(year=vencimento.year - 1)

    linhas, no_cartao, soma_cartao = [], False, 0
    for linha in texto.splitlines():
        if linha == "Movimentações na fatura":
            no_cartao = False
        elif linha.startswith("Cartão ") and "[" in linha:
            no_cartao = True
        elif no_cartao and (m := re.fullmatch(r"Total\t(-?\s*R\$ [\d.,]+)", linha)):
            if soma_cartao != centavos(m[1]):
                raise Erro("A soma das compras não bate com o total do cartão no PDF")
            no_cartao, soma_cartao = False, 0
        m = re.fullmatch(r"(\d\d)/(\d\d)\t(.+?)(?:\tParcela (\d+) de (\d+))?\t(-?\s*R\$ [\d.,]+)", linha)
        if not m:
            continue
        dia, mes, titulo, n, de, valor = m.groups()
        titulo, valor = titulo.replace("\t", " ").strip(), centavos(valor)
        if no_cartao:
            soma_cartao += valor
        elif re.match(r"pagamento|cr[eé]dito|estorno|devolu|reembolso", titulo, re.I):
            valor = -abs(valor)  # aqui o PDF não põe sinal
        # o PDF não traz o ano: a parcela n foi comprada uns n-1 meses antes deste período
        perto = inicio + timedelta(days=15 - 30.44 * (int(n or 1) - 1))
        datas = []
        for ano in range(perto.year - 1, perto.year + 2):
            try:
                datas.append(datetime(ano, int(mes), int(dia)).date())
            except ValueError:
                pass  # 29/02
        compra = min(datas, key=lambda x: abs((x - perto).days))
        momento = None
        if n:
            titulo += f" - Parcela {n}/{de}"
            momento = compra.isoformat()
        # como no OFX do Nubank, a parcela conta no período em que foi cobrada
        linhas.append(((max(compra, inicio) if n else compra).isoformat(), titulo, valor, momento))
    if not linhas:
        raise Erro("O PDF não tem lançamentos")
    if soma_cartao or sum(l[2] for l in linhas) != valor_de("Total") - valor_de(r"Total da fatura de \S+"):
        raise Erro("A soma dos lançamentos não bate com o total da fatura no PDF")
    return linhas


def ler_fatura(texto):
    if texto.startswith(PDF):
        return ler_pdf(texto)
    return ler_ofx(texto) if "<OFX>" in texto.upper() else ler_csv(texto)


BANCOS = {"260": "Nubank", "341": "Itaú", "237": "Bradesco", "33": "Santander", "1": "Banco do Brasil", "104": "Caixa",
          "77": "Inter", "336": "C6 Bank", "748": "Sicredi", "756": "Sicoob", "290": "PagBank", "323": "Mercado Pago",
          "208": "BTG Pactual", "422": "Safra", "212": "Banco Original", "655": "Banco Votorantim", "380": "PicPay"}


def campo_ofx(texto, campo):
    m = re.search(rf"<{campo}>([^<\r\n]*)", texto, re.I)
    return html.unescape(m[1]).strip() if m else ""


def conta_do_ofx(texto):
    if texto.startswith(PDF):
        return "pdf-mercado-pago"  # o PDF não traz o número da conta
    return campo_ofx(texto, "ACCTID") or None if "<OFX>" in texto.upper() else None


def banco_da_fatura(texto):
    """Nome do banco pelo código (FID) ou, se não for conhecido, pelo nome que o arquivo traz."""
    if texto.startswith(PDF):
        return "Mercado Pago"
    if "<OFX>" not in texto.upper():
        return "Nubank" if texto.lstrip("\ufeff").lower().startswith("date,title,amount") else ""
    return BANCOS.get(campo_ofx(texto, "FID").lstrip("0")) or campo_ofx(texto, "ORG").title()


# ---------- api ----------

def identificar(con, d):
    """Sugere o cartão (o nome já usado para a mesma conta ou o banco do arquivo) e, no PDF, o mês."""
    fatura = vencimento_do_pdf(d["conteudo"]).strftime("%Y-%m") if d["conteudo"].startswith(PDF) else ""
    conta = conta_do_ofx(d["conteudo"])
    r = conta and con.execute("SELECT cartao FROM arquivos WHERE perfil_id = ? AND conta = ? ORDER BY fatura DESC LIMIT 1",
                              (d["perfil"], conta)).fetchone()
    return {"cartao": r["cartao"] if r else banco_da_fatura(d["conteudo"]), "fatura": fatura}


def listar_perfis(con, _):
    return [dict(r) for r in con.execute("SELECT id, nome, ativo FROM perfis ORDER BY nome")]


def criar_perfil(con, d):
    nome = str(d.get("nome", "")).strip()
    if not nome:
        raise Erro("Informe o nome")
    try:
        return {"id": con.execute("INSERT INTO perfis (nome) VALUES (?)", (nome,)).lastrowid}
    except sqlite3.IntegrityError:
        raise Erro("Já existe um perfil com esse nome")


def ativar_perfil(con, d):
    """Perfil não é excluído, só inativado: as faturas continuam guardadas."""
    con.execute("UPDATE perfis SET ativo = ? WHERE id = ?", (int(bool(d["ativo"])), d["perfil"]))
    return {}


def local_em(con, perfil, momento, titulo=""):
    """Onde a pessoa estava: a visita mais curta que cobre o horário ou o ponto do trajeto mais próximo."""
    if not momento or len(momento) < 16:  # parcela vinda de PDF tem o dia da compra, sem hora
        return None
    t = int(datetime.fromisoformat(momento + ":30-03:00").timestamp())
    v = con.execute("SELECT lat, lon, place_id, tipo FROM visitas WHERE perfil_id = ? AND inicio <= ? AND fim >= ? "
                    "ORDER BY fim - inicio LIMIT 1", (perfil, t, t)).fetchone()
    p = v or con.execute("SELECT lat, lon, NULL AS place_id, 'trajeto' AS tipo FROM pontos WHERE perfil_id = ? "
                         "AND quando BETWEEN ? AND ? ORDER BY abs(quando - ?) LIMIT 1",
                         (perfil, t - 600, t + 600, t)).fetchone()
    if not p:
        return None
    return com_nome(con, perfil, p, titulo)


def com_nome(con, perfil, p, titulo=""):
    e = nome_editado(con, perfil, p)
    return {**dict(p), "nome": e["nome"] if e else nome_do_lugar(con, p["lat"], p["lon"], titulo), "editado": bool(e)}


def nome_editado(con, perfil, p):
    """Mesmo lugar = mesmo código do Google. Se um dos dois não tem código (trajeto), até 50 m."""
    achados = []
    for e in con.execute("SELECT rowid AS id, * FROM nomes_editados WHERE perfil_id = ?", (perfil,)):
        if e["place_id"] and p["place_id"]:
            if e["place_id"] == p["place_id"]:
                return e
        elif (m := distancia(p["lat"], p["lon"], e["lat"], e["lon"])) <= 50:
            achados.append((m, e["id"], e))
    return min(achados)[2] if achados else None


def editar_local(con, d):
    """Troca o nome de um lugar. Nome vazio volta ao automático."""
    perfil, nome = d["perfil"], str(d["nome"]).strip()[:80]
    p = {"lat": float(d["lat"]), "lon": float(d["lon"]), "place_id": d.get("place_id")}
    if not con.execute("SELECT 1 FROM perfis WHERE id = ?", (perfil,)).fetchone():
        raise Erro("Perfil não encontrado")
    e = nome_editado(con, perfil, p)
    if e and nome:
        con.execute("UPDATE nomes_editados SET nome = ? WHERE rowid = ?", (nome, e["id"]))
    elif e:
        con.execute("DELETE FROM nomes_editados WHERE rowid = ?", (e["id"],))
    elif nome:
        con.execute("INSERT INTO nomes_editados VALUES (?, ?, ?, ?, ?)", (perfil, p["lat"], p["lon"], p["place_id"], nome))
    alvo = nome_editado(con, perfil, p)
    return {"compras": sum(1 for l in listar_lancamentos(con, {"perfil": perfil}) if l["local"] and l["local"]["editado"]
                           and nome_editado(con, perfil, l["local"])["id"] == alvo["id"]) if alvo else 0}


def distancia(a, b, c, d):
    """Metros entre dois pontos próximos."""
    return math.hypot((a - c) * 111320, (b - d) * 111320 * math.cos(math.radians(a)))


def palavras(texto):
    return {p for p in normalizar(texto).split() if len(p) >= 4}


def nome_do_lugar(con, lat, lon, titulo=""):
    """Procura só no banco local. A loja com nome parecido com o da fatura (até 150 m) ganha da
    mais próxima (até 60 m). Bairro e cidade são os centros mais próximos."""
    def perto(area, raio):
        g = raio / 111320
        gl = g / math.cos(math.radians(lat))
        achados = [(distancia(lat, lon, r["lat"], r["lon"]), r["nome"]) for r in con.execute(
            "SELECT lat, lon, nome FROM osm_lugares WHERE area = ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
            (area, lat - g, lat + g, lon - gl, lon + gl))]
        return sorted(a for a in achados if a[0] <= raio)

    lojas, alvo = perto("", 150), palavras(titulo)
    loja = next((n for _, n in lojas if alvo & palavras(n)), None) or next((n for m, n in lojas if m <= 60), None)
    partes = [loja] + [next((n for _, n in perto(area, raio)), None) for area, raio in (("bairro", 2500), ("cidade", 20000))]
    return ", ".join(dict.fromkeys(p for p in partes if p)) or None


GRAU = 0.2  # lado da região baixada: uns 20 km


def regioes_faltando(con, perfil):
    """Regiões com compras fora de casa e do trabalho. Só o quadrado inteiro é pedido, nunca o ponto."""
    feitas = {r["chave"] for r in con.execute("SELECT chave FROM osm_regioes")}
    quer = set()
    for r in con.execute("SELECT DISTINCT momento FROM lancamentos WHERE perfil_id = ? AND momento IS NOT NULL", (perfil,)).fetchall():
        p = local_em(con, perfil, r["momento"])
        if p and not (p["tipo"] or "").endswith(("HOME", "WORK")):
            quer.add(f"{math.floor(p['lat'] / GRAU)},{math.floor(p['lon'] / GRAU)}")
    return sorted(quer - feitas)


def baixar_regiao(con, d):
    """Baixa uma região por chamada."""
    faltam = regioes_faltando(con, d["perfil"])
    if not faltam:
        return {"faltam": 0}
    y, x = (int(v) for v in faltam[0].split(","))
    caixa = ",".join(f"{v * GRAU:.1f}" for v in (y, x, y + 1, x + 1))
    consulta = (f'[out:csv(::lat,::lon,place,name;false;"\t")][timeout:60][bbox:{caixa}];('
                + "".join(f'nwr["name"]["{k}"];' for k in ("shop", "amenity", "tourism", "leisure", "office", "healthcare", "craft"))
                + 'node["name"]["place"~"^(city|town|suburb|neighbourhood|quarter)$"];);out center;')
    try:
        pedido = Request("https://overpass-api.de/api/interpreter", urlencode({"data": consulta}).encode(),
                         {"User-Agent": "personal-expense-map/1.0"})
        with urlopen(pedido, timeout=75) as r:
            texto = r.read().decode()
    except OSError:
        raise Erro("O OpenStreetMap está ocupado. O que já foi baixado ficou guardado, tente de novo em alguns minutos", 502)
    lugares = []
    for linha in texto.splitlines():
        c = linha.split("\t", 3)
        try:
            area = {"": "", "city": "cidade", "town": "cidade"}.get(c[2], "bairro")
            lugares.append((float(c[0]), float(c[1]), c[3].strip(), area))
        except (IndexError, ValueError):
            raise Erro("O OpenStreetMap devolveu uma resposta inesperada. Tente de novo em alguns minutos", 502)
    con.execute("INSERT OR IGNORE INTO osm_regioes VALUES (?)", (faltam[0],))
    con.executemany("INSERT INTO osm_lugares VALUES (?, ?, ?, ?)", lugares)
    return {"faltam": len(faltam) - 1}


def ver_linha_do_tempo(con, d):
    return {"regioes": len(regioes_faltando(con, d["perfil"])), **dict(con.execute("SELECT count(*) AS visitas, min(inicio) AS inicio, max(fim) AS fim "
                            "FROM visitas WHERE perfil_id = ?", (d["perfil"],)).fetchone())}


def ver_dia(con, d):
    """Lugares e trajeto de um dia, no horário de Brasília."""
    try:
        inicio = int(datetime.fromisoformat(d["dia"][:10] + "T00:00-03:00").timestamp())
    except ValueError:
        raise Erro("Dia inválido")
    faixa = (d["perfil"], inicio + 86400, inicio)
    return {
        "visitas": [com_nome(con, d["perfil"], r) for r in con.execute(
            "SELECT inicio, fim, lat, lon, place_id, tipo FROM visitas "
            "WHERE perfil_id = ? AND inicio < ? AND fim > ? ORDER BY inicio", faixa).fetchall()],
        "pontos": [[r["lat"], r["lon"]] for r in con.execute(
            "SELECT lat, lon FROM pontos WHERE perfil_id = ? AND quando < ? AND quando >= ? ORDER BY quando", faixa)],
    }


def importar_linha_do_tempo(con, d):
    """Troca só o período do arquivo: o Google pode já ter apagado meses que estão guardados aqui."""
    perfil = d["perfil"]
    if not con.execute("SELECT 1 FROM perfis WHERE id = ?", (perfil,)).fetchone():
        raise Erro("Perfil não encontrado")
    visitas = [(perfil, int(i), int(f), float(la), float(lo), pid, tipo) for i, f, la, lo, pid, tipo in d["visitas"]]
    pontos = [(perfil, int(q), float(la), float(lo)) for q, la, lo in d["pontos"]]
    if not visitas:
        raise Erro("O arquivo não tem lugares visitados")
    tempos = [v[1] for v in visitas] + [p[1] for p in pontos]
    faixa = (perfil, min(tempos), max(tempos))
    con.execute("DELETE FROM visitas WHERE perfil_id = ? AND inicio BETWEEN ? AND ?", faixa)
    con.execute("DELETE FROM pontos WHERE perfil_id = ? AND quando BETWEEN ? AND ?", faixa)
    con.executemany("INSERT INTO visitas VALUES (?, ?, ?, ?, ?, ?, ?)", visitas)
    con.executemany("INSERT INTO pontos VALUES (?, ?, ?, ?)", pontos)
    return {"visitas": len(visitas)}


def apagar_linha_do_tempo(con, d):
    con.execute("DELETE FROM visitas WHERE perfil_id = ?", (d["perfil"],))
    con.execute("DELETE FROM pontos WHERE perfil_id = ?", (d["perfil"],))
    con.execute("DELETE FROM nomes_editados WHERE perfil_id = ?", (d["perfil"],))
    return {}


def lancamentos_do_perfil(con, perfil):
    lancs = [{**r, "obs": None} for r in con.execute(
        "SELECT id, fatura, cartao, data, momento, titulo, valor, categoria, subtipo FROM lancamentos "
        "WHERE perfil_id = ? AND categoria IS NOT NULL ORDER BY id", (perfil,))]
    for o in con.execute("SELECT * FROM observacoes WHERE perfil_id = ?", (perfil,)).fetchall():
        for l in lancamentos_da_compra(o, lancs):
            l["obs"] = o["texto"]
    return lancs


def identidade(l):
    """O que as parcelas de uma mesma compra têm em comum."""
    m = re.search(r"\s*-?\s*parcela (\d+)/(\d+)", l["titulo"], re.I)
    if not m:
        return {"titulo": l["titulo"], "parcelas": None, "fatura": l["fatura"], "data": l["data"], "momento": None}
    ano, mes = map(int, l["fatura"].split("-"))
    meses = ano * 12 + mes - int(m[1])
    return {"titulo": l["titulo"][:m.start()] + l["titulo"][m.end():], "parcelas": int(m[2]),
            "fatura": f"{meses // 12}-{meses % 12 + 1:02}", "data": None, "momento": l["momento"]}


def lancamentos_da_compra(t, lancs):
    """Os lançamentos da compra t. Compras idênticas são separadas pela ordem em que aparecem (vez)."""
    achados, vezes = [], {}
    for l in lancs:
        i = identidade(l)
        if l["cartao"] != t["cartao"] or any(i[c] != t[c] for c in ("titulo", "parcelas", "data")):
            continue
        # a data da compra original é o sinal mais forte; sem ela (CSV), vale o mês da 1ª parcela
        if i["momento"] != t["momento"] if i["momento"] and t["momento"] else i["fatura"] != t["fatura"]:
            continue
        if abs(l["valor"] - t["valor"]) > (t["parcelas"] or 0):  # o arredondamento muda centavos entre parcelas
            continue
        chave = (l["fatura"], l["titulo"])
        vezes[chave] = vezes.get(chave, 0) + 1
        if vezes[chave] == t["vez"]:
            achados.append(l)
    return achados


def registro_da_compra(l, lancs):
    """O que guardar para reencontrar a compra do lançamento l depois, e os lançamentos que ela tem hoje."""
    novo = {**identidade(l), "cartao": l["cartao"], "valor": l["valor"], "vez": 1}
    while l not in (achados := lancamentos_da_compra(novo, lancs)):
        novo["vez"] += 1
        if novo["vez"] > len(lancs):
            raise Erro("Não consegui identificar esta compra")
    return novo, achados


def observar(con, d):
    texto = str(d.get("texto") or "").strip()[:200]
    dono = con.execute("SELECT perfil_id FROM lancamentos WHERE id = ?", (d["id"],)).fetchone()
    lancs = lancamentos_do_perfil(con, dono["perfil_id"]) if dono else []
    l = next((x for x in lancs if x["id"] == d["id"]), None)
    if not l:
        raise Erro("Compra não encontrada. Recarregue a página", 404)
    nova, achados = registro_da_compra(l, lancs)
    for o in con.execute("SELECT * FROM observacoes WHERE perfil_id = ?", (dono["perfil_id"],)).fetchall():
        if any(x in achados for x in lancamentos_da_compra(o, lancs)):
            con.execute("DELETE FROM observacoes WHERE id = ?", (o["id"],))
    if texto:
        nova.update(perfil_id=dono["perfil_id"], texto=texto)
        con.execute(f"INSERT INTO observacoes ({', '.join(nova)}) VALUES ({', '.join('?' * len(nova))})", list(nova.values()))
    return {"lancamentos": len(achados)}


def ler_transferencias(con, filtro, valores):
    return [dict(r) for r in con.execute(
        "SELECT t.*, a.nome AS nome_de, b.nome AS nome_para FROM transferencias t "
        f"JOIN perfis a ON a.id = t.de JOIN perfis b ON b.id = t.para WHERE {filtro} ORDER BY t.id DESC", valores)]


def parte_enviada(valor, percentual):
    return (valor * percentual + 50) // 100  # mesma conta do Math.round da tela


def listar_lancamentos(con, d):
    """Os do perfil, sem a parte que passou para outro, mais a parte que recebeu."""
    perfil = int(d["perfil"])
    lancs = lancamentos_do_perfil(con, perfil)
    for l in lancs:
        l["local"], l["transferencia"] = local_em(con, perfil, l["momento"], l["titulo"]), None
    por_perfil = {perfil: [dict(l) for l in lancs]}
    donos = {l["id"]: l for l in lancs}
    recebidos = []
    for t in ler_transferencias(con, "t.de = ? OR t.para = ?", (perfil, perfil)):
        if t["de"] not in por_perfil:
            por_perfil[t["de"]] = lancamentos_do_perfil(con, t["de"])
        for l in lancamentos_da_compra(t, por_perfil[t["de"]]):
            info = {"id": t["id"], "de": t["nome_de"], "para": t["nome_para"], "para_id": t["para"],
                    "percentual": t["percentual"], "cheio": l["valor"], "recebida": t["para"] == perfil}
            enviado = parte_enviada(l["valor"], t["percentual"])
            if t["de"] == perfil:
                donos[l["id"]].update(valor=l["valor"] - enviado, transferencia=info)
            else:  # quem estava no lugar era a outra pessoa: sem local
                recebidos.append({**l, "valor": enviado, "local": None, "transferencia": info})
    lancs = [l for l in lancs if not (l["transferencia"] and l["transferencia"]["percentual"] == 100)] + recebidos
    lancs.sort(key=lambda l: l["id"])
    lancs.sort(key=lambda l: l["momento"] if l["momento"] and not identidade(l)["parcelas"] else l["data"], reverse=True)
    return lancs


def transferir(con, d):
    de, para, percentual = d["perfil"], d["para"], d["percentual"]
    if type(percentual) is not int or not 1 <= percentual <= 100:
        raise Erro("A porcentagem vai de 1 a 100")
    if para == de or not con.execute("SELECT 1 FROM perfis WHERE id = ? AND ativo = 1", (para,)).fetchone():
        raise Erro("Escolha outro perfil ativo")
    lancs = lancamentos_do_perfil(con, de)
    l = next((x for x in lancs if x["id"] == d["id"]), None)
    if not l:
        raise Erro("Compra não encontrada neste perfil. Recarregue a página", 404)
    nova, achados = registro_da_compra(l, lancs)
    for t in ler_transferencias(con, "t.de = ?", (de,)):  # transferir de novo troca a anterior
        if any(x in achados for x in lancamentos_da_compra(t, lancs)):
            con.execute("DELETE FROM transferencias WHERE id = ?", (t["id"],))
    nova.update(de=de, para=para, percentual=percentual)
    con.execute(f"INSERT INTO transferencias ({', '.join(nova)}) VALUES ({', '.join('?' * len(nova))})", list(nova.values()))
    return {"lancamentos": len(achados)}


def desfazer_transferencia(con, d):
    con.execute("DELETE FROM transferencias WHERE id = ?", (d["id"],))
    return {}


def listar_transferencias(con, d):
    perfil, saida, por_perfil = int(d["perfil"]), [], {}
    for t in ler_transferencias(con, "t.de = ? OR t.para = ?", (perfil, perfil)):
        if t["de"] not in por_perfil:
            por_perfil[t["de"]] = lancamentos_do_perfil(con, t["de"])
        achados = lancamentos_da_compra(t, por_perfil[t["de"]])
        saida.append({**{c: t[c] for c in ("id", "titulo", "cartao", "parcelas", "percentual", "fatura")},
                      "de": t["nome_de"], "para": t["nome_para"], "recebida": t["para"] == perfil, "lancamentos": len(achados),
                      "total": sum(parte_enviada(l["valor"], t["percentual"]) for l in achados)})
    return saida


def importar(con, d):
    perfil, fatura = d["perfil"], str(d["fatura"])
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", fatura):
        raise Erro("Informe o mês da fatura")
    if not con.execute("SELECT 1 FROM perfis WHERE id = ?", (perfil,)).fetchone():
        raise Erro("Perfil não encontrado")
    linhas, regras = ler_fatura(d["conteudo"]), preparar(ler_regras()[0])
    cartao = str(d.get("cartao") or identificar(con, d)["cartao"]).strip()[:40]
    if not cartao:
        raise Erro("Informe o cartão")
    # "nubank" e "Nubank" são o mesmo cartão: vale a grafia que já existe
    usados = [r["cartao"] for r in con.execute("SELECT DISTINCT cartao FROM arquivos WHERE perfil_id = ?", (perfil,))]
    cartao = next((u for u in usados if normalizar(u) == normalizar(cartao)), cartao)
    chave = (perfil, fatura, cartao)
    existe = con.execute("SELECT 1 FROM arquivos WHERE perfil_id = ? AND fatura = ? AND cartao = ?", chave).fetchone()
    if existe and not d.get("substituir"):
        raise Erro("Essa fatura já foi importada", 409)
    con.execute("DELETE FROM lancamentos WHERE perfil_id = ? AND fatura = ? AND cartao = ?", chave)
    con.executemany(
        "INSERT INTO lancamentos (perfil_id, fatura, cartao, data, titulo, valor, momento, categoria, subtipo) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [(*chave, *l, *classificar(l[1], regras)) for l in linhas])
    nome = str(d.get("nome") or f"fatura_{fatura}.csv")
    con.execute("INSERT OR REPLACE INTO arquivos (perfil_id, fatura, cartao, conta, nome, conteudo, original) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (*chave, conta_do_ofx(d["conteudo"]), nome, d["conteudo"], base64.b64decode(d["original"]) if d.get("original") else None))
    return {"linhas": len(linhas), "cartao": cartao}


def listar_arquivos(con, d):
    return [dict(r) for r in con.execute(
        "SELECT fatura, cartao, nome, "  # o que está no arquivo, sem contar transferências
        "(SELECT count(*) FROM lancamentos l WHERE l.perfil_id = a.perfil_id AND l.fatura = a.fatura AND l.cartao = a.cartao AND categoria IS NOT NULL) AS lancamentos, "
        "(SELECT coalesce(sum(valor), 0) FROM lancamentos l WHERE l.perfil_id = a.perfil_id AND l.fatura = a.fatura AND l.cartao = a.cartao AND categoria IS NOT NULL) AS total "
        "FROM arquivos a WHERE perfil_id = ?", (d["perfil"],))]


def baixar_arquivo(con, d):
    r = con.execute("SELECT conteudo, original FROM arquivos WHERE perfil_id = ? AND fatura = ? AND cartao = ?",
                    (d["perfil"], d["fatura"], d["cartao"])).fetchone()
    if not r:
        raise Erro("Arquivo não encontrado", 404)
    return r["original"] or r["conteudo"].encode()


def excluir_fatura(con, d):
    chave = (d["perfil"], d["fatura"], d["cartao"])
    con.execute("DELETE FROM lancamentos WHERE perfil_id = ? AND fatura = ? AND cartao = ?", chave)
    con.execute("DELETE FROM arquivos WHERE perfil_id = ? AND fatura = ? AND cartao = ?", chave)
    return {}


def listar_regras(con, _):
    dados, versao = ler_regras()
    return {**dados, "versao": versao}


def salvar_regras(con, d):
    """Grava a lista inteira e já reaplica nos lançamentos."""
    if d.get("versao") != ler_regras()[1]:
        raise Erro("As regras mudaram fora desta tela. A lista foi atualizada, tente de novo", 409)
    dados = validar_regras(d)
    resultado = reanalisar(con, None, dados)
    gravar_regras(dados)
    return resultado


def reanalisar(con, _, dados=None):
    """Reaplica as regras em todos os lançamentos de todos os perfis."""
    regras, mudancas = preparar(dados or ler_regras()[0]), []
    for r in con.execute("SELECT id, titulo, categoria, subtipo FROM lancamentos").fetchall():
        nova = classificar(r["titulo"], regras)
        if nova != (r["categoria"], r["subtipo"]):
            mudancas.append((*nova, r["id"]))
    con.executemany("UPDATE lancamentos SET categoria = ?, subtipo = ? WHERE id = ?", mudancas)
    return {"alterados": len(mudancas)}


ROTAS = {
    ("GET", "/api/perfis"): listar_perfis,
    ("POST", "/api/perfis"): criar_perfil,
    ("POST", "/api/perfis/ativo"): ativar_perfil,
    ("GET", "/api/lancamentos"): listar_lancamentos,
    ("GET", "/api/transferencias"): listar_transferencias,
    ("POST", "/api/transferir"): transferir,
    ("POST", "/api/observacao"): observar,
    ("POST", "/api/transferencias/desfazer"): desfazer_transferencia,
    ("POST", "/api/identificar"): identificar,
    ("POST", "/api/importar"): importar,
    ("POST", "/api/faturas/excluir"): excluir_fatura,
    ("POST", "/api/reanalisar"): reanalisar,
    ("GET", "/api/arquivos"): listar_arquivos,
    ("GET", "/api/arquivo"): baixar_arquivo,
    ("GET", "/api/linha-do-tempo"): ver_linha_do_tempo,
    ("POST", "/api/linha-do-tempo"): importar_linha_do_tempo,
    ("POST", "/api/linha-do-tempo/apagar"): apagar_linha_do_tempo,
    ("GET", "/api/dia"): ver_dia,
    ("POST", "/api/baixar-regiao"): baixar_regiao,
    ("POST", "/api/local"): editar_local,
    ("GET", "/api/regras"): listar_regras,
    ("POST", "/api/regras"): salvar_regras,
}


class Servidor(BaseHTTPRequestHandler):
    def responder(self, status, corpo, tipo="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", f"{tipo}; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)

    def atender(self):
        url = urlparse(self.path)
        try:
            # impede que outros sites abertos no navegador acessem os dados
            if self.headers.get("Host", "").split(":")[0] not in ("localhost", "127.0.0.1"):
                raise Erro("Acesso somente local", 403)
            if self.command == "GET" and not url.path.startswith("/api/"):
                arquivo = (WEB / (url.path.lstrip("/") or "index.html")).resolve()
                if not arquivo.is_relative_to(WEB.resolve()) or not arquivo.is_file():
                    raise Erro("Não encontrado", 404)
                return self.responder(200, arquivo.read_bytes(), TIPOS.get(arquivo.suffix, "application/octet-stream"))
            rota = ROTAS.get((self.command, url.path))
            if not rota:
                raise Erro("Não encontrado", 404)
            if self.command == "GET":
                dados = {k: v[0] for k, v in parse_qs(url.query).items()}
            else:
                if self.headers.get("Content-Type") != "application/json":
                    raise Erro("Envie JSON", 415)
                dados = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            con = conectar()
            try:
                with con:  # commit no sucesso, rollback no erro
                    resultado = rota(con, dados)
            finally:
                con.close()
            if isinstance(resultado, bytes):
                return self.responder(200, resultado, "application/pdf" if resultado.startswith(b"%PDF") else "text/plain")
            self.responder(200, json.dumps(resultado, ensure_ascii=False).encode())
        except ConnectionError:
            pass  # o navegador fechou a página no meio da resposta
        except Erro as e:
            self.responder(e.status, json.dumps({"erro": str(e)}, ensure_ascii=False).encode())
        except (KeyError, ValueError, TypeError) as e:
            self.responder(400, json.dumps({"erro": f"Pedido inválido: {e!r}"}).encode())

    do_GET = do_POST = atender

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    criar_tabelas()
    print(f"Controle de gastos em http://localhost:{PORTA}  (Ctrl+C para parar)")
    try:
        ThreadingHTTPServer((HOST, PORTA), Servidor).serve_forever()
    except KeyboardInterrupt:
        pass
