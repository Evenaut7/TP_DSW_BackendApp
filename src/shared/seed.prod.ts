// Carga el seed en producción: sube las imágenes de `uploads/` a Cloudinary (carpeta `traveldb`)
// y puebla la base de datos usando esas URLs y las reglas de negocio del proyecto.
import dotenv from 'dotenv';
import * as fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { v2 as cloudinary } from 'cloudinary';
import { Provincia } from '../provincia/provincia.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';
import { imagenesDelSeed, poblar, SEED_DOMAIN } from './seed.poblar.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = path.resolve(__dirname, '..', '..', 'uploads');

const requeridas = [
  'DATABASE_URL',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'SEED_ADMIN_PASSWORD',
] as const;

const faltantes = requeridas.filter((nombre) => !process.env[nombre]);
if (faltantes.length > 0) {
  console.error(`Faltan variables de entorno requeridas: ${faltantes.join(', ')}`);
  process.exit(1);
}

const adminPassword = process.env.SEED_ADMIN_PASSWORD as string;
if (adminPassword.length < 6) {
  console.error('SEED_ADMIN_PASSWORD debe tener al menos 6 caracteres.');
  process.exit(1);
}

const userPassword = process.env.SEED_USER_PASSWORD;
if (userPassword !== undefined && userPassword.length < 6) {
  console.error('SEED_USER_PASSWORD debe tener al menos 6 caracteres.');
  process.exit(1);
}

// Si no se pasa DB_NAME aparte, lo toma del path de DATABASE_URL (ej. .../railway).
const dbUrl = new URL(process.env.DATABASE_URL as string);
if (!process.env.DB_NAME && !process.env.DEV_DB_NAME) {
  const nombreDesdeUrl = dbUrl.pathname.replace(/^\//, '');
  if (nombreDesdeUrl) process.env.DB_NAME = nombreDesdeUrl;
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const { orm, syncSchema } = await import('./db/orm.js');

async function archivoExiste(ruta: string): Promise<boolean> {
  try {
    await fs.access(ruta);
    return true;
  } catch {
    return false;
  }
}

try {
  console.log(`Conectando a ${dbUrl.host}/${process.env.DB_NAME ?? 'traveldb'}...`);
  await syncSchema();

  const emCheck = orm.em.fork();
  const [provinciasExistentes, usuariosExistentes] = await Promise.all([
    emCheck.count(Provincia, {}),
    emCheck.count(Usuario, {}),
  ]);
  if (provinciasExistentes > 0 || usuariosExistentes > 0) {
    throw new Error(
      'La base de datos ya tiene datos. El seed de producción solo corre sobre una base vacía.'
    );
  }

  // Sube una sola vez cada archivo presente en `uploads/` a la carpeta `traveldb` de Cloudinary.
  const imagenesSubidas = new Map<string, string>();
  const archivos = imagenesDelSeed();
  const existentes: string[] = [];
  for (const archivo of archivos) {
    if (await archivoExiste(path.join(UPLOADS_DIR, archivo))) {
      existentes.push(archivo);
    }
  }

  console.log(`Subiendo ${existentes.length} imágenes a Cloudinary (carpeta "traveldb")...`);
  for (let i = 0; i < existentes.length; i += 1) {
    const archivo = existentes[i];
    const rutaArchivo = path.join(UPLOADS_DIR, archivo);
    const resultado = await cloudinary.uploader.upload(rutaArchivo, {
      folder: 'traveldb',
      public_id: archivo.replace(/\.[^.]+$/, ''),
      overwrite: true,
      resource_type: 'image',
    });
    imagenesSubidas.set(archivo, resultado.secure_url);
    console.log(`[${i + 1}/${existentes.length}] ${archivo}`);
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL || `admin@${SEED_DOMAIN}`;
  const saltRounds = Number.parseInt(process.env.SALT_ROUNDS || '10', 10);

  console.time('seed:prod');
  await poblar(orm.em.fork(), {
    resolverImagen: (archivo) => imagenesSubidas.get(archivo),
    adminEmail,
    adminPassword,
    userPassword,
    saltRounds,
  });
  console.timeEnd('seed:prod');

  console.log(
    `Base de producción poblada correctamente (${imagenesSubidas.size} imágenes en Cloudinary).`
  );
  console.log(`Admin creado: ${adminEmail}`);
  await orm.close(true);
  process.exit(0);
} catch (error) {
  console.error('Error al ejecutar el seed de producción:', error);
  await orm.close(true);
  process.exit(1);
}
