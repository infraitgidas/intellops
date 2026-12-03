"""Errores de dominio tipificados (ADR-09).

Cada subtipo fija su HTTP status y un código de error estable para el
contrato ErrorResponse {error: {code, message}}.
"""


class DomainError(Exception):
    """Error base de dominio con código estable para el contrato de error.

    `headers` opcional (p. ej. `WWW-Authenticate` para 401) lo propaga el
    handler de main.py a la respuesta HTTP (design §4, IAUTH-1).
    """

    http_code: int = 500
    default_code: str = "domain_error"

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code or self.default_code
        self.headers = headers


class AuthenticationError(DomainError):
    """401 — credenciales inválidas (anti-enumeración, SEC-1)."""

    http_code = 401
    default_code = "invalid_credentials"


class AuthorizationError(DomainError):
    """403 — usuario autenticado sin permiso o inactivo (SEC-2, ADR-15)."""

    http_code = 403
    default_code = "forbidden"


class NotFoundError(DomainError):
    """404 — recurso inexistente."""

    http_code = 404
    default_code = "not_found"


class ConflictError(DomainError):
    """409 — violación de unicidad o FK RESTRICT (SEC-3)."""

    http_code = 409
    default_code = "conflict"


class ServiceUnavailableError(DomainError):
    """503 — servicio temporalmente no disponible (RUM-5, backpressure).

    Cola de ingesta llena o cerrada → `queue_full`: el request no bloquea
    (put_nowait) y el agente debe reintentar con backoff.
    """

    http_code = 503
    default_code = "queue_full"


class QueryRangeError(DomainError):
    """422 — rango/parámetros de consulta de métricas fuera de límite (TQ-2).

    Read path: ventana > 7 días, bucket < 60 s o start >= end → la consulta
    se rechaza con `invalid_query_range` sin ejecutar la agregación.
    """

    http_code = 422
    default_code = "invalid_query_range"


class MissingApplicationError(DomainError):
    """422 — lectura con bearer JWT sin `application_id` (panel v2).

    Con X-API-Key el tenant sale de la key; con un usuario autenticado el
    tenant lo elige el request y es obligatorio declararlo.
    """

    http_code = 422
    default_code = "missing_application_id"


class InvalidAlertRuleError(DomainError):
    """422 — regla de umbral fuera de dominio (ISS-B-14, OAS-B14-1).

    La configuración de umbrales se rechaza con `invalid_alert_rule` sin
    escribir: comparación o severidad fuera del catálogo, ventana fuera de
    1..10080 min, muestras mínimas o cooldown menores a 1, o umbral no
    finito.
    """

    http_code = 422
    default_code = "invalid_alert_rule"
