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

describe('Unit Tests: recommendations (GET /api/puntosDeInteres/recomendados)', () => {
  const USER = { id: 10, tipo: 'usuario' };
  const ROSARIO = { id: 3, nombre: 'Rosario' };

  const history = { id: 1, nombre: 'historia' };
  const outdoors = { id: 2, nombre: 'aire libre' };
  const food = { id: 3, nombre: 'gastronomía' };

  // Like a loaded ORM collection: it can be iterated and exposes getItems().
  const collection = <T>(items: T[]) => Object.assign([...items], { getItems: () => items });

  const point = (id: number, tags: object[], stars: number[] = [], ownerId = 99) => ({
    id,
    nombre: `Point ${id}`,
    descripcion: `Description ${id}`,
    imagen: `${id}.jpg`,
    calle: 'Córdoba',
    altura: 100 + id,
    usuario: { id: ownerId },
    favoritoDe: [{ gmail: 'other@example.com' }],
    tags: collection(tags),
    valoraciones: collection(stars.map((cantEstrellas) => ({ cantEstrellas }))),
  });

  let sandbox: sinon.SinonSandbox;
  let app: express.Express;
  let find: sinon.SinonStub;
  let findUser: sinon.SinonStub;
  let user: {
    localidad?: object;
    favoritos: ReturnType<typeof collection>;
    agendaEvento: ReturnType<typeof collection>;
  };
  let candidates: object[];

  before(() => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/puntosDeInteres', puntoDeInteresRouter);
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(console, 'log');
    user = {
      localidad: ROSARIO,
      favoritos: collection([point(1, [history, outdoors])]),
      agendaEvento: collection([]),
    };
    candidates = [];
    findUser = sandbox.stub(orm.em as any, 'findOneOrFail').callsFake(async () => user);
    find = sandbox.stub(orm.em as any, 'find').callsFake(async () => candidates);
  });

  afterEach(() => {
    sandbox.restore();
  });

  const get = () =>
    request(app)
      .get('/api/puntosDeInteres/recomendados')
      .set('Cookie', `access_token=${jwt.sign(USER, config.jwt.accessSecret)}`);

  const event = (id: number, tags: object[]) => ({ id, tags: collection(tags) });

  const recommendedIds = (res: request.Response) =>
    res.body.data.recomendados.map((pdi: { id: number }) => pdi.id);

  it('requires a session', async () => {
    const res = await request(app).get('/api/puntosDeInteres/recomendados');

    expect(res.status).to.equal(401);
  });

  it('asks for the locality when the user has none', async () => {
    user.localidad = undefined;

    const res = await get();

    expect(res.status).to.equal(200);
    expect(res.body.data).to.deep.equal({
      motivo: 'SIN_LOCALIDAD',
      localidad: null,
      recomendados: [],
    });
    expect(find.called).to.be.false;
  });

  it('asks for favorites or events when the user has neither', async () => {
    user.favoritos = collection([]);

    const res = await get();

    expect(res.body.data).to.deep.equal({
      motivo: 'SIN_INTERESES',
      localidad: ROSARIO,
      recomendados: [],
    });
  });

  it("searches the user's locality and returns only public data of each point", async () => {
    candidates = [point(2, [history, food], [4, 5])];

    const res = await get();

    expect(res.status).to.equal(200);
    expect(find.firstCall.args[1]).to.deep.equal({ localidad: ROSARIO.id });
    expect(res.body.data).to.deep.equal({
      motivo: null,
      localidad: ROSARIO,
      recomendados: [
        {
          id: 2,
          nombre: 'Point 2',
          descripcion: 'Description 2',
          imagen: '2.jpg',
          calle: 'Córdoba',
          altura: 102,
          promedio: 4.5,
          tagsEnComun: [history],
        },
      ],
    });
  });

  it('leaves out favorites, own points and points without a tag in common', async () => {
    candidates = [
      point(1, [history]),
      point(2, [history], [], USER.id),
      point(3, [food]),
      point(4, [outdoors]),
    ];

    const res = await get();

    expect(recommendedIds(res)).to.deep.equal([4]);
  });

  it('ranks by the weight of the tags in common and then by average rating', async () => {
    candidates = [
      point(2, [history], [3]),
      point(3, [history], [5]),
      point(4, [history, outdoors], [1]),
    ];

    const res = await get();

    expect(recommendedIds(res)).to.deep.equal([4, 3, 2]);
  });

  it('counts the tags of every favorite', async () => {
    user.favoritos = collection([point(1, [history]), point(5, [food])]);
    candidates = [point(2, [history]), point(3, [history, food])];

    const res = await get();

    expect(recommendedIds(res)).to.deep.equal([3, 2]);
  });

  it('recommends from the scheduled events alone, loading their tags', async () => {
    user.favoritos = collection([]);
    user.agendaEvento = collection([event(20, [food])]);
    candidates = [point(2, [food]), point(3, [history])];

    const res = await get();

    expect(res.body.data.motivo).to.equal(null);
    expect(recommendedIds(res)).to.deep.equal([2]);
    expect(findUser.firstCall.args[2].populate).to.include('agendaEvento.tags');
  });

  it('adds one point per favorite and per scheduled event that has the tag', async () => {
    // history weighs 3 (two favorites and one event), food 2 (two events), outdoors 1.
    user.favoritos = collection([point(1, [history, outdoors]), point(5, [history])]);
    user.agendaEvento = collection([event(20, [history, food]), event(21, [food])]);
    candidates = [
      point(2, [history], [5]),
      point(3, [food, outdoors], [1]),
      point(4, [history, food]),
      point(6, [food], [5]),
    ];

    const res = await get();

    // Weights: 4 -> 5, 2 -> 3 (rating 5), 3 -> 3 (rating 1), 6 -> 2.
    expect(recommendedIds(res)).to.deep.equal([4, 2, 3, 6]);
  });

  it('lists the heaviest shared tag first', async () => {
    user.agendaEvento = collection([event(20, [food]), event(21, [food])]);
    candidates = [point(2, [history, food])];

    const res = await get();

    expect(res.body.data.recomendados[0].tagsEnComun).to.deep.equal([food, history]);
  });

  it('returns at most six points', async () => {
    candidates = [2, 3, 4, 5, 6, 7, 8, 9].map((id) => point(id, [history]));

    const res = await get();

    expect(recommendedIds(res)).to.have.length(6);
  });

  it('reports when nothing in the locality matches', async () => {
    candidates = [point(2, [food])];

    const res = await get();

    expect(res.body.data).to.deep.equal({
      motivo: 'SIN_COINCIDENCIAS',
      localidad: ROSARIO,
      recomendados: [],
    });
  });
});
