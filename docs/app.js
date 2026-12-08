import { prepararLexico, construirIdf, montarPerfil, pontuar } from './motor.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const POR_PAGINA = 30;
const NOMES_NIVEL = { estagio: 'Estágio', trainee: 'Trainee', junior: 'Júnior', pleno: 'Pleno', senior: 'Sênior' };
const NOMES_MOD = { remoto: 'Remoto', hibrido: 'Híbrido', presencial: 'Presencial' };
const LINGUAGEM_EXTRA = { 'Jupyter Notebook': 'python jupyter', 'TSQL': 'sql', 'PLpgSQL': 'sql postgresql', 'Vue': 'vue', 'SCSS': 'css', 'Shell': 'bash shell script', 'Dockerfile': 'docker' };

// Tudo o que a pessoa envia fica só nestas variáveis, na memória da aba.
const entrada = { cv: '', liPdf: '', gh: null };
const estado = { lex: null, dados: null, idf: null, extras: new Set(), removidas: new Set(), lista: [], mostrando: 0 };

// ---------- carregamento ----------
const pronto = (async () => {
  const [lexico, dados] = await Promise.all([
    fetch('dados/lexico.json').then(r => r.json()),
    fetch('dados/vagas.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  estado.lex = prepararLexico(lexico);
  estado.dados = dados || { vagas: [], fontes: [] };
  estado.idf = construirIdf(estado.dados.vagas);
  $('lista-comp').innerHTML = estado.lex.comp.map(c => `<option value="${esc(c.nome)}">`).join('');
  const n = estado.dados.vagas.length;
  if (n) $('n-vagas').textContent = n.toLocaleString('pt-BR');
  mostrarFontes();
})();

function mostrarFontes() {
  const d = estado.dados;
  const quando = d.gerado_em ? new Date(d.gerado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) : null;
  const itens = (d.fontes || []).map(f => {
    const nome = f.site ? `<a href="${esc(f.site)}" target="_blank" rel="noopener">${esc(f.nome)}</a>` : esc(f.nome);
    const emp = f.empresas ? ` <small>${f.empresas.filter(e => e.ok).length} empresas</small>` : '';
    return `<li class="${f.ok ? '' : 'fora'}">${nome}<small>${f.ok ? f.vagas + ' vagas' : 'indisponível agora'}</small>${emp}</li>`;
  });
  if (quando) itens.push(`<li>Atualizado em ${esc(quando)}<small>Brasília</small></li>`);
  $('fontes').innerHTML = itens.join('') || '<li>As vagas ainda estão sendo coletadas.</li>';
}

// ---------- leitura de PDF (no navegador) ----------
let pdfjs = null;
async function lerPdf(arquivo) {
  if (arquivo.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.');
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false }).promise;
  const partes = [];
  for (let p = 1; p <= Math.min(doc.numPages, 15); p++) {
    const pagina = await doc.getPage(p);
    const conteudo = await pagina.getTextContent();
    partes.push(conteudo.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join(''));
  }
  await doc.destroy();
  return partes.join('\n');
}

function ligarArquivo(inputId, zonaId, infoId, chave) {
  const input = $(inputId), zona = $(zonaId), info = $(infoId);
  const original = info.textContent;
  input.addEventListener('change', async () => {
    const arq = input.files[0];
    entrada[chave] = '';
    zona.classList.remove('ok');
    if (!arq) { info.textContent = original; return; }
    info.textContent = 'Lendo o PDF…';
    try {
      const texto = await lerPdf(arq);
      if (texto.replace(/\s/g, '').length < 80) {
        info.textContent = 'Não achei texto neste PDF (parece imagem). Cole o texto abaixo.';
        return;
      }
      entrada[chave] = texto;
      zona.classList.add('ok');
      info.textContent = `${arq.name.length > 34 ? arq.name.slice(0, 31) + '…' : arq.name} · ${texto.split(/\s+/).length} palavras lidas`;
    } catch (e) {
      info.textContent = 'Não consegui ler este PDF. ' + (e.message?.includes('10 MB') ? e.message : 'Tente colar o texto.');
    }
  });
  ['dragenter', 'dragover'].forEach(ev => zona.addEventListener(ev, () => zona.classList.add('sobre')));
  ['dragleave', 'drop'].forEach(ev => zona.addEventListener(ev, () => zona.classList.remove('sobre')));
}
ligarArquivo('cv', 'soltar-cv', 'cv-info', 'cv');
ligarArquivo('li-pdf', 'soltar-li', 'li-info', 'liPdf');

// ---------- GitHub (API pública) ----------
function usuarioGithub(valor) {
  const v = valor.trim().replace(/^@/, '');
  if (!v) return null;
  const m = v.match(/github\.com\/([A-Za-z0-9-]{1,39})/i);
  const u = m ? m[1] : v;
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(u) ? u : undefined;
}

async function lerGithub(usuario) {
  let r;
  try {
    r = await fetch(`https://api.github.com/users/${encodeURIComponent(usuario)}/repos?per_page=100&sort=pushed&type=owner`, { headers: { Accept: 'application/vnd.github+json' } });
  } catch {
    throw new Error('Não consegui falar com o GitHub agora (rede ou bloqueador). Siga sem ele ou tente de novo.');
  }
  if (r.status === 404) throw new Error('Não encontrei esse usuário no GitHub.');
  if (r.status === 403 || r.status === 429) throw new Error('O GitHub limitou as consultas deste navegador por agora (limite de 60 por hora). Tente mais tarde ou siga sem o GitHub.');
  if (!r.ok) throw new Error('O GitHub não respondeu agora.');
  const repos = (await r.json()).filter(x => !x.fork);
  const linguagens = {};
  const partes = [];
  for (const repo of repos) {
    if (repo.language) {
      linguagens[repo.language] = (linguagens[repo.language] || 0) + 1;
      partes.push(repo.language, LINGUAGEM_EXTRA[repo.language] || '');
    }
    partes.push(repo.name.replace(/[-_]+/g, ' '), repo.description || '', (repo.topics || []).join(' ').replace(/-/g, ' '));
  }
  // README do perfil (github.com/usuario/usuario), se existir.
  try {
    const rr = await fetch(`https://raw.githubusercontent.com/${usuario}/${usuario}/HEAD/README.md`);
    if (rr.ok) partes.push((await rr.text()).replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g, ' ').slice(0, 8000));
  } catch { /* sem README de perfil */ }
  return { usuario, repos: repos.length, linguagens, texto: partes.join('\n') };
}

// ---------- busca ----------
$('busca').addEventListener('submit', async ev => {
  ev.preventDefault();
  const botao = $('buscar'), msg = $('estado');
  msg.classList.remove('erro');
  const cvTexto = (entrada.cv + '\n' + $('cv-texto').value).trim();
  const liTexto = (entrada.liPdf + '\n' + $('li-texto').value).trim();
  const ghUser = usuarioGithub($('gh').value);
  if (ghUser === undefined) { erro('Esse link do GitHub não parece válido. Use github.com/seu-usuario.'); return; }
  if (!cvTexto && !liTexto && !ghUser) { erro('Envie o currículo em PDF, informe seu GitHub ou cole o texto do seu LinkedIn para começar.'); return; }

  botao.disabled = true;
  msg.textContent = 'Preparando…';
  try {
    await pronto;
    if (!estado.dados.vagas.length) { erro('As vagas ainda não foram carregadas. Tente de novo em alguns minutos.'); return; }
    entrada.gh = null;
    $('gh-info').textContent = 'Lemos seus repositórios públicos (linguagens, tópicos e descrições) pela API pública do GitHub.';
    if (ghUser) {
      msg.textContent = 'Lendo seus repositórios públicos no GitHub…';
      try {
        entrada.gh = await lerGithub(ghUser);
        const top = Object.entries(entrada.gh.linguagens).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, n]) => `${l} (${n})`).join(', ');
        $('gh-info').textContent = `${entrada.gh.repos} repositórios públicos lidos${top ? ': ' + top : ''}.`;
      } catch (e) {
        $('gh-info').textContent = e.message;
      }
    }
    if (!textosPerfil().length) { erro('Não consegui ler o GitHub e não há currículo nem texto do LinkedIn. Envie o currículo em PDF ou cole um texto para continuar.'); return; }
    estado.extras.clear(); estado.removidas.clear();
    msg.textContent = `Comparando com ${estado.dados.vagas.length.toLocaleString('pt-BR')} vagas…`;
    await new Promise(r => setTimeout(r, 20));
    calcular();
    msg.textContent = '';
    $('resultado').hidden = false;
    $('resultado').scrollIntoView({ block: 'start' });
  } catch (e) {
    erro('Algo deu errado ao calcular. Recarregue a página e tente de novo.');
    console.error(e);
  } finally {
    botao.disabled = false;
  }
  function erro(t) { msg.textContent = t; msg.classList.add('erro'); botao.disabled = false; }
});

