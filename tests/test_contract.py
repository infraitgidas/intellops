"""Contract tests — OAS-6..OAS-12 (spec §4, design §7, ADR-24).

Estructura:
- Aserciones estructurales sobre `openspec/specs/openapi.yaml` (siempre
  verdes y deterministas): scheme apiKey declarado y aplicado con
  `security: [apiKey]` a /telemetry/* (OAS-6/OAS-11), paths viejos
  /metrics/ingest y /logs/ingest ausentes (OAS-10), application_id fuera de
  required (OAS-12), paths POST/DELETE api-key con los status codes
  esperados (OAS-7), ApplicationRead sin api_token_hash (OAS-8), documento
  3.1 cargable por schemathesis (OAS-9).
- Corrida live de schemathesis contra la app ASGI sobre el subset de paths
  implementados (incluye /telemetry/*), con checks que declaran
  2xx/401/403/404/409/422/503 (OAS-9). Envolver en `xfail` documentado:
  el soporte 3.1 fue experimental (OPEN_API_3_1.enable()) y una limitación
  de herramienta se degrada documentada sin romper el gate (ADR-24).
"""

import yaml

import pytest
from schemathesis.checks import ChecksConfig
from schemathesis.config import PositiveDataAcceptanceConfig, SimpleCheckConfig
from schemathesis.openapi import from_path

from api.main import app

OPENAPI_PATH = "openspec/specs/openapi.yaml"

# OAS-9/ADR-24: en schemathesis <4.0 el soporte OpenAPI 3.1 es experimental y
# se habilita con OPEN_API_3_1.enable(); desde 4.0 el soporte 3.1 es nativo y
# el flag ya no existe. Intentar el enable y documentar la degradación.
try:  # pragma: no cover - rama de schemathesis legacy
    from schemathesis.experimental import OPEN_API_3_1

    OPEN_API_3_1.enable()
    _OPEN_API_3_1_EXPERIMENTAL = True
except ImportError:
    # schemathesis >= 4.0: OpenAPI 3.1 nativo, sin flag experimental.
    _OPEN_API_3_1_EXPERIMENTAL = False

# Paths implementados en la app (ISS-S2-03 agrega /telemetry/*; ISS-S3-01
# agrega /metrics/*; ISS-S3-03 agrega /sessions*; ISS-B-03 agrega /anomalies*
# y GET /alerts; ISS-B-14 agrega /alerts/config; dashboard/ML viven en slices
# posteriores; OAS-10 los declara en el documento).
# `/alerts/config` va anclado junto a `/alerts`: /alerts/{id}/ack no está
# implementado.
_SCOPED_PATH_RE = (
    r"/(health|ready|auth|users|applications|telemetry|metrics|sessions|anomalies)"
    r"|^/alerts(/config)?$"
)


# Panel v2: los read paths que usa el panel aceptan la API key (tenant por key,
# OAS-14) o el bearer de un usuario Admin/Researcher con `application_id`.
_READER_SECURITY = [{"apiKey": []}, {"bearerAuth": []}]


def _declares_application_id(operation: dict) -> bool:
    """`application_id` opcional, en query y con formato UUID."""
    param = next(
        (p for p in operation.get("parameters", []) if p["name"] == "application_id"),
        None,
    )
    return (
        param is not None
        and param["in"] == "query"
        and param["required"] is False
        and param["schema"] == {"type": "string", "format": "uuid"}
    )


def _contract() -> dict:
    with open(OPENAPI_PATH, encoding="utf-8") as handle:
        return yaml.safe_load(handle)


# -- OAS-6/OAS-10: scheme apiKey aplicado a /telemetry/* (ISS-S2-03) -----------

