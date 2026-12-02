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
const todas = [...mantidas, ...novas].sort((a, b) => a.mes.localeCompare(b.mes) || a.workflow_name.localeCompare(b.workflow_name) || a.email_name.localeCompare(b.email_name));
writeFileSync(ARQ, JSON.stringify(todas));
writeFileSync('data/status.json', JSON.stringify({ ok: true, em: new Date().toISOString(), linhas: todas.length,
  fluxos: new Set(todas.map((r) => r.workflow_name)).size, desde, ate: mesAtual }, null, 1));
console.log(`${todas.length} linhas, ${new Set(todas.map((r) => r.workflow_name)).size} fluxos (${desde} a ${mesAtual})`);
