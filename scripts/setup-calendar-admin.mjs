import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../.env.local', import.meta.url));
const envText = readFileSync(envPath, 'utf8');

function envValue(name) {
  const line = envText.split(/\r?\n/).find(entry => entry.trim().startsWith(`${name}=`));
  if (!line) return '';
  return line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '');
}

let ignoreLineFeedAfterCarriageReturn = false;

function prompt(label, { secret = false } = {}) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Abre una terminal interactiva para introducir los datos de forma segura.');
  }

  return new Promise(resolve => {
    const input = process.stdin;
    let answer = '';
    process.stdout.write(label);
    input.setRawMode(true);
    input.resume();

    const onData = chunk => {
      for (const character of chunk.toString('utf8')) {
        if (ignoreLineFeedAfterCarriageReturn) {
          if (character === '\n') {
            ignoreLineFeedAfterCarriageReturn = false;
            continue;
          }
          ignoreLineFeedAfterCarriageReturn = false;
        }
        if (character === '\u0003') {
          input.off('data', onData);
          input.setRawMode(false);
          process.stdout.write('\nCancelado.\n');
          process.exit(130);
        }
        if (character === '\r' || character === '\n') {
          ignoreLineFeedAfterCarriageReturn = character === '\r';
          input.off('data', onData);
          input.setRawMode(false);
          process.stdout.write('\n');
          resolve(answer);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          if (answer.length) {
            answer = answer.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        answer += character;
        process.stdout.write(secret ? '*' : character);
      }
    };

    input.on('data', onData);
  });
}

async function main() {
  const projectUrl = envValue('VITE_SUPABASE_URL');
  if (!projectUrl) throw new Error('No encontré VITE_SUPABASE_URL en .env.local.');

  process.stdout.write('Crear o preparar una cuenta administradora del calendario.\n');
  process.stdout.write('Usa un correo que controles: Supabase confirmará la cuenta sin enviar correo.\n\n');

  const email = (await prompt('Correo de la cuenta: ')).trim();
  const adminKey = await prompt('Supabase Secret key o service_role (oculta): ', { secret: true });
  const password = await prompt('Contraseña nueva (oculta): ', { secret: true });
  const confirmation = await prompt('Repite la contraseña (oculta): ', { secret: true });

  if (!email || !adminKey) throw new Error('El correo y la clave administrativa son obligatorios.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Escribe un correo válido.');
  if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');

  const supabase = createClient(projectUrl, adminKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: userPage, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw new Error(`Supabase no autorizó el acceso administrativo: ${listError.message}`);
  const existingUser = userPage.users.find(user => user.email?.toLowerCase() === email.toLowerCase());

  process.stdout.write(existingUser
    ? `\nLa cuenta ${existingUser.email} ya existe; se actualizará su contraseña y acceso.\n`
    : `\nSe creará y confirmará ${email}, sin enviar correo.\n`);
  process.stdout.write('Esta cuenta tendrá acceso al panel privado y a todos los regalos.\n');
  if ((await prompt('Escribe CREAR ADMIN para confirmar: ')).trim() !== 'CREAR ADMIN') {
    throw new Error('Operación cancelada.');
  }

  let user;
  if (existingUser) {
    const { data, error } = await supabase.auth.admin.updateUserById(existingUser.id, {
      password,
      email_confirm: true,
    });
    if (error) throw new Error(`No se pudo actualizar la cuenta: ${error.message}`);
    user = data.user;
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error) throw new Error(`No se pudo crear la cuenta: ${error.message}`);
    user = data.user;
  }

  const { error: grantError } = await supabase.from('calendar_admins')
    .upsert({ user_id: user.id }, { onConflict: 'user_id' });
  if (grantError) {
    throw new Error(`Auth creó/actualizó la cuenta, pero no se pudo asignar el panel admin: ${grantError.message}`);
  }

  process.stdout.write(`Listo: ${user.email} ya puede entrar en https://calendario-adviento-coral.vercel.app/admin.\n`);
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
