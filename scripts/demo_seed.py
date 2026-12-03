#!/usr/bin/env python3
"""Telemetría SINTÉTICA para mostrar el panel en una demo grabada.

Genera datos inventados con forma realista y los manda por la ingesta pública
(`POST /telemetry/metrics`) con la API key de una aplicación. No toca la base
ni usa caminos privilegiados: el dato entra igual que el del agente RUM y la
sonda, así el panel, el heatmap, la tabla de la sonda y el motor de reglas lo
tratan como cualquier otro.

Usalo SOLO sobre una aplicación creada para la demo y nombrada como tal (por
ejemplo "Demo (datos sintéticos)"): los datos no miden ningún sitio real. Cada
métrica lleva `metadata.source = "demo_seed"` para poder identificarla.

Qué genera:
  - RUM: TTFB, FCP y XHR_LATENCY con un patrón diario (más lento a la tarde,
    hora Argentina), excepciones JS esporádicas y rage clicks en el incidente.
  - Sonda: una corrida por minuto (AVAILABILITY 1/0 + TTFB, con status HTTP y
    outcome en metadata), visible en la tabla "corridas de la sonda".
  - Un incidente: N minutos con latencias x3-x4, errores 503 y timeouts, para
    que se vea en el gráfico y en el heatmap.

Uso (en la VM; sólo biblioteca estándar):

    DEMO_API_KEY=ilp_... python3 scripts/demo_seed.py                 # 24 h hacia atrás
    DEMO_API_KEY=ilp_... python3 scripts/demo_seed.py --live          # + datos en vivo
    DEMO_API_KEY=ilp_... python3 scripts/demo_seed.py --no-backfill --live --spike
                                    # en vivo, todo lento: dispara una regla de umbral

`--live` sigue mandando datos cada `--live-interval` segundos hasta Ctrl+C, así
la ventana de 15 min del panel tiene puntos recientes mientras se graba.
"""

import argparse
import json
import math
import os
import random
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