def test_oas6_telemetry_paths_require_api_key():
    """El scheme apiKey (X-API-Key) DEBE estar declarado y aplicado con
    `security: [apiKey]` a los paths /telemetry/metrics y
    /telemetry/exceptions (OAS-6, escenario Ingesta protegida)."""
    doc = _contract()
    scheme = doc["components"]["securitySchemes"]["apiKey"]
    assert scheme["type"] == "apiKey"
    assert scheme["in"] == "header"
    assert scheme["name"] == "X-API-Key"

    for path in ("/telemetry/metrics", "/telemetry/exceptions"):
        operation = doc["paths"][path]["post"]
        assert operation["security"] == [{"apiKey": []}], (
            f"{path} DEBE exigir apiKey (OAS-6)"
        )
        declared = set(operation["responses"])
        assert declared == {"202", "400", "401", "403", "503"}  # OAS-11 + D-04


def test_oas6_scheme_description_no_longer_defers_wiring():
    """La descripción del scheme apiKey DEBE documentar su aplicabilidad
    vigente a /telemetry/* y NO decir que ningún path lo exige aún (OAS-6)."""
    description = _contract()["components"]["securitySchemes"]["apiKey"][
        "description"
    ]
    assert "/telemetry" in description
    assert "ningún path" not in description


def test_oas10_ingest_paths_replaced_by_telemetry():
    """Los paths /metrics/ingest y /logs/ingest DEBEN eliminarse y reemplazarse
    por /telemetry/metrics y /telemetry/exceptions (OAS-10, REMOVED)."""
    doc = _contract()
    assert "/metrics/ingest" not in doc["paths"]
    assert "/logs/ingest" not in doc["paths"]
    assert "/telemetry/metrics" in doc["paths"]
    assert "/telemetry/exceptions" in doc["paths"]


def test_oas10_preexisting_paths_intact():
    """Los paths preexistentes DEBEN quedar intactos (OAS-10)."""
    doc = _contract()
    expected = {
        "/health",
        "/ready",
        "/telemetry/metrics",
        "/telemetry/exceptions",
        "/metrics/query",
        "/metrics/list",
        "/anomalies",
        "/anomalies/{anomaly_id}",
        "/predictions",
        "/predictions/forecast",
        "/alerts",
        "/alerts/config",
        "/alerts/{id}/ack",
        "/dashboard/summary",
        "/dashboard/heatmap",
        "/assistant/query",
        "/admin/config",
        "/admin/status",
        "/auth/login",
        "/auth/logout",
        "/users",
        "/users/{user_id}",
        "/applications",
        "/applications/{application_id}",
    }
    assert expected <= set(doc["paths"])


# -- OAS-11: requestBody y respuestas completas en /telemetry/* ----------------

