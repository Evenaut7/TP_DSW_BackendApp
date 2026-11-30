import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { puntoDeInteresRouter } from '../puntoDeInteres/puntoDeInteres.routes.js';

describe('Unit Tests: owner of a point of interest (/api/puntosDeInteres)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const OWNER = { id: 10, tipo: 'creador' };
  const OTHER_CREATOR = { id: 11, tipo: 'creador' };
  const CLIENT = { id: 20, tipo: 'usuario' };
  const MISSING_ID = 999;

  const body = (usuario: number) => ({
    nombre: 'Museo',
    descripcion: 'Museo municipal',
    calle: 'Córdoba',
    altura: 100,
    privado: false,
    localidad: 3,
    usuario,
    imagen: 'museo.jpg',
  });

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/puntosDeInteres', puntoDeInteresRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    const em = orm.em as any;
    sandbox
      .stub(em, 'findOne')
      .callsFake(
        async (...args: any[]) =>
          [ADMIN, OWNER, OTHER_CREATOR, CLIENT].find((user) => user.id === args[1].id) ?? null
      );
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => ({
      id: 7,
      usuario: { id: OWNER.id },
    }));
    create = sandbox.stub(em, 'create').returns({ id: 50 });
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;
  const post = (usuario: number, user: object = ADMIN) =>
    request(app).post('/api/puntosDeInteres').set('Cookie', cookie(user)).send(body(usuario));
  const put = (changes: object, user: object = ADMIN) =>
    request(app).put('/api/puntosDeInteres/7').set('Cookie', cookie(user)).send(changes);

  const rejected = [
    ['a client', CLIENT.id],
    ['an admin', ADMIN.id],
    ['a user who does not exist', MISSING_ID],
  ] as const;

  describe('creation', () => {
    it('lets an admin create a point owned by a creator', async () => {
      const res = await post(OWNER.id);

      expect(res.status).to.equal(201);
    });

    it('lets a creator create an own point', async () => {
      const res = await post(OWNER.id, OWNER);

      expect(res.status).to.equal(201);
    });

    for (const [who, id] of rejected) {
      it(`rejects ${who} as owner`, async () => {
        const res = await post(id);

        expect(res.status).to.equal(400);
        expect(res.body.message).to.equal('El dueño de un punto de interés debe ser un creador');
        expect(create.called).to.be.false;
        expect(flush.called).to.be.false;
      });
    }
  });

  describe('edition', () => {
    it('lets an admin pass the point to another creator', async () => {
      const res = await put({ usuario: OTHER_CREATOR.id });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ usuario: OTHER_CREATOR.id });
      // A user kept in the identity map would be serialized into the response.
      expect((orm.em as any).findOne.firstCall.args[2]).to.deep.equal({ disableIdentityMap: true });
    });

    for (const [who, id] of rejected) {
      it(`rejects passing the point to ${who}`, async () => {
        const res = await put({ usuario: id });

        expect(res.status).to.equal(400);
        expect(assign.called).to.be.false;
        expect(flush.called).to.be.false;
      });
    }

    it('does not check an owner that stays the same', async () => {
      const res = await put({ usuario: OWNER.id, nombre: 'Museo nuevo' });

      expect(res.status).to.equal(200);
      expect((orm.em as any).findOne.called).to.be.false;
    });

    it('edits a point without touching the owner', async () => {
      const res = await put({ nombre: 'Museo nuevo' }, OWNER);

      expect(res.status).to.equal(200);
    });
  });
});
