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
    if any(k in txt for k in ("lift", "elevator", "medgas", "gas medis", "oksigen", "oxygen", "vacuum", "boiler", "heat pump")):
        return "MEP & Gas Medis"
    return "Lainnya"


def extract_floor(path: str, name: str) -> str:
    txt = f"{path} {name}"
    m = re.search(r"(basement\s*\d*|b\d|ground|gf|lt\.?\s*\d+|lantai\s*\d+|\d+(?:st|nd|rd|th)\s*floor|roof\w*)", txt, re.IGNORECASE)
    return m.group(1).strip() if m else ""


class EwsClient:
    """Read-only Schneider EcoStruxure Web Services (EWS) SOAP client."""

    def __init__(self, url: str, username: str, password: str, verify_ssl: bool = False, timeout: int = 25):
        self.url = url.strip()
        self.timeout = timeout
        pwd_mgr = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        pwd_mgr.add_password(None, self.url, username, password)
        handlers = [
            urllib.request.HTTPDigestAuthHandler(pwd_mgr),
            urllib.request.HTTPBasicAuthHandler(pwd_mgr),
        ]
        if self.url.lower().startswith("https://") and not verify_ssl:
            ctx = ssl._create_unverified_context()
            handlers.append(urllib.request.HTTPSHandler(context=ctx))
        self.opener = urllib.request.build_opener(*handlers)

    def _soap_call(self, action: str, inner_xml: str) -> ET.Element:
        envelope = (
            '<?xml version="1.0" encoding="utf-8"?>'
            f'<s:Envelope xmlns:s="{SOAP_NS}">'
            f"<s:Body>{inner_xml}</s:Body>"
            "</s:Envelope>"
        ).encode("utf-8")
        headers = {
            "Content-Type": "text/xml; charset=utf-8",
            "SOAPAction": f'"{EWS_NS}/{action}"',
        }
        req = urllib.request.Request(self.url, data=envelope, headers=headers, method="POST")
        try:
            with self.opener.open(req, timeout=self.timeout) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as e:
            body = ""
            try:
                body = e.read().decode("utf-8", errors="ignore")[:300]
            except Exception:
                pass
            raise RuntimeError(f"EWS HTTP {e.code} pada {action}: {body or e.reason}") from e
        return ET.fromstring(raw)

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

    def get_container_items(self, container_ids: list) -> tuple:
        """Returns (sub_containers, value_items) from EWS GetContainerItems."""
        id_xml = "".join(f"<Id>{escape(str(cid))}</Id>" for cid in container_ids)
        body = (
            f'<GetContainerItemsRequest xmlns="{EWS_NS}">'
            f"<GetContainerItemsIds>{id_xml}</GetContainerItemsIds>"
            "</GetContainerItemsRequest>"
        )
        root = self._soap_call("GetContainerItems", body)
        containers = []
        value_items = []
        for el in root.iter():
            tag = self._local(el.tag)
            if tag == "ContainerItem":
                cid = self._find_text(el, "Id")
                cname = self._find_text(el, "Name") or cid
                if cid:
                    containers.append({"id": cid, "name": cname})
            elif tag == "ValueItem":
                vid = self._find_text(el, "Id")
                vname = self._find_text(el, "Name") or vid
                vunit = self._find_text(el, "Unit")
                if vid:
                    value_items.append({"id": vid, "name": vname, "unit": vunit})
        return containers, value_items

    def discover_all_points(self, root_ids: list, max_points: int = 2000, max_depth: int = 8) -> list:
        """Breadth-first traversal of EBO System Tree (read-only)."""
        visited = set()
        queue = [(rid, "", 0) for rid in (root_ids or ["/"])]
        discovered = {}

        while queue and len(discovered) < max_points:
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
                discovered[vid] = {
                    "id": vid,
                    "name": vi["name"],
                    "path": full_path,
                    "unit": vi.get("unit", ""),
                    "system": classify_system(full_path, vi["name"]),
                    "floor": extract_floor(full_path, vi["name"]),
                }
                if len(discovered) >= max_points:
                    break

            for sc in sub_containers:
                sc_id = sc["id"]
                if sc_id not in visited:
                    next_path = f"{parent_path}/{sc['name']}".strip("/") if parent_path else sc["name"]
                    queue.append((sc_id, next_path, depth + 1))

        return list(discovered.values())

    def get_values(self, point_ids: list, batch_size: int = 120) -> dict:
        """Batch-read values via EWS GetValues (read-only). Returns {id: (value, state)}."""
        out = {}
        for i in range(0, len(point_ids), batch_size):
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
                    vid = self._find_text(el, "Id")
                    val = self._find_text(el, "Value")
                    st = self._find_text(el, "State", "0")
                    if vid:
                        # EWS State: 0=Good, 1=Uncertain, 2=Forced, 3=Offline, 4=Error
                        status_str = "OK" if st in ("0", "Good", "") else ("OFFLINE" if st == "3" else "CHECK")
                        out[vid] = (val, status_str)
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
            log(f"  [info] GetAlarmEvents tidak aktif / dilewati: {err}")
            return []

        alarms = []
        for el in root.iter():
            if self._local(el.tag) == "AlarmEvent":
                state = self._find_text(el, "State", "ALARM")
                # EWS alarm states: 0=Normal, 1=Active, 2=Acknowledged, 3=Reset
                if state in ("0", "Normal", "3", "Reset"):
                    continue
                alarms.append({
                    "id": self._find_text(el, "ID") or f"al_{len(alarms)}",
                    "source": self._find_text(el, "SourceName") or self._find_text(el, "SourceID") or "BMS",
                    "message": self._find_text(el, "Message") or "Alarm BMS aktif",
                    "state": "ACTIVE" if state == "1" else ("ACK" if state == "2" else state),
                    "priority": int(self._find_text(el, "Priority", "0") or 0),
                    "timestamp": self._find_text(el, "TimeStampOccurrence") or datetime.datetime.now(datetime.timezone.utc).isoformat(),
                })
                if len(alarms) >= max_alarms:
                    break
        return alarms


