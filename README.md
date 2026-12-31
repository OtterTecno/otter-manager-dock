# Otter Manager Dock

**Otter Manager Dock** es un administrador web completo para Docker en **un solo proyecto Node.js 24 LTS** (`node:24-alpine`), combinando backend (**Fastify v5 · ESM · Patrón Repository · `node:sqlite` nativo**) bajo `/api` y frontend (**React 19 + Vite + Tailwind CSS v4**, tema claro/oscuro, i18n `ES | EN`, WebSockets en tiempo real) en el puerto **`4001`**.

## Funcionalidades Principales

### Infraestructura
- **Hosts Docker (Standalone)**: Registro local vía `/var/run/docker.sock` con prueba de conexión, recursos en vivo (CPU, RAM, contenedores activos/parados), Health Check y **fecha/hora del host en vivo por WebSocket**.
- **Contenedores**: Listado ordenado por nombre, búsqueda con debounce, acciones (`start`, `stop`, `restart`) e **inspector inline** con pestañas:
  - **Logs en vivo**, **Consola TTY interactiva** por WebSocket (`/api/ws/exec`, soporta `top`, `Tab`, `Ctrl+C`, colores ANSI), **Resumen** (monitoreo en vivo CPU/RAM/Red/Disco + puertos + IP/red), **Editar** (recreación estilo Dockhand + Portainer con contenedor detenido), **Imagen** (Layer Stack visual), **Procesos**, **Red**, **Volúmenes** (con `Propagation` y copia rápida), **Entorno** (secretos enmascarados), **Etiquetas**, **Seguridad**, **Recursos**, **Salud** y **JSON**.
- **Imágenes**: Listado con contenedores en uso, **`docker system df`** (espacio usado y recuperable), inspector inline (metadatos, **Capas** visual tipo Layer Stack y **RootFS**), eliminación y **Limpiar sin uso (`Prune`)**.
- **Redes**: Listado con contenedores conectados e IPs, creación inline, inspector con asignación/desconexión directa de contenedores, eliminación protegida y **Limpiar sin uso (`Prune`)**.

### Observabilidad y Logs Rotativos (`config/log/`)
- **Monitor (Stats) en Vivo**: Tabla tipo `top` conectada en stream real (`/api/ws/stats` → `docker stats --stream`) con sparklines de CPU y estadísticas **Mín / Prom / Máx**.
- **Archivos Log Docker**: Visor inline agrupado por tipo (`APP`, `CRON`, `DOCKER`, `HEALTH`, `STATS`, `DOCKER LOG NATIVO`), diferenciación visual **Actual** vs **Histórico**, filtros combinables y descarga en **`.tar.gz`** (individual o paquete del día anterior).
- **Logs Nativos (`docker logs`)**: Extracción por contenedor en `config/log/docker_log_nativo/` con cursor en SQLite, fecha de inicio configurable, avance adaptativo cada 20s para históricos sin duplicar días ya existentes, y retención **Sin límite** o **Rotativo por días** (habilitado solo al completar el 100%).

### Administración y Remotos
- **Usuarios y Grupos (RBAC)**: Roles **`admin`**, **`operator`** (aislado únicamente a los contenedores asignados a sus grupos) y **`auditor`** (solo lectura).
- **Procesos y Cron (Loop único unificado)**: Verificación de salud de hosts, compresión diaria a `.tar.gz` con hora configurable (`00:00` por defecto), y monitoreo de recursos `docker stats` por intervalo o stream continuo con **tolerancias configurables** (CPU Δ%, Memoria Δ MB, Red Δ KB).
- **Modo de Nodo (Master / Agente)**: Módulo integrado en el backend para activar **Modo Agente** (`/api/agent/health` protegido por Bearer token) o **Modo Master** (habilita la sección **Remotos → Hosts Remotos**).

## Estructura del Proyecto

