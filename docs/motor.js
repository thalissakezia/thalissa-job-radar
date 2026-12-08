// Motor de compatibilidade do Job Radar.
// Roda inteiro no navegador. As regras de texto espelham coletor/texto.py.

export function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .trim();
}

export function tokens(texto) {
  const saida = [];
  for (let tok of normalizar(texto).split(/\s+/)) {
    tok = tok.replace(/\.+$/, '');
    if (tok.startsWith('.') && tok !== '.net') tok = tok.replace(/^\.+/, '');
    if (tok.length < 2 || !/[a-z]/.test(tok)) continue;
    saida.push(tok);
  }
  return saida;
}

// Para achar competências: mantém tokens curtos e números (ex.: "r", "365").
export function tokensBrutos(texto) {
  return normalizar(texto).split(/\s+/).map(t => t.replace(/\.+$/, '')).filter(Boolean);
}

export function prepararLexico(lexico) {
  const stop = new Set(lexico.stopwords);
  const comp = lexico.competencias.map(c => ({
    ...c,
    alvos: c.termos.map(t => tokensBrutos(t)).filter(t => t.length).map(t => ' ' + t.join(' ') + ' '),
  }));
  const porId = Object.fromEntries(comp.map(c => [c.id, c]));
  return { stop, sin: lexico.sinonimos, comp, porId };
}

export function competencias(texto, lex) {
  const alvo = ' ' + tokensBrutos(texto).join(' ') + ' ';
  return lex.comp.filter(c => c.alvos.some(a => alvo.includes(a))).map(c => c.id);
}

export function termos(texto, lex, peso = 1, acc = new Map()) {
  for (let tok of tokens(texto)) {
    tok = lex.sin[tok] || tok;
    if (lex.stop.has(tok)) continue;
    acc.set(tok, (acc.get(tok) || 0) + peso);
  }
  return acc;
}

export function construirIdf(vagas) {
  const df = new Map();
  for (const v of vagas) for (const t of Object.keys(v.k || {})) df.set(t, (df.get(t) || 0) + 1);
  const n = vagas.length || 1;
  const idf = new Map();
  for (const [t, d] of df) idf.set(t, Math.log((n + 1) / (d + 1)) + 1);
  return idf;
}

function vetorPerfil(mapa, idf) {
  const v = new Map();
  let norma = 0;
  for (const [t, tf] of mapa) {
    const w = idf.get(t);
    if (!w) continue;
    const x = (1 + Math.log(tf)) * w;
    v.set(t, x);
    norma += x * x;
  }
  return { v, norma: Math.sqrt(norma) || 1 };
}

function cosseno(perfil, k, idf) {
  let dot = 0, norma = 0;
  for (const t in k) {
    const x = (1 + Math.log(k[t])) * (idf.get(t) || 1);
    norma += x * x;
    const p = perfil.v.get(t);
    if (p) dot += p * x;
  }
  return norma ? dot / (perfil.norma * Math.sqrt(norma)) : 0;
}

const CARGO_GENERICO = new Set(['analyst', 'assistant', 'developer', 'engineer', 'specialist', 'especialista', 'manager',
  'coordinator', 'lead', 'intern', 'trainee', 'junior', 'mid', 'senior', 'pessoa', 'consultant', 'consultor', 'consultora',
  'tecnico', 'tecnica', 'technician', 'agente', 'agent', 'representative', 'representante', 'operador', 'operadora']);

// Peso de cada competência na vaga: idiomas e comportamentais contam metade.
const PESO_GRUPO = { Comportamental: 0.5, Idiomas: 0.6, Ferramentas: 0.8 };

// Fator de ajuste quando o nível da vaga não bate com o nível escolhido.
const AJUSTE_NIVEL = {
  estagio: { estagio: 1, trainee: 1, junior: 0.85, pleno: 0.6, senior: 0.4 },
  junior: { estagio: 0.85, trainee: 0.95, junior: 1, pleno: 0.85, senior: 0.6 },
  pleno: { estagio: 0.65, trainee: 0.7, junior: 0.9, pleno: 1, senior: 0.85 },
  senior: { estagio: 0.5, trainee: 0.55, junior: 0.75, pleno: 0.95, senior: 1 },
};

