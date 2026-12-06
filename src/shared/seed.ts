// Fills the database that the environment points at (see orm.ts) with the demo data.
// It only inserts: on a database that already has data it fails. For a clean start use `pnpm e2e:reset`.
import { orm } from './db/orm.js';
import { poblar } from './seed.poblar.js';

try {
  console.time('seed');
  await poblar(orm.em.fork());
  console.timeEnd('seed');
  console.log('Base de datos poblada correctamente');
  await orm.close(true);
  process.exit(0);
} catch (error) {
  console.error('Error al ejecutar el seed', error);
  await orm.close(true);
  process.exit(1);
}