SOURCE = "demo_seed"
SCHEMA_VERSION = "1.0"
BATCH_SIZE = 250
ART = timezone(timedelta(hours=-3))  # hora Argentina, para el patrón diario
PAGES = ("/", "/inscripciones", "/noticias", "/contacto", "/aulas", "/login")
USER_AGENTS = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 (demo)",
    "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0 (demo)",
    "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile (demo)",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1) Safari/604.1 (demo)",
)


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Generator:
    """Genera eventos con un patrón diario, ruido log-normal y un incidente."""

    def __init__(self, site: str, incident: tuple[datetime, datetime] | None, seed: int | None):
        self.rng = random.Random(seed)
        self.site = site.rstrip("/")
        self.incident = incident
        self.force_spike = False
        self.probe_session = str(uuid.uuid5(uuid.NAMESPACE_URL, f"demo-probe:{self.site}"))
        self._sessions: list[tuple[str, str]] = []
        self._sessions_until: datetime | None = None

    # -- forma de los datos --------------------------------------------------
    @staticmethod
    def load(moment: datetime) -> float:
        """1.0 de madrugada, ~1.7 a las 14 h (hora Argentina)."""
        hour = moment.astimezone(ART).hour + moment.minute / 60
        return 1.0 + 0.7 * math.exp(-((hour - 14) ** 2) / 18)

    def in_incident(self, moment: datetime) -> bool:
        if self.force_spike:
            return True
        return bool(self.incident and self.incident[0] <= moment < self.incident[1])

    def noisy(self, base: float, sigma: float = 0.25) -> float:
        return base * self.rng.lognormvariate(0, sigma)

    def sessions(self, moment: datetime) -> list[tuple[str, str]]:
        """Un pool de 6-12 sesiones que rota cada 30 min (como usuarios reales)."""
        if self._sessions_until is None or moment >= self._sessions_until:
            size = self.rng.randint(6, 12)
            self._sessions = [(str(uuid.uuid4()), self.rng.choice(USER_AGENTS)) for _ in range(size)]
            self._sessions_until = moment + timedelta(minutes=30)
        return self._sessions

    # -- eventos -------------------------------------------------------------
    def rum_event(self, moment: datetime) -> dict:
        load, bad = self.load(moment), self.in_incident(moment)
        session_id, user_agent = self.rng.choice(self.sessions(moment))
        page = f"{self.site}{self.rng.choice(PAGES)}"
        ttfb = self.noisy(170 * load) * (4.0 if bad else 1.0)
        fcp = ttfb + self.noisy(650 * load) * (2.5 if bad else 1.0)
        xhr = self.noisy(110 * load, 0.35) * (3.5 if bad else 1.0)

        def metric(type_: str, value: float, unit: str = "ms") -> dict:
            return {"type": type_, "value": value, "unit": unit, "page_url": page,
                    "metadata": {"source": SOURCE}}

        metrics = [
            metric("TTFB", round(min(ttfb, 59_000), 1)),
            metric("FCP", round(min(fcp, 119_000), 1)),
            metric("XHR_LATENCY", round(min(xhr, 59_000), 1)),
        ]
        if bad or self.rng.random() < 0.12:
            errors = self.rng.randint(2, 6) if bad else self.rng.randint(0, 1)
            metrics.append(metric("JS_EXCEPTION_RATE", errors, "count"))
        if bad and self.rng.random() < 0.5:
            metrics.append(metric("RAGE_CLICK", self.rng.randint(1, 4), "count"))
        return {
            "schema_version": SCHEMA_VERSION,
            "timestamp": iso(moment),
            "session_id": session_id,
            "metrics": metrics,
            "metadata": {"user_agent": user_agent},
        }

    def probe_event(self, moment: datetime) -> dict:
        bad = self.in_incident(moment)
        roll = self.rng.random()
        if bad and roll < 0.45:
            outcome, status, latency = "http_error", 503, round(self.noisy(35), 3)
        elif bad and roll < 0.7:
            outcome, status, latency = "timeout", None, None
        else:
            latency = round(self.noisy(95 * self.load(moment)) * (3.0 if bad else 1.0), 3)
            outcome, status = "ok", 200
        meta = {"http_status": status, "probe_target": f"{self.site}/health",
                "outcome": outcome, "latency_ms": latency, "source": SOURCE}
        metrics = [{"type": "AVAILABILITY", "value": 1 if outcome == "ok" else 0,
                    "unit": "count", "metadata": meta}]
        if latency is not None:
            metrics.append({"type": "TTFB", "value": latency, "unit": "ms", "metadata": meta})
        return {
            "schema_version": SCHEMA_VERSION,
            "timestamp": iso(moment),
            "session_id": self.probe_session,
            "metrics": metrics,
        }

    def between(self, start: datetime, end: datetime, rum_per_minute: float) -> list[dict]:
        """Eventos de [start, end): sonda cada 60 s y RUM según la carga."""
        events: list[dict] = []
        minute = start.replace(second=0, microsecond=0)
        while minute < end:
            if minute >= start:
                events.append(self.probe_event(minute))
            expected = rum_per_minute * self.load(minute)
            for _ in range(self._poisson(expected)):
                moment = minute + timedelta(seconds=self.rng.uniform(0, 59.9))
                if start <= moment < end:
                    events.append(self.rum_event(moment))
            minute += timedelta(minutes=1)
        events.sort(key=lambda e: e["timestamp"])
        return events

    def _poisson(self, lam: float) -> int:
        threshold, k, p = math.exp(-lam), 0, 1.0
        while True:
            p *= self.rng.random()
            if p <= threshold:
                return k
            k += 1


