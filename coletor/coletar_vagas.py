"""Coleta vagas públicas para o buscador de vagas compatíveis.

Só usa fontes que oferecem API pública para exibir vagas, respeitando os
termos de cada uma (ver THIRD_PARTY.md):

- Remotive (API pública; citar a fonte e linkar a vaga original; no máximo
  4 consultas por dia).
- Jobicy (API pública; manter o link original; no máximo 1 consulta por hora).
- Himalayas (API pública; candidatura pelo link da Himalayas e crédito visível).
- Páginas de carreira de empresas no Greenhouse, Lever e Ashby (APIs públicas
  que as próprias empresas usam para publicar suas vagas).

O resultado (docs/dados/vagas.json) contém só dados das vagas. E-mails e
telefones que aparecem em descrições são removidos.

Uso:
    python coletor/coletar_vagas.py              # coleta normal
    python coletor/coletar_vagas.py --sondar     # testa a lista de candidatas ATS
"""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import sys
import time
from typing import Callable, Iterable
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
from texto import (  # noqa: E402
    carregar_lexico,
    competencias,
    html_para_texto,
    normalizar,
    sem_dados_pessoais,
    termos_ponderados,
)

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "docs" / "dados" / "vagas.json"
EMPRESAS = Path(__file__).resolve().parent / "empresas.json"
USER_AGENT = "thalissa-job-radar/1.0 (+https://github.com/thalissakezia/thalissa-job-radar)"
DIAS_MAX = 30
LIMITE_VAGAS = 4000
TIMEOUT = 30

BR_LATAM = re.compile(
    r"\b(brasil|brazil|latam|latin america|america latina|south america|americas|"
    r"sao paulo|rio de janeiro|belo horizonte|curitiba|porto alegre|florianopolis|"
    r"recife|salvador|fortaleza|campinas|brasilia|goiania|manaus|belem|"
    r"anywhere|worldwide|global|remote global|todo o brasil)\b"
)
BR_ATS = re.compile(
    r"\b(brasil|brazil|br|latam|latin america|america latina|south america|"
    r"sao paulo|rio de janeiro|belo horizonte|curitiba|porto alegre|florianopolis|"
    r"recife|salvador|fortaleza|campinas|brasilia|goiania|manaus|belem|sp|rj|mg|"
    r"remoto|anywhere|worldwide)\b"
)


def http_json(url: str, params: dict | None = None):
    if params:
        url = f"{url}?{urlencode(params)}"
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urlopen(req, timeout=TIMEOUT) as resp:
        return json.loads(resp.read().decode("utf-8"))


def data_iso(valor) -> str | None:
    if valor in (None, ""):
        return None
    if isinstance(valor, (int, float)):
        seg = valor / 1000 if valor > 10**11 else valor
        return datetime.fromtimestamp(seg, tz=timezone.utc).isoformat()
    texto = str(valor).strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%dT%H:%M:%S",
                "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            d = datetime.strptime(texto.replace("Z", "+0000"), fmt)
            if d.tzinfo is None:
                d = d.replace(tzinfo=timezone.utc)
            return d.astimezone(timezone.utc).isoformat()
        except ValueError:
            continue
    try:
        d = datetime.fromisoformat(texto.replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).isoformat()
    except ValueError:
        return None


def nivel(titulo: str) -> str:
    t = " " + normalizar(titulo) + " "
    if re.search(r" (estagio|estagiari[oa]|intern|internship|aprendiz) ", t):
        return "estagio"
    if re.search(r" trainee ", t):
        return "trainee"
    if re.search(r" (junior|jr|entry level|entry|associate|assistente|auxiliar) ", t):
        return "junior"
    if re.search(r" (senior|sr|lead|staff|principal|head|manager|gerente|coordenador[a]?|"
                 r"director|diretor[a]?|especialista|specialist|iii|iv) ", t):
        return "senior"
    if re.search(r" (pleno|mid|ii|intermediate) ", t):
        return "pleno"
    return "nao_informado"


def modalidade(*textos: str) -> str:
    t = " " + normalizar(" ".join(x or "" for x in textos)) + " "
    if re.search(r" (hibrido|hybrid) ", t):
        return "hibrido"
    if re.search(r" (remoto|remote|home office|anywhere|worldwide|teletrabalho) ", t):
        return "remoto"
    return "presencial"


# ---------- fontes ----------

