# DoTask

Aplicación de gestión de tareas en equipo, tipo Microsoft To Do, multiplataforma.

## Stack

- **Frontend**: React + Vite + TypeScript + Tailwind CSS + shadcn/ui
- **PWA**: Workbox (vite-plugin-pwa)
- **Móvil**: Capacitor (Android / iOS)
- **Backend**: NestJS + Prisma
- **Base de datos**: PostgreSQL
- **Cache / Colas**: Redis + BullMQ
- **Autenticación**: cuenta de Google (OAuth 2.0 / OpenID Connect) y sesión propia firmada
- **Despliegue**: Dokploy (Docker)

## Estructura

```
DoTask/
├── apps/
│   ├── web/          # Frontend React + Vite + PWA
│   └── api/          # Backend NestJS + Prisma
├── packages/
│   └── shared/       # Tipos y validaciones compartidas (Zod)
├── docs/             # Plan constitutivo, despliegue Dokploy (DEPLOY-DOKPLOY.md)
├── docker-compose.yml
└── README.md
```

## Funcionalidades

- **Barra lateral estilo Microsoft To Do**: listas inteligentes con contadores (Mi día, Importante, Planeado, Asignado a mí, Tareas), proyectos plegables con sus listas, búsqueda, creación rápida de proyectos y listas, y panel deslizable en el celular.
- **Mi día**: lista personal que se reinicia cada día, con panel de **Sugerencias** (pendientes de días anteriores, vencidas, para hoy, próximos 7 días, importantes).
- **Alertas en todos los dispositivos**: recordatorios, tareas vencidas y un **resumen de la mañana** (por defecto a las 7:00 en la zona horaria del usuario) con los eventos, bloques de tiempo y tareas del día y la primera cita; al tocarlo se abre la vista «Hoy» del calendario. Se guardan en una bandeja (campana del encabezado) y llegan por Web Push al celular y al navegador. La app de Windows las muestra como notificaciones nativas, sigue en la bandeja del sistema al cerrar la ventana y puede iniciar con Windows. Las claves VAPID se generan solas si no se definen.
- **Archivar proyectos**: con confirmación de seguridad (hay que escribir el nombre). El proyecto y sus tareas quedan archivados (no completados), dejan de verse y avisar, y se pueden reactivar desde «Archivo». Solo un proyecto archivado puede eliminarse (en la app, el API y el conector).
- **Panel de detalle de la tarea** como en To Do: pasos, Mi día, recordatorio, vencimiento, inicio, repetición, estado, responsable, categorías, archivos de Google Drive, chats de Claude y nota.
- **Conector MCP** para que Claude revise, cree, edite y complete tareas.

## Desarrollo local

### Requisitos

- Node.js >= 20
- PostgreSQL 16+ (o usar docker-compose)
- Redis 7+ (o usar docker-compose)
- Un ID de cliente OAuth de Google (tipo «Aplicación web») con la URI de redirección `http://localhost:3000/v1/auth/callback`

### Inicio rápido

```bash
# 1. Instalar dependencias
npm install

# 2. Levantar Postgres y Redis (puertos solo en 127.0.0.1)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis

# 3. Configurar variables de entorno
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
# Editar ambos archivos con tus credenciales de Google, SESSION_SECRET y DB

# 4. Generar cliente Prisma y ejecutar migraciones
npm run prisma:generate --workspace=apps/api
npm run prisma:migrate --workspace=apps/api

# 5. Ejecutar las pruebas del API
npm run test:api

# 6. Iniciar backend
npm run dev:api

# 7. En otra terminal, iniciar frontend
npm run dev:web
```

El frontend estará en `http://localhost:5173` y el API en `http://localhost:3000`.

## Modelo de datos

```
Workspace → Project → TaskList → Task → TaskStep
```

Las tareas siguen el modelo de Microsoft To Do: pasos, estado, importancia (estrella), inicio, vencimiento, recordatorio, repetición, categorías del espacio, archivos de Google Drive y chats de Claude vinculados (solo enlaces; DoTask no almacena archivos).

Consultar [docs/PLAN-CONSTITUTIVO.md](docs/PLAN-CONSTITUTIVO.md) para el detalle completo de arquitectura, base de datos y decisiones técnicas.

## Seguridad del API

- Sesión: cookie `dotask_session` **firmada** (HMAC-SHA256, caducidad 7 días) con `SESSION_SECRET`. Las cookies antiguas sin firmar se rechazan.
- Login con Google: flujo de código con `state` y PKCE (S256); se verifica el `id_token` y se exige correo verificado. Las cuentas previas se vinculan por correo en el primer acceso.
- Toda entrada se valida con los esquemas Zod de `packages/shared` (campos desconocidos → 400).
- Cada ruta comprueba la membresía del espacio y que el proyecto, la lista o la tarea pertenezcan a ese espacio.
- `helmet`, límite de 120 peticiones/min por cliente y 5/min en `invitations/accept` y `dev-login`.

