import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { eventoRouter } from '../evento/evento.routes.js';
import { Usuario } from '../usuario/usuario.entity.js';

describe('Unit Tests: managing an event (PUT and DELETE /api/eventos/:id)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const AUTHOR = { id: 10, tipo: 'creador' };
  const OTHER = { id: 11, tipo: 'creador' };
  const CLIENT = { id: 20, tipo: 'usuario' };
  const OWNER = { id: 99, tipo: 'creador' };
  const PDI_ID = 7;

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let event: any;
  /** Roles as stored today, which may differ from the ones in a session token. */
  let roles: Map<number, string>;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;
  let remove: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/eventos', eventoRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    roles = new Map([ADMIN, AUTHOR, OTHER, CLIENT, OWNER].map((u) => [u.id, u.tipo]));
    event = {
      id: 5,
      titulo: 'Recital',
      horaDesde: new Date('2026-12-01T18:00:00'),
      horaHasta: new Date('2026-12-01T23:00:00'),
      creador: { id: AUTHOR.id },
      puntoDeInteres: { id: PDI_ID, privado: false, usuario: { id: OWNER.id } },
    };

    const em = orm.em as any;
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => event);
    sandbox.stub(em, 'findOne').callsFake(async (...args: any[]) => {
      const [entity, where] = args;
      if (entity !== Usuario) return null; // No other event with the same title.
      const tipo = roles.get(where.id);
      return tipo ? { id: where.id, tipo } : null;
    });
    sandbox.stub(em, 'getReference').returns(event);
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
    remove = sandbox.stub(em, 'removeAndFlush').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;
  const put = (body: object, user: object = ADMIN) =>
    request(app).put('/api/eventos/5').set('Cookie', cookie(user)).send(body);
  const del = (user: object) => request(app).delete('/api/eventos/5').set('Cookie', cookie(user));

  const expectNothingChanged = () => {
    expect(assign.called).to.be.false;
    expect(flush.called).to.be.false;
    expect(remove.called).to.be.false;
  };

  const allowed: [string, () => void, object][] = [
    ['an admin', () => {}, ADMIN],
    ['the owner of the point', () => {}, OWNER],
    ['its creator on a public point', () => {}, AUTHOR],
    ['the owner of the point of an event without creator', () => (event.creador = null), OWNER],
  ];

  const forbidden: [string, () => void, object][] = [
    ['another creator', () => {}, OTHER],
    ['its creator once the point is private', () => (event.puntoDeInteres.privado = true), AUTHOR],
    ['its creator once the account is a client', () => roles.set(AUTHOR.id, 'usuario'), AUTHOR],
    ['a creator, on an event without creator', () => (event.creador = null), AUTHOR],
    ['a client', () => {}, CLIENT],
  ];

  for (const [who, arrange, user] of allowed) {
    it(`lets ${who} edit and delete it`, async () => {
      arrange();

      expect((await put({ titulo: 'Otro título' }, user)).status).to.equal(200);
      expect((await del(user)).status).to.equal(200);
      expect(remove.calledOnce).to.be.true;
    });
  }

  for (const [who, arrange, user] of forbidden) {
    it(`forbids ${who} to edit or delete it`, async () => {
      arrange();

      expect((await put({ titulo: 'Intruso' }, user)).status).to.equal(403);
      expect((await del(user)).status).to.equal(403);
      expectNothingChanged();
    });
  }

  it('applies only the fields that can be edited', async () => {
    const res = await put(
      { titulo: 'Otro título', id: 1, usuarios: [3], puntoDeInteres: PDI_ID },
      AUTHOR
    );

    expect(res.status).to.equal(200);
    expect(assign.firstCall.args[1]).to.deep.equal({ titulo: 'Otro título' });
  });

  it('loads the current tags before replacing them, so that removing them all is saved', async () => {
    const res = await put({ tags: [] });

    expect(res.status).to.equal(200);
    expect(assign.firstCall.args[1]).to.deep.equal({ tags: [] });
    // The ORM does not mark a collection it never loaded as changed when it is emptied.
    const populated = (orm.em as any).findOneOrFail
      .getCalls()
      .some((call: any) => call.args[2]?.populate.includes('tags'));
    expect(populated).to.be.true;
  });

  it('rejects moving an event to another point with 400', async () => {
    const res = await put({ puntoDeInteres: 8 }, AUTHOR);

    expect(res.status).to.equal(400);
    expectNothingChanged();
  });

  it('rejects an end before the stored start with 400', async () => {
    const res = await put({ horaHasta: '2026-12-01 10:00:00' });

    expect(res.status).to.equal(400);
    expectNothingChanged();
  });

  it('rejects a description over 255 characters with 400', async () => {
    const res = await put({ descripcion: 'a'.repeat(256) });

    expect(res.status).to.equal(400);
    expectNothingChanged();
  });

  it('lets an admin pass the event to another creator', async () => {
    const res = await put({ creador: OTHER.id });

    expect(res.status).to.equal(200);
    expect(assign.firstCall.args[1]).to.deep.equal({ creador: OTHER.id });
    // No user is kept in the identity map, so none is serialized into the response.
    const lookups = (orm.em as any).findOne.getCalls().filter((c: any) => c.args[0] === Usuario);
    for (const lookup of lookups) {
      expect(lookup.args[2]).to.deep.equal({ disableIdentityMap: true });
    }
  });

  it('rejects passing the event to a user who is not a creator', async () => {
    const res = await put({ creador: CLIENT.id });

    expect(res.status).to.equal(400);
    expectNothingChanged();
  });

  it('forbids the creator of an event to hand it to someone else', async () => {
    const res = await put({ creador: OTHER.id }, AUTHOR);

    expect(res.status).to.equal(403);
    expectNothingChanged();
  });

  it('accepts the current creator sent back by that creator', async () => {
    const res = await put({ creador: AUTHOR.id }, AUTHOR);

    expect(res.status).to.equal(200);
  });
});
