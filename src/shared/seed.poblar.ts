import bcrypt from 'bcryptjs';
import type { EntityManager } from '@mikro-orm/core';
import { Provincia } from '../provincia/provincia.entity.js';
import { Localidad } from '../localidad/localidad.entity.js';
import { Tag } from '../tag/tag.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';
import { Historia } from '../historia/historia.entity.js';
import { Valoracion } from '../valoracion/valoracion.entity.js';
import { Evento } from '../evento/evento.entity.js';
import { HISTORIAS, LOCALIDADES, PROVINCIAS, PUNTOS, TAGS } from './seed.datos.js';

export const SEED_PASSWORD = '123456';
export const SEED_DOMAIN = 'dswdiscover.com';

export interface OpcionesSeed {
  /** Convierte un nombre de archivo de `uploads/` al valor guardado en BD (ej. URL de Cloudinary). */
  resolverImagen?: (archivo: string) => string | undefined;
  adminEmail?: string;
  adminPassword?: string;
  userPassword?: string;
  saltRounds?: number;
}

/** Devuelve los nombres de archivo de imagen únicos referenciados por el seed. */
export function imagenesDelSeed(): string[] {
  const nombres = new Set<string>();
  for (const l of LOCALIDADES) if (l.imagen) nombres.add(l.imagen);
  for (const p of PUNTOS) if (p.imagen) nombres.add(p.imagen);
  for (const h of HISTORIAS) if (h.imagen) nombres.add(h.imagen);
  return [...nombres];
}

const ARGENTINA_OFFSET_HOURS = 3;
const DIA_MS = 24 * 60 * 60 * 1000;

// Clients of every locality but Rosario, whose three clients are the team members.
const CLIENTES = [
  'Lucía Fernández',
  'Mateo Gómez',
  'Sofía Ramos',
  'Tomás Herrera',
  'Camila Torres',
  'Facundo Díaz',
  'Martina López',
  'Santiago Pérez',
  'Valentina Ruiz',
  'Nicolás Castro',
  'Julieta Moreno',
  'Agustín Silva',
  'Florencia Vega',
  'Bruno Acosta',
  'Paula Medina',
  'Ignacio Rojas',
  'Carolina Suárez',
  'Lautaro Benítez',
  'Micaela Ortiz',
  'Franco Molina',
  'Antonella Sosa',
  'Joaquina Romero',
  'Emilia Navarro',
  'Gonzalo Cabrera',
  'Rocío Aguirre',
  'Maximiliano Peralta',
  'Candela Ríos',
  'Esteban Flores',
  'Milagros Giménez',
  'Leandro Ponce',
  'Abril Méndez',
  'Damián Correa',
  'Brisa Maldonado',
  'Ramiro Lucero',
  'Zoe Paz',
  'Ezequiel Funes',
];

const EQUIPO_ROSARIO = [
  { nombre: 'Valentino Laveggi', gmail: 'valentinolaveggi@gmail.com', cuit: '20111111111' },
  { nombre: 'Joaquín Mourua', gmail: 'jmurua03@gmail.com', cuit: '20222222222' },
  { nombre: 'Gabriel Romero', gmail: `gtromero03@gmail.com`, cuit: '20333333333' },
];

const COMENTARIOS: Record<number, string[]> = {
  5: ['Un lugar imperdible, volvería sin dudarlo.', 'Excelente en todo sentido, muy recomendable.'],
  4: ['Muy lindo, vale la pena la visita.', 'Buena experiencia, bien cuidado.'],
  3: ['Está bien, aunque podría estar mejor mantenido.', 'Cumple, pero esperaba un poco más.'],
};
const ESTRELLAS = [5, 4, 5, 3, 4];

const sinAcentos = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = (texto: string) =>
  sinAcentos(texto)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');
const sinParentesis = (texto: string) => texto.replace(/\s*\(.*\)\s*$/, '');

/** Argentine wall-clock time, `dias` days from today, as an instant. */
function enArgentina(dias: number, hora: number, minutos = 0, desde = new Date()): Date {
  const reloj = new Date(desde.getTime() - ARGENTINA_OFFSET_HOURS * 3600 * 1000);
  const base =
    Date.UTC(reloj.getUTCFullYear(), reloj.getUTCMonth(), reloj.getUTCDate()) + dias * DIA_MS;
  return new Date(base + (hora + ARGENTINA_OFFSET_HOURS) * 3600 * 1000 + minutos * 60 * 1000);
}

/** The latest day in the last two weeks that falls on `dia` (1 Monday to 7 Sunday), as an offset in days. */
function diaPasado(dia: number, hoy = new Date()): number {
  for (let atras = 1; atras <= 14; atras += 1) {
    const reloj = new Date(
      enArgentina(-atras, 12, 0, hoy).getTime() - ARGENTINA_OFFSET_HOURS * 3600 * 1000
    );
    if ((reloj.getUTCDay() || 7) === dia) return -atras;
  }
  return -7;
}

