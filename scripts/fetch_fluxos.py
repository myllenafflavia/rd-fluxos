"""Baixa estatisticas de e-mails de automacao do RD Station, mes a mes.

Uso: python3 scripts/fetch_fluxos.py [AAAA-MM inicial] [AAAA-MM final]
Le o token de .rd_token.json ou da variavel RD_ACCESS_TOKEN.
Escreve data/fluxos_mensal.csv (so aparecem fluxos que enviaram e-mail no mes).
"""
import calendar, csv, datetime, json, os, sys, urllib.request

def token():
    if os.environ.get("RD_ACCESS_TOKEN"):
        return os.environ["RD_ACCESS_TOKEN"]
    return json.load(open(".rd_token.json"))["access_token"]

today = datetime.date.today()
start = sys.argv[1] if len(sys.argv) > 1 else "2024-01"
end = sys.argv[2] if len(sys.argv) > 2 else today.strftime("%Y-%m")
y, m = map(int, start.split("-")); ye, me = map(int, end.split("-"))
COLS = ["mes", "workflow_name", "email_name", "workflow_id", "workflow_action_id", "created_at",
        "contacts_count", "count_processed", "email_delivered_count", "email_opened_unique_count",
        "email_clicked_unique_count", "email_dropped_count", "email_unsubscribed_count",
        "email_spam_reported_count", "email_bounced_unique_count",
        "email_hard_bounced_unique_count", "email_soft_bounced_unique_count"]
rows = []
while (y, m) <= (ye, me):
    first = datetime.date(y, m, 1)
    last = min(datetime.date(y, m, calendar.monthrange(y, m)[1]), today)
    url = ("https://api.rd.services/platform/analytics/workflow_emails_statistics"
           f"?start_date={first}&end_date={last}")
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token()})
    data = json.load(urllib.request.urlopen(req, timeout=90))
    for x in data.get("workflow_email_statistics", []):
        if x.get("count_processed", 0) > 0:
            x["mes"] = f"{y}-{m:02d}"
            x["workflow_name"] = x["workflow_name"].strip()
            rows.append(x)
    y, m = (y + 1, 1) if m == 12 else (y, m + 1)
os.makedirs("data", exist_ok=True)
with open("data/fluxos_mensal.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(COLS)
    for r in rows: w.writerow([r.get(c, "") for c in COLS])
print(len(rows), "linhas,", len({r['workflow_name'] for r in rows}), "fluxos")