def fonte_remotive() -> Iterable[dict]:
    dados = http_json("https://remotive.com/api/remote-jobs")
    for j in dados.get("jobs", []):
        local = j.get("candidate_required_location") or ""
        if local and not BR_LATAM.search(normalizar(local)):
            continue
        yield {
            "id": f"remotive-{j.get('id')}",
            "titulo": j.get("title"),
            "empresa": j.get("company_name"),
            "local": local or "Remoto",
            "modalidade": "remoto",
            "url": j.get("url"),
            "data": data_iso(j.get("publication_date")),
            "html": j.get("description") or "",
            "extra": " ".join(j.get("tags") or []) + " " + (j.get("category") or ""),
        }


def fonte_jobicy() -> Iterable[dict]:
    vistos = set()
    for geo in ("latam", "brazil", "anywhere"):
        try:
            dados = http_json("https://jobicy.com/api/v2/remote-jobs", {"count": 100, "geo": geo})
        except HTTPError as exc:
            if exc.code in (400, 404):
                continue
            raise
        for j in dados.get("jobs", []):
            if j.get("id") in vistos:
                continue
            vistos.add(j.get("id"))
            local = j.get("jobGeo") or ""
            if local and not BR_LATAM.search(normalizar(local)):
                continue
            ind = j.get("jobIndustry") or []
            yield {
                "id": f"jobicy-{j.get('id')}",
                "titulo": j.get("jobTitle"),
                "empresa": j.get("companyName"),
                "local": local or "Remoto",
                "modalidade": "remoto",
                "url": j.get("url"),
                "data": data_iso(j.get("pubDate")),
                "html": j.get("jobDescription") or j.get("jobExcerpt") or "",
                "extra": " ".join(ind if isinstance(ind, list) else [str(ind)]),
                "nivel_fonte": j.get("jobLevel"),
            }
        time.sleep(2)


def fonte_himalayas(paginas: int = 12) -> Iterable[dict]:
    vistos = set()
    for pagina in range(1, paginas + 1):
        dados = http_json("https://himalayas.app/jobs/api/search", {"country": "BR", "sort": "recent", "page": pagina})
        novos = 0
        for j in dados.get("jobs", []):
            chave = j.get("guid") or j.get("applicationLink")
            if chave in vistos:
                continue
            vistos.add(chave)
            novos += 1
            restr = j.get("locationRestrictions") or []
            local = ", ".join(r if isinstance(r, str) else str(r.get("name", "")) for r in restr) or "Remoto (mundo todo)"
            yield {
                "id": f"himalayas-{hashlib.sha1(str(j.get('guid') or j.get('applicationLink')).encode()).hexdigest()[:12]}",
                "titulo": j.get("title"),
                "empresa": j.get("companyName"),
                "local": local,
                "modalidade": "remoto",
                "url": j.get("applicationLink") or j.get("guid"),
                "data": data_iso(j.get("pubDate")),
                "html": j.get("description") or j.get("excerpt") or "",
                "extra": " ".join(j.get("categories") or []) if isinstance(j.get("categories"), list) else "",
                "nivel_fonte": " ".join(j.get("seniority") or []) if isinstance(j.get("seniority"), list) else j.get("seniority"),
            }
        if not novos:
            break
        time.sleep(1.5)


