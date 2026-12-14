#!/usr/bin/env python3
"""
FMS MHKN — Schneider EcoStruxure Building Operation (EBO 2.0) Read-Only Bridge
=============================================================================
100% READ-ONLY: Hanya memanggil method baca EWS (GetWebServiceInformation,
GetContainerItems, GetValues, GetAlarmEvents). Tidak ada perintah tulis/kontrol.
Tanpa dependensi pip eksternal (hanya Python 3.8+ standard library).
"""

import argparse
import datetime
import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CONFIG_PATH = os.path.join(SCRIPT_DIR, "config.json")
DEFAULT_POINTS_PATH = os.path.join(SCRIPT_DIR, "bms_points.json")

EWS_NS = "http://www.schneider-electric.com/common/dataexchange/2011/05"
SOAP_NS = "http://schemas.xmlsoap.org/soap/envelope/"


def log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def load_config(path: str) -> dict:
    if not os.path.exists(path):
        raise FileNotFoundError(
            f"File konfigurasi tidak ditemukan: {path}\n"
            f"Salin config.example.json menjadi config.json lalu isi username, password EBO read-only, dan bmsToken."
        )
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)



SYSTEM_PRIORITY = [
    "Fire Alarm",
    "Chiller",
    "Electrical / PM2200",
    "HVAC / AHU",
    "Pompa & Tangki",
    "MEP & Gas Medis",
    "Lift / Elevator",
    "Lainnya",
]


def select_balanced(points: list, max_points: int) -> list:
    """Pilih point secara seimbang antar sistem.

    Tanpa ini, register PM2200 yang jumlahnya sangat banyak bisa menghabiskan
    kuota maxPoints lebih dulu sehingga Chiller, AHU/FCU, MEP, pompa, dan
    sistem lain tidak ikut terkirim. Round-robin per sistem memastikan semua
    sistem terwakili.
    """
    if max_points <= 0 or len(points) <= max_points:
        return points
    groups = {}
    for pt in points:
        groups.setdefault(pt.get("system") or "Lainnya", []).append(pt)
    ordered = [g for g in SYSTEM_PRIORITY if g in groups] + [g for g in groups if g not in SYSTEM_PRIORITY]
    selected = []
    idx = 0
    while len(selected) < max_points:
        progressed = False
        for sys_name in ordered:
            bucket = groups[sys_name]
            if idx < len(bucket):
                selected.append(bucket[idx])
                progressed = True
                if len(selected) >= max_points:
                    break
        if not progressed:
            break
        idx += 1
    return selected

def classify_system(path: str, name: str) -> str:
    txt = f"{path} {name}".lower()
    if any(k in txt for k in ("fire", "facp", "smoke", "sprinkler", "hydrant", "jockey")):
        return "Fire Alarm"
    if any(k in txt for k in ("chiller", "chwp", "cwp", "cooling tower", "ct-", "chw")):
        return "Chiller"
    if any(k in txt for k in ("pm2200", "pm22", "kwh", "mwh", "gwh", "e del", "e_del", "electrical", "panel", "putm", "putr", "lvmdp", "mdp", "ups", "genset", "power meter", "vavg", "iavg", "ptot")):
        return "Electrical / PM2200"
    if any(k in txt for k in ("ahu", "fcu", "hvac", "vrv", "vrf", "exhaust", "ef-", "fresh air", "faf", "suhu", "temp", "rh", "humidity")):
        return "HVAC / AHU"
    if any(k in txt for k in ("pump", "pompa", "gwt", "rooftank", "roof tank", "tank", "tangki", "solar", "bbm", "ipal", "sumpit", "water", "pdam", "ro ")):
        return "Pompa & Tangki"
    if any(k in txt for k in ("lift", "elevator", "eskalator", "escalator", "dumbwaiter")):
        return "Lift / Elevator"
    if any(k in txt for k in ("medgas", "gas medis", "oksigen", "oxygen", "vacuum", "boiler", "heat pump")):
        return "MEP & Gas Medis"
    return "Lainnya"


