# Fontes e dependências de terceiros

## Buscador de vagas (página pública)

Só entram fontes com API pública para exibir vagas. Cada vaga leva ao anúncio original e mostra a fonte.

- **Remotive** — https://github.com/remotive-com/remote-jobs-api — exige citar a Remotive e linkar a vaga original; no máximo cerca de 4 consultas por dia (o coletor roda 2 vezes por dia). As vagas não são repassadas a outros sites de vagas.
- **Jobicy** — https://github.com/Jobicy/remote-jobs-api — uso permitido em produtos próprios mantendo a Jobicy como fonte e o link original; no máximo uma consulta por hora.
- **Himalayas** — https://himalayas.app/docs/remote-jobs-api — candidatura pelo link da Himalayas e crédito visível; gratuito para integrações.
- **Greenhouse, Lever e Ashby** — APIs públicas de páginas de carreira (sem autenticação), publicadas pelas próprias empresas. Lista em `coletor/empresas.json`.
- **PDF.js 4.10.38** (Mozilla, Apache-2.0) — `docs/vendor/pdfjs/`.
- **Space Grotesk e JetBrains Mono** (SIL Open Font License 1.1, via Fontsource) — `docs/vendor/fonts/`.

Gupy, LinkedIn Vagas e Indeed não oferecem API pública para exibir vagas em outros sites e não são usados no buscador.

## Radar pessoal

- **FreeHire** — https://github.com/strelov1/freehire — MIT. O radar usa a API pública do projeto.
- **JobSpy / python-jobspy 1.2.0** — https://github.com/speedyapply/JobSpy — MIT. Dependência instalada para coletar LinkedIn Jobs e Indeed Brasil.
- **Gupy** — o radar lê dados públicos embutidos no HTML da página de busca atual. O endpoint JSON antigo do portal deixou de responder em outubro de 2026.

## Observações operacionais

O JobSpy documenta que o LinkedIn é mais restritivo e pode aplicar rate limit. O radar não usa login, senha, cookie nem token pessoal do LinkedIn. Se o LinkedIn bloquear uma execução, a falha fica registrada em **Saúde das fontes** e Gupy/FreeHire/Indeed continuam funcionando.

A estrutura de páginas e endpoints públicos pode mudar; por isso cada fonte tem diagnóstico explícito em vez de falhar silenciosamente.
