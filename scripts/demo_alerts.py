#!/usr/bin/env python3
"""Fallas SINTÉTICAS para que salten las alertas y las notificaciones en una demo.

Hace dos cosas, todo por la API pública (sin tocar la base):

1. Crea o reactiva tres reglas de umbral en la aplicación de demo
   (`POST /alerts/config`, con un usuario Admin):

     - TTFB p95 >= 1500 ms en 5 min          → high      (Telegram)
     - AVAILABILITY promedio <= 0,9 en 5 min → critical  (Telegram)
     - JS_EXCEPTION_RATE >= 1 por sesión     → high      (Telegram)

   `critical`/`high` van a Telegram y `medium`/`low` a email (routing por
   defecto de intellops-comms). Con `--severity` se fuerza otra para todas.

2. Manda durante `--minutes` minutos telemetría que rompe esas reglas, por
   la misma ingesta que el agente RUM y la sonda:
     - eventos RUM con TTFB de 2-6 s,
     - corridas de la sonda caídas (AVAILABILITY 0, HTTP 503 / timeout),
     - sesiones nuevas con 2-4 excepciones JS cada una.

El motor de reglas evalúa cada 60 s y comms hace polling de las alertas
Pending: la primera notificación suele llegar entre 1 y 3 minutos después de
arrancar. Cada regla tiene un cooldown (`--cooldown`, 10 min por defecto), así
que no vuelve a notificar en ese lapso aunque la falla siga.

Usalo SOLO sobre la aplicación de demo: las reglas y las alertas que crea son
reales y el canal configurado (Telegram/email) las recibe. Cada métrica lleva
`metadata.source = "demo_alerts"`.

Uso (en la VM; sólo biblioteca estándar):

    DEMO_API_KEY=ilp_... ADMIN_EMAIL=... ADMIN_PASSWORD=... \\
        python3 scripts/demo_alerts.py --app-name "Demo"

    # sólo crear/actualizar las reglas, sin mandar fallas
    ... python3 scripts/demo_alerts.py --app-name "Demo" --rules-only

    # al terminar la demo: desactivar las reglas
    ... python3 scripts/demo_alerts.py --app-name "Demo" --disable-rules
"""

import argparse
import json
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

SOURCE = "demo_alerts"
SCHEMA_VERSION = "1.0"
ART = timezone(timedelta(hours=-3))
PAGES = ("/", "/inscripciones", "/noticias", "/contacto", "/aulas", "/login")
ERRORS = (
    ("TypeError", "Cannot read properties of undefined (reading 'items')"),
    ("ReferenceError", "inscripcion is not defined"),
    ("UnhandledRejection", "Failed to fetch /api/aulas: 503 Service Unavailable"),
    ("RangeError", "Maximum call stack size exceeded"),
)

# (métrica, comparación, umbral, min_samples, severidad por defecto)
RULES = (
    ("TTFB", "gt", 1500.0, 5, "high"),
    ("AVAILABILITY", "lt", 0.9, 3, "critical"),
    ("JS_EXCEPTION_RATE", "gt", 1.0, 3, "high"),
)


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Api:
    """Cliente mínimo: JSON in/out, sale con un mensaje claro ante un error."""

    def __init__(self, base: str):
        self.base = base.rstrip("/")

    def call(self, method: str, path: str, *, body=None, headers=None, attempts: int = 5):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        url = f"{self.base}{path}"
        for attempt in range(1, attempts + 1):
            request = urllib.request.Request(url, data=data, method=method, headers={
                "Content-Type": "application/json", **(headers or {})})
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    raw = response.read()
                return json.loads(raw) if raw else None
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", "replace")[:300]
                if exc.code == 503 and attempt < attempts:  # queue_full: backpressure
                    time.sleep(attempt)
                    continue
                sys.exit(f"✗ {method} {path} → HTTP {exc.code}: {detail}")
            except urllib.error.URLError as exc:
                sys.exit(f"✗ no se pudo conectar a {url}: {exc.reason}")
        return None


def login(api: Api, email: str, password: str) -> dict:
    token = api.call("POST", "/auth/login", body={"email": email, "password": password})["access_token"]
    return {"Authorization": f"Bearer {token}"}


