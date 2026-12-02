FROM python:3.11-slim

WORKDIR /app

# Dependencias del sistema (asyncpg necesitaría compilar si no hay wheel).
# apt por HTTPS: la red del GIDAS responde 403 al HTTP saliente hacia
# deb.debian.org. `ca-certificates` ya viene en python:*-slim.
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Dependencias de Python: las mismas del core, que ya traen SQLAlchemy,
# asyncpg, httpx (Telegram) y pydantic-settings. Sin dependencias nuevas (D9).
COPY src/api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Código fuente completo: el worker importa `comms.dispatcher` y
# `comms.providers`, así que el paquete tiene que estar en la imagen. Copiar
# solo `entrypoint.py` (como hacía el placeholder) deja la imagen con
# ModuleNotFoundError al arrancar.
COPY src/ src/

# `comms.*` es top-level, igual que en el core.
ENV PYTHONPATH=/app/src

# Worker sin puertos (ADR-0010): no expone HTTP; un ciclo de despacho cada
# INTELLOPS_COMMS_INTERVAL_SECONDS. Sin secretos configurados arranca igual.
CMD ["python", "-m", "comms.entrypoint"]