function textosPerfil() {
  const t = [];
  const cv = (entrada.cv + '\n' + $('cv-texto').value).trim();
  const li = (entrada.liPdf + '\n' + $('li-texto').value).trim();
  if (cv) t.push({ fonte: 'Currículo', texto: cv });
  if (li) t.push({ fonte: 'LinkedIn', texto: li });
  if (entrada.gh?.texto) t.push({ fonte: 'GitHub', texto: entrada.gh.texto });
  return t;
}

function calcular() {
  const { lex, idf, dados } = estado;
  const textos = textosPerfil();
  const perfil = montarPerfil({
    textos, extras: [...estado.extras], removidas: [...estado.removidas],
    cargos: $('cargos').value, nivel: $('nivel').value,
  }, lex, idf);
  estado.perfil = perfil;
  mostrarPerfil(perfil, textos);

  const dias = +$('dias').value;
  const corte = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);
  const mod = $('modalidade').value;
  estado.lista = dados.vagas
    .filter(v => (!v.d || v.d >= corte) && (!mod || v.m === mod))
    .map(v => ({ v, s: pontuar(perfil, v, lex, idf) }))
    .sort((a, b) => b.s.pct - a.s.pct || (b.v.d || '').localeCompare(a.v.d || ''));
  estado.analisadas = estado.lista.length;
  desenhar(true);
}