def extract_floor(path: str, name: str) -> str:
    txt = f"{path} {name}"
    m = re.search(r"(basement\s*\d*|b\d|ground|gf|lt\.?\s*\d+|lantai\s*\d+|\d+(?:st|nd|rd|th)\s*floor|roof\w*)", txt, re.IGNORECASE)
    return m.group(1).strip() if m else ""


class EwsClient:
    """Read-only Schneider EcoStruxure Web Services (EWS) SOAP client.
    Uses GET auth-challenge + pre-authenticated Digest/Basic POST to avoid
    EBO 2.0 TCP reset (WinError 10054) on unauthenticated POST bodies.
    """

    def __init__(self, url: str, username: str, password: str, verify_ssl: bool = False, timeout: int = 25):
        import base64
        import hashlib
        import http.client
        import urllib.parse

        self._base64 = base64
        self._hashlib = hashlib
        self._http_client = http.client
        self._urlparse = urllib.parse

        # Replace localhost with 127.0.0.1 to avoid Windows IPv6 ::1 resets on EBO 2.0
        self.url = re.sub(r"^(https?://)localhost\b", r"\g<1>127.0.0.1", url.strip(), flags=re.IGNORECASE)
        self.username = username
        self.password = password
        self.verify_ssl = verify_ssl
        self.timeout = timeout
        self._digest = None
        self._nc = 0
        self._basic = False

    def _open_conn(self, parsed):
        host = parsed.hostname or "127.0.0.1"
        if parsed.scheme.lower() == "https":
            port = parsed.port or 443
            ctx = ssl.create_default_context() if self.verify_ssl else ssl._create_unverified_context()
            return self._http_client.HTTPSConnection(host, port, timeout=self.timeout, context=ctx)
        port = parsed.port or 80
        return self._http_client.HTTPConnection(host, port, timeout=self.timeout)

    def _parse_www_auth(self, header: str) -> None:
        h = (header or "").strip()
        if h.lower().startswith("digest "):
            params = {}
            for m in re.finditer(r'([a-zA-Z0-9_-]+)=(?:"([^"]*)"|([^,\s]+))', h[7:]):
                params[m.group(1).lower()] = m.group(2) if m.group(2) is not None else m.group(3)
            self._digest = params
            self._nc = 0
            self._basic = False
        elif h.lower().startswith("basic"):
            self._basic = True
            self._digest = None

    def _build_auth_header(self, method: str, path: str) -> str:
        if self._basic:
            raw = f"{self.username}:{self.password}".encode("utf-8")
            return "Basic " + self._base64.b64encode(raw).decode("ascii")
        if not self._digest:
            return ""
        d = self._digest
        realm = d.get("realm", "")
        nonce = d.get("nonce", "")
        qop_raw = d.get("qop", "")
        opaque = d.get("opaque", "")
        algo = d.get("algorithm", "MD5").upper()

        def H(s: str) -> str:
            if algo.startswith("SHA-256"):
                return self._hashlib.sha256(s.encode("utf-8")).hexdigest()
            return self._hashlib.md5(s.encode("utf-8")).hexdigest()

        ha1 = H(f"{self.username}:{realm}:{self.password}")
        ha2 = H(f"{method}:{path}")
        self._nc += 1
        nc_str = f"{self._nc:08x}"
        cnonce = self._hashlib.md5(f"{time.time()}-{self._nc}".encode("utf-8")).hexdigest()[:16]

        qop = "auth" if "auth" in qop_raw.split(",") else ""
        if qop:
            resp = H(f"{ha1}:{nonce}:{nc_str}:{cnonce}:{qop}:{ha2}")
            parts = [
                f'username="{self.username}"',
                f'realm="{realm}"',
                f'nonce="{nonce}"',
                f'uri="{path}"',
                f'qop={qop}',
                f'nc={nc_str}',
                f'cnonce="{cnonce}"',
                f'response="{resp}"',
            ]
        else:
            resp = H(f"{ha1}:{nonce}:{ha2}")
            parts = [
                f'username="{self.username}"',
                f'realm="{realm}"',
                f'nonce="{nonce}"',
                f'uri="{path}"',
                f'response="{resp}"',
            ]
        if opaque:
            parts.append(f'opaque="{opaque}"')
        if algo and algo != "MD5":
            parts.append(f"algorithm={algo}")
        return "Digest " + ", ".join(parts)

    def _prime_auth(self, parsed, path: str) -> None:
        conn = self._open_conn(parsed)
        try:
            conn.request("GET", path, headers={"Host": parsed.netloc, "Connection": "close"})
            resp = conn.getresponse()
            resp.read()
            www = resp.getheader("WWW-Authenticate") or ""
            if www:
                self._parse_www_auth(www)
        finally:
            conn.close()

    def _soap_call_curl(self, action: str, envelope: bytes) -> ET.Element:
        import subprocess
        cmd = [
            "curl",
            "-sS",
            "-k",
            "--digest",
            "-u",
            f"{self.username}:{self.password}",
            "-X",
            "POST",
            "-H",
            "Content-Type: text/xml; charset=utf-8",
            "-H",
            f'SOAPAction: "{EWS_NS}/{action}"',
            "--data-binary",
            "@-",
            "-w",
            "\n__HTTP_CODE__:%{http_code}",
            self.url,
        ]
        proc = subprocess.run(cmd, input=envelope, capture_output=True, timeout=self.timeout)
        out = proc.stdout.decode("utf-8", errors="ignore")
        code = 0
        if "__HTTP_CODE__:" in out:
            body_part, code_part = out.rsplit("__HTTP_CODE__:", 1)
            out = body_part.strip()
            try:
                code = int(code_part.strip())
            except ValueError:
                code = 0
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(f"EWS curl error pada {action}: {err or out[:200]}")
        if code < 200 or code >= 300:
            raise RuntimeError(f"EWS HTTP {code} pada {action}: {out[:300]}")
        return ET.fromstring(out.encode("utf-8"))

    def _soap_call(self, action: str, inner_xml: str) -> ET.Element:
        parsed = self._urlparse.urlparse(self.url)
        path = parsed.path or "/EcoStruxure/DataExchange"
        if parsed.query:
            path += "?" + parsed.query

        envelope = (
            '<?xml version="1.0" encoding="utf-8"?>'
            f'<s:Envelope xmlns:s="{SOAP_NS}">'
            f"<s:Body>{inner_xml}</s:Body>"
            "</s:Envelope>"
        ).encode("utf-8")

        last_err = None
        for attempt in range(3):
            try:
                if not self._digest and not self._basic:
                    self._prime_auth(parsed, path)

                headers = {
                    "Host": parsed.netloc,
                    "Content-Type": "text/xml; charset=utf-8",
                    "Content-Length": str(len(envelope)),
                    "SOAPAction": f'"{EWS_NS}/{action}"',
                    "Connection": "close",
                }
                auth_val = self._build_auth_header("POST", path)
                if auth_val:
                    headers["Authorization"] = auth_val

                conn = self._open_conn(parsed)
                try:
                    conn.request("POST", path, body=envelope, headers=headers)
                    resp = conn.getresponse()
                    raw = resp.read()
                    code = resp.status
                    www = resp.getheader("WWW-Authenticate") or ""
                finally:
                    conn.close()

                if code == 401:
                    self._digest = None
                    if www:
                        self._parse_www_auth(www)
                    else:
                        self._prime_auth(parsed, path)
                    time.sleep(0.25 * (attempt + 1))
                    continue
                if code < 200 or code >= 300:
                    txt = raw.decode("utf-8", errors="ignore")[:300]
                    raise RuntimeError(f"EWS HTTP {code} pada {action}: {txt}")
                return ET.fromstring(raw)
            except (ConnectionResetError, OSError) as err:
                last_err = err
                self._digest = None
                time.sleep(0.35 * (attempt + 1))
                continue

        try:
            return self._soap_call_curl(action, envelope)
        except Exception as curl_err:
            raise RuntimeError(f"{curl_err} (http retry: {last_err})")

    @staticmethod
    def _local(tag: str) -> str:
        return tag.split("}", 1)[-1] if "}" in tag else tag

    def _find_text(self, elem: ET.Element, local_name: str, default: str = "") -> str:
        for child in elem:
            if self._local(child.tag) == local_name and child.text is not None:
                return child.text.strip()
        return default

    def ping(self) -> str:
        body = f'<GetWebServiceInformationRequest xmlns="{EWS_NS}" />'
        root = self._soap_call("GetWebServiceInformation", body)
        for el in root.iter():
            if self._local(el.tag) == "GetWebServiceInformationVersion":
                maj = self._find_text(el, "MajorVersion", "1")
                minv = self._find_text(el, "MinorVersion", "2")
                return f"EWS v{maj}.{minv}"
        return "EWS OK"

    def _find_text_ci(self, elem: ET.Element, local_names: tuple, default: str = "") -> str:
        targets = tuple(n.lower() for n in local_names)
        for child in elem:
            if self._local(child.tag).lower() in targets and child.text is not None:
                return child.text.strip()
        return default

    def get_container_items(self, container_ids: list, debug_if_empty: bool = False) -> tuple:
        """Returns (sub_containers, value_items) from EWS GetContainerItems."""
        if container_ids:
            id_xml = "".join(f"<Id>{escape(str(cid))}</Id>" for cid in container_ids)
        else:
            # EWS v1.2 standard: empty <Id></Id> returns the root container(s)
            id_xml = "<Id></Id>"
        body = (
            f'<GetContainerItemsRequest xmlns="{EWS_NS}">'
            f"<GetContainerItemsIds>{id_xml}</GetContainerItemsIds>"
            "</GetContainerItemsRequest>"
        )
        root = self._soap_call("GetContainerItems", body)
        containers = []
        value_items = []
        seen_c = set()
        seen_v = set()
        for el in root.iter():
            tag_low = self._local(el.tag).lower()
            if "containeritem" in tag_low and not tag_low.endswith("items") and not tag_low.endswith("ids") and not tag_low.endswith("request") and not tag_low.endswith("response"):
                cid = self._find_text_ci(el, ("Id",))
                cname = self._find_text_ci(el, ("Name",)) or cid
                if cid and cid not in seen_c:
                    seen_c.add(cid)
                    containers.append({"id": cid, "name": cname})
            elif "valueitem" in tag_low and not tag_low.endswith("items"):
                vid = self._find_text_ci(el, ("Id",))
                vname = self._find_text_ci(el, ("Name",)) or vid
                vunit = self._find_text_ci(el, ("Unit",))
                if vid and vid not in seen_v:
                    seen_v.add(vid)
                    value_items.append({"id": vid, "name": vname, "unit": vunit})
        if debug_if_empty and not containers and not value_items:
            raw_xml = ET.tostring(root, encoding="unicode")
            log(f"  [DEBUG XML] {raw_xml[:900]}")
        return containers, value_items

    def discover_all_points(self, root_ids: list, max_points: int = 20000, max_depth: int = 16) -> list:
        """Breadth-first traversal of EBO System Tree (read-only). Set max_points<=0 for unlimited."""
        visited = set()
        queue = []
        discovered = {}
        unlimited = max_points <= 0

        # If default ["/"] or empty, query EWS v1.2 root first (<Id></Id>)
        if not root_ids or root_ids == ["/"]:
            try:
                root_c, root_v = self.get_container_items([], debug_if_empty=True)
                log(f"  Root EWS ditemukan: {len(root_c)} folder, {len(root_v)} point langsung")
                for rc in root_c:
                    log(f"    -> Folder root: {rc['name']} ({rc['id']})")
                    queue.append((rc["id"], rc["name"], 1))
                for vi in root_v:
                    vid = vi["id"]
                    discovered[vid] = {
                        "id": vid,
                        "name": vi["name"],
                        "path": vi["name"],
                        "unit": vi.get("unit", ""),
                        "system": classify_system(vi["name"], vi["name"]),
                        "floor": extract_floor(vi["name"], vi["name"]),
                    }
            except Exception as err:
                log(f"  [info] Root kosong gagal ({err}), mencoba fallback...")
            if not queue and not discovered:
                for fb in ("01/", "/MHKN", "00/"):
                    queue.append((fb, "", 0))
        else:
            queue = [(rid, "", 0) for rid in root_ids]

        collect_cap = 0 if unlimited else max_points * 3
        while queue and (unlimited or len(discovered) < collect_cap):
            cid, parent_path, depth = queue.pop(0)
            if cid in visited or depth > max_depth:
                continue
            visited.add(cid)
            try:
                sub_containers, val_items = self.get_container_items([cid])
            except Exception as err:
                log(f"  [skip] Container {cid}: {err}")
                continue

            for vi in val_items:
                vid = vi["id"]
                if vid in discovered:
                    continue
                full_path = f"{parent_path}/{vi['name']}".strip("/") if parent_path else vid
                # Skip EBO internal server & BACnet/Modbus controller metadata (keep real field sensors & meters)
                if "/system/" in f"/{full_path.lower()}/" or re.search(
                    r"(configdbsize|filedbsize|fbpengine|ipdnsaddress|ipaddress|ipgateway|ipsubnet|hostname|macaddress|datetime|localtime|localdate|utctime|utcoffset|daylightsavings|timezone|uptime|buildnumber|watchdog|dayofweek|maxapdulength|applicationrevision|applicationversion|databaserevision|devicechanged|firmwarerevision|protocolversion|protocolrevision|protocolservices|objectlist|vendoridentifier|vendorname|modelname|segmentationsupported|apdutimeout|numberofapduretries|maxsegments|reliability|eventstate|outofservice|statusflags|covincrement|notifytype|timedelay|notificationclass|activecovsubscriptions|restartnotification|lastrestartreason|systemstatus|backupfailure|configurationfiles|structuredobjectlist|modbusaddress|slaveid|baudrate|parity|stopbits|-online)$",
                    vi["name"],
                    re.IGNORECASE,
                ):
                    continue
                raw_unit = str(vi.get("unit", "") or "").strip()
                clean_u = "" if raw_unit.lower() in ("none", "no-units", "null") else raw_unit
                discovered[vid] = {
                    "id": vid,
                    "name": vi["name"],
                    "path": full_path,
                    "unit": clean_u,
                    "system": classify_system(full_path, vi["name"]),
                    "floor": extract_floor(full_path, vi["name"]),
                }
                if not unlimited and len(discovered) >= collect_cap:
                    break

            for sc in sub_containers:
                sc_id = sc["id"]
                sc_name_low = str(sc.get("name", "")).strip().lower()
                # Skip EBO internal System / Graphic / Trend Log folders to focus on real IO Bus & Modbus equipment
                if sc_name_low in ("system", "graphic", "trend log", "trendlog", "backup and restore", "domains"):
                    continue
                if sc_id not in visited:
                    next_path = f"{parent_path}/{sc['name']}".strip("/") if parent_path else sc["name"]
                    if depth <= 2:
                        log(f"    [folder] {next_path} ({sc_id})")
                    queue.append((sc_id, next_path, depth + 1))

        return select_balanced(list(discovered.values()), 0 if unlimited else max_points)

    def get_values(self, point_ids: list, batch_size: int = 80) -> dict:
        """Batch-read values via EWS GetValues (read-only). Returns {id: (value, state)}."""
        out = {}
        total = len(point_ids)
        for i in range(0, total, batch_size):
            chunk = point_ids[i : i + batch_size]
            id_xml = "".join(f"<Id>{escape(str(pid))}</Id>" for pid in chunk)
            body = (
                f'<GetValuesRequest xmlns="{EWS_NS}">'
                f"<GetValuesIds>{id_xml}</GetValuesIds>"
                "</GetValuesRequest>"
            )
            try:
                root = self._soap_call("GetValues", body)
            except Exception as err:
                log(f"  [warn] GetValues batch {i}-{i+len(chunk)}: {err}")
                continue
            for el in root.iter():
                if self._local(el.tag) == "ValueItem":
                    vid = self._find_text_ci(el, ("Id",))
                    val = self._find_text_ci(el, ("Value",))
                    st = self._find_text_ci(el, ("State",), "0")
                    if vid:
                        status_str = "OK" if st in ("0", "Good", "") else ("OFFLINE" if st == "3" else "CHECK")
                        out[vid] = (val, status_str)
            if total > batch_size and (i + batch_size) % 400 < batch_size:
                log(f"  ... membaca {min(i + batch_size, total)}/{total} point")
            time.sleep(0.05)
        return out

    def get_active_alarms(self, max_alarms: int = 50) -> list:
        """Read active alarm events via EWS GetAlarmEvents (read-only)."""
        body = (
            f'<GetAlarmEventsRequest xmlns="{EWS_NS}">'
            "<GetAlarmEventsParameter>"
            "<PriorityFrom>0</PriorityFrom>"
            "<PriorityTo>999</PriorityTo>"
            "</GetAlarmEventsParameter>"
            "</GetAlarmEventsRequest>"
        )
        try:
            root = self._soap_call("GetAlarmEvents", body)
        except Exception as err:
            log(f"  [info] GetAlarmEvents dilewati: {err}")
            return []

        alarms = []
        for el in root.iter():
            if self._local(el.tag) == "AlarmEvent":
                state = self._find_text_ci(el, ("State",), "ALARM")
                if state in ("0", "Normal", "3", "Reset"):
                    continue
                alarms.append({
                    "id": self._find_text_ci(el, ("ID", "Id")) or f"al_{len(alarms)}",
                    "source": self._find_text_ci(el, ("SourceName", "SourceID")) or "BMS",
                    "message": self._find_text_ci(el, ("Message",)) or "Alarm BMS aktif",
                    "state": "ACTIVE" if state == "1" else ("ACK" if state == "2" else state),
                    "priority": int(self._find_text_ci(el, ("Priority",), "0") or 0),
                    "timestamp": self._find_text_ci(el, ("TimeStampOccurrence",)) or datetime.datetime.now(datetime.timezone.utc).isoformat(),
                })
                if len(alarms) >= max_alarms:
                    break
        return alarms


