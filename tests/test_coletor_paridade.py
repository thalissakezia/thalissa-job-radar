"""Confere se Python (coletor) e JavaScript (página) normalizam texto igual."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "coletor"))
from texto import carregar_lexico, competencias, tokens  # noqa: E402

AMOSTRAS = [
    "Análise de Dados com C# e .NET, Node.js!",
    "Experiência em Power BI (DAX), SQL Server; inglês avançado. CI/CD com GitHub Actions",
    "Atendimento ao cliente via Zendesk — suporte N1, nível 2…",
    "Desenvolvedor(a) Front-end React/Next.js + TypeScript",
    "fp&a; no-code n8n make.com; Ação façade naïve",
    "Office 365, linguagem R, teste A/B e e-learning; home office",
]

SCRIPT = """
import { tokens, prepararLexico, competencias } from %s;
import fs from 'fs';
const lex = prepararLexico(JSON.parse(fs.readFileSync(%s, 'utf8')));
const am = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
console.log(JSON.stringify(am.map(s => [tokens(s), competencias(s, lex)])));
"""


@unittest.skipUnless(shutil.which("node"), "node não instalado")
class ParidadeTest(unittest.TestCase):
    def test_python_e_javascript_iguais(self):
        lex = carregar_lexico()
        esperado = [[tokens(s), competencias(s, lex)] for s in AMOSTRAS]
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "p.mjs"
            dados = Path(tmp) / "a.json"
            script.write_text(SCRIPT % (json.dumps((RAIZ / "docs" / "motor.js").as_uri()),
                                        json.dumps(str(RAIZ / "docs" / "dados" / "lexico.json"))))
            dados.write_text(json.dumps(AMOSTRAS, ensure_ascii=False), encoding="utf-8")
            saida = subprocess.check_output(["node", str(script), str(dados)], text=True)
        self.assertEqual(json.loads(saida), esperado)


if __name__ == "__main__":
    unittest.main()
