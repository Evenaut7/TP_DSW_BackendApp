# Trabajo Práctico Desarrollo de Software - Aplicación Backend

## Profesores
- Meca, Adrian
- Tabacman, Ricardo

## Integrantes
- Joaquin Murua
- Valentino Laveggi
- Gabriel Romero (com 304)

---

# ⚙️ TP DSW - Backend App

[![Node.js](https://img.shields.io/badge/Node.js-43853D?style=flat&logo=node.js&logoColor=white)]()
[![Express.js](https://img.shields.io/badge/Express.js-404D59?style=flat&logo=express&logoColor=white)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)]()
[![MySQL](https://img.shields.io/badge/MySQL-4479A1?style=flat&logo=mysql&logoColor=white)]()
[![JWT](https://img.shields.io/badge/JWT-black?style=flat&logo=JSON%20web%20tokens)]()
[![Cloudinary](https://img.shields.io/badge/Cloudinary-3448C5?style=flat&logo=Cloudinary&logoColor=white)]()
[![Mocha](https://img.shields.io/badge/Mocha-8D6748?style=flat&logo=mocha&logoColor=white)]()

Repositorio backend para el Trabajo Práctico de DSW. Esta aplicación es una API RESTful encargada de gestionar los datos de los Puntos de Interés (PDI), manejar la subida de imágenes, asegurar la plataforma y proveer la información al frontend.

🔗 **Frontend asociado:** [TP_DSW_FrontendApp](https://github.com/TU_USUARIO/TU_REPOSITORIO_FRONTEND)

---

## ✨ Características Principales

* **Autenticación Segura (JWT):** Sistema de sesiones manejado mediante cookies `HttpOnly`. Implementa un flujo de rotación de tokens (Access y Refresh Token) para maximizar la seguridad y mejorar la experiencia del usuario.
* **Testing y Calidad de Código:** Suite completa de pruebas unitarias y de integración para garantizar la fiabilidad de los endpoints y controladores (incluyendo *mocks* y *stubs* para aislar la base de datos). Formateo estandarizado con Prettier.
* **Validación Estricta:** Uso de **Zod** a través de un middleware personalizado para asegurar que el `body`, `params` y `query` de cada petición cumplan con los esquemas de datos esperados, retornando errores tipados y semánticos.
* **ORM y Persistencia:** Integración con **MikroORM** para la gestión eficiente de la base de datos MySQL, con sincronización automática de esquemas en desarrollo.
* **Gestión Dinámica de Imágenes:** Integración con **Multer** para archivos temporales/locales y **Cloudinary** para el almacenamiento en la nube cuando se despliega en producción.

## 🛠️ Tecnologías Utilizadas

* **Entorno & Framework:** Node.js, Express.js, TypeScript
* **Base de Datos & ORM:** MySQL, MikroORM
* **Seguridad & Validación:** JSON Web Tokens (JWT), Zod, Cookie Parser
* **Archivos Multimedia:** Multer, Cloudinary SDK
* **Testing:** Mocha, Chai, Sinon (Mocks/Stubs), Supertest

## 🚀 Instalación y Uso Local

### 1. Clonar el repositorio
```bash
git clone https://github.com/Evenaut7/TP_DSW_BackendApp.git
cd TP_DSW_BackendApp
```

### 2. Instalar dependencias
Asegúrate de tener [Node.js](https://nodejs.org/) instalado. Luego ejecuta:
```bash
pnpm install
```

### 3. Variables de Entorno
Crea un archivo `.env` en la raíz del proyecto. Asegúrate de configurar todas las claves necesarias:

```env
# Configuración del Servidor
PORT=3000
NODE_ENV=development
BACKEND_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5173

# Base de Datos
DB_NAME=traveldb
DATABASE_URL="mysql://dsw:dsw@localhost:3306/traveldb"

# JWT Secrets (Configúralos en tu config/environment)
ACCESS_TOKEN_SECRET=tu_secreto_access
REFRESH_TOKEN_SECRET=tu_secreto_refresh

# Credenciales de Cloudinary (Para producción)
CLOUDINARY_CLOUD_NAME=tu_cloud_name
CLOUDINARY_API_KEY=tu_api_key
CLOUDINARY_API_SECRET=tu_api_secret

# Envío de correos (SMTP)
SMTP_HOST=smtp.ejemplo.com
SMTP_PORT=587
SMTP_USER=tu_usuario_smtp
SMTP_PASSWORD=tu_password_smtp
SMTP_FROM=eventos@ejemplo.com

# Envío de correos por la API de Brevo (si está definido, se usa en lugar de SMTP)
BREVO_API_KEY=tu_api_key_de_brevo
BREVO_SENDER=remitente_verificado_en_brevo@gmail.com
```

Las variables `SMTP_*` habilitan el aviso por correo a los usuarios que tienen en favoritos el punto de interés de un evento nuevo. Si falta alguna, no se envían correos y se registra una única advertencia. Railway bloquea el SMTP saliente en los planes gratuito y Hobby (el envío da timeout), por eso en producción se usa la API de Brevo por HTTPS: con `BREVO_API_KEY` y `BREVO_SENDER` (un remitente verificado en Brevo) se envía por ahí y `SMTP_*` queda como alternativa. El puerto `465` usa TLS implícito; cualquier otro puerto requiere STARTTLS.

### 4. Ejecutar el servidor de desarrollo
El ORM está configurado para actualizar los esquemas automáticamente mediante `syncSchema()`.
```bash
pnpm start:dev
```

## 📜 Scripts Disponibles

El proyecto utiliza `pnpm` como gestor de paquetes. Puedes ejecutar los siguientes comandos:

| Comando | Descripción |
|---|---|
| `pnpm start:dev` | Inicia el servidor en modo desarrollo con recarga automática usando `tsc-watch`. |
| `pnpm test` | Ejecuta la suite completa de pruebas unitarias e integrales con Mocha. |
| `pnpm build` | Compila el proyecto TypeScript a JavaScript en el directorio `/dist`. |
| `pnpm format` | Formatea todo el código fuente utilizando Prettier. |
| `pnpm seed` | Ejecuta el script para poblar la base de datos con datos iniciales. |
| `pnpm e2e:reset` | Vacía y vuelve a poblar la base `travel_e2e` (se niega a tocar cualquier otra). |
| `pnpm start:e2e` | Levanta la API sobre `travel_e2e`, en el puerto 3001 y sin envío de mails. |
| `pnpm geocode` | Ejecuta el script auxiliar para procesar la geolocalización de los PDI. |

## 📡 Endpoints Principales

*(Nota: Muchas rutas requieren de autenticación vía cookie y pasan por la validación de Zod antes de alcanzar el controlador).*

### Gestión de Usuarios
| Método | Endpoint | Permiso |
|---|---|---|
| `POST` | `/api/usuarios/register` | Público para `usuario` y `creador` privado. Un admin crea cualquier tipo, incluso municipal (`403` en otro caso). Requiere `localidad`. |
| `GET` | `/api/usuarios` | Admin |
| `GET` | `/api/usuarios/:id` | El propio usuario o un admin |
| `PUT` | `/api/usuarios/:id` | El propio usuario o un admin. Cambiar `tipo` requiere admin. Los campos desconocidos se ignoran. |
| `DELETE` | `/api/usuarios/:id` | Admin. Se rechaza (`409`), sin borrar nada, si tiene puntos de interés o eventos próximos a su cargo |

- `tipoCreador` (`privado` o `municipal`) solo existe para `creador`; si falta, es privado. Solo un admin lo cambia.
- Cada localidad admite un único creador municipal (`409`).
- La localidad se puede cambiar pero no quitar. La de un creador municipal solo la cambia un admin (`403`).
- Un usuario con puntos de interés no puede pasar a `usuario` ni a `admin` (`409`): primero hay que asignar sus puntos a otro creador.
- El dueño de un punto de interés debe ser un creador, al crearlo y al cambiarlo (`400`).

### Gestión de Puntos de Interés
| Método | Endpoint | Descripción |
|---|---|---|
| `GET` | `/api/puntosDeInteres` | Obtiene la lista de todos los PDI. |
| `POST` | `/api/puntosDeInteres` | Crea un nuevo Punto de Interés (Protegido por Zod/Auth). |

### Gestión de Eventos
| Método | Endpoint | Descripción |
|---|---|---|
| `POST` | `/api/eventos` | Crea un evento y avisa por correo a quienes tienen el punto de interés en favoritos. Un admin puede crear en cualquier punto; un creador, en puntos públicos o propios (`403` en otro caso, `404` si el punto no existe). |
| `PUT`, `PATCH` | `/api/eventos/:id` | Un admin, el dueño del punto o, en un punto público, el creador del evento (`403` en otro caso). No se puede cambiar el punto (`400`). Solo un admin cambia el `creador`, que debe ser un usuario creador. |
| `DELETE` | `/api/eventos/:id` | Los mismos permisos que la edición. |

**Festividades** (`tipo: "festividad"`): se repiten cada año en la misma fecha (un 29 de febrero pasa al 28), duran menos de un año y admiten una `imagen` opcional. Las crea, edita y borra el creador municipal de la localidad del punto, sea público o privado, o un admin; si las crea un admin quedan a nombre de ese municipal. El tipo no se puede cambiar. Como pertenecen al cargo municipal, no impiden cambiar o borrar a quien las creó.

**Periódicos** (`tipo: "periodico"`): se repiten los días de `dias` (1 lunes a 7 domingo, al menos uno) desde la fecha de `horaDesde`, con el mismo horario; cada fecha dura como máximo 24 horas. `repiteHasta` (`AAAA-MM-DD`, opcional; `null` la quita) fija la última fecha y `abreFeriado` es informativo. Los permisos son los de un evento común.

Cada evento devuelve `proxima` (`{ desde, hasta }` en curso o siguiente; `null` si ya es historial).

Cada evento guarda su `creador` (los anteriores no lo tienen y quedan a cargo del dueño del punto). El rol se lee de la base, así un cambio de rol rige de inmediato. Quien deja de ser creador no puede tener eventos próximos (`409`).

### Recomendaciones
| Método | Endpoint | Descripción |
|---|---|---|
| `GET` | `/api/puntosDeInteres/recomendados` | Requiere sesión. Hasta 6 puntos de la localidad del usuario con algún tag en común con sus favoritos o sus eventos agendados (incluidos los terminados). Cada tag pesa un punto por cada favorito y cada evento agendado que lo tiene; se ordenan por la suma de los pesos compartidos y luego por promedio. Excluye los favoritos y los puntos propios. Si la lista está vacía, `motivo` indica por qué: `SIN_LOCALIDAD`, `SIN_INTERESES` (sin favoritos ni eventos agendados) o `SIN_COINCIDENCIAS`. |

### Gestión de Reseñas
| Método | Endpoint | Descripción |
|---|---|---|
| `GET` | `/api/valoraciones?puntoDeInteres=:id` | Lista pública de reseñas (el filtro es opcional). Del autor solo se devuelven `id` y `nombre`. |
| `GET` | `/api/valoraciones/:id` | Detalle de una reseña (`404` si no existe). |
| `POST` | `/api/valoraciones` | Requiere sesión. Body: `puntoDeInteres`, `cantEstrellas` (1 a 5) y `comentario` (hasta 255 caracteres). El autor y la fecha los define el servidor. Una reseña por usuario y punto (`409`); `404` si el punto no existe. |
| `PUT` | `/api/valoraciones/:id` | Dueño o admin. Solo cambia `cantEstrellas` y `comentario`. |
| `DELETE` | `/api/valoraciones/:id` | Dueño o admin. |

### Gestión de Historias
| Método | Endpoint | Descripción |
|---|---|---|
| `GET` | `/api/historias` y `/api/historias/:id` | Consulta de historias. |
| `POST` | `/api/historias` | Admin, o creador dueño del punto de interés. `descripcion` de hasta 255 caracteres; `fechaHasta` es opcional. |
| `PUT` | `/api/historias/:id` | Admin o dueño del punto. Enviar otro `puntoDeInteres` responde `400`; `"fechaHasta": null` quita la fecha de fin. |
| `DELETE` | `/api/historias/:id` | Admin o dueño del punto. |

### Gestión de Imágenes (`multipart/form-data`)
| Método | Endpoint | Descripción |
|---|---|---|
| `POST` | `/api/imagenes` | Sube una nueva imagen y retorna la URL generada. |
| `PUT` | `/api/imagenes/:id` | Reemplaza una imagen existente. |
| `DELETE`| `/api/imagenes/:id` | Elimina una imagen del almacenamiento. |

## 📁 Estructura del Proyecto

```text
src/
├── controllers/    # Controladores (lógica de negocio por endpoint)
├── routes/         # Definición de rutas Express
├── models/         # Entidades de MikroORM (*.entity.ts)
├── middlewares/    # Funciones intermedias (sessionData.ts, schemaValidator.ts)
├── shared/         # Configuración global, seeders y utilidades (MikroORM, Multer)
├── tests/          # Archivos de pruebas unitarias e integrales (*.test.ts)
└── app.ts          # Punto de entrada y configuración de middlewares globales
```

---
*Proyecto desarrollado para la cátedra de Desarrollo de Software (DSW).*


## 🧪 Datos de prueba y base E2E

`pnpm seed` solo **inserta**: sirve para una base vacía. Genera 13 localidades, 39 puntos de interés (3 por localidad), 5 usuarios por localidad, 5 valoraciones por punto y 4 eventos por punto (2 semanales, 1 ya terminado y 1 próximo), historias en el punto principal de cada localidad y la festividad "Navidad en Rosario". Las fechas son relativas al día en que corre.

Todos los usuarios usan la contraseña `123456` y el dominio `dswdiscover.com` (por ejemplo `creador.rosario@dswdiscover.com` o `municipal.rosario@dswdiscover.com`); solo los tres integrantes del equipo (Valentino, Joaquín y Gabriel) usan su propio Gmail.

Para los tests E2E (ver el README del frontend) crear una vez la base vacía con `crear-base-e2e.sh` (en la carpeta que contiene ambos repos); después `pnpm e2e:reset` la deja lista antes de cada corrida.