def push_to_fms_webapp(gas_api_url: str, payload: dict, timeout: int = 30) -> dict:
    rpc_body = json.dumps({"fn": "pushBmsTelemetry", "args": [payload]}).encode("utf-8")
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
    client = EwsClient(
        cfg["ewsUrl"],
        cfg["ewsUsername"],
        cfg["ewsPassword"],
        verify_ssl=bool(cfg.get("verifySsl", False)),
    )
    log(f"Menghubungi EBO EWS ({cfg['ewsUrl']})...")
    ver = client.ping()
    log(f"Koneksi EBO berhasil: {ver}")
    root_ids = cfg.get("rootIds") or ["/"]
    max_pts = int(cfg.get("maxPoints", 2000))
    log(f"Memindai seluruh sistem secara READ-ONLY (maks {max_pts} point)...")
    points = client.discover_all_points(root_ids=root_ids, max_points=max_pts)
    with open(points_path, "w", encoding="utf-8") as f:
        json.dump(points, f, indent=2, ensure_ascii=False)
    by_sys = {}
    for p in points:
        by_sys[p["system"]] = by_sys.get(p["system"], 0) + 1
    log(f"Selesai! Ditemukan {len(points)} point -> disimpan ke {points_path}")
    for k, v in sorted(by_sys.items()):
        log(f"  - {k}: {v} point")


def run_sync_once(cfg: dict, points_path: str) -> None:
    if not os.path.exists(points_path):
        log("File bms_points.json belum ada — menjalankan scan otomatis terlebih dahulu...")
        run_discover(cfg, points_path)
    with open(points_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)
    if not catalog:
        log("Peringatan: daftar point kosong. Cek rootIds atau izin read-only akun EBO.")
        return

    client = EwsClient(
        cfg["ewsUrl"],
        cfg["ewsUsername"],
        cfg["ewsPassword"],
        verify_ssl=bool(cfg.get("verifySsl", False)),
    )
    ids = [p["id"] for p in catalog]
    vals = client.get_values(ids)
    alarms = client.get_active_alarms()

    enriched = []
    for p in catalog:
        val, st = vals.get(p["id"], ("", "OFFLINE"))
        enriched.append({
            "id": p["id"],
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
        "summary": build_summary(enriched, alarms),
        "points": enriched,
        "alarms": alarms,
    }
    res = push_to_fms_webapp(cfg["gasApiUrl"], payload)
    log(
        f"Terkirim ke Webapp FMS! {res.get('pointCount', len(enriched))} point, "
        f"{res.get('alarmCount', len(alarms))} alarm aktif."
    )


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
