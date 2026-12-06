// Imported first by the end-to-end scripts: it points the process at the end-to-end database
// and turns mail off, before any other module reads the environment. dotenv never overrides a
// variable that already exists, so these values win over the `.env` file.
export const E2E_DB_NAME = 'travel_e2e';

// Own ports, so that the tests never talk to the servers used for development.
export const E2E_API_PORT = 3001;
export const E2E_FRONT_PORT = 5174;

process.env.DEV_DB_NAME = E2E_DB_NAME;
process.env.PORT = String(E2E_API_PORT);
process.env.CORS_ORIGIN = `http://localhost:${E2E_FRONT_PORT}`;
process.env.SMTP_HOST = '';