export function montarPerfil({ textos, extras = [], removidas = [], cargos = '', nivel = '' }, lex, idf) {
  // textos: [{ fonte: 'Currículo', texto }]
  const origem = new Map();
  const mapa = new Map();
  for (const { fonte, texto } of textos) {
    if (!texto) continue;
    for (const id of competencias(texto, lex)) {
      if (!origem.has(id)) origem.set(id, new Set());
      origem.get(id).add(fonte);
    }
    termos(texto, lex, 1, mapa);
  }
  for (const id of extras) {
    if (!origem.has(id)) origem.set(id, new Set());
    origem.get(id).add('Você');
    termos(lex.porId[id]?.termos.join(' ') || '', lex, 2, mapa);
  }
  for (const id of removidas) origem.delete(id);
  const cargosLista = String(cargos)
    .split(/[,;\n]/)
    .map(c => [...termos(c, lex).keys()])
    .filter(c => c.length);
  for (const c of cargosLista) for (const t of c) mapa.set(t, (mapa.get(t) || 0) + 3);
  return {
    comp: new Set(origem.keys()),
    origem,
    vetor: vetorPerfil(mapa, idf),
    cargos: cargosLista,
    nivel,
    tamanho: [...mapa.values()].reduce((a, b) => a + b, 0),
  };
}

export function pontuar(perfil, vaga, lex, idf) {
  const req = (vaga.c || []).filter(id => lex.porId[id]);
  let total = 0, atendido = 0;
  const atendidas = [], lacunas = [];
  for (const id of req) {
    const w = PESO_GRUPO[lex.porId[id].grupo] || 1;
    total += w;
    if (perfil.comp.has(id)) { atendido += w; atendidas.push(id); } else lacunas.push(id);
  }
  // Vagas costumam listar muitas competências; atender as principais já conta bastante.
  // Com poucas competências identificadas, a cobertura é puxada para 30% (suavização),
  // para uma vaga com 1 requisito atendido não virar 100%.
  const cobertura = total ? Math.min(1, (atendido + 0.6) / (Math.min(total, 2 + 0.5 * total) + 2)) : null;
  const texto = Math.min(1, cosseno(perfil.vetor, vaga.k || {}, idf) / 0.3);

  let titulo = null;
  if (perfil.cargos.length) {
    const tit = new Set(termos(vaga.t, lex).keys());
    // A área (ex.: "dados") pesa mais que o tipo de cargo (ex.: "analista").
    const w = t => (CARGO_GENERICO.has(t) ? 0.25 : 1);
    titulo = Math.max(...perfil.cargos.map(c => c.filter(t => tit.has(t)).reduce((a, t) => a + w(t), 0) / c.reduce((a, t) => a + w(t), 0)));
  }

  const partes = [];
  if (cobertura !== null) partes.push([cobertura, 0.55]);
  partes.push([texto, cobertura !== null ? 0.25 : 0.6]);
  if (titulo !== null) partes.push([titulo, cobertura !== null ? 0.2 : 0.4]);
  const somaPesos = partes.reduce((a, [, w]) => a + w, 0);
  let nota = partes.reduce((a, [x, w]) => a + x * w, 0) / somaPesos;

  let ajuste = 1;
  if (perfil.nivel && AJUSTE_NIVEL[perfil.nivel] && vaga.n && vaga.n !== 'nao_informado') {
    ajuste = AJUSTE_NIVEL[perfil.nivel][vaga.n] ?? 1;
  }
  nota *= ajuste;

  // Pouca informação na vaga: a nota fica limitada e a confiança é baixa.
  let confianca = 'alta';
  if (vaga.q === 'baixa' || req.length < 2) { confianca = 'baixa'; nota = Math.min(nota, 0.6); }
  else if (req.length < 4) confianca = 'média';

  return {
    pct: Math.round(nota * 100),
    confianca,
    cobertura,
    texto,
    titulo,
    ajuste,
    atendidas,
    lacunas,
  };
}
