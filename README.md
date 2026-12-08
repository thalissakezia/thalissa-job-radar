# Job Radar

![Job Radar](docs/capa.png)

**[▶ Abrir o buscador de vagas](https://thalissakezia.github.io/thalissa-job-radar/)**

Buscador gratuito de vagas recentes compatíveis com o seu perfil. A pessoa envia o currículo em PDF, informa o GitHub e, se quiser, o LinkedIn (PDF do perfil ou texto colado). O radar compara o perfil com as vagas publicadas nos últimos 30 dias e ordena pela porcentagem de compatibilidade, mostrando os pontos atendidos e as lacunas de cada vaga.

## Como funciona

1. **Coleta (GitHub Actions, 2x por dia):** `coletor/coletar_vagas.py` lê APIs públicas de vagas (Remotive, Jobicy, Himalayas e páginas de carreira de empresas no Greenhouse, Lever e Ashby), filtra vagas abertas ao Brasil/América Latina ou remotas, remove repetidas, tira e-mails e telefones das descrições e grava `docs/dados/vagas.json`.
2. **Leitura do perfil (no navegador):** o PDF é lido com PDF.js na própria aba; o GitHub é lido pela API pública (linguagens, tópicos e descrições dos repositórios). O LinkedIn não permite leitura automática de perfis por outros sites, então a pessoa envia o PDF do perfil ou cola o texto.
3. **Compatibilidade (no navegador, sem IA paga):** competências reconhecidas por um vocabulário bilíngue (`docs/dados/lexico.json`), semelhança de texto TF-IDF, cargo desejado e ajuste por nível. Vagas com pouca descrição têm a nota limitada e aparecem com confiança baixa.

## Privacidade (LGPD)

O currículo e os textos do perfil não saem do navegador: não há servidor, banco de dados, cookie, armazenamento local nem ferramenta de análise de visitas. As fontes tipográficas e o PDF.js são servidos pelo próprio site. A única consulta externa com algo que a pessoa digita é ao GitHub, com o nome de usuário informado.

## Testes

```bash
python -m unittest discover -s tests -v
```

Os testes conferem a normalização de texto e garantem que Python (coletor) e JavaScript (página) reconhecem as mesmas competências.

---

## Radar pessoal (projeto original)

O repositório também mantém o radar pessoal da autora, com painel em [`/painel/`](https://thalissakezia.github.io/thalissa-job-radar/painel/).

### O que o radar pessoal mostra

- **Pipeline de dados de ponta a ponta (ETL):** coleta de 4 fontes, padronização de campos (modalidade, salário em R$, cidade), remoção de repetidas e relatório final.
- **Controle de qualidade:** quando a fonte não traz a descrição completa, a pontuação é limitada e marcada como confiança baixa, em vez de fingir precisão.
- **Indicador próprio:** percentual de compatibilidade entre vaga e perfil, com pontos atendidos e lacunas.
- **Automação confiável:** roda sozinho 3 vezes ao dia pelo GitHub Actions, com testes automáticos antes de cada execução.

### Fontes atuais

- **Gupy**
- **FreeHire**
- **LinkedIn Jobs via JobSpy**
- **Indeed Brasil via JobSpy**

### Comparação com currículo

O radar possui três perfis estruturados, sem telefone/e-mail ou outros dados pessoais no código público:

- **BI / Dados**
- **Suporte / Atendimento**
- **Administrativo / Operações**

Para cada vaga aprovada pelos filtros, o sistema escolhe o perfil mais aderente e calcula uma **compatibilidade estimada**. O relatório mostra:

- percentual de compatibilidade;
- nível de confiança (alta, média ou baixa);
- currículo recomendado;
- pontos atendidos;
- possíveis lacunas;
- recomendação: **VALE CANDIDATAR**, **PODE VALER**, **REVISAR** ou **REVISAR DESCRIÇÃO**.

Quando a fonte não fornece a descrição completa, o sistema limita a pontuação e mostra confiança baixa, evitando inventar uma precisão que os dados não permitem.

### Regras atuais

- remoto/home office: **sem salário mínimo**;
- CLT, PJ, estágio e trainee: **todos aceitos**;
- `remote` e `remoto` são tratados como a mesma modalidade;
- salário brasileiro é normalizado para **BRL / R$**;
- presenciais/híbridas fora das cidades configuradas são descartadas;
- pleno/sênior/liderança são descartados;
- Easy Apply e contato por e-mail recebem prioridade no ranking operacional;
- histórico evita repetir a mesma vaga como novidade.

### Agenda

GitHub Actions executa às **08h, 11h e 16h (horário de Brasília)**.

### Relatórios

- `reports/latest.md` — somente vagas novas desde o histórico anterior.
- `reports/current_matches.md` — ranking atual das vagas compatíveis coletadas, inclusive as já vistas, útil para validar o sistema.

### Próximas camadas

- leitura separada de posts públicos/recrutadores do LinkedIn;
- envio automático dos resultados por e-mail;
- calibração contínua do ranking com base em vagas boas/ruins marcadas pelo usuário.

Nenhuma candidatura é enviada automaticamente.
