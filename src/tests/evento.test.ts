import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { UniqueConstraintViolationException } from '@mikro-orm/core';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { eventoRouter } from '../evento/evento.routes.js';
import { eventoNotifier } from '../evento/evento.notifier.js';
import { Evento } from '../evento/evento.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';

describe('Unit Tests: event creation permissions (POST /api/eventos)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const CREATOR = { id: 10, tipo: 'creador' };
  const REGULAR = { id: 20, tipo: 'usuario' };
  const PDI_ID = 7;

  const validBody = {
    titulo: 'Recital',
    descripcion: 'Recital al aire libre',
    horaDesde: '2026-12-01 18:30:00',
    horaHasta: '2026-12-01 23:00:00',
    estado: 'Disponible',
    puntoDeInteres: PDI_ID,
    tags: [1, 2],
  };

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let pdi: any;
  let findOne: sinon.SinonStub;
  let create: sinon.SinonStub;
  let flush: sinon.SinonStub;
  let notify: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/eventos', eventoRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    pdi = { id: PDI_ID, privado: false, usuario: { id: 99 } };
    findOne = sandbox.stub(orm.em as any, 'findOne').callsFake(async (...args: any[]) => {
      const [entity, where] = args;
      if (entity === PuntoDeInteres) return pdi;
      if (entity !== Usuario) return null;
      return [ADMIN, CREATOR, REGULAR].find((user) => user.id === where.id) ?? null;
    });
    create = sandbox.stub(orm.em, 'create').returns({ id: 50 } as any);
    flush = sandbox.stub(orm.em, 'flush').resolves();
    notify = sandbox.stub(eventoNotifier, 'notifyCreated').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const post = (user: object, body: object = validBody) =>
    request(app)
      .post('/api/eventos')
      .set('Cookie', `access_token=${jwt.sign(user, config.jwt.accessSecret)}`)
      .send(body);

  const expectForbidden = (res: request.Response) => {
    expect(res.status).to.equal(403);
    expect(res.body.message).to.equal(
      'No autorizado: solo podés crear eventos en puntos de interés públicos o propios'
    );
    expect(create.called).to.be.false;
    expect(flush.called).to.be.false;
    expect(notify.called).to.be.false;
  };

  it('allows an admin on a private point owned by someone else', async () => {
    pdi.privado = true;

    const res = await post(ADMIN);

    expect(res.status).to.equal(201);
    expect(flush.calledOnce).to.be.true;
  });

  it('allows a creator on a public point owned by someone else', async () => {
    const res = await post(CREATOR);

    expect(res.status).to.equal(201);
    expect(flush.calledOnce).to.be.true;
  });

  it('allows a creator on their own private point', async () => {
    pdi = { id: PDI_ID, privado: true, usuario: { id: CREATOR.id } };

    const res = await post(CREATOR);

    expect(res.status).to.equal(201);
    expect(flush.calledOnce).to.be.true;
  });

  it('rejects a creator on a private point owned by someone else', async () => {
    pdi.privado = true;

    expectForbidden(await post(CREATOR));
  });

  it('rejects a regular user, even on a public point they own', async () => {
    pdi.usuario.id = REGULAR.id;

    expectForbidden(await post(REGULAR));
  });

  it('stores who creates the event, whatever the body says', async () => {
    const res = await post(CREATOR, { ...validBody, creador: 555 });

    expect(res.status).to.equal(201);
    expect(create.firstCall.args[1]).to.include({ creador: CREATOR.id });
  });

  it('rejects a former creator whose session still says creator', async () => {
    findOne.callsFake(async (...args: any[]) =>
      args[0] === PuntoDeInteres ? pdi : args[0] === Usuario ? { tipo: 'usuario' } : null
    );

    expectForbidden(await post(CREATOR));
  });

  it('responds 404 when the point of interest does not exist', async () => {
    pdi = null;

    const res = await post(ADMIN);

    expect(res.status).to.equal(404);
    expect(res.body.message).to.equal('Punto de interés no encontrado');
    expect(create.called).to.be.false;
    expect(notify.called).to.be.false;
  });

  it('responds 500 without creating when the permission lookup fails', async () => {
    findOne.rejects(new Error('lookup failed'));

    const res = await post(ADMIN);

    expect(res.status).to.equal(500);
    expect(create.called).to.be.false;
  });

  it('checks the same point it persists and ignores extra body fields', async () => {
    const res = await post(CREATOR, {
      ...validBody,
      id: 123,
      usuarios: [1, 2, 3],
      extra: 'value',
    });

    expect(res.status).to.equal(201);
    const pdiLookup = findOne.getCalls().find((call) => call.args[0] === PuntoDeInteres);
    expect(pdiLookup?.args[1]).to.deep.equal({ id: PDI_ID });
    expect(create.firstCall.args[0]).to.equal(Evento);
    expect(create.firstCall.args[1]).to.deep.equal({ ...validBody, creador: CREATOR.id });
  });

  it('notifies the new event without waiting for the notification to finish', async () => {
    notify.returns(new Promise(() => {}));

    const res = await post(CREATOR);

    expect(res.status).to.equal(201);
    expect(notify.calledOnce).to.be.true;
    expect(notify.firstCall.args[0]).to.deep.equal({
      titulo: validBody.titulo,
      descripcion: validBody.descripcion,
      horaDesde: validBody.horaDesde,
      horaHasta: validBody.horaHasta,
      puntoDeInteresId: PDI_ID,
    });
  });

  it('does not notify when the event could not be persisted', async () => {
    flush.rejects(new UniqueConstraintViolationException(new Error('duplicate')));

    const res = await post(CREATOR);

    expect(res.status).to.equal(409);
    expect(notify.called).to.be.false;
  });
});
