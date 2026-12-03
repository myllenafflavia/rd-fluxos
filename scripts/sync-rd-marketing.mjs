// Sincroniza estatisticas de e-mails dos fluxos de automacao do RD Station Marketing.
// Segredos (variaveis de ambiente): RD_CLIENT_ID, RD_CLIENT_SECRET, RD_REFRESH_TOKEN.
// Grava data/fluxos_mensal.json e data/status.json. Nenhum dado de contato e gravado.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const { RD_CLIENT_ID, RD_CLIENT_SECRET, RD_REFRESH_TOKEN } = process.env;
const INICIO = process.env.RD_INICIO || '2024-01';
const RECENTES = 4; // meses reprocessados a cada rodada
const ARQ = 'data/fluxos_mensal.json';
const API = 'https://api.rd.services';

function falhar(msg) {
  mkdirSync('data', { recursive: true });
  writeFileSync('data/status.json', JSON.stringify({ ok: false, em: new Date().toISOString(), erro: msg }, null, 1));
  console.error('::error::' + msg);
  process.exit(1);
}
if (!RD_CLIENT_ID || !RD_CLIENT_SECRET || !RD_REFRESH_TOKEN) falhar('Faltam os segredos RD_CLIENT_ID, RD_CLIENT_SECRET e RD_REFRESH_TOKEN.');

async function pedir(url, opts = {}, tentativas = 4) {
  for (let i = 1; i <= tentativas; i++) {
    const r = await fetch(url, opts);
    if (r.ok) return r.json();
    if (![429, 500, 502, 503, 504].includes(r.status) || i === tentativas) {
      throw new Error(`RD respondeu ${r.status} em ${new URL(url).pathname}`);
    }
    await new Promise((ok) => setTimeout(ok, 2000 * i));
  }
}