def get_ews_servers(cfg: dict) -> list:
    """Return list of EWS server targets (supports multi-DDC ewsServers or single ewsUrl)."""
    servers = cfg.get("ewsServers")
    if isinstance(servers, list) and servers:
        out = []
        for idx, srv in enumerate(servers):
            if not isinstance(srv, dict) or not srv.get("url"):
                continue
            out.append({
                "name": str(srv.get("name") or f"DDC_{idx+1}").strip(),
                "url": str(srv["url"]).strip(),
                "username": str(srv.get("username") or cfg.get("ewsUsername") or ""),
                "password": str(srv.get("password") or cfg.get("ewsPassword") or ""),
                "rootIds": srv.get("rootIds") or cfg.get("rootIds") or ["/"],
            })
        if out:
            return out
    return [{
        "name": str(cfg.get("hostLabel") or "MHKN").strip(),
        "url": str(cfg["ewsUrl"]).strip(),
        "username": str(cfg["ewsUsername"]),
        "password": str(cfg["ewsPassword"]),
        "rootIds": cfg.get("rootIds") or ["/"],
    }]


def push_to_fms_webapp(gas_api_url: str, payload: dict, timeout: int = 90) -> dict:
    rpc_body = json.dumps({"rpc": True, "fn": "pushBmsTelemetry", "args": [payload]}).encode("utf-8")
    req = urllib.request.Request(
        gas_api_url,
        data=rpc_body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="ignore")
    parsed = json.loads(raw or "{}")
    if not parsed.get("ok"):
        raise RuntimeError(parsed.get("error") or f"GAS menolak payload: {raw[:200]}")
    return parsed.get("result") or parsed


