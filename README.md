# rd-fluxos

Analise de desempenho dos fluxos de automacao do RD Station Marketing.

- `scripts/rd_auth.py`: troca o codigo OAuth por token (client id e secret vem de variaveis de ambiente).
- `scripts/fetch_fluxos.py`: baixa as estatisticas de e-mails por fluxo, mes a mes, para `data/fluxos_mensal.csv`.
- `data/`: dados baixados (repositorio privado).
- `dashboard/`: fonte do dashboard publicado no claude.ai.

Limite da API: so aparecem fluxos que enviaram e-mail no periodo.

Nunca versione tokens, client secret ou `.rd_token.json`.
