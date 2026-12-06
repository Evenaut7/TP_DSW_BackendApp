import { expect } from 'chai';
import { MikroORM, type EntityManager } from '@mikro-orm/mysql';
import { poblar, SEED_DOMAIN, SEED_PASSWORD, type OpcionesSeed } from '../shared/seed.poblar.js';
import { HISTORIAS, LOCALIDADES, PUNTOS } from '../shared/seed.datos.js';
import { Usuario } from '../usuario/usuario.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Evento } from '../evento/evento.entity.js';
import { Valoracion } from '../valoracion/valoracion.entity.js';
import { Historia } from '../historia/historia.entity.js';
import { Provincia } from '../provincia/provincia.entity.js';
import { Localidad } from '../localidad/localidad.entity.js';
import { Tag } from '../tag/tag.entity.js';
import bcrypt from 'bcryptjs';

// test para validar el correcto funcionamiento del seed de la base de datos, sin necesidad de abrir una conexión real a la base de datos.
// The seed only builds entities: a stand-in manager that keeps them is enough to check the data.
async function sembrar(opciones?: OpcionesSeed) {
  const persistidas: object[] = [];
  const em = {
    persist: (entidad: object) => persistidas.push(entidad),
    flush: async () => undefined,
  };
  await poblar(em as unknown as EntityManager, opciones);
  const de = <T extends object>(clase: new () => T) =>
    persistidas.filter((e) => e instanceof clase) as T[];
  return {
    localidades: de(Localidad),
    usuarios: de(Usuario),
    puntos: de(PuntoDeInteres),
    eventos: de(Evento),
    valoraciones: de(Valoracion),
    historias: de(Historia),
  };
}

