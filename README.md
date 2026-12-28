# Otter Manager Dock

**Otter Manager Dock** es un administrador web para contenedores Docker en **un solo proyecto Node.js 24 LTS** (última versión estable en Docker), organizado internamente en dos módulos (`src/backend` y `src/frontend`), corriendo todo en el puerto **`4001`** con el backend expuesto bajo la ruta **`/api`**.

## ¿Qué hace el proyecto?

- **Panel de Administración (`src/frontend`)**: Interfaz web responsiva con estilo **amarillo y blanco** construida con **React + Vite + Tailwind CSS**, servida en `http://localhost:4001`.
  - Inicio de sesión seguro para administradores mediante cookies `HttpOnly` + protección CSRF.
  - Resumen de contenedores (totales, activos y detenidos).
  - Búsqueda y filtrado por estado (`Todos`, `Activos`, `Detenidos`).
  - Creación, inicio, detención y eliminación de contenedores desde modales integrados.
- **API REST (`src/backend`)**: Construida con **Fastify v5** usando **ESM (`// ESM`, `"type": "module"`)** y **Patrón Repository** (`repositories -> services -> controllers -> routes`), montada bajo **`/api`**.
  - Validación de esquemas JSON en todas las rutas.
  - Hashing de contraseñas con `crypto.scrypt` y comparación segura en tiempo constante.
  - Rate limiting, cabeceras de seguridad (CSP, `X-Frame-Options`, `X-Content-Type-Options`) y CORS estricto.

## Estructura del Proyecto

```text
otter-manager-dock/
├── src/
│   ├── backend/                 # Módulo Backend (Fastify v5 + ESM + Repository Pattern -> /api)
│   │   ├── config/env.js
│   │   ├── repositories/        # BaseRepository, ContainerRepository, UserRepository
│   │   ├── services/            # Lógica de negocio
│   │   ├── controllers/         # Controladores HTTP
│   │   ├── routes/              # Rutas Fastify v5 con validación de esquema
│   │   ├── plugins/             # Seguridad, sesiones y CSRF
│   │   ├── app.js               # Sirve /api/* y el frontend compilado (dist/)
│   │   └── server.js            # Corre en el puerto 4001
│   └── frontend/                # Módulo Frontend (Tailwind CSS amarillo/blanco + Admin)
│       ├── components/          # LoginView y AdminDashboard
│       ├── api.js
│       ├── App.jsx
│       ├── index.css
│       └── main.jsx
├── index.html
├── vite.config.js
├── package.json                 # Un solo proyecto Node.js ("type": "module")
├── Dockerfile                   # Multi-stage con node:24-alpine (dev y prod)
├── docker-compose.yml           # Compose para entorno LOCAL (puerto 4001)
├── docker-compose.prod.yml      # Compose para entorno PRODUCCIÓN (puerto 4001)
├── .env.example
└── README.md
```

## Requisitos Previos

- [Docker](https://docs.docker.com/get-docker/) y Docker Compose v2
- (Opcional para ejecución sin Docker) Node.js 24 LTS

## Instalación y Uso

### 1. Configurar variables de entorno

Copia el archivo de ejemplo y define tus credenciales:

```bash
cp .env.example .env
```

Edita `.env` con una contraseña segura para `ADMIN_PASSWORD` (mínimo 8 caracteres) y una clave aleatoria de al menos 32 caracteres para `SESSION_SECRET`.

### 2. Ejecutar en modo Local (Desarrollo)

Usa `docker-compose.yml` para levantar el proyecto con recarga automática (*watch* en frontend y backend):

```bash
docker compose up --build
```

- **Panel Admin (Frontend)**: `http://localhost:4001`
- **Backend API (Fastify v5)**: `http://localhost:4001/api/health`

> Si no defines `ADMIN_PASSWORD` en desarrollo, el backend generará una contraseña temporal y la mostrará en los logs (`docker compose logs app`).

### 3. Ejecutar en modo Producción

Usa `docker-compose.prod.yml` (compilación multi-stage optimizada y usuario no-root en Node.js):

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

- **Panel Admin y API**: `http://localhost:4001` (API en `http://localhost:4001/api/*`)

> En producción, `ADMIN_PASSWORD` y `SESSION_SECRET` son obligatorios. Si faltan, el contenedor no arrancará (fail-closed).

### 4. Detener el servicio

```bash
# Local
docker compose down

# Producción
docker compose -f docker-compose.prod.yml down
```

## Endpoints Principales de la API (`/api`)

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Estado del servicio y versión de Node/Fastify |
| `POST` | `/api/auth/login` | Autenticación de administrador (cookie `HttpOnly` + CSRF) |
| `GET` | `/api/auth/me` | Verifica sesión activa |
| `POST` | `/api/auth/logout` | Cierra todas las sesiones del usuario |
| `GET` | `/api/containers` | Lista contenedores (soporta `?status=` y `?search=`) |
| `GET` | `/api/containers/stats` | Estadísticas generales |
| `POST` | `/api/containers` | Registra un nuevo contenedor |
| `POST` | `/api/containers/:id/action` | Ejecuta `start`, `stop` o `restart` |
| `DELETE` | `/api/containers/:id` | Elimina un contenedor |
