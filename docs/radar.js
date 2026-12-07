(async () => {
  const BASE = 'https://raw.githubusercontent.com/thalissakezia/thalissa-job-radar/main/reports/';
  const $ = id => document.getElementById(id);
  const num = v => Number(v).toLocaleString('pt-BR');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function ler(nome) {
    const r = await fetch(BASE + nome, { cache: 'no-store' });
    if (!r.ok) throw new Error(nome + ' ' + r.status);
    return r.text();
  }
  let latest, atuais;
  try { [latest, atuais] = await Promise.all([ler('latest.md'), ler('current_matches.md')]); }
  catch (e) { $('status').textContent = 'Não consegui ler os relatórios agora. Tente recarregar.'; return; }

  const pega = (re, txt = latest) => { const m = txt.match(re); return m ? m[1] : null; };
  const quando = pega(/Executado em \*\*([^*]+)\*\*/);
  if (quando) {
    const d = new Date(quando.replace(' UTC', 'Z').replace(' ', 'T'));
    $('status').textContent = 'Última execução: ' + (isNaN(d) ? quando : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) + ' (Brasília)');
  }
  const coletadas = +pega(/coletadas nesta execução: \*\*(\d+)\*\*/) || 0;
  const novas = +pega(/nunca vistas antes: \*\*(\d+)\*\*/) || 0;
  const descart = +pega(/descartadas por regra objetiva: \*\*(\d+)\*\*/) || 0;
  const revisar = +pega(/para revisar\/candidatar: \*\*(\d+)\*\*/) || 0;
  const etapas = [
    ['Vagas únicas coletadas', coletadas],
    ['Nunca vistas antes', novas],
    ['Passaram nas regras', Math.max(0, novas - descart)],
    ['Para revisar ou candidatar', revisar],
  ];
  $('funil').innerHTML = etapas.map(([r, v], i) =>
    `<div class="etapa${i === 3 ? ' fim' : ''}"><div class="n">${num(v)}</div><div class="r">${r}</div><div class="b"><span style="width:${coletadas ? Math.max(1.5, v / coletadas * 100) : 0}%"></span></div></div>`).join('');

  const fontes = [...latest.matchAll(/\*\*([^*]+)\*\*: (\d+) resultados brutos; (\d+) requisições OK; (\d+) falhas/g)]
    .map(m => ({ nome: m[1], brutos: +m[2], ok: +m[3], falhas: +m[4] }));
  const maxF = Math.max(1, ...fontes.map(f => f.brutos));
  $('fontes').innerHTML = fontes.map(f => `<div class="linha"><span>${esc(f.nome)}</span><div class="barra"><span style="width:${f.brutos / maxF * 100}%"></span></div><b>${num(f.brutos)}</b>
    <small class="${f.falhas ? '' : 'ok'}">${f.ok} requisições OK · ${f.falhas ? f.falhas + ' falhas' : 'sem falhas'}</small></div>`).join('') || '<p class="sub">Sem dados de fontes nesta execução.</p>';

  // Só agregados: a página não lista empresas nem vagas.
  const linhas = atuais.split('\n').filter(l => /^\| \d+%/.test(l)).map(l => l.split('|').map(c => c.trim()));
  const total = linhas.length;
  $('sub-aprov').textContent = `${total} vagas na lista atual, por recomendação do sistema`;
  const ordem = ['VALE CANDIDATAR', 'PODE VALER', 'REVISAR', 'REVISAR DESCRIÇÃO'];
  const cont = {}; linhas.forEach(c => { cont[c[2]] = (cont[c[2]] || 0) + 1; });
  const maxR = Math.max(1, ...Object.values(cont));
  $('recom').innerHTML = ordem.filter(k => cont[k]).map((k, i) => `<div class="linha${i === 0 ? ' destaque' : ''}"><span>${k.charAt(0) + k.slice(1).toLowerCase()}</span><div class="barra"><span style="width:${cont[k] / maxR * 100}%"></span></div><b>${cont[k]}</b></div>`).join('') || '<p class="sub">Nenhuma vaga aprovada nesta execução.</p>';

  // Pontos no radar: um por vaga aprovada, distância = 100% − compatibilidade.
  const g = $('pontos'); let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  linhas.forEach(c => {
    const p = parseInt(c[1], 10) / 100, a = rnd() * Math.PI * 2, r = 20 + (1 - p) * 120;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    el.setAttribute('cx', 150 + Math.cos(a) * r); el.setAttribute('cy', 150 + Math.sin(a) * r);
    el.setAttribute('r', p >= .75 ? 5 : 3.5); el.setAttribute('class', 'ponto' + (p >= .75 ? ' quente' : ''));
    g.appendChild(el);
  });
})();