const auth = await pedir(`${API}/auth/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ client_id: RD_CLIENT_ID, client_secret: RD_CLIENT_SECRET, refresh_token: RD_REFRESH_TOKEN }),
}).catch((e) => falhar('Nao foi possivel renovar o token do RD: ' + e.message));
const cab = { Authorization: 'Bearer ' + auth.access_token };

const hoje = new Date();
const mesAtual = hoje.toISOString().slice(0, 7);
const somarMes = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

let antigas = [];
if (existsSync(ARQ)) { try { antigas = JSON.parse(readFileSync(ARQ, 'utf8')); } catch { antigas = []; } }
const desde = antigas.length ? somarMes(mesAtual, -(RECENTES - 1)) : INICIO;
const mantidas = antigas.filter((r) => r.mes < desde);

const campos = ['count_processed', 'email_delivered_count', 'email_opened_unique_count', 'email_clicked_unique_count',
  'email_dropped_count', 'email_unsubscribed_count', 'email_spam_reported_count', 'email_bounced_unique_count',
  'email_hard_bounced_unique_count', 'email_soft_bounced_unique_count', 'contacts_count'];
const novas = [];
for (let m = desde; m <= mesAtual; m = somarMes(m, 1)) {
  const ini = m + '-01';
  const ultimo = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
  const fim = ultimo > hoje.toISOString().slice(0, 10) ? hoje.toISOString().slice(0, 10) : ultimo;
  let d;
  try { d = await pedir(`${API}/platform/analytics/workflow_emails_statistics?start_date=${ini}&end_date=${fim}`, { headers: cab }); }
  catch (e) { falhar(`Falha ao buscar ${m}: ${e.message}`); }
  for (const x of d.workflow_email_statistics || []) {
    if (!(x.count_processed > 0)) continue;
    const linha = { mes: m, workflow_name: String(x.workflow_name || '').trim(), email_name: String(x.email_name || '').trim(),
      workflow_id: x.workflow_id, workflow_action_id: x.workflow_action_id, created_at: x.created_at };
    for (const c of campos) linha[c] = Number(x[c]) || 0;
    novas.push(linha);
  }
}

// ---- Automacoes (todas, ativas e desativadas) ----
// O RD limita o detalhe de cada automacao a 15 consultas por hora; por isso cada rodada busca
// poucas e guarda o resultado. Dados de funcionarios (e-mails de quem criou) nao sao gravados.
const ARQ_AUT = 'data/automacoes.json';
const MAX_DET = Number(process.env.RD_MAX_DETALHES || 12);
let resumoAut = null;
try {
  const lista = [];
  for (let p = 1; p <= 30; p++) {
    const d = await pedir(`${API}/platform/workflows?page=${p}&page_size=100`, { headers: cab });
    const L = d.workflows || [];
    if (!L.length) break;
    lista.push(...L);
  }
  let antAut = [];
  if (existsSync(ARQ_AUT)) { try { antAut = JSON.parse(readFileSync(ARQ_AUT, 'utf8')); } catch { antAut = []; } }
  const antPorId = new Map(antAut.map((a) => [a.id, a]));
  const aut = lista.map((w) => {
    const ant = antPorId.get(w.id) || {};
    return { id: w.id, nome: String(w.name || '').trim(), status: (w.configurations && w.configurations.status) || 'desconhecido',
      criado_em: w.created_at, atualizado_em: w.updated_at, acoes: ant.acoes || null, acoes_em: ant.acoes_em || null, acoes_versao: ant.acoes_versao || null };
  });
  const fila = aut.filter((a) => !a.acoes || a.acoes_versao !== a.atualizado_em)
    .sort((a, b) => (/sms|wpp|whats|zap|disparo|televend/i.test(a.nome) ? 0 : 1) - (/sms|wpp|whats|zap|disparo|televend/i.test(b.nome) ? 0 : 1) || (a.status === 'enabled' ? 0 : 1) - (b.status === 'enabled' ? 0 : 1) || (a.acoes ? 1 : 0) - (b.acoes ? 1 : 0));
  let buscadas = 0;
  for (const a of fila.slice(0, MAX_DET)) {
    try {
      const d = await pedir(`${API}/platform/workflows/${a.id}`, { headers: cab }, 1);
      const cont = {};
      for (const x of d.actions || []) cont[x.type] = (cont[x.type] || 0) + 1;
      a.acoes = cont; a.acoes_em = new Date().toISOString(); a.acoes_versao = a.atualizado_em; buscadas++;
    } catch (e) { if (String(e.message).includes('429')) break; console.log('detalhe falhou: ' + a.id + ' ' + e.message); }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  aut.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  writeFileSync(ARQ_AUT, JSON.stringify(aut));
  resumoAut = { total: aut.length, ativas: aut.filter((a) => a.status === 'enabled').length, com_detalhe: aut.filter((a) => a.acoes).length, buscadas_agora: buscadas };
  console.log('automacoes:', JSON.stringify(resumoAut));
} catch (e) { console.log('Automacoes nao atualizadas nesta rodada: ' + e.message); }


// ---- CRM: negocios agrupados pela campanha (mesmo nome da automacao) e por funil ----
// Le o painel publico do bi-digna (RD CRM). Nada de contato: so contagens por campanha, funil e mes.
const CRM_URL = process.env.CRM_BI_URL || 'https://raw.githubusercontent.com/myllenafflavia/bi-digna/main/data/bi.json';
let resumoCrm = null;
try {
  const bi = process.env.CRM_BI_ARQ ? JSON.parse(readFileSync(process.env.CRM_BI_ARQ, 'utf8'))
    : await pedir(CRM_URL, {});
  const { camp, src, reason } = bi.dict, g = new Map();
  const soma = (o, k) => { if (k) o[k] = (o[k] || 0) + 1; };
  for (const x of bi.deals) {
    const nome = x[7] >= 0 ? camp[x[7]].trim() : '(sem campanha)';
    const e = g.get(nome) || g.set(nome, { campanha: nome, total: 0, ganhos: 0, perdidos: 0, abertos: 0, origens: {}, fun: {}, dias: 0, nd: 0 }).get(nome);
    const fn = (bi.pipelines[x[1]] && bi.pipelines[x[1]].name) || 'Sem funil';
    const f = e.fun[fn] || (e.fun[fn] = { n: fn, por_mes: {}, motivos: {} });
    const mes = new Date(x[4] * 1000).toISOString().slice(0, 7), pm = f.por_mes[mes] || (f.por_mes[mes] = [0, 0, 0]);
    e.total++; pm[0]++;
    if (x[3] === 'w') { e.ganhos++; pm[1]++; if (x[5] > x[4]) { e.dias += (x[5] - x[4]) / 86400; e.nd++; } }
    else if (x[3] === 'l') { e.perdidos++; pm[2]++; if (x[9] >= 0) soma(f.motivos, reason[x[9]]); }
    else e.abertos++;
    if (x[6] >= 0) soma(e.origens, src[x[6]]);
  }
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  const lista = [...g.values()].sort((a, b) => b.total - a.total).map((e) => ({ campanha: e.campanha, total: e.total, ganhos: e.ganhos, perdidos: e.perdidos, abertos: e.abertos,
    dias_ate_ganho: e.nd ? Math.round(e.dias / e.nd) : null, origens: top(e.origens, 4),
    funis: Object.values(e.fun).map((f) => ({ n: f.n, por_mes: f.por_mes, motivos: top(f.motivos, 6) })) }));
  writeFileSync('data/crm_campanhas.json', JSON.stringify(lista));
  if (!existsSync('data/mapa_campanhas.json')) writeFileSync('data/mapa_campanhas.json', '{}\n');
  resumoCrm = { campanhas: lista.length, negocios: bi.deals.length, fonte_em: bi.meta && bi.meta.generated_at };
  console.log('crm:', JSON.stringify(resumoCrm));
} catch (e) { console.log('CRM nao atualizado nesta rodada: ' + e.message); }

const todas = [...mantidas, ...novas].sort((a, b) => a.mes.localeCompare(b.mes) || a.workflow_name.localeCompare(b.workflow_name) || a.email_name.localeCompare(b.email_name));
writeFileSync(ARQ, JSON.stringify(todas));
// ---- Vendas: negociacoes ganhas no RD CRM (nome, valor, vendedor). Exige o segredo RD_CRM_TOKEN. ----
// Atencao: o repositorio e publico, entao estes dados ficam publicos (decisao do dono do painel).
let resumoVendas = null;
if (process.env.RD_CRM_TOKEN) {
  try {
    const base = 'https://crm.rdstation.com/api/v1';
    const pegar = async (p, q) => {
      const u = new URL(base + p); u.searchParams.set('token', process.env.RD_CRM_TOKEN);
      for (const [k, v] of Object.entries(q)) u.searchParams.set(k, String(v));
      for (let t = 0; t < 6; t++) {
        await new Promise((r) => setTimeout(r, 400));
        const r = await fetch(u, { headers: { accept: 'application/json' } });
        if (r.status === 429 || r.status >= 500) { await new Promise((x) => setTimeout(x, 5000 * (t + 1))); continue; }
        if (!r.ok) throw new Error(p + ' HTTP ' + r.status);
        return r.json();
      }
      throw new Error(p + ' sem resposta');
    };
    const pp = await pegar('/deal_pipelines', { limit: 200 });
    const pipes = Array.isArray(pp) ? pp : pp.deal_pipelines || pp.data || [];
    const vistos = new Map();
    for (const p of pipes) {
      for (let pag = 1, ant = 0; pag <= 60; pag++) {
        const r = await pegar('/deals', { deal_pipeline_id: p._id || p.id, win: 'true', limit: 200, page: pag });
        const ds = Array.isArray(r) ? r : r.deals || r.data || [];
        if (!ds.length) break;
        for (const d of ds) if (d.win !== false) vistos.set(d._id || d.id, {
          id: d._id || d.id, nome: (d.name || '').trim(), valor: Number(d.amount_total ?? d.amount_unique ?? 0) || 0,
          vendedor: (d.user && d.user.name) || '', campanha: ((d.campaign && d.campaign.name) || '').trim(), funil: p.name,
          criado: (d.created_at || '').slice(0, 10), fechado: (d.closed_at || d.updated_at || '').slice(0, 10) });
        if (vistos.size === ant) break; ant = vistos.size;
        if (r.has_more === false) break;
      }
    }
    const v = [...vistos.values()].sort((a, b) => b.fechado.localeCompare(a.fechado));
    writeFileSync('data/vendas.json', JSON.stringify(v));
    resumoVendas = { vendas: v.length, valor: Math.round(v.reduce((x, y) => x + y.valor, 0)) };
    console.log('vendas:', JSON.stringify(resumoVendas));
  } catch (e) { console.log('Vendas nao atualizadas nesta rodada: ' + e.message); }
}

writeFileSync('data/status.json', JSON.stringify({ ok: true, em: new Date().toISOString(), linhas: todas.length,
  fluxos: new Set(todas.map((r) => r.workflow_name)).size, desde, ate: mesAtual, automacoes: resumoAut, crm: resumoCrm, vendas: resumoVendas }, null, 1));
console.log(`${todas.length} linhas, ${new Set(todas.map((r) => r.workflow_name)).size} fluxos (${desde} a ${mesAtual})`);