function mostrarPerfil(perfil, textos) {
  const { lex } = estado;
  const fontes = textos.map(t => `<span><b>${esc(t.fonte)}</b> ${t.texto.split(/\s+/).length.toLocaleString('pt-BR')} palavras</span>`);
  $('perfil-fontes').innerHTML = fontes.join('') || '<span>Nenhum texto lido</span>';
  const ids = [...perfil.comp].sort((a, b) => lex.porId[a].nome.localeCompare(lex.porId[b].nome));
  $('chips-perfil').innerHTML = ids.length
    ? ids.map(id => `<button type="button" class="chip sim" data-id="${id}" title="Tirar da conta">${esc(lex.porId[id].nome)}<small>${esc([...perfil.origem.get(id)].join(' · '))}</small></button>`).join('')
    : '<p class="sub">Não reconheci competências no texto. Adicione algumas abaixo para melhorar o resultado.</p>';
}

$('chips-perfil').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-id]');
  if (!b) return;
  estado.removidas.add(b.dataset.id);
  estado.extras.delete(b.dataset.id);
  calcular();
});

function adicionarComp() {
  const nome = $('add-comp').value.trim().toLowerCase();
  if (!nome) return;
  const c = estado.lex.comp.find(x => x.nome.toLowerCase() === nome) ||
    estado.lex.comp.find(x => x.nome.toLowerCase().includes(nome) || x.termos.includes(nome));
  if (!c) { $('add-comp').setCustomValidity('Competência não encontrada na lista'); $('add-comp').reportValidity(); return; }
  $('add-comp').setCustomValidity('');
  estado.extras.add(c.id); estado.removidas.delete(c.id);
  $('add-comp').value = '';
  calcular();
}
$('add-btn').addEventListener('click', adicionarComp);
$('add-comp').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); adicionarComp(); } });
$('add-comp').addEventListener('input', () => $('add-comp').setCustomValidity(''));

