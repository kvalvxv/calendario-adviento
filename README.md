# Nuestro diciembre ✨

Calendario de adviento hecho con React + Vite, con una vista pública para ella y un panel privado para ti.

**Publicación actual:** [calendario-adviento-coral.vercel.app](https://calendario-adviento-coral.vercel.app). El panel privado está en `/admin`; su acceso está protegido con Supabase Auth.

## Cambiar y publicar

El código está en [GitHub](https://github.com/kvalvxv/calendario-adviento), en la rama `main`. Después de editarlo, guarda los cambios con Git y súbelos a esa rama; Vercel construye la versión nueva y actualiza el sitio automáticamente.

```bash
git add .
git commit -m "Describe el cambio"
git push origin main
```

## Boceto e idea visual

```text
VISTA DE ELLA  (/)
┌─────────────────────────────────────────┐
│ PARA NOSOTROS                    [🔒]    │
│              24 días,                   │
│             24 razones                  │
│            para sonreír.                │
│                                         │
│ Abre una sorpresa                       │
│ [01][02][03][04][05][06]                │
│ [07][08][09][10][11][12]                │
│ [13][14][15][16][17][18]                │
│ [19][20][21][22][23][24]                │
│ Sin botón de edición ni contador.       │
└─────────────────────────────────────────┘

TU PANEL  (/admin)
┌─────────────────────────────────────────┐
│ ESPACIO PRIVADO                         │
│ Tu panel de preparativos.               │
│ [Iniciar sesión]                        │
│  9/24 preparadas     15/24 por preparar │
│ Día 01  Carta lista     Día 02  Añadir  │
│ Día 03  Cita preparada  Día 04  Añadir  │
└─────────────────────────────────────────┘
```

La vista pública no recibe las sorpresas futuras: las políticas de Supabase filtran esos registros en el servidor. El login de `/admin` consulta la lista completa solo para la cuenta autorizada.

## Ideas para los regalos

Una carta, una nota de voz, una foto de un recuerdo, su chocolate favorito, desayuno, una playlist, una cita en casa, un paseo, un vale por una actividad juntos, una flor, o una lista de cosas que amas de ella. Puedes dejar días vacíos y añadir el detalle cuando se te ocurra.

## Ejecutar localmente

1. Copia `.env.example` como `.env.local` cuando tengas las claves de Supabase.
2. Ejecuta `npm install`.
3. Ejecuta `npm run dev`.

## Activar el panel privado y sincronizar con su teléfono

La separación de páginas por sí sola no protege los datos. El acceso real lo validan Supabase Auth y las políticas de Row Level Security del archivo `supabase/schema.sql`.

1. Crea un proyecto gratuito en Supabase.
2. En **Authentication → Users**, crea tu cuenta administradora con correo y contraseña.
3. Abre **SQL Editor** y ejecuta `supabase/schema.sql`. Después ejecuta `supabase/upgrade_media.sql` para crear el almacenamiento privado de fotos y videos.
4. Agrega tu `user_id` a `public.calendar_admins` (cópialo desde Authentication → Users):

   ```sql
   insert into public.calendar_admins (user_id)
   values ('PEGA_AQUI_TU_USER_ID');
   ```

5. En los ajustes del proyecto, copia la **Project URL** y la **anon/public key** a `.env.local`:

   ```env
   VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=tu-clave-publica
   ```

6. En **Authentication → URL Configuration**, usa `https://calendario-adviento-coral.vercel.app` como Site URL y agrega `https://calendario-adviento-coral.vercel.app/admin` a Redirect URLs. Esto permite que el enlace para restablecer tu contraseña vuelva al formulario seguro de la app.
7. Publica la aplicación y agrega esas mismas dos variables en **Vercel → Project → Settings → Environment Variables**; luego vuelve a desplegar.
8. En `/admin` puedes preparar o reemplazar cada cajita, añadir hasta cuatro imágenes o videos de 6 MB por regalo y restablecer tu contraseña con **Olvidé mi contraseña**. El archivo se sube al bucket privado; ella solo recibe un enlace temporal al abrir el regalo cuando su día ya llegó.

El SQL deja que las visitas anónimas lean solo regalos y medios del día actual y anteriores en diciembre (hora del Pacífico). Solo una cuenta añadida a `calendar_admins` puede leer y editar todos los días. El bucket es privado; cada archivo admite hasta 6 MB y usa enlaces temporales al mostrarse. Nunca pongas una `service_role key` en una variable `VITE_*`.

## Crear o preparar una cuenta administradora sin correo

Supabase guarda un hash bcrypt, no una contraseña legible en `auth.users`; no cambies `encrypted_password` mediante SQL. El script usa el Auth Admin API y añade el usuario a `public.calendar_admins`, sin enviar correo.

1. Abre una terminal en la carpeta del proyecto y ejecuta `npm run setup-calendar-admin`.
2. Escribe un correo que controles, la clave `service_role` de Supabase y la contraseña nueva. La terminal oculta las entradas secretas; el script no las guarda en archivos.
3. Revisa el correo que encontró y escribe `CREAR ADMIN` para confirmar. Si la cuenta ya existe, el script actualiza su contraseña; si no, la crea y confirma. En ambos casos le da acceso de administrador.
4. Entra en `/admin` con esa cuenta. No pegues la clave `service_role` en el chat ni la pongas en una variable `VITE_*`.

El script anterior para solo cambiar una contraseña sigue disponible como `npm run change-admin-password`. Ninguno de estos cambios requiere desplegar la aplicación.

## Publicar en Vercel gratis

- Comando de build: `npm run build`
- Carpeta de salida: `dist`
- La configuración de Vercel incluye la ruta `/admin`.

Este proyecto ya está enlazado a `kvalvxvs-projects/calendario-adviento`. Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` están configuradas en Vercel para Preview y Production. Para publicar cambios desde esta carpeta, ejecuta `vercel --prod`.