## Archivar, cancelar, eliminar y Papelera

- **Tareas**: menú «⋯» en cada fila y en el panel de detalle → *Archivar*, *Cancelar tarea* o *Eliminar*. Las tres muestran «Deshacer»; eliminar manda la tarea a la **Papelera**.
- **Listas**: en la página del proyecto, *Archivar* (sale de la barra lateral con sus tareas) o *Eliminar* (a la Papelera). Siempre queda al menos una lista.
- **Proyectos**: menú «⋯» → *Archivar proyecto* (cualquier miembro). Un proyecto archivado se puede *Mover a la Papelera*, pero **solo lo hace el dueño del espacio** (la API responde 403 a los demás).
- **Archivo** (`/workspaces/:id/archivo`): pestañas *Archivo* (proyectos, listas y tareas archivados o cancelados, con *Restaurar*) y *Papelera* (`?ver=papelera`: lo eliminado, con quién y cuándo, los días que le quedan, *Restaurar*, *Eliminar definitivamente* y *Vaciar papelera*).
- **Papelera**: lo eliminado se restaura durante **30 días**; luego `TrashService` lo purga (cada hora; se apaga con `TRASH_PURGE_ENABLED=false`). Una tarea cuya lista o proyecto también está en la Papelera vuelve con ellos. Un proyecto vuelve a *Archivo*.
- Lo archivado o eliminado no aparece en listas, Mi día, sugerencias, contadores, avisos, calendario ni en el conector de Claude: todo usa `tasks.archived_at`. `archive_reason` es `archived` | `cancelled` | `project` | `list` | `deleted`; `project` y `list` marcan las tareas que se archivaron con su proyecto o lista (solo lectura, vuelven al restaurarlos).
- Migraciones: `20261213120000_archivar` y `20261215120000_papelera_y_listas` (`deleted_at` + `deleted_by_id` en tareas, listas y proyectos; `archived_at` + `archived_by_id` en listas). Ambas aditivas.
- API: `POST …/tasks/:id/archive` (`{ reason }`), `POST …/tasks/:id/restore`, `DELETE …/tasks/:id` (a la Papelera), `POST …/projects/:pid/lists/:id/archive|restore`, `DELETE …/projects/:pid/lists/:id`, `POST …/projects/:id/archive|restore`, `DELETE …/projects/:id` (solo el dueño), `GET …/archive`, `GET|DELETE …/trash`, `POST …/trash/:tipo/:id/restore`, `DELETE …/trash/:tipo/:id` (`tipo`: `tasks` | `lists` | `projects`).
- Conector MCP: `archive_task`, `restore_task`, `archive_list`, `restore_list`, `delete_task` y `delete_project` (a la Papelera, con vista previa y `confirm`), `list_trash` y `restore_from_trash`.

## Fechas en lenguaje natural

«Agregar una tarea» entiende fechas en español y muestra lo que reconoció antes de guardar («Vence mañana · aviso 17:00 · se repite: cada semana: lun»). La ✕ de la etiqueta lo ignora.

- Fechas: «hoy», «mañana», «pasado mañana», días de la semana («el viernes», «el próximo lunes»), «3 de enero», «15/1», «en 3 días», «dentro de 2 semanas».
- Horas (quedan como aviso): «5pm», «17:00», «a las 9», «a las 5 de la tarde». Una hora sin fecha es para hoy o, si ya pasó, para mañana.
- Repeticiones, con el mismo formato que las tareas: «cada día», «cada lunes», «todos los martes y jueves», «de lunes a viernes», «cada 2 semanas», «cada mes el 5», «cada año».
- **«Crear evento»** del calendario entiende lo mismo y además rangos de horas: «Reunión mañana de 3 a 4pm», «Demo el viernes 15:00-16:30», «Taller de 11 a 1pm», «Yoga cada martes 7am». Muestra «mañana · 15:00–16:00» y llena Empieza, Termina y Repetir; sin día se usa el del hueco elegido y sin fin, su duración. Sin «am/pm», una hora de 1 a 6 se toma de la tarde. Si se cambia un campo a mano, lo reconocido queda fijo y el título queda limpio.
- `src/lib/naturalDate.ts` usa reglas propias y chrono-node (es). Se carga en su propio archivo, aparte del resto. Sus pruebas son una tabla de frases.

## Ordenar arrastrando