def ats_greenhouse(slug: str, nome: str) -> Iterable[dict]:
    dados = http_json(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs", {"content": "true"})
    for j in dados.get("jobs", []):
        local = (j.get("location") or {}).get("name") or ""
        yield {
            "id": f"gh-{slug}-{j.get('id')}",
            "titulo": j.get("title"),
            "empresa": nome,
            "local": local,
            "url": j.get("absolute_url"),
            "data": data_iso(j.get("first_published") or j.get("updated_at")),
            "html": j.get("content") or "",
            "extra": " ".join(d.get("name", "") for d in j.get("departments") or []),
        }


def ats_lever(slug: str, nome: str) -> Iterable[dict]:
    dados = http_json(f"https://api.lever.co/v0/postings/{slug}", {"mode": "json"})
    for j in dados if isinstance(dados, list) else []:
        cat = j.get("categories") or {}
        local = cat.get("location") or ", ".join(cat.get("allLocations") or [])
        corpo = (j.get("descriptionPlain") or html_para_texto(j.get("description") or "")) + "\n" + "\n".join(
            (l.get("text") or "") + "\n" + html_para_texto(l.get("content") or "") for l in j.get("lists") or []
        ) + "\n" + (j.get("additionalPlain") or html_para_texto(j.get("additional") or ""))
        yield {
            "id": f"lever-{slug}-{j.get('id')}",
            "titulo": j.get("text"),
            "empresa": nome,
            "local": local,
            "url": j.get("hostedUrl"),
            "data": data_iso(j.get("createdAt")),
            "html": corpo,
            "extra": " ".join(str(v) for v in (cat.get("team"), cat.get("department"), cat.get("commitment"), j.get("workplaceType")) if v),
        }


def ats_ashby(slug: str, nome: str) -> Iterable[dict]:
    dados = http_json(f"https://api.ashbyhq.com/posting-api/job-board/{slug}")
    for j in dados.get("jobs", []):
        if j.get("isListed") is False:
            continue
        locais = [j.get("location") or ""] + [
            (s.get("location") or "") for s in j.get("secondaryLocations") or [] if isinstance(s, dict)
        ]
        yield {
            "id": f"ashby-{slug}-{j.get('id')}",
            "titulo": j.get("title"),
            "empresa": nome,
            "local": ", ".join(l for l in locais if l),
            "url": j.get("jobUrl"),
            "data": data_iso(j.get("publishedAt")),
            "html": j.get("descriptionHtml") or j.get("descriptionPlain") or "",
            "extra": " ".join(str(v) for v in (j.get("department"), j.get("team"), j.get("workplaceType"),
                                               "remote" if j.get("isRemote") else "") if v),
        }


ATS: dict[str, Callable[[str, str], Iterable[dict]]] = {
    "greenhouse": ats_greenhouse,
    "lever": ats_lever,
    "ashby": ats_ashby,
}


def fonte_empresas() -> tuple[list[dict], list[dict]]:
    config = json.loads(EMPRESAS.read_text(encoding="utf-8"))
    vagas, status = [], []
    for emp in config.get("empresas", []):
        try:
            itens = []
            for v in ATS[emp["ats"]](emp["slug"], emp["nome"]):
                alvo = normalizar(f"{v['local']} {v.get('extra', '')}")
                if not BR_ATS.search(alvo):
                    continue
                v["modalidade"] = modalidade(v["local"], v.get("extra", ""))
                itens.append(v)
            vagas.extend(itens)
            status.append({"empresa": emp["nome"], "ats": emp["ats"], "vagas": len(itens), "ok": True})
        except Exception as exc:  # uma empresa fora do ar não derruba as outras
            status.append({"empresa": emp["nome"], "ats": emp["ats"], "vagas": 0, "ok": False,
                           "erro": f"{type(exc).__name__}"})
        time.sleep(0.5)
    return vagas, status


# ---------- montagem ----------

_TITULO_BENEFICIOS = re.compile(
    r"^\W*(beneficios|benefits|perks|o que oferecemos|what we offer|nossos beneficios|vantagens|"
    r"sobre (a empresa|nos|o grupo|a companhia|nossa empresa)|about (us|the company)|quem somos|who we are)\b"
)
_TITULO_REQUISITOS = re.compile(
    r"^\W*(requisitos|requirements|qualifica|o que (buscamos|esperamos|voce)|what (you|we)|"
    r"responsabilidades|responsibilities|atividades|sua rotina|voce vai|you will|diferenciais|nice to have)"
)


def sem_secoes_genericas(texto: str) -> str:
    """Tira benefícios e 'sobre a empresa', que confundem as competências (ex.: plano de saúde)."""
    saida, pulando = [], False
    for linha in texto.split("\n"):
        n = normalizar(linha)
        curta = len(n) < 60
        if curta and _TITULO_BENEFICIOS.match(n):
            pulando = True
            continue
        if curta and _TITULO_REQUISITOS.match(n):
            pulando = False
        if not pulando:
            saida.append(linha)
    return "\n".join(saida)


def compactar(v: dict, fonte: str, lexico: dict) -> dict | None:
    titulo = re.sub(r"^\[\s*job\s*-\s*\d+\s*\]\s*", "", (v.get("titulo") or "").strip(), flags=re.I)
    url = (v.get("url") or "").strip()
    if not titulo or not url.startswith("http"):
        return None
    corpo = sem_dados_pessoais(html_para_texto(v.get("html") or ""))
    essencial = sem_secoes_genericas(corpo)
    texto_comp = f"{titulo}\n{v.get('extra', '')}\n{essencial}"
    resumo = re.sub(r"\s+", " ", corpo)[:280].strip()
    nv = nivel(titulo)
    if nv == "nao_informado" and v.get("nivel_fonte"):
        nv = nivel(str(v["nivel_fonte"]))
    return {
        "id": v["id"],
        "t": titulo[:160],
        "e": (v.get("empresa") or "").strip()[:80],
        "l": (v.get("local") or "").strip()[:120],
        "m": v.get("modalidade") or modalidade(v.get("local", "")),
        "n": nv,
        "f": fonte,
        "u": url,
        "d": (v.get("data") or "")[:10],
        "r": resumo,
        "c": competencias(texto_comp, lexico),
        "k": termos_ponderados(titulo, f"{v.get('extra', '')} {essencial}", lexico),
        "q": "baixa" if len(corpo) < 400 else "ok",
    }


FONTES = [
    ("Remotive", "https://remotive.com", fonte_remotive),
    ("Jobicy", "https://jobicy.com", fonte_jobicy),
    ("Himalayas", "https://himalayas.app", fonte_himalayas),
]


def coletar() -> dict:
    lexico = carregar_lexico()
    agora = datetime.now(timezone.utc)
    corte = (agora - timedelta(days=DIAS_MAX)).date().isoformat()
    vagas: list[dict] = []
    fontes_status = []

    def adicionar(brutas: Iterable[dict], fonte: str) -> int:
        n = 0
        for v in brutas:
            c = compactar(v, fonte, lexico)
            if c and (not c["d"] or c["d"] >= corte):
                vagas.append(c)
                n += 1
        return n

    for nome, site, func in FONTES:
        try:
            n = adicionar(list(func()), nome)
            fontes_status.append({"nome": nome, "site": site, "vagas": n, "ok": True})
        except (HTTPError, URLError, TimeoutError, ValueError, OSError) as exc:
            fontes_status.append({"nome": nome, "site": site, "vagas": 0, "ok": False,
                                  "erro": f"{type(exc).__name__}: {str(exc)[:120]}"})
        print(fontes_status[-1], flush=True)

    brutas, empresas_status = fonte_empresas()
    n_emp = adicionar(brutas, "Carreiras")
    fontes_status.append({"nome": "Páginas de carreira (Greenhouse, Lever, Ashby)", "site": "",
                          "vagas": n_emp, "ok": any(e["ok"] for e in empresas_status),
                          "empresas": empresas_status})
    print(fontes_status[-1]["nome"], n_emp, flush=True)

    # Remove repetidas (mesmo cargo na mesma empresa) e mantém a mais recente.
    unicas: dict[tuple[str, str], dict] = {}
    for v in sorted(vagas, key=lambda x: x["d"] or "", reverse=True):
        chave = (normalizar(v["t"]), normalizar(v["e"]))
        unicas.setdefault(chave, v)
    final = sorted(unicas.values(), key=lambda x: x["d"] or "", reverse=True)[:LIMITE_VAGAS]

    return {
        "versao": 1,
        "gerado_em": agora.replace(microsecond=0).isoformat(),
        "dias": DIAS_MAX,
        "total": len(final),
        "fontes": fontes_status,
        "vagas": final,
    }


def sondar(candidatas_path: Path) -> None:
    """Testa slugs candidatos em cada ATS e imprime os que existem."""
    candidatas = json.loads(candidatas_path.read_text(encoding="utf-8"))
    achadas = []
    for nome, slugs in candidatas.items():
        for slug in slugs:
            for ats, func in ATS.items():
                try:
                    todas = list(func(slug, nome))
                    br = [v for v in todas if BR_ATS.search(normalizar(f"{v['local']} {v.get('extra', '')}"))]
                    if todas:
                        achadas.append({"nome": nome, "ats": ats, "slug": slug, "vagas": len(todas), "brasil": len(br)})
                        print("OK", ats, slug, len(todas), len(br), flush=True)
                except Exception:
                    pass
                time.sleep(0.3)
    print("RESULTADO_SONDAGEM=" + json.dumps(achadas, ensure_ascii=False))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sondar", type=Path, help="JSON {nome: [slugs]} para testar nos ATS")
    args = ap.parse_args()
    if args.sondar:
        sondar(args.sondar)
        return 0
    resultado = coletar()
    if resultado["total"] == 0:
        print("Nenhuma vaga coletada; mantendo o arquivo anterior.", file=sys.stderr)
        return 1
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(resultado, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{resultado['total']} vagas salvas em {SAIDA.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