/**
 * Fills an empty database: the same data on every run, with dates relative to today so that every
 * point keeps one finished event, two weekly ones and one upcoming one.
 */
export async function poblar(em: EntityManager, opciones: OpcionesSeed = {}): Promise<void> {
  const resolverImagen = opciones.resolverImagen ?? ((archivo: string) => archivo);
  const saltRounds = opciones.saltRounds ?? 10;
  const hash = bcrypt.hashSync(opciones.userPassword ?? SEED_PASSWORD, saltRounds);
  const adminHash = opciones.adminPassword
    ? bcrypt.hashSync(opciones.adminPassword, saltRounds)
    : hash;
  const hoy = new Date();

  const provincias = new Map<string, Provincia>();
  for (const nombre of PROVINCIAS) {
    const provincia = new Provincia();
    provincia.nombre = nombre;
    provincias.set(nombre, provincia);
    em.persist(provincia);
  }

  const tags = new Map<string, Tag>();
  for (const dato of TAGS) {
    const tag = new Tag();
    tag.nombre = dato.nombre;
    tag.tipo = dato.tipo;
    tags.set(dato.nombre, tag);
    em.persist(tag);
  }
  const tag = (nombre: string) => {
    const encontrado = tags.get(nombre);
    if (!encontrado) throw new Error(`Falta el tag "${nombre}" en seed.datos.ts`);
    return encontrado;
  };

  const localidades = new Map<string, Localidad>();
  for (const dato of LOCALIDADES) {
    const localidad = new Localidad();
    localidad.nombre = dato.nombre;
    localidad.provincia = provincias.get(dato.provincia) as Provincia;
    localidad.imagen = dato.imagen ? resolverImagen(dato.imagen) : undefined;
    localidad.descripcion = dato.descripcion;
    localidad.lat = dato.lat;
    localidad.lng = dato.lng;
    localidades.set(dato.nombre, localidad);
    em.persist(localidad);
  }

  let numeroUsuario = 0;
  const nuevoUsuario = (
    nombre: string,
    gmail: string,
    tipo: string,
    localidad: Localidad,
    tipoCreador?: string,
    cuit?: string
  ) => {
    numeroUsuario += 1;
    const usuario = new Usuario();
    usuario.nombre = nombre;
    usuario.gmail = gmail;
    usuario.tipo = tipo;
    usuario.tipoCreador = tipoCreador;
    usuario.cuit = cuit ?? `20${String(40000000 + numeroUsuario)}${numeroUsuario % 10}`;
    usuario.password = hash;
    usuario.localidad = localidad;
    em.persist(usuario);
    return usuario;
  };

  const admin = nuevoUsuario(
    'admin',
    opciones.adminEmail ?? `admin@${SEED_DOMAIN}`,
    'admin',
    localidades.get('CABA') as Localidad,
    undefined,
    '20123456789'
  );
  admin.password = adminHash;

  // Five users per locality: the municipal creator, a private creator and three clients.
  const municipales = new Map<string, Usuario>();
  const privados = new Map<string, Usuario>();
  const vecinos = new Map<string, Usuario[]>();
  let siguienteCliente = 0;
  for (const dato of LOCALIDADES) {
    const localidad = localidades.get(dato.nombre) as Localidad;
    const clave = slug(dato.nombre);
    const nombreMunicipal =
      dato.nombre === 'CABA'
        ? 'Gobierno de la Ciudad de Buenos Aires'
        : `Municipalidad de ${dato.nombre}`;
    const municipal = nuevoUsuario(
      nombreMunicipal,
      `municipal.${clave}@${SEED_DOMAIN}`,
      'creador',
      localidad,
      'municipal'
    );
    const privado = nuevoUsuario(
      `Experiencias ${dato.nombre}`,
      `creador.${clave}@${SEED_DOMAIN}`,
      'creador',
      localidad,
      'privado'
    );
    const clientes: Usuario[] = [];
    if (dato.nombre === 'Rosario') {
      for (const miembro of EQUIPO_ROSARIO) {
        clientes.push(
          nuevoUsuario(miembro.nombre, miembro.gmail, 'usuario', localidad, undefined, miembro.cuit)
        );
      }
    } else {
      for (let i = 0; i < 3; i += 1) {
        const nombre = CLIENTES[siguienteCliente];
        siguienteCliente += 1;
        clientes.push(nuevoUsuario(nombre, `${slug(nombre)}@${SEED_DOMAIN}`, 'usuario', localidad));
      }
    }
    municipales.set(dato.nombre, municipal);
    privados.set(dato.nombre, privado);
    vecinos.set(dato.nombre, [municipal, privado, ...clientes]);
  }

  const puntos = new Map<string, PuntoDeInteres>();
  PUNTOS.forEach((dato, indice) => {
    const punto = new PuntoDeInteres();
    punto.nombre = dato.nombre;
    punto.descripcion = dato.descripcion;
    punto.imagen = resolverImagen(dato.imagen) ?? dato.imagen;
    punto.calle = dato.calle;
    punto.altura = dato.altura;
    punto.privado = dato.privado;
    punto.lat = dato.lat;
    punto.lng = dato.lng;
    punto.localidad = localidades.get(dato.localidad) as Localidad;
    punto.usuario = (dato.privado ? privados : municipales).get(dato.localidad) as Usuario;
    for (const nombre of dato.tags) punto.tags.add(tag(nombre));
    puntos.set(dato.nombre, punto);
    em.persist(punto);

    // Reviews: every user of the locality rates the point once.
    (vecinos.get(dato.localidad) as Usuario[]).forEach((usuario, orden) => {
      const estrellas = ESTRELLAS[(orden + indice) % ESTRELLAS.length];
      const valoracion = new Valoracion();
      valoracion.puntoDeInteres = punto;
      valoracion.usuario = usuario;
      valoracion.cantEstrellas = estrellas;
      valoracion.comentario = COMENTARIOS[estrellas][(orden + indice) % 2];
      valoracion.fechaHora = enArgentina(
        -(10 + orden * 3 + (indice % 5)),
        12 + (orden % 6),
        0,
        hoy
      );
      em.persist(valoracion);
    });

    // Events: two weekly ones, one that already ended and one coming up.
    const corto = sinParentesis(dato.nombre);
    const programa = [
      {
        titulo: 'Recorrido guiado',
        descripcion: `Visita guiada por ${corto} con un guía local.`,
        tipo: 'periodico',
        dias: [6, 7],
        desde: [10, 12],
        tags: ['Educación'],
      },
      {
        titulo: 'Ciclo musical de los miércoles',
        descripcion: `Música en vivo en ${corto}, todos los miércoles por la tarde.`,
        tipo: 'periodico',
        dias: [3],
        desde: [19, 21],
        tags: ['Música'],
      },
      {
        titulo: 'Jornada de cierre de temporada',
        descripcion: `Una jornada familiar para despedir la temporada en ${corto}.`,
        tipo: 'noPeriodico',
        dia: -5,
        desde: [18, 21],
        tags: ['Familiar'],
      },
      {
        titulo: 'Encuentro de fin de año',
        descripcion: `Encuentro de vecinos y visitantes en ${corto} para cerrar el año.`,
        tipo: 'noPeriodico',
        dia: 14,
        desde: [18, 21],
        tags: ['Vida Nocturna'],
      },
    ];
    for (const item of programa) {
      const evento = new Evento();
      evento.titulo = item.titulo;
      evento.descripcion = item.descripcion;
      evento.tipo = item.tipo;
      evento.estado = 'Disponible';
      evento.puntoDeInteres = punto;
      evento.creador = punto.usuario;
      evento.tags = item.tags.map(tag);
      const dia =
        item.tipo === 'periodico'
          ? diaPasado((item.dias as number[])[0], hoy)
          : (item.dia as number);
      evento.horaDesde = enArgentina(dia, item.desde[0], 0, hoy);
      evento.horaHasta = enArgentina(dia, item.desde[1], 0, hoy);
      if (item.tipo === 'periodico') {
        evento.dias = item.dias;
        evento.abreFeriado = false;
      }
      em.persist(evento);
    }
  });

  // Rosario's yearly festivity, run by its municipal creator.
  const navidad = new Evento();
  navidad.titulo = 'Navidad en Rosario';
  navidad.descripcion =
    'Rosario, ciudad de fuerte tradición católica, celebra el nacimiento del Niño Jesús con la misa de Nochebuena, un pesebre viviente y el brindis de medianoche.';
  navidad.tipo = 'festividad';
  navidad.estado = 'Disponible';
  navidad.puntoDeInteres = puntos.get('Monumento Nacional a la Bandera') as PuntoDeInteres;
  navidad.creador = municipales.get('Rosario');
  navidad.tags = [tag('Familiar')];
  navidad.horaDesde = new Date('2025-12-25T00:00:00-03:00');
  navidad.horaHasta = new Date('2025-12-25T23:59:00-03:00');
  em.persist(navidad);

  for (const dato of HISTORIAS) {
    const punto = puntos.get(dato.punto);
    if (!punto)
      throw new Error(
        `La historia "${dato.titulo}" apunta a un punto que no existe: ${dato.punto}`
      );
    const historia = new Historia();
    historia.titulo = dato.titulo;
    historia.fechaDesde = new Date(dato.desde.replace(' ', 'T') + '-03:00');
    if (dato.hasta) historia.fechaHasta = new Date(dato.hasta.replace(' ', 'T') + '-03:00');
    historia.descripcion = dato.descripcion;
    historia.imagen = dato.imagen ? (resolverImagen(dato.imagen) ?? punto.imagen) : undefined;
    historia.puntoDeInteres = punto;
    em.persist(historia);
  }

  await em.flush();
}
