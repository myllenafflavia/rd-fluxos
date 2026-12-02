# BI Fluxos · Grupo Digna

Painel de desempenho dos fluxos de automação do RD Station Marketing. Os dados são atualizados de hora em hora pelo GitHub Actions e o painel é publicado pelo GitHub Pages, no mesmo modelo do bi-digna.

## Como funciona

1. A ação **Sincronizar RD Marketing** (`.github/workflows/sync-rd-marketing.yml`) roda de hora em hora.
2. Ela executa `scripts/sync-rd-marketing.mjs`, que renova o token do RD e lê as estatísticas de e-mails de cada fluxo, mês a mês, e grava:
   - `data/fluxos_mensal.json`: uma linha por e-mail de fluxo e por mês;
   - `data/status.json`: o resultado da última sincronização.
3. O `index.html` lê esses arquivos e monta o painel, com filtro por nome do fluxo, período e fluxos marcados.

Nenhum dado de contato é gravado, só contagens por e-mail.

## Configuração (uma vez)

1. **Segredos:** em *Settings → Secrets and variables → Actions → New repository secret*, crie `RD_CLIENT_ID`, `RD_CLIENT_SECRET` e `RD_REFRESH_TOKEN` (do app criado em appstore.rdstation.com).
2. **Permissão de escrita:** em *Settings → Actions → General → Workflow permissions*, marque *Read and write permissions*.
3. **Primeira carga:** em *Actions → Sincronizar RD Marketing → Run workflow*.
4. **Publicação:** em *Settings → Pages*, escolha *Deploy from a branch*, branch `main`, pasta `/ (root)`.

`scripts/rd_auth.py` gera o `RD_REFRESH_TOKEN` a partir do código de autorização, caso seja preciso refazer o acesso.

Limite da API: só aparecem fluxos que enviaram e-mail no mês. Nunca versione tokens nem o client secret.