- **Tareas de una lista**: se arrastran para cambiar su orden, que ven todos los del espacio. Las completadas no se mueven.
- **Mi día**: tiene su orden propio y personal; una tarea nueva en Mi día queda al final.
- **Pasos**: se ordenan con el asa que aparece a la izquierda de cada paso.
- **Mover a otra lista**: soltar una tarea sobre una lista de la barra lateral la mueve allí, con aviso y «Deshacer».
- Con ratón hay que desplazar 6 px (un clic sigue abriendo la tarea); con el dedo, mantener pulsado un momento; con teclado, enfocar la fila y usar espacio y flechas.
- API: `PUT lists/:lid/order`, `PUT tasks/:id/steps/order` y `PUT my-day/order` (`{ day, ids }`). El orden se guarda en `sort_order`; el de Mi día, en `my_day_entries.sort_order` (migración `20261216120000_orden_mi_dia`). Interfaz con dnd-kit (`components/dnd/`).

## Calendario

Calendario estilo Google en `/workspaces/:id/calendario` (ítem «Calendario» de la barra lateral), con FullCalendar (plugins MIT, cargado solo al abrirlo):

- Vistas Día («Hoy», por defecto), 4 días, Semana, Mes y Agenda. Atajos: `C` crear evento, `T` hoy, `D` día, `X` 4 días, `W` semana, `M` mes, `A` agenda, `J`/`K` siguiente/anterior.
- **Tareas de hoy** a la izquierda (Mi día, las que vencen hoy y las vencidas): se completan con la casilla y se **arrastran al calendario** para reservarles tiempo (bloque de 1 h que se estira).
- Eventos: botón **«+ Crear»** (o la tecla `C`), clic o arrastre sobre un hueco para crear; arrastrar para mover; estirar para cambiar la duración; clic para editar o borrar.
- Las tareas con vencimiento salen en «Todo el día». Los bloques de tarea tienen borde punteado y casilla; al completar la tarea se **recortan** a la hora real (el futuro se borra y el pasado queda igual).
- Calendarios: «Mi calendario» (personal) y uno del espacio, con casillas para mostrar u ocultar.
- **Repeticiones** (diaria, días laborables, semanal, mensual, anual; en la zona horaria del evento): al mover, editar o borrar una repetición se elige, como en Google, «Este evento», «Este evento y los siguientes» (parte la serie) o «Todos los eventos». Las excepciones se guardan en `calendar_event_exceptions`.
- **Avisos de eventos** («Al empezar», 5, 10 o 30 min, 1 h o 1 día antes): push y campana, con el sonido `reminder`. Los revisa cada minuto `EventAlertsService` y cada aviso queda en `calendar_event_notifications`, así que nunca se repite. Calendario personal: avisa a su dueño; del espacio: a todos los miembros.
- API: `GET …/calendar?from&to` (devuelve cada repetición con `occurrenceStart`), `GET|POST …/calendars`, `POST …/events`, `PATCH …/events/:id` (con `scope` y `occurrenceStart` para las repeticiones), `DELETE …/events/:id?scope&occurrenceStart`, `POST …/tasks/:id/schedule`. Migración `20261214120000_calendario` (aditiva).


### Google Calendar (C5)

- En la columna del calendario, **«Conectar Google Calendar»** pide a Google el permiso `calendar.events`. Cada persona conecta su propia cuenta.
- Los eventos del calendario principal de Google salen en azul y en **solo lectura**; al hacer clic se abren en Google. Se muestran u ocultan con su casilla.
- En un evento de DoTask, **«Copiar a Google»** lo crea en Google con su repetición, avisos y un enlace a DoTask. Si ya se copió, el botón dice **«Actualizar en Google»** y cambia esa copia. Las copias no salen dos veces.
- El refresh token se guarda **cifrado** (AES-256-GCM, clave derivada de `SESSION_SECRET`) en `google_calendar_links` (migración `20261217120000_google_calendar`). «Desconectar» revoca el permiso en Google y borra el token.
- Usa el mismo cliente OAuth y la misma URL de retorno que el inicio de sesión (`GOOGLE_REDIRECT_URI`): no hay variables nuevas. En Google Cloud hay que **activar la Google Calendar API** y añadir el permiso `…/auth/calendar.events` a la pantalla de consentimiento. Mientras la app de Google esté en modo de prueba, solo los usuarios de prueba pueden conectar.
- API: `GET /v1/google-calendar`, `GET /v1/google-calendar/connect`, `GET /v1/google-calendar/events`, `DELETE /v1/google-calendar` y `POST /v1/workspaces/:wid/calendar/events/:id/google`.

## Identidad visual

Logo con destello (`branding/`, `components/brand/`), paleta de la guía como variables de Tailwind en `src/index.css` (`bg-brand`, `text-ink`, `bg-spark`…), íconos de la PWA y de Android, y celebración (`components/feedback/`) cuando se completa todo Mi día, junto con el sonido `all-done`.