def resolve_app(api: Api, auth: dict, app_id: str | None, app_name: str | None) -> tuple[str, str]:
    apps = api.call("GET", "/applications", headers=auth)
    if app_id:
        match = [a for a in apps if a["app_id"] == app_id]
    else:
        match = [a for a in apps if app_name.lower() in a["name"].lower()]
    if len(match) != 1:
        names = ", ".join(f"{a['name']} ({a['app_id']})" for a in (match or apps))
        sys.exit(f"✗ se esperaba una sola aplicación y hubo {len(match)}. Candidatas: {names}. "
                 "Afiná --app-name o pasá --app-id.")
    return match[0]["app_id"], match[0]["name"]


def upsert_rules(api: Api, auth: dict, app_id: str, args, active: bool) -> None:
    catalog = api.call("GET", f"/metrics/list?application_id={urllib.parse.quote(app_id)}", headers=auth)
    ids = {m["name"]: m["metric_type_id"] for m in catalog}
    for name, comparison, threshold, min_samples, severity in RULES:
        if name not in ids:
            print(f"  ! {name} no está en el catálogo de métricas: se saltea")
            continue
        rule = api.call("POST", "/alerts/config", headers=auth, body={
            "application_id": app_id,
            "metric_type_id": ids[name],
            "comparison": comparison,
            "threshold": threshold,
            "window_minutes": args.window,
            "min_samples": min_samples,
            "cooldown_minutes": args.cooldown,
            "severity": args.severity or severity,
            "is_active": active,
        })
        state = "activa" if rule["is_active"] else "desactivada"
        sign = ">=" if comparison == "gt" else "<="
        print(f"  ✓ {name} {sign} {threshold:g} · {rule['severity']} · {state}")


class Faults:
    """Arma los lotes que rompen las reglas."""

    def __init__(self, site: str):
        self.rng = random.Random()
        self.site = site.rstrip("/")
        self.probe_session = str(uuid.uuid5(uuid.NAMESPACE_URL, f"demo-probe:{self.site}"))

    def page(self) -> str:
        return f"{self.site}{self.rng.choice(PAGES)}"

    def slow_rum(self, moment: datetime, session_id: str) -> dict:
        page = self.page()
        ttfb = self.rng.uniform(2000, 6000)

        def metric(type_: str, value: float) -> dict:
            return {"type": type_, "value": round(value, 1), "unit": "ms", "page_url": page,
                    "metadata": {"source": SOURCE}}

        return {
            "schema_version": SCHEMA_VERSION,
            "timestamp": iso(moment),
            "session_id": session_id,
            "metrics": [metric("TTFB", ttfb), metric("FCP", ttfb + self.rng.uniform(1500, 4000)),
                        metric("XHR_LATENCY", self.rng.uniform(1500, 5000))],
            "metadata": {"user_agent": "Mozilla/5.0 (demo-alerts)"},
        }

    def probe_down(self, moment: datetime) -> dict:
        timeout = self.rng.random() < 0.4
        meta = {"http_status": None if timeout else 503, "probe_target": f"{self.site}/health",
                "outcome": "timeout" if timeout else "http_error",
                "latency_ms": None if timeout else round(self.rng.uniform(20, 60), 3), "source": SOURCE}
        return {
            "schema_version": SCHEMA_VERSION,
            "timestamp": iso(moment),
            "session_id": self.probe_session,
            "metrics": [{"type": "AVAILABILITY", "value": 0, "unit": "count", "metadata": meta}],
        }

    def exceptions(self, moment: datetime, session_id: str) -> list[dict]:
        events = []
        for _ in range(self.rng.randint(2, 4)):
            error_type, message = self.rng.choice(ERRORS)
            events.append({
                "schema_version": SCHEMA_VERSION,
                "error_type": error_type,
                "message": message,
                "stack_trace": f"{error_type}: {message}\n    at app.js:1:1 (demo-alerts)",
                "session_id": session_id,
                "timestamp": iso(moment + timedelta(milliseconds=self.rng.randint(1, 900))),
            })
        return events


