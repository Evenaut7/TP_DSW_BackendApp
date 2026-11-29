import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { historiaRouter } from '../historia/historia.routes.js';

describe('Unit Tests: stories (/api/historias)', () => {
  const OWNER = { id: 10, tipo: 'creador' };
  const OTHER_CREATOR = { id: 11, tipo: 'creador' };
  const PDI_ID = 7;

  const validBody = {
    titulo: 'Inauguración',
    descripcion: 'El día que abrió sus puertas.',
    fechaDesde: '2026-01-10',
    fechaHasta: '2026-01-20',
    puntoDeInteres: PDI_ID,
  };

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/historias', historiaRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    // Serves both the story (ownership check and update) and its point of interest (creation).
    sandbox.stub(orm.em as any, 'findOneOrFail').callsFake(async () => ({
      id: 5,
      fechaDesde: new Date('2026-01-10'),
      fechaHasta: new Date('2026-01-20'),
      puntoDeInteres: { id: PDI_ID, usuario: { id: OWNER.id } },
      usuario: { id: OWNER.id },
    }));
    create = sandbox.stub(orm.em, 'create').returns({ id: 50 } as any);
    assign = sandbox.stub(orm.em as any, 'assign');
    flush = sandbox.stub(orm.em, 'flush').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;

  const post = (body: object, user: object = OWNER) =>
    request(app).post('/api/historias').set('Cookie', cookie(user)).send(body);

  const put = (body: object, user: object = OWNER) =>
    request(app).put('/api/historias/5').set('Cookie', cookie(user)).send(body);

  const expectNothingSaved = () => {
    expect(create.called).to.be.false;
    expect(flush.called).to.be.false;
  };

  describe('creation', () => {
    it('lets the owner create a story, keeping only the known fields', async () => {
      const res = await post({ ...validBody, id: 999 });

      expect(res.status).to.equal(201);
      expect(create.firstCall.args[1]).to.deep.equal(validBody);
      expect(flush.calledOnce).to.be.true;
    });

    it('accepts a description of 255 characters', async () => {
      const res = await post({ ...validBody, descripcion: 'a'.repeat(255) });

      expect(res.status).to.equal(201);
    });

    it('rejects a description over 255 characters with 400', async () => {
      const res = await post({ ...validBody, descripcion: 'a'.repeat(256) });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });

    it('forbids a creator who does not own the point of interest', async () => {
      const res = await post(validBody, OTHER_CREATOR);

      expect(res.status).to.equal(403);
      expectNothingSaved();
    });
  });

  describe('edition', () => {
    it('removes the end date when it is sent as null', async () => {
      const res = await put({ fechaHasta: null });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ fechaHasta: null });
      expect(flush.calledOnce).to.be.true;
    });

    it('keeps the end date when it is not sent', async () => {
      const res = await put({ titulo: 'Otro título' });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ titulo: 'Otro título' });
    });

    it('rejects moving a story to another point of interest with 400', async () => {
      const res = await put({ titulo: 'Otro título', puntoDeInteres: 99 });

      expect(res.status).to.equal(400);
      expect(res.body.message).to.equal('No se puede cambiar el punto de interés de una historia');
      expect(assign.called).to.be.false;
      expect(flush.called).to.be.false;
    });

    it('accepts the current point of interest and ignores unknown fields', async () => {
      const res = await put({ titulo: 'Otro título', puntoDeInteres: PDI_ID, id: 999 });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ titulo: 'Otro título' });
    });

    it('rejects an end date before the stored start date with 400', async () => {
      const res = await put({ fechaHasta: '2026-01-05' });

      expect(res.status).to.equal(400);
      expect(flush.called).to.be.false;
    });

    it('rejects a description over 255 characters with 400', async () => {
      const res = await put({ descripcion: 'a'.repeat(256) });

      expect(res.status).to.equal(400);
      expect(flush.called).to.be.false;
    });

    it('forbids a creator who does not own the story', async () => {
      const res = await put({ titulo: 'Ajeno' }, OTHER_CREATOR);

      expect(res.status).to.equal(403);
      expect(flush.called).to.be.false;
    });
  });
});
