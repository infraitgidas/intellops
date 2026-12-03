# Despliegue en la VM del GIDAS (red interna)

Runbook para levantar IntellOps en la VM de Proxmox del GIDAS. Es la versión de
producción de [`deploy-v1.0.md`](deploy-v1.0.md): ese documento asume una máquina
de desarrollo, y este agrega lo que hace falta en Rocky Linux con SELinux, detrás
de nginx y accesible por la LAN y Twingate.

| Dato | Valor |
|---|---|
| Host | VM de Proxmox, **Rocky Linux 10.3** |
| IP | **192.168.1.130** (no hay DNS interno: se accede por IP) |
| Acceso remoto | Twingate (VPN) |
| Protocolo | HTTP dentro de la LAN (sin TLS) |
| Ruta del repo | `/opt/intellops`, usuario de servicio `intellops` |

## Topología

```
LAN / Twingate ──► :80 nginx (host)
                     ├── /       → SPA estática  (/var/www/intellops)
                     └── /api/*  → 127.0.0.1:8000 → intellops-core (Docker)
                                                     ├── intellops-db        (sin puertos)
                                                     ├── intellops-ai-engine (sin puertos)
                                                     ├── intellops-comms     (sin puertos)
                                                     └── intellops-probe     (opcional)
```

Sólo el puerto 80 queda abierto en la red. La API publica en loopback porque Docker
escribe sus propias reglas de nftables y **saltea firewalld**: un `8000:8000` quedaría
expuesto a toda la LAN aunque firewalld no lo permita.

| URL | Uso |
|---|---|
| `http://192.168.1.130/` | panel (SPA) |
| `http://192.168.1.130/api/health` | salud de la API |
| `http://192.168.1.130/api` | base para el agente RUM, la sonda y `curl` |

## 1. Antes de empezar

**Proxmox**
- La VM necesita al menos **4 GB de RAM**, 2 vCPU y **20 GB de disco**. La stack usa
  alrededor de 1,5 GB, pero el build de las imágenes pide más.
- **Sacá un snapshot** antes de cada despliegue. Es el rollback más barato que hay.

**Twingate**
- El recurso `192.168.1.130` tiene que permitir **TCP 22** (SSH) y **TCP 80**
  (panel y API).
- Cada persona que use el panel necesita acceso a ese recurso en Twingate. Lo mismo
  vale para el navegador de cualquier usuario de un sitio que tenga el agente RUM:
  si la API no es alcanzable desde ahí, la telemetría no llega.
- Opcional: en el recurso de Twingate se puede definir un alias DNS (por ejemplo
  `intellops.gidas`) para no usar la IP. La SPA usa rutas relativas (`/api`), así
  que funciona igual con la IP o con el alias.

## 2. Preparar el servidor (una sola vez)

```bash
# ¿Tiene salida a internet? El build baja paquetes de Debian, PyPI, npm y Docker Hub.
curl -sI https://pypi.org | head -1
curl -sI https://registry-1.docker.io/v2/ | head -1   # 401 = OK (responde)

sudo dnf -y update
sudo dnf -y install dnf-plugins-core git make python3 nginx rsync policycoreutils-python-utils

# Docker CE (el repo no está probado con podman-compose). Si podman/runc están
# instalados, conflictan con containerd.io:
sudo dnf -y remove podman runc buildah || true
sudo dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
sudo dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
docker compose version            # necesita >= 2.24.4 (usa !reset/!override)

# Usuario de servicio
sudo useradd -m -G docker intellops
sudo mkdir -p /opt/intellops /var/backups/intellops
sudo chown intellops:intellops /opt/intellops /var/backups/intellops
# Para correr `make prod-fe` como intellops (instala la SPA con sudo):
sudo usermod -aG wheel intellops   # o hacer ese paso con tu usuario admin

getenforce                        # Enforcing: no lo desactives, la config ya lo contempla
```

**Si el servidor sale por un proxy**:
- Para que Docker pueda bajar imágenes, crear `/etc/systemd/system/docker.service.d/proxy.conf`
  con `Environment="HTTP_PROXY=..." "HTTPS_PROXY=..." "NO_PROXY=localhost,127.0.0.1"`,
  después `systemctl daemon-reload && systemctl restart docker`.
