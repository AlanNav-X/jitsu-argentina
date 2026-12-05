# Servidor del sitio

`Codigo.gs` es un Google Apps Script que guarda en una hoja de cálculo:

- **Clases:** por fecha y sede, si hay clase o no. Por ejemplo, para confirmar una clase en un feriado.
- **Eventos:** clases regionales, seminarios u otras fechas especiales, cualquier día de la semana. Se ven en el sitio apenas se cargan.
- **Usuarios:** un administrador principal y los sensei, cada uno con sus sedes.
- **Mensajes:** lo que llega por el formulario de contacto. Además se reenvía por mail.

Ninguna contraseña está en el repositorio. Las de los sensei se guardan en la hoja como hash con sal, nunca en texto plano.

## Roles

| Rol | Qué puede hacer |
| --- | --- |
| Administrador principal | Todo. Se define en las propiedades del script. Su contraseña solo se cambia desde Google. |
| Administrador | Todo: clases y eventos de las dos sedes, y crear, editar y borrar usuarios. |
| Sensei | Activar o desactivar las clases de sus sedes; crear, editar y borrar sus propios eventos; cambiar su contraseña. |

## Instalación (una sola vez)

1. Crear una hoja de cálculo nueva en Google Drive, por ejemplo "Sitio Jiu Jitsu".
2. En la hoja, ir a **Extensiones → Apps Script**.
3. Borrar el contenido de `Código.gs`, pegar el de `servidor/Codigo.gs` y guardar.
4. Ir a **Configuración del proyecto** (engranaje) → **Propiedades del script** y agregar:
   - `ADMIN_USUARIO`: el usuario del administrador principal.
   - `ADMIN_CLAVE`: su contraseña.
   - `CONTACTO_EMAIL`: el mail que recibe las consultas del formulario.
5. Volver al editor y tocar **Implementar → Nueva implementación**:
   - Tipo: **Aplicación web**.
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier usuario**.
6. Autorizar los permisos que pide Google: la hoja de cálculo y el envío de mails para el formulario.
7. Copiar la **URL de la aplicación web**, que termina en `/exec`.
8. Cargarla en el hosting:
   - **Cloudflare Pages**: proyecto → **Settings → Variables and Secrets** → variable `API_CLASES` con esa URL (en *Production*). Después, **Deployments → Retry deployment** sobre el último, para que el sitio se vuelva a generar con la URL nueva.
   - **Local o GitHub Pages**: `API_CLASES=https://script.google.com/macros/s/…/exec node build.mjs`.
9. Entrar al sitio, tocar el candado del menú e ingresar con el administrador principal. En **Usuarios**, crear un usuario para cada sensei con su sede.

## Cambiar contraseñas

- **Administrador principal:** editar `ADMIN_CLAVE` en las propiedades del script. No hace falta volver a implementar.
- **Sensei y otros administradores:** cada uno desde **Mi cuenta** en el panel. Si alguien la olvida, un administrador le pone una nueva desde **Usuarios → Editar**.

## Si se modifica `Codigo.gs`

**Implementar → Administrar implementaciones → editar (lápiz) → Versión: nueva versión → Implementar.** Así la URL sigue siendo la misma y no hay que tocar el hosting.

## Seguridad

- Un usuario queda bloqueado 15 minutos después de 10 intentos fallidos, y el ingreso general después de 50.
- La sesión dura 6 horas. Si se borra un usuario, su sesión se corta en el siguiente cambio que intente.
- Los permisos se controlan en el servidor: un sensei no puede tocar otra sede aunque modifique la página.
- El formulario de contacto acepta hasta 30 mensajes por hora.
