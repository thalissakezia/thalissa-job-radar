import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "coletor"))

from texto import carregar_lexico, competencias, sem_dados_pessoais, termos_ponderados, tokens  # noqa: E402
from coletar_vagas import compactar, modalidade, nivel, sem_secoes_genericas  # noqa: E402


class TextoTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lexico = carregar_lexico()

    def test_tokens_remove_acentos_e_mantem_simbolos(self):
        self.assertEqual(tokens("Análise de Dados com C# e .NET, Node.js!"),
                         ["analise", "de", "dados", "com", "c#", ".net", "node.js"])

    def test_competencias_bilingue(self):
        comp = competencias("Experiência com Power BI, SQL Server e inglês avançado", self.lexico)
        for cid in ("powerbi", "sql", "ingles"):
            self.assertIn(cid, comp)
        self.assertNotIn("python", comp)

    def test_termos_curtos_nao_viram_genericos(self):
        comp = competencias("Trabalho em home office com foco em machine learning e outra language", self.lexico)
        self.assertNotIn("windows", comp)
        self.assertNotIn("rlang", comp)
        self.assertNotIn("educacao", comp)
        self.assertIn("rlang", competencias("Análises em linguagem R e Excel", self.lexico))

    def test_termos_usam_sinonimos(self):
        k = termos_ponderados("Analista de Dados", "relatórios e indicadores", self.lexico)
        self.assertEqual(k["analyst"], 3)
        self.assertIn("data", k)
        self.assertIn("kpi", k)
        self.assertNotIn("de", k)

    def test_remove_email_e_telefone(self):
        limpo = sem_dados_pessoais("Envie para ana.silva@empresa.com ou (21) 99876-5432")
        self.assertNotIn("@", limpo)
        self.assertNotIn("99876", limpo)

    def test_nivel_e_modalidade(self):
        self.assertEqual(nivel("Senior Data Engineer"), "senior")
        self.assertEqual(nivel("Estágio em Dados"), "estagio")
        self.assertEqual(nivel("Analista de Dados Jr"), "junior")
        self.assertEqual(modalidade("São Paulo - Híbrido"), "hibrido")
        self.assertEqual(modalidade("Remote - Brazil"), "remoto")

    def test_ignora_beneficios(self):
        texto = "Sobre a vaga\nAnalisar dados com SQL\nBenefícios\nPlano de saúde\nVale-transporte\nRequisitos\nPower BI"
        limpo = sem_secoes_genericas(texto)
        self.assertIn("SQL", limpo)
        self.assertIn("Power BI", limpo)
        self.assertNotIn("saúde", limpo)

    def test_compactar_descarta_sem_link(self):
        self.assertIsNone(compactar({"id": "x", "titulo": "Analista", "url": ""}, "Teste", self.lexico))
        v = compactar({"id": "x", "titulo": "Analista de BI", "url": "https://exemplo.com/v",
                       "empresa": "ACME", "html": "<p>Power BI e SQL</p>", "data": "2026-12-01T10:00:00+00:00"},
                      "Teste", self.lexico)
        self.assertEqual(v["d"], "2026-12-01")
        self.assertIn("powerbi", v["c"])
        self.assertEqual(v["q"], "baixa")


if __name__ == "__main__":
    unittest.main()