def send_faults(api: Api, key: dict, args) -> None:
    faults = Faults(args.site)
    end = time.monotonic() + args.minutes * 60
    print(f"→ mandando fallas cada {args.interval:g} s durante {args.minutes:g} min — Ctrl+C para cortar")
    try:
        while time.monotonic() < end:
            now = datetime.now(timezone.utc)
            metrics, exceptions = [], []
            for _ in range(3):  # sesiones nuevas: cuentan para la tasa de excepciones
                session_id = str(uuid.uuid4())
                metrics.append(faults.slow_rum(now, session_id))
                exceptions += faults.exceptions(now, session_id)
            metrics.append(faults.probe_down(now))  # sonda caída en cada lote: junta muestras rápido
            # Métricas primero: la excepción referencia una sesión que ya existe.
            rejected = []
            for path, events in (("/telemetry/metrics", metrics), ("/telemetry/exceptions", exceptions)):
                reply = api.call("POST", path, headers=key, body={"schema_version": SCHEMA_VERSION, "events": events})
                rejected += [r.get("reason", "?") for r in (reply or {}).get("rejected", [])]
            note = f"  ✗ rechazados: {sorted(set(rejected))}" if rejected else ""
            print(f"  {now.astimezone(ART):%H:%M:%S} +{len(metrics)} eventos, +{len(exceptions)} excepciones{note}")
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print()
    print("✓ fin. Revisá las alertas en el panel; la notificación llega cuando comms las despacha.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--api-url", default=os.environ.get("DEMO_API_URL", "http://127.0.0.1:8000"),
                        help="base de la API (default http://127.0.0.1:8000; por nginx: http://127.0.0.1/api)")
    parser.add_argument("--api-key", default=os.environ.get("DEMO_API_KEY"),
                        help="API key de la aplicación de demo (o DEMO_API_KEY)")
    parser.add_argument("--admin-email", default=os.environ.get("ADMIN_EMAIL"), help="o ADMIN_EMAIL")
    parser.add_argument("--admin-password", default=os.environ.get("ADMIN_PASSWORD"), help="o ADMIN_PASSWORD")
    parser.add_argument("--app-name", default="demo",
                        help="parte del nombre de la aplicación de demo (default 'demo'; tiene que haber una sola)")
    parser.add_argument("--app-id", help="id exacto de la aplicación (en lugar de --app-name)")
    parser.add_argument("--site", default="http://sitio-demo.local", help="URL ficticia del sitio")
    parser.add_argument("--minutes", type=float, default=6.0, help="cuánto tiempo mandar fallas (default 6)")
    parser.add_argument("--interval", type=float, default=15.0, help="segundos entre lotes (default 15)")
    parser.add_argument("--window", type=int, default=5, help="ventana de las reglas en minutos (default 5)")
    parser.add_argument("--cooldown", type=int, default=10, help="cooldown de las reglas en minutos (default 10)")
    parser.add_argument("--severity", choices=("low", "medium", "high", "critical"),
                        help="forzar una severidad para las tres reglas")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--rules-only", action="store_true", help="sólo crear/actualizar las reglas")
    mode.add_argument("--no-rules", action="store_true", help="no tocar las reglas, sólo mandar fallas")
    mode.add_argument("--disable-rules", action="store_true", help="desactivar las reglas de demo y salir")
    args = parser.parse_args()

    api = Api(args.api_url)
    if not args.no_rules:
        if not (args.admin_email and args.admin_password):
            sys.exit("✗ faltan credenciales de Admin: --admin-email/--admin-password o ADMIN_EMAIL/ADMIN_PASSWORD")
        auth = login(api, args.admin_email, args.admin_password)
        app_id, app_name = resolve_app(api, auth, args.app_id, args.app_name)
        print(f"→ reglas de umbral en «{app_name}» ({app_id})")
        upsert_rules(api, auth, app_id, args, active=not args.disable_rules)
        if args.rules_only or args.disable_rules:
            return

    if not args.api_key:
        sys.exit("✗ falta la API key de ingesta: --api-key ilp_... o DEMO_API_KEY=ilp_...")
    send_faults(api, {"X-API-Key": args.api_key}, args)


if __name__ == "__main__":
    main()
