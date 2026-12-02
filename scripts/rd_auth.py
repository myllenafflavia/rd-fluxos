"""Troca o codigo de autorizacao do RD Station por access/refresh token.

Uso:
  RD_CLIENT_ID=... RD_CLIENT_SECRET=... python3 scripts/rd_auth.py <code>
Salva em .rd_token.json (ignorado pelo git). Para renovar sem novo codigo:
  python3 scripts/rd_auth.py --refresh
"""
import json, os, sys, urllib.request

TOKEN_FILE = ".rd_token.json"
URL = "https://api.rd.services/auth/token"

def post(payload):
    req = urllib.request.Request(URL, json.dumps(payload).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=60))

cid, secret = os.environ["RD_CLIENT_ID"], os.environ["RD_CLIENT_SECRET"]
if sys.argv[1] == "--refresh":
    old = json.load(open(TOKEN_FILE))
    res = post({"client_id": cid, "client_secret": secret, "refresh_token": old["refresh_token"]})
    res.setdefault("refresh_token", old["refresh_token"])
else:
    res = post({"client_id": cid, "client_secret": secret, "code": sys.argv[1]})
json.dump(res, open(TOKEN_FILE, "w"))
os.chmod(TOKEN_FILE, 0o600)
print("token salvo; expira em", res.get("expires_in"), "segundos")
