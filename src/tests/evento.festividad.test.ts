import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { wrap } from '@mikro-orm/core';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { eventoRouter } from '../evento/evento.routes.js';
import { eventoNotifier } from '../evento/evento.notifier.js';
import { proximaOcurrencia } from '../evento/evento.ocurrencia.js';
import { Evento } from '../evento/evento.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';

// Argentina has no daylight saving time: every date here is written with its fixed offset.
const ar = (value: string) => new Date(`${value}-03:00`);

describe('Unit Tests: next occurrence of an event', () => {
  const next = (tipo: string, desde: string, hasta: string, now: string) => {
    const found = proximaOcurrencia({ tipo, horaDesde: ar(desde), horaHasta: ar(hasta) }, ar(now));
    return found && [found.desde.toISOString(), found.hasta.toISOString()];
  };
  const range = (desde: string, hasta: string) => [
    ar(desde).toISOString(),
    ar(hasta).toISOString(),
  ];

  const fair = ['noPeriodico', '2026-12-05T18:00', '2026-12-05T23:00'] as const;

  it('is the event itself until it ends, for a non periodic one', () => {
    expect(next(...fair, '2026-12-05T22:00')).to.deep.equal(
      range('2026-12-05T18:00', '2026-12-05T23:00')
    );
  });

  it('is none once a non periodic event has ended', () => {
    expect(next(...fair, '2026-12-05T23:00')).to.equal(null);
  });

  const feast = ['festividad', '2026-12-08T10:00', '2026-12-08T20:00'] as const;

  for (const [when, now, desde, hasta] of [
    ['before its first time', '2026-01-01T00:00', '2026-12-08T10:00', '2026-12-08T20:00'],
    ['while it is happening', '2028-12-08T12:00', '2028-12-08T10:00', '2028-12-08T20:00'],
    ['right after it ends', '2026-12-08T20:00', '2027-12-08T10:00', '2027-12-08T20:00'],
    ['years later', '2030-03-01T00:00', '2030-12-08T10:00', '2030-12-08T20:00'],
  ]) {
    it(`repeats a festivity every year: ${when}`, () => {
      expect(next(...feast, now)).to.deep.equal(range(desde, hasta));
    });
  }

  it('keeps a festivity that crosses the new year while it is happening', () => {
    expect(
      next('festividad', '2026-12-31T22:00', '2027-01-01T04:00', '2028-01-01T02:00')
    ).to.deep.equal(range('2027-12-31T22:00', '2028-01-01T04:00'));
  });

  it('celebrates a 29 February festivity on the 28th in other years', () => {
    const leap = ['festividad', '2028-02-29T09:00', '2028-02-29T18:00'] as const;

    expect(next(...leap, '2029-01-01T00:00')).to.deep.equal(
      range('2029-02-28T09:00', '2029-02-28T18:00')
    );
    expect(next(...leap, '2032-01-01T00:00')).to.deep.equal(
      range('2032-02-29T09:00', '2032-02-29T18:00')
    );
  });

  it('ends on the same date every year, also across the end of February', () => {
    const range2027 = ['festividad', '2027-02-27T10:00', '2027-03-02T20:00'] as const;

    // 2028 is a leap year: the edition has one day more.
    expect(next(...range2027, '2028-01-01T00:00')).to.deep.equal(
      range('2028-02-27T10:00', '2028-03-02T20:00')
    );
  });

  it('never ends before it starts when only the end falls on 29 February', () => {
    const night = ['festividad', '2028-02-28T20:00', '2028-02-29T02:00'] as const;

    expect(next(...night, '2029-01-01T00:00')).to.deep.equal(
      range('2029-02-28T20:00', '2029-03-01T02:00')
    );
  });

  it('is included when an event is sent to the client', () => {
    const event = orm.em.fork().merge(Evento, {
      id: 987654,
      titulo: 'Fiesta patronal',
      tipo: 'festividad',
      horaDesde: ar('2020-12-08T10:00'),
      horaHasta: ar('2020-12-08T20:00'),
    });

    const { proxima } = wrap(event).toJSON() as any;

    expect(new Date(proxima.hasta).getTime()).to.be.greaterThan(Date.now());
  });
});

