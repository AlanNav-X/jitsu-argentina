# Entorno de prueba en Cloudflare

El nuevo Worker sirve el sitio estático y la API privada/pública bajo /api/clases. Las cuentas pertenecen exclusivamente al personal. Los alumnos eligen clases y temas de interés desde «Avisos de clases» en el pie; la suscripción es por navegador y dispositivo. No hay dependencia de Google Apps Script.

## Despliegue automático

En GitHub Actions Secrets, configurar `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` y `PREVIEW_ADMIN_PASSWORD` (mínimo 12 caracteres). El workflow Cloudflare preview se ejecuta solo con pushes a `cloudflare-backend`; crea o reutiliza exclusivamente D1 y el Worker `jitsu-argentina-preview`, aplica migraciones, crea `alan.admin` si no existe, conserva claves VAPID y comprueba el sitio, calendario, API y acceso. Si la cuenta ya existe, no se cambia su contraseña. Los errores de permisos o credenciales aparecen en Actions. Ninguna modificación de DNS ni correo está incluida.

## Preparar una instancia aislada manualmente

Desde cloudflare-backend, con Node 24 y Wrangler autenticado en la cuenta autorizada:

1. Crear una base de datos de prueba con `npx wrangler d1 create jitsu-argentina-preview`. Copiar su UUID en la variable de entorno D1_PREVIEW_ID.
2. Ejecutar `node servidor/configurar-preview.mjs` y `npx wrangler d1 migrations apply jitsu-argentina-preview --remote --config wrangler.preview.json`. El archivo generado está ignorado por Git.
3. Definir ADMIN_USUARIO y ADMIN_CLAVE de manera privada (mínimo 12 caracteres); ejecutar `node servidor/crear-claves.mjs admin`. Ejecutar `npx wrangler d1 execute jitsu-argentina-preview --remote --config wrangler.preview.json --file .admin-preview.sql`. Eliminar el archivo local y limpiar la variable de contraseña. Nunca agregar credenciales al repositorio.
4. Ejecutar `node servidor/crear-claves.mjs vapid` para crear las claves del entorno de prueba. Conservar la clave privada en un secreto de Cloudflare. Ejecutar `DEMO=1 node build.mjs` y `npx wrangler deploy --config wrangler.preview.json`, después `npx wrangler secret bulk .vapid-preview.json --config wrangler.preview.json`. No compartir ni incorporar el archivo de claves al repositorio. No reutilizar claves de prueba en producción. Las notificaciones solo estarán activas si ambas claves existen.
5. En la URL workers.dev del Worker de prueba, comprobar ingreso, permisos, contacto, alta/cambio/baja de suscripción y enlace de notificación. Los iPhone requieren una aplicación web instalada en la pantalla de inicio. La cola se procesa cada cinco minutos.
6. Opcional: tras verificar una casilla de destino y un dominio remitente autorizado en Cloudflare Email, definir CONTACTO_EMAIL y REMITENTE, volver a generar la configuración local y desplegar el Worker de prueba. Los mensajes quedan registrados aunque falle el envío. No habilitar redirección ni modificar MX del dominio vigente desde la instancia de prueba.

El comando de compilación preserva las páginas existentes. La API permite cambios de clase por fecha, con horas alternativas, horarios semanales y eventos. Los feriados se toman del JSON del repositorio; mantenerlo actualizado anualmente con el script existente, revisando las fechas contra la fuente oficial. Cuando se conecta D1, las descargas ICS reflejan las próximas doce semanas con excepciones; un calendario importado por el usuario debe volver a descargarse si hubo cambios. Para publicar en el dominio definitivo se requiere aprobar y configurar otro entorno con una base propia, secretos propios, verificar redirecciones de correo y conectar el dominio.

## Pruebas

`node --test servidor/worker.test.mjs` utiliza SQLite local con un adaptador D1; no toca cuentas ni envía avisos reales. Los envíos push reales y el correo precisan validación con el Worker de prueba. Una suscripción depende de permiso del dispositivo, conectividad y del servicio push del navegador. El usuario puede desactivar avisos desde el mismo dispositivo; limpiar los datos del navegador elimina su token de gestión.

## Límites

El API aplica límites por origen de red y por usuario para ingreso, y una cuota para consultas. Los trabajos de notificación tienen cuatro reintentos y se procesan en lotes. Los errores de entrega no revierten los cambios de clase. Los mensajes recibidos se consultan desde el panel de administrador, incluso cuando el servicio de correo no esté configurado. No se prometen entregas inmediatas ni un número ilimitado de notificaciones. Revisar uso y retención en D1.