def build_summary(points: list, alarms: list) -> dict:
    fire_alarm = "NORMAL"
    total_kw = 0.0
    for pt in points:
        low_name = f"{pt.get('path', '')} {pt.get('name', '')}".lower()
        val_str = str(pt.get("value", "")).strip()
        unit = str(pt.get("unit", "")).strip().lower()
        if "fire" in low_name and "alarm" in low_name:
            if val_str and val_str.lower() not in ("0", "false", "normal", "ok", "off"):
                fire_alarm = f"ALARM ({val_str})"
        if unit == "kw" or ("ptot" in low_name and "kw" in (unit or low_name)):
            try:
                v = float(val_str.replace(",", "."))
                if 0 < v < 50000:
                    total_kw += v
            except ValueError:
                pass
    return {
        "fireAlarm": fire_alarm,
        "totalPowerKw": round(total_kw, 2),
        "totalPoints": len(points),
        "activeAlarms": len(alarms),
    }


def run_discover(cfg: dict, points_path: str) -> None:
    servers = get_ews_servers(cfg)
    raw_max = cfg.get("maxPoints", 20000)
    max_pts = int(raw_max) if raw_max is not None else 20000
    max_depth = int(cfg.get("maxDepth", 16))
    unlimited = max_pts <= 0
    all_points = []

    for srv in servers:
        remaining = 0 if unlimited else max(0, max_pts - len(all_points))
        if not unlimited and remaining == 0:
            break
        log(f"Menghubungi [{srv['name']}] ({srv['url']})...")
        client = EwsClient(
            srv["url"],
            srv["username"],
            srv["password"],
            verify_ssl=bool(cfg.get("verifySsl", False)),
        )
        try:
            ver = client.ping()
            log(f"  Koneksi [{srv['name']}] berhasil: {ver}")
            pts = client.discover_all_points(root_ids=srv["rootIds"], max_points=remaining, max_depth=max_depth)
            for p in pts:
                p["serverUrl"] = srv["url"]
                p["serverName"] = srv["name"]
                if not p.get("floor"):
                    p["floor"] = extract_floor(srv["name"], p.get("path", ""))
                if p.get("system") == "Lainnya":
                    p["system"] = classify_system(f"{srv['name']} {p.get('path', '')}", p.get("name", ""))
                all_points.append(p)
            log(f"  [{srv['name']}] selesai: {len(pts)} point peralatan ditemukan.")
        except Exception as err:
            log(f"  [ERROR] [{srv['name']}]: {err}")

    if not unlimited:
        all_points = select_balanced(all_points, max_pts)
    with open(points_path, "w", encoding="utf-8") as f:
        json.dump(all_points, f, indent=2, ensure_ascii=False)
    by_sys = {}
    for p in all_points:
        by_sys[p["system"]] = by_sys.get(p["system"], 0) + 1
    log(f"TOTAL Selesai! Ditemukan {len(all_points)} point peralatan -> disimpan ke {points_path}")
    for k, v in sorted(by_sys.items()):
        log(f"  - {k}: {v} point")


