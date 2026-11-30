import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { Localidad } from '../localidad/localidad.entity.js';
import { usuarioRouter } from '../usuario/usuario.routes.js';

describe('Unit Tests: user types and locality (/api/usuarios)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const SELF = { id: 5, tipo: 'creador' };
  const ROSARIO = 3;
  const FUNES = 4;
  const MISSING = 999;

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;
  /** Municipal creator already in each locality: locality id -> user id. */
  let municipales: Map<number, number>;
  let current: { id: number; tipo: string; tipoCreador?: string; localidad?: { id: number } };
  let points: number;
  let upcoming: object[];
  const inFuture = (titulo: string) => ({
    titulo,
    horaDesde: new Date(Date.now() + 86_400_000),
    horaHasta: new Date(Date.now() + 90_000_000),
  });
  let find: sinon.SinonStub;
  let remove: sinon.SinonStub;
  let removeAll: sinon.SinonSpy;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/usuarios', usuarioRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    municipales = new Map();
    current = { id: SELF.id, tipo: 'creador', localidad: { id: ROSARIO } };
    points = 0;
    upcoming = [];

    const em = orm.em as any;
    sandbox.stub(em, 'findOne').callsFake(async (...args: any[]) => {
      const [entity, where] = args;
      if (entity === Localidad) return where.id === MISSING ? null : { id: where.id };
      if (where.tipoCreador === 'municipal') {
        const id = municipales.get(where.localidad);
        return id ? { id } : null;
      }
      return null; // No duplicated name, mail or CUIT.
    });
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => current);
    sandbox.stub(em, 'count').callsFake(async () => points);
    find = sandbox.stub(em, 'find').callsFake(async () => upcoming);
    create = sandbox.stub(em, 'create').returns({ id: 50 });
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
    sandbox.stub(em, 'persistAndFlush').resolves();
    remove = sandbox.stub(em, 'removeAndFlush').resolves();
    removeAll = sandbox.spy();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;

  const register = (body: object, user?: object) => {
    const req = request(app).post('/api/usuarios/register');
    if (user) req.set('Cookie', cookie(user));
    return req.send({
      nombre: 'Ana',
      tipo: 'creador',
      gmail: 'ana@example.com',
      password: 'secreto123',
      localidad: ROSARIO,
      ...body,
    });
  };

  const edit = (body: object, user: object = ADMIN) =>
    request(app).put(`/api/usuarios/${SELF.id}`).set('Cookie', cookie(user)).send(body);

  const expectNotCreated = () => expect(create.called).to.be.false;
  const expectNotSaved = () => {
    expect(assign.called).to.be.false;
    expect(flush.called).to.be.false;
  };

  describe('registration', () => {
    it('requires a locality', async () => {
      const res = await register({ localidad: undefined });

      expect(res.status).to.equal(400);
      expectNotCreated();
    });

    it('rejects an unknown locality', async () => {
      const res = await register({ localidad: MISSING });

      expect(res.status).to.equal(400);
      expectNotCreated();
    });

    it('stores the locality and makes a new creator private', async () => {
      const res = await register({});

      expect(res.status).to.equal(201);
      expect(create.firstCall.args[1]).to.include({ localidad: ROSARIO, tipoCreador: 'privado' });
    });

    it('gives no creator type to a regular user', async () => {
      await register({ tipo: 'usuario' });

      expect(create.firstCall.args[1].tipoCreador).to.equal(null);
    });

    it('rejects a creator type for a regular user', async () => {
      const res = await register({ tipo: 'usuario', tipoCreador: 'privado' });

      expect(res.status).to.equal(400);
      expectNotCreated();
    });

    it('forbids a visitor to register as municipal', async () => {
      const res = await register({ tipoCreador: 'municipal' });

      expect(res.status).to.equal(403);
      expectNotCreated();
    });

    it('lets an admin create a municipal creator', async () => {
      const res = await register({ tipoCreador: 'municipal' }, ADMIN);

      expect(res.status).to.equal(201);
      expect(create.firstCall.args[1]).to.include({ tipoCreador: 'municipal' });
    });

    it('allows only one municipal creator per locality', async () => {
      municipales.set(ROSARIO, 77);

      const res = await register({ tipoCreador: 'municipal' }, ADMIN);

      expect(res.status).to.equal(409);
      expectNotCreated();
    });
  });

  describe('deletion', () => {
    const del = () => {
      Object.assign(current, {
        favoritos: { removeAll },
        agendaEvento: { removeAll },
        valoraciones: [],
      });
      return request(app).delete(`/api/usuarios/${SELF.id}`).set('Cookie', cookie(ADMIN));
    };

    // Nothing may be removed before the request is rejected.
    const expectNothingRemoved = () => {
      expect(removeAll.called).to.be.false;
      expect(flush.called).to.be.false;
      expect(remove.called).to.be.false;
    };

    it('rejects deleting a creator with upcoming events', async () => {
      upcoming = [inFuture('Feria')];

      const res = await del();

      expect(res.status).to.equal(409);
      expect(res.body.message).to.equal(
        'Antes de eliminar el usuario, borrá sus eventos próximos o asignalos a otro creador: Feria'
      );
      expect(find.firstCall.args[1].creador).to.equal(SELF.id);
      expectNothingRemoved();
    });

    it('rejects deleting a user who owns points of interest', async () => {
      points = 1;

      const res = await del();

      expect(res.status).to.equal(409);
      expect(res.body.message).to.equal(
        'Antes de eliminar el usuario, asigná sus puntos de interés a otro creador'
      );
      expectNothingRemoved();
    });

    it('deletes a user with nothing in charge', async () => {
      const res = await del();

      expect(res.status).to.equal(200);
      expect(remove.calledOnce).to.be.true;
    });
  });

  describe('edition', () => {
    it('lets an admin make a creator municipal', async () => {
      const res = await edit({ tipoCreador: 'municipal' });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ tipoCreador: 'municipal' });
    });

    it('forbids users to make themselves municipal', async () => {
      const res = await edit({ tipoCreador: 'municipal' }, SELF);

      expect(res.status).to.equal(403);
      expectNotSaved();
    });

    it('rejects a second municipal creator in the locality', async () => {
      municipales.set(ROSARIO, 77);

      const res = await edit({ tipoCreador: 'municipal' });

      expect(res.status).to.equal(409);
      expectNotSaved();
    });

    it('accepts saving the municipal creator of the locality again', async () => {
      current.tipoCreador = 'municipal';
      municipales.set(ROSARIO, SELF.id);

      const res = await edit({ nombre: 'Municipio' }, SELF);

      expect(res.status).to.equal(200);
    });

    it('forbids municipal creators to move themselves to another locality', async () => {
      current.tipoCreador = 'municipal';

      const res = await edit({ localidad: FUNES }, SELF);

      expect(res.status).to.equal(403);
      expectNotSaved();
    });

    it('accepts the current locality sent back by a municipal creator', async () => {
      current.tipoCreador = 'municipal';

      const res = await edit({ localidad: ROSARIO }, SELF);

      expect(res.status).to.equal(200);
    });

    it('lets a private creator change locality', async () => {
      const res = await edit({ localidad: FUNES }, SELF);

      expect(res.status).to.equal(200);
    });

    it('rejects moving a municipal creator to a locality that has one', async () => {
      current.tipoCreador = 'municipal';
      municipales.set(FUNES, 77);

      const res = await edit({ localidad: FUNES });

      expect(res.status).to.equal(409);
      expectNotSaved();
    });

    it('requires a locality for a municipal creator', async () => {
      current.localidad = undefined;

      const res = await edit({ tipoCreador: 'municipal' });

      expect(res.status).to.equal(400);
      expectNotSaved();
    });

    it('rejects an unknown locality', async () => {
      const res = await edit({ localidad: MISSING }, SELF);

      expect(res.status).to.equal(400);
      expectNotSaved();
    });

    it('does not let the locality be removed', async () => {
      const res = await edit({ localidad: null }, SELF);

      expect(res.status).to.equal(400);
      expectNotSaved();
    });

    it('clears the creator type when the user stops being a creator', async () => {
      current.tipoCreador = 'municipal';

      const res = await edit({ tipo: 'usuario' });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ tipo: 'usuario', tipoCreador: null });
    });

    it('rejects turning a creator with points into a regular user', async () => {
      points = 2;

      const res = await edit({ tipo: 'usuario' });

      expect(res.status).to.equal(409);
      expectNotSaved();
    });

    it('rejects turning a creator with points into an admin', async () => {
      points = 1;

      const res = await edit({ tipo: 'admin' });

      expect(res.status).to.equal(409);
      expectNotSaved();
    });

    it('lets a creator without points become an admin', async () => {
      const res = await edit({ tipo: 'admin' });

      expect(res.status).to.equal(200);
    });

    for (const tipo of ['usuario', 'admin']) {
      it(`rejects turning a creator with upcoming events into ${tipo}`, async () => {
        upcoming = [inFuture('Feria'), inFuture('Recital')];

        const res = await edit({ tipo });

        expect(res.status).to.equal(409);
        expect(res.body.message).to.equal(
          'Antes de cambiar el tipo, borrá sus eventos próximos o asignalos a otro creador: Feria, Recital'
        );
        const where = find.firstCall.args[1];
        expect(where.creador).to.equal(SELF.id);
        // Festivities belong to the municipal office, so they do not hold anyone back.
        expect(where.tipo).to.deep.equal({ $ne: 'festividad' });
        expectNotSaved();
      });
    }

    const past = {
      horaDesde: new Date('2020-01-04T10:00'),
      horaHasta: new Date('2020-01-04T18:00'),
    };

    it('is not held back by events that are already history', async () => {
      upcoming = [
        { titulo: 'Recital', ...past },
        { titulo: 'Feria', tipo: 'periodico', dias: [6], repiteHasta: '2020-02-01', ...past },
      ];

      const res = await edit({ tipo: 'usuario' });

      expect(res.status).to.equal(200);
    });

    it('is held back by a periodic event that is still repeating', async () => {
      upcoming = [{ titulo: 'Feria', tipo: 'periodico', dias: [6], ...past }];

      const res = await edit({ tipo: 'usuario' });

      expect(res.status).to.equal(409);
      expectNotSaved();
    });

    it('rejects a creator type for a user who is not a creator', async () => {
      current.tipo = 'usuario';

      const res = await edit({ tipoCreador: 'municipal' });

      expect(res.status).to.equal(400);
      expectNotSaved();
    });
  });
});