['nivel', 'modalidade', 'dias'].forEach(id => $(id).addEventListener('change', () => { if (!$('resultado').hidden) calcular(); }));
$('cargos').addEventListener('change', () => { if (!$('resultado').hidden) calcular(); });
$('min').addEventListener('input', () => { $('min-out').textContent = $('min').value + '%'; desenhar(true); });
let tFiltro;
$('filtro').addEventListener('input', () => { clearTimeout(tFiltro); tFiltro = setTimeout(() => desenhar(true), 150); });
$('mais').addEventListener('click', () => desenhar(false));

function filtradas() {
  const min = +$('min').value;
  const q = $('filtro').value.trim().toLowerCase();
  return estado.lista.filter(({ v, s }) => s.pct >= min && (!q || `${v.t} ${v.e} ${v.l} ${v.r}`.toLowerCase().includes(q)));
}

function quandoTexto(d) {
  if (!d) return 'data não informada';
  const dias = Math.floor((Date.now() - new Date(d + 'T12:00:00Z')) / 864e5);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

function desenhar(reiniciar) {
  const lista = filtradas();
  const ol = $('vagas');
  if (reiniciar) { ol.innerHTML = ''; estado.mostrando = 0; }
  $('titulo-lista').textContent = lista.length
    ? `${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'vaga compatível' : 'vagas compatíveis'} de ${estado.analisadas.toLocaleString('pt-BR')} analisadas`
    : 'Nenhuma vaga acima do mínimo';
  if (!lista.length) {
    ol.innerHTML = '<li class="vazio">Nenhuma vaga com essa compatibilidade. Baixe o mínimo, aumente o período ou adicione competências ao seu perfil.</li>';
    $('mais').hidden = true;
    return;
  }
  const { lex } = estado;
  const tpl = $('tpl-vaga');
  const frag = document.createDocumentFragment();
  for (const { v, s } of lista.slice(estado.mostrando, estado.mostrando + POR_PAGINA)) {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.classList.add(s.pct >= 70 ? 'alta' : s.pct >= 50 ? 'media' : 'baixa');
    li.querySelector('.arco').style.strokeDashoffset = String(119.4 * (1 - s.pct / 100));
    li.querySelector('.pct').textContent = s.pct + '%';
    const a = li.querySelector('.vaga-link');
    a.href = /^https?:\/\//.test(v.u) ? v.u : '#'; a.textContent = v.t;
    a.setAttribute('aria-label', `${v.t}, ${s.pct}% compatível. Abre o anúncio original em nova aba`);
    const meta = [v.e && `<b>${esc(v.e)}</b>`, esc(NOMES_MOD[v.m] || ''), v.l && esc(v.l), NOMES_NIVEL[v.n] && esc(NOMES_NIVEL[v.n]), quandoTexto(v.d)].filter(Boolean);
    li.querySelector('.vaga-meta').innerHTML = meta.join(' · ');
    li.querySelector('.vaga-resumo').textContent = v.r;
    li.querySelector('.atende').innerHTML = s.atendidas.length ? '<span class="chips-rotulo">Você tem</span>' + s.atendidas.map(id => `<span class="chip sim">${esc(lex.porId[id].nome)}</span>`).join('') : '';
    li.querySelector('.falta').innerHTML = s.lacunas.length ? '<span class="chips-rotulo">A vaga pede</span>' + s.lacunas.map(id => `<span class="chip nao" title="Pedido na vaga e não encontrado no seu perfil">${esc(lex.porId[id].nome)}</span>`).join('') : '';
    const fonte = v.f === 'Carreiras' ? 'página de carreiras da empresa' : v.f;
    li.querySelector('.vaga-rodape').textContent = `confiança ${s.confianca} · via ${fonte}`;
    frag.appendChild(li);
  }
  ol.appendChild(frag);
  estado.mostrando = Math.min(lista.length, estado.mostrando + POR_PAGINA);
  $('mais').hidden = estado.mostrando >= lista.length;
}