def run_sync_once(cfg: dict, points_path: str) -> None:
    if not os.path.exists(points_path):
        log("File bms_points.json belum ada — menjalankan scan otomatis terlebih dahulu...")
        run_discover(cfg, points_path)
    with open(points_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)
    if not catalog:
        log("Peringatan: daftar point kosong. Jalankan 1-scan-semua-point.bat dulu.")
        return

    servers_by_url = {s["url"]: s for s in get_ews_servers(cfg)}
    default_srv = get_ews_servers(cfg)[0]

    # Group points by serverUrl so each DDC is queried in batches
    grouped = {}
    for p in catalog:
        u = p.get("serverUrl") or default_srv["url"]
        grouped.setdefault(u, []).append(p)

    enriched = []
    all_alarms = []
    for url, pts in grouped.items():
        srv = servers_by_url.get(url, default_srv)
        client = EwsClient(
            url,
            srv["username"],
            srv["password"],
            verify_ssl=bool(cfg.get("verifySsl", False)),
        )
        try:
            vals = client.get_values([p["id"] for p in pts])
            al = client.get_active_alarms(max_alarms=200)
            all_alarms.extend(al)
        except Exception as err:
            log(f"  [warn] Gagal baca [{srv['name']}]: {err}")
            vals = {}
        for p in pts:
            val, st = vals.get(p["id"], ("", "OFFLINE"))
            enriched.append({
                "id": f"{p.get('serverName', '')}:{p['id']}" if len(grouped) > 1 else p["id"],
                "name": p["name"],
                "path": p.get("path", ""),
                "system": p.get("system", "Lainnya"),
                "floor": p.get("floor", ""),
                "value": val,
                "unit": p.get("unit", ""),
                "status": st,
            })

    payload = {
        "token": cfg["bmsToken"],
        "host": cfg.get("hostLabel") or "MHKN-EBO-localhost",
        "summary": build_summary(enriched, all_alarms),
        "points": enriched,
        "alarms": all_alarms[:500],
    }
    res = push_to_fms_webapp(cfg["gasApiUrl"], payload)
    by_sys = {}
    for pt in enriched:
        by_sys[pt["system"]] = by_sys.get(pt["system"], 0) + 1
    log(
        f"Terkirim ke Webapp FMS! {res.get('pointCount', len(enriched))} point, "
        f"{res.get('alarmCount', len(all_alarms))} alarm aktif."
    )
    for sys_name in SYSTEM_PRIORITY:
        if sys_name in by_sys:
            log(f"  - {sys_name}: {by_sys[sys_name]} point")


def main() -> None:
    parser = argparse.ArgumentParser(description="FMS MHKN EcoStruxure BMS Read-Only Bridge")
    parser.add_argument("--config", default=DEFAULT_CONFIG_PATH, help="Path ke config.json")
    parser.add_argument("--points", default=DEFAULT_POINTS_PATH, help="Path ke bms_points.json")
    parser.add_argument("--discover", action="store_true", help="Scan ulang semua point EBO")
    parser.add_argument("--once", action="store_true", help="Kirim data sekali lalu keluar")
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.discover:
        run_discover(cfg, args.points)
        return
    if args.once:
        run_sync_once(cfg, args.points)
        return

    interval = max(30, int(cfg.get("intervalSeconds", 120)))
    log(f"FMS BMS Bridge (100% READ-ONLY) dimulai — interval setiap {interval} detik. Tekan Ctrl+C untuk berhenti.")
    while True:
        try:
            run_sync_once(cfg, args.points)
        except KeyboardInterrupt:
            log("Dihentikan oleh pengguna.")
            break
        except Exception as err:
            log(f"[ERROR] {err}")
        try:
            time.sleep(interval)
        except KeyboardInterrupt:
            log("Dihentikan oleh pengguna.")
            break


if __name__ == "__main__":
    main()
