import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { valoracionRouter } from '../valoracion/valoracion.routes.js';
import { Valoracion } from '../valoracion/valoracion.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';

describe('Unit Tests: user serialization', () => {
  it('never serializes the password', () => {
    const usuario = new Usuario();
    usuario.nombre = 'Ana';
    usuario.password = 'secret-hash';

    const json = JSON.stringify(usuario);

    expect(json).to.include('Ana');
    expect(json).to.not.include('secret-hash');
  });
});

describe('Unit Tests: reviews (/api/valoraciones)', () => {
  const ADMIN = { id: 1, tipo: 'admin' };
  const AUTHOR = { id: 20, tipo: 'usuario' };
  const OTHER = { id: 30, tipo: 'usuario' };
  const PDI_ID = 7;

  const validBody = { puntoDeInteres: PDI_ID, cantEstrellas: 4, comentario: '  Muy lindo  ' };

  const stored = () => ({
    id: 5,
    comentario: 'Muy lindo',
    cantEstrellas: 4,
    fechaHora: new Date('2026-11-29'),
    puntoDeInteres: { id: PDI_ID },
    usuario: { id: AUTHOR.id, nombre: 'Ana', gmail: 'ana@example.com', password: 'secret-hash' },
  });

  const publicReview = {
    id: 5,
    comentario: 'Muy lindo',
    cantEstrellas: 4,
    fechaHora: '2026-11-29T00:00:00.000Z',
    puntoDeInteres: PDI_ID,
    usuario: { id: AUTHOR.id, nombre: 'Ana' },
  };

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let pdi: any;
  let existing: any;
  let review: any;
  let find: sinon.SinonStub;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/valoraciones', valoracionRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    pdi = { id: PDI_ID };
    existing = null;
    review = stored();
    sandbox.stub(orm.em as any, 'findOne').callsFake(async (entity: unknown, where: any) => {
      if (entity === PuntoDeInteres) return pdi;
      if (entity === Valoracion) return where.usuario === undefined ? review : existing;
      return null;
    });
    sandbox.stub(orm.em as any, 'findOneOrFail').callsFake(async () => review);
    find = sandbox.stub(orm.em as any, 'find').callsFake(async () => [review]);
    create = sandbox.stub(orm.em, 'create').callsFake((() => stored()) as any);
    assign = sandbox
      .stub(orm.em as any, 'assign')
      .callsFake((target: any, data: any) => Object.assign(target, data));
    flush = sandbox.stub(orm.em, 'flush').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: object) => `access_token=${jwt.sign(user, config.jwt.accessSecret)}`;

  const post = (body: object, user: object = AUTHOR) =>
    request(app).post('/api/valoraciones').set('Cookie', cookie(user)).send(body);

  const put = (body: object, user: object = AUTHOR) =>
    request(app).put('/api/valoraciones/5').set('Cookie', cookie(user)).send(body);

  const expectNothingSaved = () => {
    expect(create.called).to.be.false;
    expect(flush.called).to.be.false;
  };

  describe('creation', () => {
    it('requires a session', async () => {
      const res = await request(app).post('/api/valoraciones').send(validBody);

      expect(res.status).to.equal(401);
      expectNothingSaved();
    });

    it('sets the author and the date on the server', async () => {
      const before = Date.now();

      const res = await post({ ...validBody, usuario: OTHER.id, fechaHora: '2000-01-01' });

      expect(res.status).to.equal(201);
      const data = create.firstCall.args[1];
      expect(data).to.include({
        usuario: AUTHOR.id,
        puntoDeInteres: PDI_ID,
        cantEstrellas: 4,
        comentario: 'Muy lindo',
      });
      expect(data.fechaHora.getTime()).to.be.at.least(before);
      expect(flush.calledOnce).to.be.true;
      expect(res.text).to.not.include('secret-hash');
      expect(res.text).to.not.include('ana@example.com');
    });

    const invalid: [string, object][] = [
      ['no stars', { cantEstrellas: undefined }],
      ['zero stars', { cantEstrellas: 0 }],
      ['six stars', { cantEstrellas: 6 }],
      ['half stars', { cantEstrellas: 3.5 }],
      ['no text', { comentario: undefined }],
      ['blank text', { comentario: '   ' }],
      ['text over 255 characters', { comentario: 'a'.repeat(256) }],
    ];

    for (const [name, change] of invalid) {
      it(`rejects ${name} with 400`, async () => {
        const res = await post({ ...validBody, ...change });

        expect(res.status).to.equal(400);
        expectNothingSaved();
      });
    }

    it('answers 404 for an unknown point of interest', async () => {
      pdi = null;

      const res = await post(validBody);

      expect(res.status).to.equal(404);
      expectNothingSaved();
    });

    it('allows only one review per user and point of interest', async () => {
      existing = stored();

      const res = await post(validBody);

      expect(res.status).to.equal(409);
      expect(res.body.message).to.equal('Ya dejaste una reseña en este punto de interés');
      expectNothingSaved();
    });
  });

  describe('reading', () => {
    it('lists a point of interest reviews showing only the author id and name', async () => {
      const res = await request(app).get(`/api/valoraciones?puntoDeInteres=${PDI_ID}`);

      expect(res.status).to.equal(200);
      expect(res.body.data).to.deep.equal([publicReview]);
      expect(find.firstCall.args[1]).to.deep.equal({ puntoDeInteres: PDI_ID });
    });

    it('lists every review without a filter', async () => {
      const res = await request(app).get('/api/valoraciones');

      expect(res.status).to.equal(200);
      expect(find.firstCall.args[1]).to.deep.equal({});
    });

    it('rejects an invalid point of interest filter with 400', async () => {
      const res = await request(app).get('/api/valoraciones?puntoDeInteres=abc');

      expect(res.status).to.equal(400);
      expect(find.called).to.be.false;
    });

    it('shows one review with only the author id and name', async () => {
      const res = await request(app).get('/api/valoraciones/5');

      expect(res.status).to.equal(200);
      expect(res.body.data).to.deep.equal(publicReview);
    });

    it('answers 404 for an unknown review', async () => {
      review = null;

      const res = await request(app).get('/api/valoraciones/99');

      expect(res.status).to.equal(404);
    });
  });

  describe('edition and removal', () => {
    it('changes only the stars and the text', async () => {
      const res = await put({
        cantEstrellas: 2,
        comentario: 'Regular',
        usuario: OTHER.id,
        puntoDeInteres: 99,
        fechaHora: '2000-01-01',
      });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ cantEstrellas: 2, comentario: 'Regular' });
      expect(flush.calledOnce).to.be.true;
      expect(res.text).to.not.include('secret-hash');
      expect(res.text).to.not.include('ana@example.com');
    });

    it('rejects stars out of range with 400', async () => {
      const res = await put({ cantEstrellas: 0 });

      expect(res.status).to.equal(400);
      expect(flush.called).to.be.false;
    });

    it('lets an admin edit any review', async () => {
      const res = await put({ comentario: 'Moderado' }, ADMIN);

      expect(res.status).to.equal(200);
    });

    it('forbids editing a review of another user', async () => {
      const res = await put({ comentario: 'Ajeno' }, OTHER);

      expect(res.status).to.equal(403);
      expect(flush.called).to.be.false;
    });

    it('forbids deleting a review of another user', async () => {
      const remove = sandbox.stub(orm.em, 'removeAndFlush').resolves();

      const res = await request(app).delete('/api/valoraciones/5').set('Cookie', cookie(OTHER));

      expect(res.status).to.equal(403);
      expect(remove.called).to.be.false;
    });
  });
});