def test_oas11_telemetry_paths_declare_request_body_and_responses():
    """Los paths /telemetry/* DEBEN declarar requestBody (RumEventBatch/
    JsExceptionBatch) y las respuestas 202/400/401/403/503 con sus
    schemas (OAS-11, escenario Contrato de respuestas completo)."""
    doc = _contract()
    metrics = doc["paths"]["/telemetry/metrics"]["post"]
    exceptions = doc["paths"]["/telemetry/exceptions"]["post"]

    assert (
        metrics["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/RumEventBatch"
    )
    assert (
        exceptions["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/JsExceptionBatch"
    )
    for operation in (metrics, exceptions):
        assert (
            operation["responses"]["202"]["content"]["application/json"]["schema"][
                "$ref"
            ]
            == "#/components/schemas/IngestResponse"
        )
        for code in ("400", "401", "403", "503"):
            assert (
                operation["responses"][code]["content"]["application/json"]["schema"][
                    "$ref"
                ]
                == "#/components/schemas/ErrorResponse"
            )


def test_d04_telemetry_paths_have_no_429_but_assistant_keeps_it():
    """D-04: /telemetry/* NO DEBE declarar 429 hasta implementar el rate limit;
    el 429 de /assistant/query (LLM ocupado) es ajeno y se mantiene."""
    doc = _contract()
    for path in ("/telemetry/metrics", "/telemetry/exceptions"):
        assert "429" not in doc["paths"][path]["post"]["responses"], (
            f"{path} no debe declarar 429 (D-04)"
        )
    assistant = doc["paths"]["/assistant/query"]["post"]["responses"]
    assert "429" in assistant, "/assistant/query conserva su 429 (LLM ocupado)"


def test_d03_rum_event_metadata_has_no_viewport_or_connection():
    """D-03: `viewport` y `connection` NO DEBEN declararse en
    RumEvent.metadata.properties porque el ingest no los persiste; `page_url`
    y `user_agent` se mantienen."""
    metadata = _contract()["components"]["schemas"]["RumEvent"]["properties"][
        "metadata"
    ]
    properties = metadata["properties"]
    assert "viewport" not in properties, "viewport debe salir del OpenAPI (D-03)"
    assert "connection" not in properties, "connection debe salir del OpenAPI (D-03)"
    assert {"page_url", "user_agent"} <= set(properties)


# -- OAS-12: application_id fuera de required; sin unknown_application ----------

def test_oas12_application_id_not_required_and_no_unknown_application():
    """application_id DEBE salir de required en RumEvent/JsExceptionEvent y
    `unknown_application` NO DEBE figurar como código de rechazo documentado
    (OAS-12, D2/IAUTH-2)."""
    doc = _contract()
    rum_event = doc["components"]["schemas"]["RumEvent"]
    js_event = doc["components"]["schemas"]["JsExceptionEvent"]

    assert "application_id" not in rum_event["required"]
    assert "application_id" not in js_event["required"]
    assert "application_id" in rum_event["properties"]
    assert "application_id" in js_event["properties"]

    rejected_reason = doc["components"]["schemas"]["IngestResponse"]["properties"][
        "rejected"
    ]
    assert "unknown_application" not in str(rejected_reason)


def test_oas12_js_exception_event_declares_schema_version():
    """D-01: el schema del evento de excepción DEBE declarar `schema_version`.

    El servidor lo exige (Pydantic `required`), así que omitirlo del OpenAPI
    produce clientes generados que envían un payload inválido. La validación
    del *valor* en el servidor queda fuera de alcance (OD-04).
    """
    event = _contract()["components"]["schemas"]["JsExceptionEvent"]

    assert "schema_version" in event["required"]
    assert event["properties"]["schema_version"]["enum"] == ["1.0"]


def test_od03_js_exception_event_declares_optional_sample_rate():
    """OD-03: JsExceptionEvent DEBE declarar `sample_rate` number 0..1, fuera
    de required, y NO debe incorporar aún `page_url` ni `agent_version`."""
    event = _contract()["components"]["schemas"]["JsExceptionEvent"]
    sample_rate = event["properties"]["sample_rate"]

    assert sample_rate["type"] == "number"
    assert sample_rate["minimum"] == 0
    assert sample_rate["maximum"] == 1
    assert "sample_rate" not in event["required"]
    assert "page_url" not in event["properties"]
    assert "agent_version" not in event["properties"]


# -- OAS-13: contrato de consulta completado (/metrics/query, /metrics/list) --

def test_oas13_metrics_paths_complete_contract():
    """Los paths GET /metrics/query (queryMetrics) y /metrics/list
    (listMetrics) DEBEN declarar security apiKey, parámetros de query
    (start/end/bucket_seconds/metric_type), respuestas 200/401/403/422 y
    mantener los operationIds y paths intactos (OAS-13, escenario Contrato
    intacto)."""
    doc = _contract()
    query = doc["paths"]["/metrics/query"]["get"]
    listing = doc["paths"]["/metrics/list"]["get"]

    assert query["operationId"] == "queryMetrics"
    assert listing["operationId"] == "listMetrics"

    for operation in (query, listing):
        assert operation["security"] == _READER_SECURITY, (
            "los paths de consulta DEBEN exigir apiKey o, desde el panel v2, "
            "bearerAuth (OAS-13)"
        )
        assert {"200", "401", "403", "404", "422"} <= set(operation["responses"])
        assert _declares_application_id(operation)

    param_names = {param["name"] for param in query["parameters"]}
    assert {"start", "end", "bucket_seconds", "metric_type"} <= param_names
    query_200 = query["responses"]["200"]["content"]["application/json"]["schema"]
    assert query_200["items"]["$ref"] == "#/components/schemas/MetricAggregate"
    list_200 = listing["responses"]["200"]["content"]["application/json"]["schema"]
    assert list_200["items"]["$ref"] == "#/components/schemas/MetricTypeInfo"


def test_oas13_metric_aggregate_shape_ml():
    """El schema MetricAggregate DEBE declarar exactamente los 5 campos del
    shape ML C6 (application_id, metric_type_id, timestamp, value,
    session_count) como required (OAS-13, escenario Respuesta con shape ML)."""
    schema = _contract()["components"]["schemas"]["MetricAggregate"]
    assert schema["required"] == [
        "application_id",
        "metric_type_id",
        "timestamp",
        "value",
        "session_count",
    ]
    assert set(schema["properties"]) == {
        "application_id",
        "metric_type_id",
        "timestamp",
        "value",
        "session_count",
    }


# -- B.13/D1: tipo AVAILABILITY en el catálogo de métricas -------------------

def test_b13_metric_type_enum_includes_availability():
    """B.13/D1: `RumMetric.type` DEBE aceptar `AVAILABILITY` (unidad `count`,
    valor 1/0) para que la sonda HTTP registre disponibilidad por el camino de
    ingesta RUM (S2, S3)."""
    doc = _contract()
    metric_type = doc["components"]["schemas"]["RumMetric"]["properties"]["type"]
    assert "AVAILABILITY" in metric_type["enum"]


def test_b13_availability_unit_and_range_are_documented():
    """B.13/D1: el contrato DEBE documentar que `AVAILABILITY` usa la unidad
    `count` con valor 1 (disponible) o 0 (no disponible), para que el ingest y
    el read path no queden como un acuerdo tácito."""
    doc = _contract()
    metric_type = doc["components"]["schemas"]["RumMetric"]["properties"]["type"]
    description = metric_type["description"].lower()
    assert "availability" in description
    assert "1" in description and "0" in description


def test_b13_metrics_probes_endpoint_contract():
    """B.13/T6: `GET /metrics/probes` DEBE declarar `security: [apiKey]` (el
    tenant sale de la key, OAS-14), `operationId: listProbeRuns`, el parámetro
    `limit` acotado 1..500 con default 50, las respuestas 200/401/403/422 y un
    schema `ProbeRun` con los campos por ejecución (S2, S3, D3)."""
    doc = _contract()
    operation = doc["paths"]["/metrics/probes"]["get"]

    assert operation["operationId"] == "listProbeRuns"
    assert operation["security"] == _READER_SECURITY, (
        "/metrics/probes DEBE exigir apiKey o bearerAuth (OAS-14, panel v2)"
    )
    assert {"200", "401", "403", "404", "422"} <= set(operation["responses"])
    assert _declares_application_id(operation)

    limit = next(
        param for param in operation["parameters"] if param["name"] == "limit"
    )
    assert limit["in"] == "query"
    assert limit["schema"]["minimum"] == 1
    assert limit["schema"]["maximum"] == 500
    assert limit["schema"]["default"] == 50

    items = operation["responses"]["200"]["content"]["application/json"][
        "schema"
    ]["items"]
    assert items["$ref"] == "#/components/schemas/ProbeRun"

    probe_run = doc["components"]["schemas"]["ProbeRun"]
    assert set(probe_run["properties"]) == {
        "timestamp",
        "target",
        "http_status",
        "outcome",
        "latency_ms",
        "available",
    }
    assert set(probe_run["required"]) == {"timestamp", "available"}


# -- ISS-S3-03: lectura de sesiones RUM (ADR-0011) ---------------------------

def test_s303_sessions_paths_contract():
    """GET /sessions (listSessions) y GET /sessions/{session_id} (getSession)
    DEBEN exigir apiKey (el tenant sale de la key, ADR-0003), declarar sus
    respuestas y devolver el schema Session; el detalle declara 404 para la
    sesión inexistente o de otra aplicación."""
    doc = _contract()
    listing = doc["paths"]["/sessions"]["get"]
    detail = doc["paths"]["/sessions/{session_id}"]["get"]

    assert listing["operationId"] == "listSessions"
    assert detail["operationId"] == "getSession"
    for operation in (listing, detail):
        assert operation["security"] == [{"apiKey": []}]
    assert set(listing["responses"]) == {"200", "401", "403", "422"}
    assert set(detail["responses"]) == {"200", "401", "403", "404", "422"}

    params = {param["name"]: param for param in listing["parameters"]}
    assert set(params) == {"start", "end", "limit"}
    assert params["limit"]["schema"]["minimum"] == 1
    assert params["limit"]["schema"]["maximum"] == 500
    assert params["limit"]["schema"]["default"] == 50

    list_200 = listing["responses"]["200"]["content"]["application/json"]["schema"]
    assert list_200["items"]["$ref"] == "#/components/schemas/Session"
    detail_200 = detail["responses"]["200"]["content"]["application/json"]["schema"]
    assert detail_200["$ref"] == "#/components/schemas/Session"


def test_s303_sessions_are_read_only():
    """No DEBE existir POST /sessions ni POST /sessions/{id}/finish: la sesión
    la crea la ingesta en el primer evento (ADR-0002) y el agente no reporta
    su fin (ADR-0011)."""
    paths = _contract()["paths"]
    assert set(paths["/sessions"]) == {"get"}
    assert set(paths["/sessions/{session_id}"]) == {"get"}
    assert not any(path.endswith("/finish") for path in paths)


def test_s303_session_schema_has_no_dead_fields():
    """El schema Session NO DEBE declarar user_id, ip_address, os_version,
    end_timestamp ni duration_ms: en v1 siempre son NULL (ADR-0011)."""
    schema = _contract()["components"]["schemas"]["Session"]
    assert set(schema["properties"]) == {
        "session_id",
        "application_id",
        "start_timestamp",
        "last_activity_at",
        "user_agent",
        "metric_count",
        "exception_count",
    }
    assert set(schema["required"]) == {
        "session_id",
        "application_id",
        "start_timestamp",
        "metric_count",
        "exception_count",
    }


# -- ISS-B-03: lectura app-scoped de anomalías y alertas (ADR-0012) -----------

_READ_ERRORS = {"200", "401", "403"}


def _limit_param(operation: dict) -> dict:
    return next(param for param in operation["parameters"] if param["name"] == "limit")


def test_b03_anomalies_paths_contract():
    """`GET /anomalies` y `GET /anomalies/{anomaly_id}` DEBEN exigir apiKey
    (OAS-14), declarar ventana + limit acotado 1..500 + filtro metric_type en
    el listado y 404 en el detalle (ADR-0003)."""
    doc = _contract()
    listing = doc["paths"]["/anomalies"]["get"]
    detail = doc["paths"]["/anomalies/{anomaly_id}"]["get"]

    assert listing["operationId"] == "listAnomalies"
    assert detail["operationId"] == "getAnomaly"
    for operation in (listing, detail):
        assert operation["security"] == [{"apiKey": []}]
    assert _READ_ERRORS | {"422"} <= set(listing["responses"])
    assert _READ_ERRORS | {"404"} <= set(detail["responses"])

    params = {param["name"] for param in listing["parameters"]}
    assert params == {"start", "end", "limit", "metric_type"}
    limit = _limit_param(listing)["schema"]
    assert (limit["minimum"], limit["maximum"], limit["default"]) == (1, 500, 50)

    (path_param,) = detail["parameters"]
    assert path_param["name"] == "anomaly_id"
    assert path_param["in"] == "path"
    assert path_param["schema"]["format"] == "uuid"

    items = listing["responses"]["200"]["content"]["application/json"]["schema"]["items"]
    assert items["$ref"] == "#/components/schemas/Anomaly"


def test_b03_alerts_path_contract():
    """`GET /alerts` DEBE exigir apiKey, declarar ventana, limit 1..500 y el
    filtro status con el enum del catálogo, y 422 para parámetros inválidos."""
    doc = _contract()
    operation = doc["paths"]["/alerts"]["get"]

    assert operation["operationId"] == "listAlerts"
    assert operation["security"] == _READER_SECURITY
    assert _READ_ERRORS | {"404", "422"} <= set(operation["responses"])

    params = {param["name"]: param for param in operation["parameters"]}
    assert set(params) == {"application_id", "start", "end", "limit", "status"}
    assert _declares_application_id(operation)
    assert params["status"]["schema"]["enum"] == ["pending", "sent", "failed"]
    limit = params["limit"]["schema"]
    assert (limit["minimum"], limit["maximum"], limit["default"]) == (1, 500, 50)

    items = operation["responses"]["200"]["content"]["application/json"]["schema"]["items"]
    assert items["$ref"] == "#/components/schemas/Alert"


def test_b03_anomaly_and_alert_schemas_match_response_models():
    """Los schemas `Anomaly` y `Alert` DEBEN declarar exactamente los campos
    de `AnomalyOut` y `AlertOut` (sin campos muertos del borrador ni
    `recipient`, ADR-0012)."""
    from api.presentation.schemas.alert import AlertOut
    from api.presentation.schemas.anomaly import AnomalyOut

    schemas = _contract()["components"]["schemas"]
    anomaly, alert = schemas["Anomaly"], schemas["Alert"]

    assert set(anomaly["properties"]) == set(AnomalyOut.model_fields)
    assert set(anomaly["required"]) == set(AnomalyOut.model_fields)
    assert set(alert["properties"]) == set(AlertOut.model_fields)
    assert "recipient" not in alert["properties"]
    assert alert["properties"]["severity"]["enum"] == ["low", "medium", "high", "critical"]
    # status y channel salen de catálogos sin CHECK: sin enum cerrado, para
    # que un valor nuevo del catálogo no rompa la respuesta.
    for open_field in ("status", "channel"):
        assert "enum" not in alert["properties"][open_field], open_field
    for nullable in ("anomaly_id", "channel", "sent_at"):
        assert "null" in alert["properties"][nullable]["type"], nullable


def test_b03_schemathesis_subset_includes_reads_and_excludes_unimplemented():
    """OAS-B3-1: el subset de schemathesis DEBE incluir los tres endpoints de
    lectura y excluir `/alerts/{id}/ack`, que no está implementado."""
    scoped = from_path(OPENAPI_PATH).include(path_regex=_SCOPED_PATH_RE)
    paths = {operation.ok().path for operation in scoped.get_all_operations()}

    assert {"/anomalies", "/anomalies/{anomaly_id}", "/alerts"} <= paths
    assert not {"/alerts/{id}/ack"} & paths


# -- ISS-B-14: configuración de reglas de umbral (OAS-B14-1/OAS-B14-2) -------

def test_b14_alerts_config_paths_contract():
    """`POST /alerts/config` y `GET /alerts/config` DEBEN exigir bearer (auth
    por rol, no por API key), declarar AlertRule/AlertRuleInput y los status
    de OAS-B14-1/OAS-B14-2: 201 al crear, 200 al actualizar la equivalente,
    401, 403, 404 y 422."""
    doc = _contract()
    config = doc["paths"]["/alerts/config"]

    assert set(config) == {"post", "get"}
    post, listing = config["post"], config["get"]
    for operation in (post, listing):
        assert operation["security"] == [{"bearerAuth": []}], operation[
            "operationId"
        ]
        assert {"401", "403", "404", "422"} <= set(operation["responses"])

    assert post["operationId"] == "upsertAlertRule"
    assert (
        post["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/AlertRuleInput"
    )
    for code in ("200", "201"):
        assert (
            post["responses"][code]["content"]["application/json"]["schema"][
                "$ref"
            ]
            == "#/components/schemas/AlertRule"
        ), code

    assert listing["operationId"] == "listAlertRules"
    (param,) = listing["parameters"]
    assert param["name"] == "application_id"
    assert param["in"] == "query"
    assert param["required"] is True
    assert param["schema"]["format"] == "uuid"
    list_200 = listing["responses"]["200"]["content"]["application/json"][
        "schema"
    ]
    assert list_200["items"]["$ref"] == "#/components/schemas/AlertRule"


def test_b14_alert_rule_schemas_match_the_models():
    """`AlertRule` y `AlertRuleInput` DEBEN declarar los dominios de la tabla
    (0008) y coincidir con los schemas Pydantic que la app usa."""
    from api.presentation.schemas.alert_rule import AlertRule, AlertRuleInput

    schemas = _contract()["components"]["schemas"]
    rule, rule_in = schemas["AlertRule"], schemas["AlertRuleInput"]

    assert set(rule["properties"]) == set(AlertRule.model_fields)
    assert set(rule["required"]) == set(AlertRule.model_fields)
    assert rule["properties"]["threshold"]["type"] == "number"
    assert rule["properties"]["comparison"]["enum"] == ["gt", "lt"]
    assert rule["properties"]["severity"]["enum"] == [
        "low", "medium", "high", "critical",
    ]

    assert set(rule_in["properties"]) == set(AlertRuleInput.model_fields)
    assert "is_active" not in rule_in["required"]
    assert rule_in["properties"]["is_active"]["default"] is True
    assert rule_in["properties"]["comparison"]["enum"] == ["gt", "lt"]
    assert rule_in["properties"]["severity"]["enum"] == [
        "low", "medium", "high", "critical",
    ]
    window = rule_in["properties"]["window_minutes"]
    assert (window["minimum"], window["maximum"]) == (1, 10080)
    assert rule_in["properties"]["min_samples"]["minimum"] == 1
    assert rule_in["properties"]["cooldown_minutes"]["minimum"] == 1


# -- OAS-14 (ISS-S3-02/ARCH-6): enum unit ampliado + nota error_type ---------

def test_oas14_metric_unit_accepts_alias_family():
    """ISS-S3-02/ARCH-6: `RumMetric.unit` DEBE aceptar la familia de alias
    (`s`, `sec`, `secs`, `msec`, `millis`, `counts`) junto con las canónicas
    `ms`/`count`, y documentar la normalización a las canónicas."""
    doc = _contract()
    unit = doc["components"]["schemas"]["RumMetric"]["properties"]["unit"]
    assert set(unit["enum"]) == {
        "ms", "count", "s", "sec", "secs", "msec", "millis", "counts",
    }
    description = unit["description"].lower()
    assert "ms" in description and "count" in description
    assert "canonicaliz" in description


def test_oas14_error_type_documents_canonicalization_without_enum():
    """ISS-S3-02/NORM-4: `JsExceptionEvent.error_type` DEBE seguir siendo
    `string` (sin enum, normalización flexible) y documentar que los valores
    desconocidos se agrupan en `Other`."""
    doc = _contract()
    error_type = doc["components"]["schemas"]["JsExceptionEvent"]["properties"][
        "error_type"
    ]
    assert error_type["type"] == "string"
    assert "enum" not in error_type
    assert "Other" in error_type["description"]
    assert "canonicaliz" in error_type["description"].lower()


def test_oas14_unknown_unit_still_rejected_by_policy():
    """ISS-S3-02/ARCH-6: una unidad desconocida DEBE seguir rechazándose
    (`invalid_unit`), aunque el contrato acepte la familia de alias."""
    from api.domain.services.ingest_policy import validate_rum_event

    event = {
        "schema_version": "1.0",
        "timestamp": "2026-10-13T12:00:00+00:00",
        "session_id": "9f8c5a2e-1b2c-4d5e-8f9a-0b1c2d3e4f5a",
        "metrics": [{"type": "TTFB", "value": 1, "unit": "furlongs"}],
    }
    assert validate_rum_event(event) == "invalid_unit"


# -- OAS-7: paths api-key + ApiKeyResponse ----------------------------------
def test_oas7_api_key_paths_declared_with_expected_statuses():
    """POST/DELETE /applications/{id}/api-key DEBEN declarar los paths con
    bearerAuth y los status codes 201/204/401/403/404/409/422 (OAS-7)."""
    doc = _contract()
    api_key_path = doc["paths"]["/applications/{application_id}/api-key"]
    assert set(api_key_path) == {"post", "delete"}

    post = api_key_path["post"]
    assert post["security"] == [{"bearerAuth": []}]
    assert set(post["responses"]) == {"201", "401", "403", "404", "409", "422"}
    assert (
        post["responses"]["201"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/ApiKeyResponse"
    )

    delete = api_key_path["delete"]
    assert delete["security"] == [{"bearerAuth": []}]
    assert set(delete["responses"]) == {"204", "401", "403", "404", "422"}


def test_oas7_api_key_response_schema_show_once():
    """ApiKeyResponse DEBE declarar api_key + hint como required (show-once)."""
    schema = _contract()["components"]["schemas"]["ApiKeyResponse"]
    assert schema["required"] == ["api_key", "hint"]
    assert set(schema["properties"]) == {"api_key", "hint"}


# -- OAS-8: ApplicationRead sin api_token_hash -------------------------------

def test_oas8_application_read_has_no_api_token_hash():
    """ApplicationRead DEBE quedar sin api_token_hash en required y en
    properties; is_active presente (OAS-8, ADR-16, APP-7)."""
    read = _contract()["components"]["schemas"]["ApplicationRead"]
    assert "api_token_hash" not in read["required"]
    assert "api_token_hash" not in read["properties"]
    assert "is_active" in read["required"]
    assert "is_active" in read["properties"]

    create = _contract()["components"]["schemas"]["ApplicationCreate"]
    assert create["properties"]["is_active"]["default"] is True


# -- OAS-9: documento 3.1 válido y carga por schemathesis --------------------

def test_oas9_openapi_document_loads_in_schemathesis():
    """El documento openapi.yaml DEBE ser válido y cargable por schemathesis
    (openapi 3.1), incluidos los paths y schemas nuevos (OAS-9)."""
    schema = from_path(OPENAPI_PATH)
    operations = list(schema.get_all_operations())
    assert len(operations) >= 30  # documento completo, no truncado
    paths = {op.ok().path for op in operations}
    assert "/applications/{application_id}/api-key" in paths
    assert "/telemetry/metrics" in paths
    assert "/telemetry/exceptions" in paths


# -- OAS-9: corrida live scoped (xfail documentado, ADR-24) ------------------

@pytest.mark.xfail(
    strict=False,
    reason=(
        "OAS-9/ADR-24: el contract layer de schemathesis se degrada documentado. "
        "OpenAPI 3.1 fue experimental (OPEN_API_3_1.enable()); en schemathesis "
        ">=4.0 es nativo. El subset scoped cubre los paths implementados "
        "(health/ready/auth/users/applications/telemetry) y los checks declaran "
        "2xx/401/403/404/409/422/503. Una limitación de herramienta no rompe el gate."
    ),
)
# Ejercita la app real (incluye /health → Postgres) sin fixtures de DB: se
# declara integración para que no corra (ni xfailee por la DB) en `-m unit`.
@pytest.mark.integration
def test_schemathesis_live_contract_scoped():
    """Corre schemathesis contra la app ASGI real validando respuestas contra
    el spec 3.1 (OAS-9). xfail documentado: la degradación del contract layer
    no bloquea CI (ADR-24)."""
    schema = from_path(OPENAPI_PATH)
    schema.app = app
    schema.config.checks = ChecksConfig(
        allow_header_conformance=SimpleCheckConfig(enabled=False),
        positive_data_acceptance=PositiveDataAcceptanceConfig(
            expected_statuses=[
                200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 503,
            ]
        ),
    )
    scoped = schema.include(path_regex=_SCOPED_PATH_RE)

    validated = 0
    for operation_result in scoped.get_all_operations():
        operation = operation_result.ok()
        strategy = operation.as_strategy()
        for _ in range(3):
            case = strategy.example()
            case.call_and_validate()
            validated += 1
    # La corrida DEBE ejercitar casos reales (al menos un caso por operación
    # del subset implementado); si no llegara a generar casos, no es un GREEN.
    assert validated >= len(list(scoped.get_all_operations()))