class Sender:
    def __init__(self, api_url: str, api_key: str):
        self.url = f"{api_url.rstrip('/')}/telemetry/metrics"
        self.api_key = api_key
        self.accepted = 0
        self.rejected: dict[str, int] = {}

    def send(self, events: list[dict]) -> None:
        for i in range(0, len(events), BATCH_SIZE):
            self._post({"schema_version": SCHEMA_VERSION, "events": events[i:i + BATCH_SIZE]})

    def _post(self, body: dict, attempts: int = 5) -> None:
        data = json.dumps(body).encode("utf-8")
        for attempt in range(1, attempts + 1):
            request = urllib.request.Request(
                self.url, data=data, method="POST",
                headers={"Content-Type": "application/json", "X-API-Key": self.api_key},
            )
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    payload = json.load(response)
                self.accepted += payload.get("accepted", 0)
                for item in payload.get("rejected", []):
                    reason = item.get("reason", "?")
                    self.rejected[reason] = self.rejected.get(reason, 0) + 1
                return
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", "replace")[:300]
                if exc.code == 503 and attempt < attempts:  # queue_full: backpressure
                    time.sleep(attempt)
                    continue
                if exc.code in (401, 403):
                    sys.exit(f"✗ {exc.code}: la API key no es válida para la ingesta ({detail})")
                sys.exit(f"✗ HTTP {exc.code} en {self.url}: {detail}")
            except urllib.error.URLError as exc:
                sys.exit(f"✗ no se pudo conectar a {self.url}: {exc.reason}")

    def summary(self) -> str:
        rejected = sum(self.rejected.values())
        detail = f" {self.rejected}" if rejected else ""
        return f"aceptados={self.accepted} rechazados={rejected}{detail}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--api-url", default=os.environ.get("DEMO_API_URL", "http://127.0.0.1:8000"),
                        help="base de la API (default http://127.0.0.1:8000; por nginx: http://127.0.0.1/api)")
    parser.add_argument("--api-key", default=os.environ.get("DEMO_API_KEY"),
                        help="API key de la aplicación de demo (o DEMO_API_KEY)")
    parser.add_argument("--site", default="http://sitio-demo.local",
                        help="URL ficticia del sitio que aparece en page_url y en la sonda")
    parser.add_argument("--hours", type=float, default=24, help="horas de historia a precargar (default 24)")
    parser.add_argument("--rum-per-minute", type=float, default=2.0, help="eventos RUM por minuto en hora valle")
    parser.add_argument("--incident-hours-ago", type=float, default=3.0,
                        help="cuándo empezó el incidente simulado (0 = sin incidente)")
    parser.add_argument("--incident-minutes", type=float, default=25.0, help="duración del incidente")
    parser.add_argument("--no-backfill", action="store_true", help="no precargar historia")
    parser.add_argument("--live", action="store_true", help="seguir mandando datos hasta Ctrl+C")
    parser.add_argument("--live-interval", type=float, default=15.0, help="segundos entre envíos en vivo")
    parser.add_argument("--spike", action="store_true", help="en vivo, todo como incidente (para disparar una regla)")
    parser.add_argument("--seed", type=int, default=None, help="semilla para datos reproducibles")
    args = parser.parse_args()

    if not args.api_key:
        sys.exit("✗ falta la API key: --api-key ilp_... o DEMO_API_KEY=ilp_...")

    now = datetime.now(timezone.utc)
    incident = None
    if args.incident_hours_ago > 0:
        start = now - timedelta(hours=args.incident_hours_ago)
        incident = (start, start + timedelta(minutes=args.incident_minutes))
    generator = Generator(args.site, incident, args.seed)
    sender = Sender(args.api_url, args.api_key)

    if not args.no_backfill:
        events = generator.between(now - timedelta(hours=args.hours), now, args.rum_per_minute)
        print(f"→ precargando {len(events)} eventos de las últimas {args.hours:g} h"
              + (f" (incidente a las {incident[0].astimezone(ART):%H:%M} ART)" if incident else ""))
        sender.send(events)
        print(f"✓ backfill: {sender.summary()}")

    if not args.live:
        return
    generator.force_spike = args.spike
    print(f"→ en vivo cada {args.live_interval:g} s{' (SPIKE)' if args.spike else ''} — Ctrl+C para cortar")
    last = datetime.now(timezone.utc)
    last_probe = last - timedelta(seconds=60)
    try:
        while True:
            time.sleep(args.live_interval)
            current = datetime.now(timezone.utc)
            events = []
            if (current - last_probe).total_seconds() >= 60:
                events.append(generator.probe_event(current))
                last_probe = current
            expected = args.rum_per_minute * generator.load(current) * (current - last).total_seconds() / 60
            for _ in range(max(1, generator._poisson(expected))):
                events.append(generator.rum_event(last + (current - last) * generator.rng.random()))
            last = current
            sender.send(events)
            print(f"  {current.astimezone(ART):%H:%M:%S} +{len(events)} eventos  ({sender.summary()})")
    except KeyboardInterrupt:
        print(f"\n✓ fin: {sender.summary()}")


if __name__ == "__main__":
    main()
