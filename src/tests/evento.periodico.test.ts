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
import { eventoNotifier } from '../evento/evento.notifier.js';
import { proximaOcurrencia } from '../evento/evento.ocurrencia.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';

// Argentina has no daylight saving time: every date here is written with its fixed offset.
const ar = (value: string) => new Date(`${value}-03:00`);
const MONDAY = 1;
const SATURDAY = 6;
const SUNDAY = 7;

describe('Unit Tests: next occurrence of a periodic event', () => {
  // 5 December 2026 is a Saturday.
  const fair = {
    tipo: 'periodico',
    horaDesde: ar('2026-12-05T10:00'),
    horaHasta: ar('2026-12-05T18:00'),
    dias: [SATURDAY],
  };

  const next = (now: string, changes: object = {}) => {
    const found = proximaOcurrencia({ ...fair, ...changes }, ar(now));
    return found && [found.desde.toISOString(), found.hasta.toISOString()];
  };
  const range = (desde: string, hasta: string) => [
    ar(desde).toISOString(),
    ar(hasta).toISOString(),
  ];

  for (const [when, now, day] of [
    ['before it starts', '2026-11-01T00:00', '2026-12-05'],
    ['while it is happening', '2026-12-12T12:00', '2026-12-12'],
    ['right after it ends', '2026-12-12T18:00', '2026-12-19'],
    ['years later', '2030-01-01T00:00', '2030-01-05'],
  ]) {
    it(`returns the next listed weekday: ${when}`, () => {
      expect(next(now)).to.deep.equal(range(`${day}T10:00`, `${day}T18:00`));
    });
  }

  it('picks the closest of several days', () => {
    expect(next('2026-12-06T00:00', { dias: [SATURDAY, MONDAY] })).to.deep.equal(
      range('2026-12-07T10:00', '2026-12-07T18:00')
    );
  });

  it('does not start before the first date, even on a listed day', () => {
    expect(next('2026-11-01T00:00', { dias: [SUNDAY] })).to.deep.equal(
      range('2026-12-06T10:00', '2026-12-06T18:00')
    );
  });

  it('keeps a night that crosses midnight while it is happening', () => {
    const night = { horaDesde: ar('2026-12-05T22:00'), horaHasta: ar('2026-12-06T03:00') };

    expect(next('2026-12-13T01:00', night)).to.deep.equal(
      range('2026-12-12T22:00', '2026-12-13T03:00')
    );
  });

  it('includes the last day of the repetition', () => {
    expect(next('2026-12-19T00:00', { repiteHasta: '2026-12-19' })).to.deep.equal(
      range('2026-12-19T10:00', '2026-12-19T18:00')
    );
  });

  it('is none once the repetition is over', () => {
    expect(next('2026-12-19T18:00', { repiteHasta: '2026-12-19' })).to.equal(null);
  });
});

describe('Unit Tests: periodic events (/api/eventos)', () => {
  const CREATOR = { id: 10, tipo: 'creador' };

  const body = {
    titulo: 'Feria',
    descripcion: 'Feria de artesanos',
    horaDesde: '2026-12-05 10:00:00',
    horaHasta: '2026-12-05 18:00:00',
    estado: 'Disponible',
    tipo: 'periodico',
    dias: [SATURDAY, SUNDAY],
    abreFeriado: true,
    puntoDeInteres: 7,
  };

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let event: any;
  let create: sinon.SinonStub;
  let assign: sinon.SinonStub;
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
    const pdi = { id: 7, privado: false, usuario: { id: 99 }, localidad: { id: 3 } };
    event = {
      id: 5,
      tipo: 'periodico',
      horaDesde: ar('2026-12-05T10:00'),
      horaHasta: ar('2026-12-05T18:00'),
      dias: [SATURDAY],
      creador: { id: CREATOR.id },
      puntoDeInteres: pdi,
    };
    const em = orm.em as any;
    sandbox.stub(em, 'findOne').callsFake(async (...args: any[]) => {
      const [entity] = args;
      if (entity === PuntoDeInteres) return pdi;
      return entity === Usuario ? CREATOR : null;
    });
    sandbox.stub(em, 'findOneOrFail').callsFake(async () => event);
    create = sandbox.stub(em, 'create').returns({ id: 50 });
    assign = sandbox.stub(em, 'assign');
    flush = sandbox.stub(em, 'flush').resolves();
    notify = sandbox.stub(eventoNotifier, 'notifyCreated').resolves();
  });

  afterEach(() => {
    sandbox.restore();
  });

  const cookie = `access_token=${jwt.sign(CREATOR, config.jwt.accessSecret)}`;
  const post = (changes: object = {}) =>
    request(app)
      .post('/api/eventos')
      .set('Cookie', cookie)
      .send({ ...body, ...changes });
  const put = (changes: object) =>
    request(app).put('/api/eventos/5').set('Cookie', cookie).send(changes);

  const expectNothingSaved = () => {
    expect(create.called).to.be.false;
    expect(assign.called).to.be.false;
    expect(flush.called).to.be.false;
  };

  it('stores the days, the holiday flag and the end of the repetition', async () => {
    const res = await post({ repiteHasta: '2027-03-31' });

    expect(res.status).to.equal(201);
    const stored = { dias: [SATURDAY, SUNDAY], abreFeriado: true, repiteHasta: '2027-03-31' };
    expect(create.firstCall.args[1]).to.deep.include(stored);
    expect(notify.firstCall.args[0]).to.deep.include(stored);
  });

  for (const [problem, changes] of [
    ['no days', { dias: undefined }],
    ['an empty list of days', { dias: [] }],
    ['a day outside 1 to 7', { dias: [8] }],
    ['a repeated day', { dias: [1, 1] }],
    ['an occurrence longer than a day', { horaHasta: '2026-12-06 11:00:00' }],
    ['an end before the first date', { repiteHasta: '2026-12-04' }],
    ['no listed day inside the period', { dias: [MONDAY], repiteHasta: '2026-12-06' }],
    ['a malformed end date', { repiteHasta: '31/03/2027' }],
    ['days on a non periodic event', { tipo: 'noPeriodico' }],
  ] as const) {
    it(`rejects creating one with ${problem}`, async () => {
      const res = await post(changes);

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });
  }

  it('lets the end of the repetition be removed', async () => {
    event.repiteHasta = '2027-01-31';

    const res = await put({ repiteHasta: null });

    expect(res.status).to.equal(200);
    expect(assign.firstCall.args[1]).to.deep.equal({ repiteHasta: null });
  });

  for (const [problem, changes] of [
    ['removing every day', { dias: null }],
    ['a start that makes an occurrence too long', { horaDesde: '2026-12-04 10:00:00' }],
    ['an end before the stored first date', { repiteHasta: '2026-11-30' }],
  ] as const) {
    it(`rejects ${problem}`, async () => {
      const res = await put(changes);

      expect(res.status).to.equal(400);
      expectNothingSaved();
    });
  }

  it('rejects repetition days on an event that is not periodic', async () => {
    event.tipo = 'noPeriodico';

    const res = await put({ dias: [MONDAY] });

    expect(res.status).to.equal(400);
    expectNothingSaved();
  });
});
