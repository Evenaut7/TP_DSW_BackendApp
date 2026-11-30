import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { Localidad } from '../localidad/localidad.entity.js';
import { usuarioRouter } from '../usuario/usuario.routes.js';

describe('Unit Tests: user permissions (/api/usuarios)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const SELF = { id: 5, tipo: 'usuario' };
  const OTHER = { id: 6, tipo: 'creador' };

  const newUser = (tipo: string) => ({
    nombre: 'Ana',
    tipo,
    gmail: 'ana@example.com',
    password: 'secreto123',
    localidad: 3,
  });

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;
  let persist: sinon.SinonStub;
  let remove: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/usuarios', usuarioRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    const em = orm.em as any;
    // The locality exists; there is no duplicated name, mail or CUIT.
    sandbox
      .stub(em, 'findOne')
      .callsFake(async (...args: any[]) => (args[0] === Localidad ? { id: 3 } : null));
    sandbox.stub(em, 'find').resolves([]);
    sandbox.stub(em, 'count').resolves(0);
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => ({
      id: SELF.id,
      tipo: SELF.tipo,
      favoritos: { removeAll: () => {} },
      agendaEvento: { removeAll: () => {} },
      valoraciones: [],
    }));
    create = sandbox.stub(em, 'create').returns({ id: 50 });
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
    persist = sandbox.stub(em, 'persistAndFlush').resolves();
    remove = sandbox.stub(em, 'removeAndFlush').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;

  const as = (req: request.Test, user?: object) => (user ? req.set('Cookie', cookie(user)) : req);

  const register = (tipo: string, user?: object) =>
    as(request(app).post('/api/usuarios/register'), user).send(newUser(tipo));

  const edit = (body: object, user?: object) =>
    as(request(app).put(`/api/usuarios/${SELF.id}`), user).send(body);

  describe('registration', () => {
    for (const tipo of ['usuario', 'creador']) {
      it(`lets a visitor register as ${tipo}`, async () => {
        const res = await register(tipo);

        expect(res.status).to.equal(201);
        expect(create.firstCall.args[1]).to.include({ tipo });
        expect(persist.calledOnce).to.be.true;
      });
    }

    for (const [who, user] of [
      ['a visitor', undefined],
      ['a signed in user who is not an admin', OTHER],
    ] as const) {
      it(`forbids ${who} to create an admin`, async () => {
        const res = await register('admin', user);

        expect(res.status).to.equal(403);
        expect(create.called).to.be.false;
        expect(persist.called).to.be.false;
      });
    }

    it('lets an admin create an admin', async () => {
      const res = await register('admin', ADMIN);

      expect(res.status).to.equal(201);
    });

    it('recognises an admin whose access token has to be renewed', async () => {
      const refresh = jwt.sign(ADMIN, config.jwt.refreshSecret);

      const res = await request(app)
        .post('/api/usuarios/register')
        .set('Cookie', `refresh_token=${refresh}`)
        .send(newUser('admin'));

      expect(res.status).to.equal(201);
    });
  });

  describe('edition', () => {
    it('requires a session', async () => {
      const res = await edit({ nombre: 'Intruso' });

      expect(res.status).to.equal(401);
      expect(flush.called).to.be.false;
    });

    it("forbids editing someone else's account", async () => {
      const res = await edit({ nombre: 'Intruso' }, OTHER);

      expect(res.status).to.equal(403);
      expect(flush.called).to.be.false;
    });

    it('lets users edit their own account', async () => {
      const res = await edit({ nombre: 'Nuevo nombre' }, SELF);

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ nombre: 'Nuevo nombre' });
    });

    it('forbids users to change their own type', async () => {
      const res = await edit({ tipo: 'admin' }, SELF);

      expect(res.status).to.equal(403);
      expect(assign.called).to.be.false;
      expect(flush.called).to.be.false;
    });

    it('accepts the current type sent back by the same user', async () => {
      const res = await edit({ nombre: 'Nuevo nombre', tipo: SELF.tipo }, SELF);

      expect(res.status).to.equal(200);
    });

    it('lets an admin change the type of a user', async () => {
      const res = await edit({ tipo: 'creador' }, ADMIN);

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ tipo: 'creador', tipoCreador: 'privado' });
    });

    it('applies only the known fields', async () => {
      const res = await edit({ nombre: 'Ana', id: 1, favoritos: [3], puntosDeInteres: [4] }, SELF);

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ nombre: 'Ana' });
    });

    it('stores a new password hashed', async () => {
      await edit({ password: 'otraclave1' }, SELF);

      const { password } = assign.firstCall.args[1];
      expect(password).to.not.equal('otraclave1');
      expect(bcrypt.compareSync('otraclave1', password)).to.be.true;
    });
  });

  describe('account id in the address', () => {
    // Number() reads these as 5, but the account loaded would be 500 or 5 with trailing text.
    for (const id of ['500e-2', '0x5', '5.0', '05', '5abc']) {
      it(`does not take '${id}' as the own account`, async () => {
        const res = await as(request(app).put(`/api/usuarios/${id}`), SELF).send({
          nombre: 'Intruso',
        });

        expect(res.status).to.equal(403);
        expect((orm.em as any).findOneOrFail.called).to.be.false;
        expect(flush.called).to.be.false;
      });
    }

    it('applies the same rule to the detail', async () => {
      const res = await as(request(app).get('/api/usuarios/500e-2'), SELF);

      expect(res.status).to.equal(403);
    });
  });

  describe('deletion, list and detail', () => {
    const cases: [string, () => request.Test, object | undefined, number][] = [];
    const add = (name: string, req: () => request.Test, user: object | undefined, status: number) =>
      cases.push([name, req, user, status]);

    const del = () => request(app).delete(`/api/usuarios/${SELF.id}`);
    const list = () => request(app).get('/api/usuarios');
    const one = () => request(app).get(`/api/usuarios/${SELF.id}`);

    add('deletion without a session', del, undefined, 401);
    add('deletion by the same user', del, SELF, 403);
    add('deletion by an admin', del, ADMIN, 200);
    add('list without a session', list, undefined, 401);
    add('list for a user who is not an admin', list, OTHER, 403);
    add('list for an admin', list, ADMIN, 200);
    add('detail without a session', one, undefined, 401);
    add("detail of someone else's account", one, OTHER, 403);
    add('detail of the own account', one, SELF, 200);
    add('detail for an admin', one, ADMIN, 200);

    for (const [name, req, user, status] of cases) {
      it(`answers ${status} to a ${name}`, async () => {
        const res = await as(req(), user);

        expect(res.status).to.equal(status);
        if (status !== 200) expect(remove.called).to.be.false;
      });
    }
  });
});
