#!/usr/bin/env bash
# IntellOps — backup de PostgreSQL (pg_dump formato custom) con rotación.
#
# Lo ejecuta intellops-backup.timer una vez por día; también se puede correr a
# mano (`make prod-backup`). Variables opcionales:
#   INTELLOPS_DIR  raíz del repo en el servidor   (default /opt/intellops)
#   BACKUP_DIR     destino de los dumps           (default /var/backups/intellops)
#   KEEP_DAYS      días de retención              (default 14)
#
# Restaurar (pisa los datos actuales):
#   docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T intellops-db \
#     sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
#     < /var/backups/intellops/intellops-AAAAMMDD-HHMMSS.dump
set -euo pipefail

INTELLOPS_DIR="${INTELLOPS_DIR:-/opt/intellops}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/intellops}"
KEEP_DAYS="${KEEP_DAYS:-14}"

cd "$INTELLOPS_DIR"
mkdir -p "$BACKUP_DIR"

ts="$(date +%Y%m%d-%H%M%S)"
out="$BACKUP_DIR/intellops-$ts.dump"

# Las credenciales salen del entorno del contenedor de la DB, no de .env:
# el script no necesita leer secretos.
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T intellops-db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$out.tmp"

# Un dump vacío o cortado no reemplaza a nada: sólo se publica si terminó bien.
if [ ! -s "$out.tmp" ]; then
  rm -f "$out.tmp"
  echo "backup FALLÓ: dump vacío" >&2
  exit 1
fi
mv "$out.tmp" "$out"
chmod 600 "$out"

find "$BACKUP_DIR" -maxdepth 1 -name 'intellops-*.dump' -mtime +"$KEEP_DAYS" -delete

echo "backup OK: $out ($(du -h "$out" | cut -f1))"