describe('Unit Tests: festivities (/api/eventos)', () => {
  const ROSARIO = 3;
  const FUNES = 4;
  const users = [
    { id: 1, tipo: 'admin' },
    { id: 10, tipo: 'creador', tipoCreador: 'municipal', localidad: { id: ROSARIO } },
    { id: 11, tipo: 'creador', tipoCreador: 'municipal', localidad: { id: FUNES } },
    { id: 12, tipo: 'creador', tipoCreador: 'privado', localidad: { id: ROSARIO } },
  ];
  const [ADMIN, MUNICIPAL, OTHER_MUNICIPAL, OWNER] = users;
  const token = (user: { id: number; tipo: string }) => ({ id: user.id, tipo: user.tipo });

  const body = {
    titulo: 'Fiesta patronal',
    descripcion: 'Celebración anual',
    horaDesde: '2026-12-08 10:00:00',
    horaHasta: '2026-12-08 20:00:00',
    estado: 'Disponible',
    tipo: 'festividad',
    puntoDeInteres: 7,
  };

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let pdi: any;
  let event: any;
  /** Municipal creator of the locality of the point; null when it has none. */
  let municipal: object | null;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
  let flush: sinon.SinonStub;
  let remove: sinon.SinonStub;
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
    // A private point: festivities may be held there too.
    pdi = { id: 7, privado: true, usuario: { id: OWNER.id }, localidad: { id: ROSARIO } };
    event = {
      id: 5,
      tipo: 'festividad',
      horaDesde: ar('2026-12-08T10:00'),
      horaHasta: ar('2026-12-08T20:00'),
      creador: { id: MUNICIPAL.id },
      puntoDeInteres: pdi,
    };
    municipal = MUNICIPAL;
    const em = orm.em as any;
    sandbox.stub(em, 'findOne').callsFake(async (...args: any[]) => {
      const [entity, where] = args;
      if (entity === PuntoDeInteres) return pdi;
      if (entity !== Usuario) return null;
      if (where.tipoCreador === 'municipal') return municipal;
      return users.find((user) => user.id === where.id) ?? null;
    });
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => event);
    sandbox.stub(em, 'getReference').returns(event);
    create = sandbox.stub(em, 'create').returns({ id: 50 });
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
    remove = sandbox.stub(em, 'removeAndFlush').resolves();
    notify = sandbox.stub(eventoNotifier, 'notifyCreated').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = (user: any) => `access_token=${jwt.sign(token(user), config.jwt.accessSecret)}`;
  const post = (user: object, changes: object = {}) =>
    request(app)
      .post('/api/eventos')
      .set('Cookie', cookie(user))
      .send({ ...body, ...changes });
  const put = (user: object, changes: object) =>
    request(app).put('/api/eventos/5').set('Cookie', cookie(user)).send(changes);
  const del = (user: object) => request(app).delete('/api/eventos/5').set('Cookie', cookie(user));

  const expectNothingSaved = () => {
    expect(create.called).to.be.false;
    expect(assign.called).to.be.false;
    expect(flush.called).to.be.false;
    expect(remove.called).to.be.false;
  };

  describe('creation', () => {
    it('lets the municipal creator of the locality use a private point', async () => {
      const res = await post(MUNICIPAL, { imagen: 'fiesta.jpg' });

      expect(res.status).to.equal(201);
      expect(create.firstCall.args[1]).to.include({
        tipo: 'festividad',
        imagen: 'fiesta.jpg',
        creador: MUNICIPAL.id,
      });
      expect(notify.firstCall.args[0]).to.include({ tipo: 'festividad' });
    });

    for (const [who, user] of [
      ['the municipal creator of another locality', OTHER_MUNICIPAL],
      ['the owner of the point, who is not municipal', OWNER],
    ] as const) {
      it(`forbids ${who}`, async () => {
        const res = await post(user);

        expect(res.status).to.equal(403);
        expectNothingSaved();
      });
    }

    it('assigns the municipal creator of the locality when an admin creates it', async () => {
      const res = await post(ADMIN);

      expect(res.status).to.equal(201);
      expect(create.firstCall.args[1]).to.include({ creador: MUNICIPAL.id });
    });

    it('rejects an admin where the locality has no municipal creator', async () => {
      municipal = null;

      const res = await post(ADMIN);

      expect(res.status).to.equal(400);
      expect(res.body.message).to.equal('La localidad del punto no tiene un creador municipal');
      expectNothingSaved();
    });

    it('rejects a festivity of a year or longer', async () => {
      const res = await post(MUNICIPAL, { horaHasta: '2027-12-08 10:00:00' });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });

    it('rejects an image on an event that is not a festivity', async () => {
      pdi.privado = false;

      const res = await post(MUNICIPAL, { tipo: 'noPeriodico', imagen: 'x.jpg' });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });
  });

  describe('management', () => {
    for (const [who, user] of [
      ['the municipal creator of the locality', MUNICIPAL],
      ['an admin', ADMIN],
    ] as const) {
      it(`lets ${who} edit and delete it`, async () => {
        expect((await put(user, { titulo: 'Otro' })).status).to.equal(200);
        expect((await del(user)).status).to.equal(200);
      });
    }

    it('follows the office: a new municipal creator manages the earlier festivities', async () => {
      event.creador = { id: 999 };

      expect((await put(MUNICIPAL, { titulo: 'Otro' })).status).to.equal(200);
    });

    for (const [who, user] of [
      ['the municipal creator of another locality', OTHER_MUNICIPAL],
      ['the owner of the point', OWNER],
    ] as const) {
      it(`forbids ${who} to edit or delete it`, async () => {
        expect((await put(user, { titulo: 'Intruso' })).status).to.equal(403);
        expect((await del(user)).status).to.equal(403);
        expectNothingSaved();
      });
    }

    it('rejects changing the type of an event', async () => {
      const res = await put(MUNICIPAL, { tipo: 'noPeriodico' });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });

    for (const [change, body] of [
      ['an end a year after the start', { horaHasta: '2027-12-08 10:00:00' }],
      ['a start a year before the end', { horaDesde: '2025-12-01 10:00:00' }],
    ] as const) {
      it(`rejects ${change}`, async () => {
        const res = await put(MUNICIPAL, body);

        expect(res.status).to.equal(400);
        expectNothingSaved();
      });
    }

    it('rejects adding an image to an event that is not a festivity', async () => {
      event.tipo = 'noPeriodico';

      const res = await put(ADMIN, { imagen: 'x.jpg' });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });

    it('lets the image be removed', async () => {
      const res = await put(MUNICIPAL, { imagen: null });

      expect(res.status).to.equal(200);
      expect(assign.firstCall.args[1]).to.deep.equal({ imagen: null });
    });

    it('only accepts the municipal creator of the locality as creator', async () => {
      const res = await put(ADMIN, { creador: OWNER.id });

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });
  });
});