- Para que el build pueda usar apt, pip y npm, configurar `~/.docker/config.json` →
  `"proxies": {"default": {...}}`.

**Si no tiene salida a internet**: construí las imágenes en otra máquina
(`make prod-up` en una PC con Docker y después
`docker save intellops-core:prod intellops-intellops-ai-engine intellops-intellops-comms postgres:16-alpine node:22-alpine -o intellops.tar`)
y llevalas por `scp`. En la VM: `docker load -i intellops.tar`. El código se lleva con
`git bundle create intellops.bundle --all`.

## 3. Código

```bash
sudo -iu intellops
git clone https://github.com/infraitgidas/intellops.git /opt/intellops
cd /opt/intellops
git checkout <tag-o-rama-a-desplegar>
```

> Si clonás desde Windows o copiás la carpeta en vez de clonar en la VM, verificá
> que los `.sh` y el `Makefile` tengan fin de línea LF (`file deploy/gidas/backup.sh`).

## 4. Secretos (`.env`)

```bash
cp .env.example .env && chmod 600 .env
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
```

- `POSTGRES_PASSWORD` sólo se aplica cuando se **crea** el volumen. Cambiarla
  después exige un `ALTER USER` dentro de Postgres.
- `ADMIN_BOOTSTRAP_PASSWORD` **no** cambia la contraseña del Admin semilla (ver §6).
- Canales de alertas (`INTELLOPS_COMMS_TELEGRAM_*`, `INTELLOPS_COMMS_SMTP_*`): si
  quedan vacíos, las alertas quedan en `Pending`. Ese es el comportamiento
  documentado y no es un error. Telegram necesita salida a `api.telegram.org`.

## 5. Levantar

```bash
make prod-up        # build + up con docker-compose.yml + docker-compose.prod.yml
make prod-ps        # 4 servicios Up; core "healthy" a los ~30 s
curl -s http://127.0.0.1:8000/health
```

**Nginx, SELinux y firewall** (con un usuario con sudo):

```bash
sudo cp deploy/gidas/nginx-intellops.conf /etc/nginx/conf.d/intellops.conf
sudo setsebool -P httpd_can_network_connect 1      # nginx → 127.0.0.1:8000
sudo nginx -t && sudo systemctl enable --now nginx
sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload
```

> Si `nginx -t` avisa `conflicting server name`, es el `server { listen 80; }` de
> ejemplo de `/etc/nginx/nginx.conf`. Comentá ese bloque. El de IntellOps es
> `default_server`, así que gana igual.

**SPA** (se construye en un contenedor `node:22`, sin instalar Node en la VM):

```bash
make prod-fe        # build con VITE_API_BASE_URL=/api → /var/www/intellops
```

Verificación desde otra PC conectada a la LAN o a Twingate:

```bash
curl -s http://192.168.1.130/api/health       # {"status":"ok",...}
# y abrir http://192.168.1.130/ en el navegador
```

## 6. Primer arranque: smoke y Admin

**1. Smoke E2E.** Corré `make prod-smoke` (no `make smoke`, que vuelve a montar
`./src` sin `:z` y SELinux lo bloquea). El target levanta el stub de Telegram, corre
el flujo completo y, pase o falle, restaura la configuración real de `.env`. Deja en
la base una aplicación `smoke-<ts>`. Si preferís arrancar con la base vacía, después
del smoke corré `make prod-down`, después
`docker volume rm intellops_intellops-db-data`, y por último `make prod-up`.

**2. Rotar el Admin semilla.** La migración 0002 crea
`admin@intellops.local` / `admin-dev-password`, que es pública. Los pasos son
crear el admin real y desactivar el semilla:

```bash
API=http://192.168.1.130/api
TOKEN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@intellops.local","password":"admin-dev-password"}' \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')

curl -s $API/users -H "Authorization: Bearer $TOKEN"   # anotá user_id y role_id del semilla

curl -s -X POST $API/users -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Nombre","email":"vos@frlp.utn.edu.ar","password":"<fuerte>","role_id":<role_id del Admin>}'

# Con un token del admin NUEVO (re-login):
curl -s -X PUT $API/users/<user_id del semilla> -H "Authorization: Bearer $TOKEN_NUEVO" \
  -H 'Content-Type: application/json' -d '{"is_active": false}'
```

