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

  process.stdout.write('Cambio local de contraseña de Auth. Los datos secretos no se guardan en archivos.\n\n');
  const email = (await prompt('Correo de la cuenta administradora: ')).trim();
  const adminKey = await prompt('Supabase service_role key (oculta): ', { secret: true });

  if (!email || !adminKey) throw new Error('El correo y la clave administrativa son obligatorios.');

  const supabase = createClient(projectUrl, adminKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: users, error: listError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw new Error(`Supabase no autorizó el cambio: ${listError.message}`);

  const user = users.users.find(candidate => candidate.email?.toLowerCase() === email.toLowerCase());
  if (!user) throw new Error('No encontré una cuenta de Auth con ese correo.');
  process.stdout.write(`Cuenta encontrada: ${user.email}\n`);
  if ((await prompt('Escribe CAMBIAR para confirmar esta cuenta: ')).trim() !== 'CAMBIAR') {
    throw new Error('Cambio cancelado.');
  }
  const password = await prompt('Contraseña nueva (oculta): ', { secret: true });
  const confirmation = await prompt('Repite la contraseña nueva (oculta): ', { secret: true });
  if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');

  const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, { password });
  if (updateError) throw new Error(`No se pudo actualizar la contraseña: ${updateError.message}`);
  process.stdout.write('Contraseña actualizada por Supabase Auth. Inicia sesión en /admin para confirmar el acceso.\n');
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