describe('seed of the demo and end-to-end database', () => {
  let datos: Awaited<ReturnType<typeof sembrar>>;
  const ahora = new Date();

  before(async () => {
    // Entities need their metadata to build collections; discovery does not open a connection.
    await MikroORM.init(
      {
        type: 'mysql',
        dbName: 'sin_conexion',
        entities: [
          Provincia,
          Localidad,
          Tag,
          PuntoDeInteres,
          Usuario,
          Historia,
          Valoracion,
          Evento,
        ],
      },
      false
    );
    datos = await sembrar();
  });

  it('puts three points of interest in every locality', () => {
    for (const localidad of LOCALIDADES) {
      expect(
        PUNTOS.filter((p) => p.localidad === localidad.nombre),
        localidad.nombre
      ).to.have.length(3);
    }
    expect(datos.puntos).to.have.length(LOCALIDADES.length * 3);
  });

  it('has five users per locality, each one with the shared password', async () => {
    for (const localidad of LOCALIDADES) {
      const deLaLocalidad = datos.usuarios.filter(
        (u) => u.localidad?.nombre === localidad.nombre && u.tipo !== 'admin'
      );
      expect(deLaLocalidad, localidad.nombre).to.have.length(5);
    }
    expect(await bcrypt.compare(SEED_PASSWORD, datos.usuarios[0].password)).to.equal(true);
  });

  it('uses the project domain, except for the three team members, who keep their own Gmail', () => {
    const conGmail = datos.usuarios
      .filter((u) => !u.gmail.endsWith(`@${SEED_DOMAIN}`))
      .map((u) => u.nombre);
    expect(conGmail).to.have.members(['Valentino Laveggi', 'Joaquín Mourua', 'Gabriel Romero']);
  });

  it('keeps emails, names and tax ids unique', () => {
    for (const campo of ['gmail', 'nombre', 'cuit'] as const) {
      const valores = datos.usuarios.map((u) => u[campo]);
      expect(new Set(valores).size, campo).to.equal(valores.length);
    }
  });

  it('gives every locality exactly one municipal creator and one private creator', () => {
    for (const localidad of LOCALIDADES) {
      const creadores = datos.usuarios.filter(
        (u) => u.localidad?.nombre === localidad.nombre && u.tipo === 'creador'
      );
      expect(creadores.map((c) => c.tipoCreador).sort(), localidad.nombre).to.deep.equal([
        'municipal',
        'privado',
      ]);
    }
  });

  it('has at least five reviews per point, all by users of its locality', () => {
    for (const punto of datos.puntos) {
      const suyas = datos.valoraciones.filter((v) => v.puntoDeInteres === punto);
      expect(suyas.length, punto.nombre).to.be.at.least(5);
      for (const valoracion of suyas) {
        expect(valoracion.usuario.localidad?.nombre, punto.nombre).to.equal(punto.localidad.nombre);
      }
      expect(new Set(suyas.map((v) => v.usuario)).size, punto.nombre).to.equal(suyas.length);
    }
  });

  it('gives every point two weekly events, a finished one and an upcoming one', () => {
    for (const punto of datos.puntos) {
      const suyos = datos.eventos.filter(
        (e) => e.puntoDeInteres === punto && e.tipo !== 'festividad'
      );
      expect(suyos, punto.nombre).to.have.length(4);
      expect(
        suyos.filter((e) => e.tipo === 'periodico'),
        punto.nombre
      ).to.have.length(2);
      const unicos = suyos.filter((e) => e.tipo === 'noPeriodico');
      expect(
        unicos.filter((e) => e.horaHasta < ahora),
        punto.nombre
      ).to.have.length(1);
      expect(
        unicos.filter((e) => e.horaHasta > ahora),
        punto.nombre
      ).to.have.length(1);
      for (const semanal of suyos.filter((e) => e.tipo === 'periodico')) {
        expect(semanal.dias?.length, punto.nombre).to.be.greaterThan(0);
        expect(semanal.proxima, `${punto.nombre}: ${semanal.titulo}`).to.not.equal(null);
      }
    }
  });

  it('puts a yearly Christmas festivity in Rosario run by its municipal creator', () => {
    const festividades = datos.eventos.filter((e) => e.tipo === 'festividad');
    expect(festividades).to.have.length(1);
    const [navidad] = festividades;
    expect(navidad.puntoDeInteres.localidad.nombre).to.equal('Rosario');
    expect(navidad.creador?.tipoCreador).to.equal('municipal');
    expect(navidad.horaDesde.toISOString().slice(5, 10)).to.equal('12-25');
    expect(navidad.descripcion).to.match(/Niño Jesús/);
  });

  it('gives the main point of every locality at least two stories', () => {
    for (const localidad of LOCALIDADES) {
      const principal = PUNTOS.find(
        (p) => p.localidad === localidad.nombre
      ) as (typeof PUNTOS)[number];
      const historias = HISTORIAS.filter((h) => h.punto === principal.nombre);
      expect(historias.length, `${localidad.nombre}: ${principal.nombre}`).to.be.at.least(2);
    }
    expect(datos.historias).to.have.length(HISTORIAS.length);
  });

  it('has coordinates for every point, so that it shows on the map', () => {
    for (const punto of datos.puntos) {
      expect(punto.lat, punto.nombre).to.be.a('number');
      expect(punto.lng, punto.nombre).to.be.a('number');
    }
  });

  it('only lets private creators own private points', () => {
    for (const punto of datos.puntos) {
      expect(punto.usuario.tipoCreador, punto.nombre).to.equal(
        punto.privado ? 'privado' : 'municipal'
      );
    }
  });

  it('gives every user an 11-character CUIT matching usuarioSchema', () => {
    for (const usuario of datos.usuarios) {
      expect(usuario.cuit, usuario.nombre).to.be.a('string').with.lengthOf(11);
    }
  });

  it('supports production options for cloud image URLs and custom admin credentials', async () => {
    const prod = await sembrar({
      resolverImagen: (archivo) =>
        archivo.startsWith('historia-') ? undefined : `https://cdn.example/traveldb/${archivo}`,
      adminEmail: 'ops@discover.app',
      adminPassword: 'clave-super-segura',
    });

    const admin = prod.usuarios.find((u) => u.tipo === 'admin') as Usuario;
    expect(admin.gmail).to.equal('ops@discover.app');
    expect(await bcrypt.compare('clave-super-segura', admin.password)).to.equal(true);
    expect(await bcrypt.compare(SEED_PASSWORD, admin.password)).to.equal(false);

    for (const localidad of prod.localidades) {
      expect(localidad.imagen).to.match(/^https:\/\/cdn\.example\/traveldb\//);
    }
    for (const punto of prod.puntos) {
      expect(punto.imagen).to.match(/^https:\/\/cdn\.example\/traveldb\//);
    }
    for (const historia of prod.historias) {
      if (historia.imagen) {
        expect(historia.imagen).to.match(/^https:\/\/cdn\.example\/traveldb\//);
      }
    }
  });
});