A partir de acá, `make prod-smoke` necesita
`SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD=...`.

**3. Aplicaciones y API keys.** Se crean como indica
[`preparar-sitio-piloto.md`](../guias/preparar-sitio-piloto.md) §2, usando
`API=http://192.168.1.130/api`. La key va en el agente RUM del sitio
(`data-api-key`) y en la sonda (`PROBE_API_KEY`). El panel no la pide.

**4. Usuarios del panel.** Al panel se entra con email y contraseña (JWT de
30 min, guardado sólo en la pestaña). Pueden leer los roles `Admin` y `Researcher`.
Cada persona necesita su propio usuario, que se crea con el `POST /users` del paso 2
y el `role_id` que corresponda. Desde el panel se elige la aplicación a mirar.

## 7. Backups

```bash
sudo cp deploy/gidas/intellops-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now intellops-backup.timer
make prod-backup                         # primer backup a mano
systemctl list-timers intellops-backup.timer
```

El backup hace un `pg_dump -Fc` diario a las 03:00 en `/var/backups/intellops` y guarda
14 días. Estos dumps viven en la misma VM: para sobrevivir a la pérdida del disco
hacen falta también los backups de Proxmox (vzdump) o una copia a otro host. La
forma de restaurar está en el encabezado de [`deploy/gidas/backup.sh`](../../deploy/gidas/backup.sh).

## 8. Sonda HTTP (opcional)

```bash
cp deploy/gidas/probe.env.example probe.env && chmod 600 probe.env
$EDITOR probe.env                        # PROBE_TARGET_URL y PROBE_API_KEY
echo 'COMPOSE_PROFILES=probe' >> .env
make prod-up
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f intellops-probe
```

La sonda corre dentro de la red del compose y reporta a `http://intellops-core:8000`.
Para que pueda medir sitios de la LAN, la VM tiene que alcanzarlos.

## 9. Actualizar y volver atrás

```bash
make prod-backup                          # siempre antes
git fetch && git checkout <nuevo-tag>
make prod-up                              # core corre las migraciones al arrancar
make prod-fe                              # si cambió la SPA
```

Para volver atrás, el orden de preferencia es:
1. Restaurar el snapshot de Proxmox.
2. Hacer `git checkout <anterior>` y `make prod-up`.
3. Si hubo una migración: `alembic downgrade` (ver [`deploy-v1.0.md`](deploy-v1.0.md) §5) o restaurar el dump.

**No escalar `intellops-core`.** La cola de ingesta vive dentro del proceso, así que
tiene que haber un solo contenedor con un solo worker de uvicorn.

## 10. Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `502 Bad Gateway` en `/api/` | SELinux bloquea a nginx, o core no está arriba | `getsebool httpd_can_network_connect`; `make prod-ps`; `sudo ausearch -m avc -ts recent` |
| `403` o página en blanco en `/` | docroot sin contexto SELinux o vacío | `sudo restorecon -R /var/www/intellops`; volver a correr `make prod-fe` |
| Core reinicia con `ModuleNotFoundError` o `Permission denied` en `/app/src` | se levantó sin el override (bind mount de dev) | usar siempre `make prod-*`, nunca `docker compose up` a secas |
| `required variable JWT_SECRET is missing` | falta `.env` o se corre desde otro directorio | `cd /opt/intellops` |
| El panel funciona en la VM pero no desde la LAN o Twingate | firewalld o el recurso de Twingate | `firewall-cmd --list-services` (tiene que aparecer `http`); revisar los puertos del recurso en Twingate |
| Error de compose con `!reset`/`!override` | Compose viejo | actualizar `docker-compose-plugin` a 2.24.4 o más |
| La sonda se cae al arrancar con `unknown probe environment variables` | typo o variable vacía en `probe.env` | corregir; borrar las líneas vacías opcionales |
| Alertas en `Pending` | no hay canal configurado | ver §4 |