```text
otter-manager-dock/
├── config/
│   ├── db/otter-dock.sqlite     # Base de datos SQLite (usuarios, sesiones, hosts, grupos, cron, cursores)
│   └── log/                     # Logs rotativos diarios (.log y .log.tar.gz)
│       ├── conteiner_log/       # Métricas docker stats por contenedor
│       └── docker_log_nativo/   # Logs nativos stdout/stderr por contenedor y día
├── src/
│   ├── backend/
│   │   ├── agent/               # Módulo integrado de Modo Master / Modo Agente
│   │   ├── config/              # env.js y database.js (node:sqlite)
│   │   ├── cron/                # Módulo unificado de Cron
│   │   ├── repositories/        # Patrón Repository (SQLite)
│   │   ├── services/            # Docker Engine client, loggers rotativos, scheduler
│   │   ├── controllers/         # Controladores HTTP
│   │   ├── routes/              # Rutas Fastify v5 con validación de esquemas y RBAC
│   │   ├── plugins/             # Seguridad (HttpOnly, CSRF, CSP) y WebSockets RFC 6455
│   │   ├── app.js
│   │   └── server.js
│   └── frontend/                # React 19 + Vite + Tailwind CSS v4 (paleta #0A0A0C/#1E1F25/#3B3F4A/#FFB000/#F2F5F8)
├── Dockerfile                   # Multi-stage con node:24-alpine (dev y prod)
├── docker-compose.yml           # Entorno LOCAL (watch en frontend y backend)
├── docker-compose.prod.yml      # Entorno PRODUCCIÓN (un solo proceso node, ~60-100 MB RAM)
└── README.md
```

## Requisitos Previos

- [Docker](https://docs.docker.com/get-docker/) y Docker Compose v2

## Ejecución

### Modo Producción (Recomendado — ~60–100 MB RAM)

No requiere archivo `.env`; todas las variables tienen valores por defecto en [docker-compose.prod.yml](file:///root/code/otter-manager-dock/docker-compose.prod.yml) y el backend genera un `SESSION_SECRET` aleatorio seguro si no se define:

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

- **Panel Admin y API**: `http://127.0.0.1:4001`
- **Credenciales iniciales** (si la BD SQLite está vacía): `admin@otterdock.local` / `admin123` (puedes sobreescribir `ADMIN_PASSWORD`, `SESSION_SECRET`, `CORS_ORIGINS` o activar `COOKIE_SECURE=true` detrás de HTTPS).

Verificar consumo de memoria:
```bash
docker stats --no-stream otter-manager-dock-prod
```

### Modo Local (Desarrollo con Hot-Reload)

```bash
docker compose up --build
```

> En modo desarrollo (`npm run dev`), Vite + esbuild corren en modo `--watch` (~500–650 MB RAM adicionales) para recompilar cambios al instante. En producción no se ejecuta Vite.

### Detener los servicios

```bash
# Producción
docker compose -f docker-compose.prod.yml down

# Local
docker compose down
```

## Endpoints Principales (`/api` y WebSockets)

| Tipo | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Estado del servicio |
| `POST` | `/api/auth/login` · `/api/auth/logout` · `GET /api/auth/me` | Autenticación con cookie `HttpOnly` + CSRF |
| `GET/POST/DELETE` | `/api/hosts` · `POST /api/hosts/test` | Registro, prueba y conexión del host Docker |
| `GET/POST` | `/api/hosts/:id/containers` · `inspect` · `logs` · `stats` · `top` · `recreate` | Gestión e inspección completa de contenedores |
| `GET/DELETE/POST` | `/api/hosts/:id/images` · `inspect` · `prune` · `GET /api/hosts/:id/system/df` | Administración de imágenes y uso de disco |
| `GET/POST/DELETE` | `/api/hosts/:id/networks` · `inspect` · `connect` · `disconnect` · `prune` | Administración de redes y asignación de contenedores |
| `GET/POST` | `/api/jobs` · `/api/jobs/:id` · `/api/jobs/:id/run` | Módulo Cron unificado |
| `GET/POST` | `/api/logs/files` · `download` · `previous-day/download` · `stats-tolerance` · `native-cursors` | Logs rotativos, compresión `.tar.gz`, tolerancias y backfill |
| `GET/POST` | `/api/agent/config` · `GET /api/agent/health` · `/api/remote-hosts` | Modo Master / Agente y hosts remotos |
| `WS` | `/api/ws/hosts` · `/api/ws/stats` · `/api/ws/exec` | Estado + reloj del host, stream `docker stats` y consola TTY |
