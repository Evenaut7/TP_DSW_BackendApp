// Empties the end-to-end database and fills it again with the seed.
// It refuses to touch any database that is not called `travel_e2e`.
import { E2E_DB_NAME } from './e2e-env.js';

const { orm } = await import('./db/orm.js');
const { poblar } = await import('./seed.poblar.js');

try {
  // Ask the server which database the connection really uses: the name in the configuration is not enough.
  const [{ actual }] = (await orm.em.getConnection().execute('select database() as actual')) as {
    actual: string;
  }[];
  if (actual !== E2E_DB_NAME) {
    throw new Error(`Me niego a borrar "${actual}": solo reseteo "${E2E_DB_NAME}".`);
  }

  const generator = orm.getSchemaGenerator();
  await generator.dropSchema();
  await generator.createSchema();
  await poblar(orm.em.fork());
  console.log(`"${E2E_DB_NAME}" quedó reseteada y poblada.`);
  await orm.close(true);
  process.exit(0);
} catch (error) {
  console.error('No se pudo resetear la base E2E:', error);
  await orm.close(true);
  process.exit(1);
}
