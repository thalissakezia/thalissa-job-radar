"""Normalização de texto compartilhada com docs/app.js.

As regras aqui precisam ficar idênticas às do JavaScript, porque a página
compara o perfil da pessoa com termos que este coletor calculou.
"""
from __future__ import annotations

from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import unicodedata

LEXICO_PATH = Path(__file__).resolve().parent.parent / "docs" / "dados" / "lexico.json"
_NAO_PERMITIDO = re.compile(r"[^a-z0-9+#.]+")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_TELEFONE = re.compile(r"(?:\+?\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}")


def carregar_lexico(path: Path = LEXICO_PATH) -> dict:
    lexico = json.loads(path.read_text(encoding="utf-8"))
    lexico["_stop"] = set(lexico["stopwords"])
    lexico["_comp"] = [
        (c["id"], [" " + " ".join(tokens_brutos(t)) + " " for t in c["termos"] if tokens_brutos(t)])
        for c in lexico["competencias"]
    ]
    return lexico


def normalizar(texto: str) -> str:
    texto = unicodedata.normalize("NFD", (texto or "").lower())
    texto = "".join(ch for ch in texto if not unicodedata.category(ch).startswith("M"))
    return _NAO_PERMITIDO.sub(" ", texto).strip()


def tokens(texto: str) -> list[str]:
    saida = []
    for tok in normalizar(texto).split():
        tok = tok.rstrip(".")
        if tok.startswith(".") and tok != ".net":
            tok = tok.lstrip(".")
        if len(tok) < 2 or not re.search(r"[a-z]", tok):
            continue
        saida.append(tok)
    return saida


def tokens_brutos(texto: str) -> list[str]:
    """Para achar competências: mantém tokens curtos e números (ex.: "r", "365")."""
    return [t for t in (tok.rstrip(".") for tok in normalizar(texto).split()) if t]


def termos_ponderados(titulo: str, corpo: str, lexico: dict, limite: int = 40) -> dict[str, int]:
    stop = lexico["_stop"]
    sin = lexico["sinonimos"]
    contagem: Counter[str] = Counter()
    for peso, texto in ((3, titulo), (1, corpo)):
        for tok in tokens(texto):
            tok = sin.get(tok, tok)
            if tok in stop:
                continue
            contagem[tok] += peso
    melhores = sorted(contagem.items(), key=lambda kv: (-kv[1], kv[0]))[:limite]
    return dict(melhores)


def competencias(texto: str, lexico: dict) -> list[str]:
    alvo = " " + " ".join(tokens_brutos(texto)) + " "
    return [cid for cid, termos in lexico["_comp"] if any(t in alvo for t in termos)]


class _ExtratorTexto(HTMLParser):
    BLOCOS = {"p", "br", "li", "div", "h1", "h2", "h3", "h4", "tr", "ul", "ol"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.partes: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.BLOCOS:
            self.partes.append("\n")

    def handle_data(self, data):
        self.partes.append(data)


def html_para_texto(html: str) -> str:
    if not html:
        return ""
    if "<" in html or "&" in html:
        parser = _ExtratorTexto()
        try:
            parser.feed(html)
            parser.close()
            html = "".join(parser.partes)
        except Exception:
            html = re.sub(r"<[^>]+>", " ", html)
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", html)).strip()


def sem_dados_pessoais(texto: str) -> str:
    """Remove e-mails e telefones que às vezes aparecem em descrições de vagas."""
    return _TELEFONE.sub("[telefone removido]", _EMAIL.sub("[e-mail removido]", texto))