## Sonidos

Kit de 15 sonidos propios en `apps/web/public/sounds/` (mp3) y `apps/web/src/lib/sounds.ts`. Qué suena en cada acción lo decide `src/lib/taskSounds.ts` (con pruebas en `npm test --workspace=apps/web`):

- Completar (`task-complete`; `all-done` si era la última pendiente de Mi día), desmarcar, crear, marcar pasos, estrella, añadir a Mi día, archivar/cancelar, eliminar, deshacer y errores de una acción.
- Avisos push con la app abierta: el service worker avisa a la pestaña visible y suena `reminder` o `task-overdue` (la notificación usa el sonido del sistema).
- En la barra lateral, «Sonidos de la app»: activar, volumen, «Probar» y el toque opcional al abrir paneles (apagado por defecto). Se guarda por dispositivo.

## Conector de Claude (MCP)

DoTask expone un servidor MCP remoto en `https://api.app-sprint.com/mcp` para añadirlo en Claude como conector personalizado.

- **Lectura** (scope `tasks:read`): `list_workspaces`, `list_projects` (proyectos con sus listas), `list_lists`, `list_members`, `list_categories`, `list_tasks` (filtros por espacio, lista, estado, fechas, texto, asignadas a mí, importantes, Mi día y categoría), `list_tasks_for_chat` y `get_task`.
- **Escritura** (scope `tasks:write`): `create_project` (con la lista «Tareas»), `create_list`, `create_task` (pasos, fechas, recordatorio, repetición, categorías, Mi día y chat vinculado), `update_task`, `complete_task` (con nota opcional como comentario), `add_step`, `toggle_step`, `add_to_my_day` y `link_task_to_chat`. **Nunca borran.** Los cambios quedan marcados con `source = claude`.
- **Calendario**: lectura con `get_day_agenda` (el día: eventos, bloques y tareas que vencen), `list_events` (rango, con cada repetición) y `find_free_time` (huecos libres en el horario de trabajo, hasta 14 días). Escritura con `create_event`, `update_event` (con `scope` para las repeticiones) y `schedule_task` (reserva tiempo para una tarea; 1 h por defecto). Así Claude puede «organizar tu día»: mira la agenda y los huecos, propone un plan y reserva los bloques cuando lo apruebas. No borra eventos.
- Todo se limita a los espacios del usuario y reutiliza los servicios y esquemas de la API REST, así que Claude puede hacer lo mismo que el usuario en la app y nada más. Si el cliente no pide scopes, se conceden ambos; un token antiguo de solo lectura no ve las herramientas de creación hasta reconectar el conector.
- **Autorización**: servidor OAuth 2.1 propio (Google no admite el registro dinámico de clientes): `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, `/oauth/register`, `/oauth/authorize` (pide el login con Google y una pantalla «Permitir»), `/oauth/token` (PKCE S256 obligatorio, tokens de 1 h y refresco de 30 días).
- Los tokens son valores firmados con `SESSION_SECRET` (sin tablas nuevas). No se revocan uno a uno: cambiar `SESSION_SECRET` invalida todos (y las sesiones web).
- El token del conector solo sirve en `/mcp`; la API REST sigue exigiendo la cookie de la web.

## Apps de Windows y Android

- **Windows** (`apps/desktop`): Electron que abre la web. Como Google no permite iniciar sesión en ventanas embebidas, el login se hace en el navegador del sistema y vuelve a la app con `dotask://auth` protegido con PKCE (`/v1/auth/login?client=desktop` → `/app/abrir` → `/v1/auth/desktop/exchange`).
- **Android** (`apps/android`): Trusted Web Activity (Chrome a pantalla completa). Requiere `apps/web/public/.well-known/assetlinks.json` con la huella SHA-256 de la clave de firma.
- **Publicación**: `.github/workflows/release-apps.yml` compila ambas y las sube a GitHub Releases al subir una etiqueta `apps-vX.Y.Z`. La página de inicio enlaza a `releases/latest/download/DoTask-Setup.exe` y `DoTask.apk`.
- Secretos de Actions para Android: `ANDROID_KEYSTORE_BASE64` y `ANDROID_KEYSTORE_PASSWORD`. **Guarda una copia de la clave**: sin ella no se pueden publicar actualizaciones que se instalen encima de la app.

## Despliegue (Dokploy / Docker)

La configuración aplicada en el repo (Compose, Traefik, variables, builds con `VITE_API_URL`, migraciones Prisma, red `dokploy-network`) está descrita en **[docs/DEPLOY-DOKPLOY.md](docs/DEPLOY-DOKPLOY.md)**.
