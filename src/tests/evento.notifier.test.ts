import 'reflect-metadata';
import { expect } from 'chai';
import sinon from 'sinon';
import nodemailer from 'nodemailer';
import { orm } from '../shared/db/orm.js';
import { config } from '../shared/config.js';
import { Mailer } from '../shared/mailer.js';
import { EventoNotifier } from '../evento/evento.notifier.js';

describe('Unit Tests: new event email notification', () => {
  const mailSettings = {
    host: 'smtp.example.test',
    port: 587,
    user: 'smtp-user',
    password: 'smtp-secret',
    from: 'eventos@example.test',
  };

  const evento = {
    titulo: 'Recital',
    descripcion: 'Recital al aire libre',
    horaDesde: '2026-12-01 18:30:00',
    horaHasta: '2026-12-02 01:15:00',
    puntoDeInteresId: 7,
  };

  let sandbox: sinon.SinonSandbox;
  let findOne: sinon.SinonStub;
  let sendMail: sinon.SinonStub;
  let createTransport: sinon.SinonStub;
  let warn: sinon.SinonStub;
  let error: sinon.SinonStub;
  let notifier: EventoNotifier;

  const pointWithFans = (...addresses: string[]) => ({
    nombre: 'Parque Independencia',
    favoritoDe: { getItems: () => addresses.map((gmail) => ({ gmail })) },
  });

  const logged = (stub: sinon.SinonStub) => JSON.stringify(stub.args);

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox.stub(config, 'mail').value({ ...mailSettings });
    findOne = sandbox.stub().resolves(pointWithFans('ana@example.test', 'beto@example.test'));
    sandbox.stub(orm.em, 'fork').returns({ findOne } as any);
    sendMail = sandbox.stub().resolves();
    createTransport = sandbox.stub(nodemailer, 'createTransport').returns({ sendMail } as any);
    warn = sandbox.stub(console, 'warn');
    error = sandbox.stub(console, 'error');
    notifier = new EventoNotifier(new Mailer());
  });

  afterEach(() => {
    sandbox.restore();
  });

  it('sends one message per user who has the point in their favorites', async () => {
    await notifier.notifyCreated(evento);

    expect(findOne.firstCall.args[1]).to.deep.equal({ id: 7 });
    expect(findOne.firstCall.args[2]).to.deep.equal({ populate: ['favoritoDe'] });
    expect(sendMail.args.map(([message]) => message.to)).to.deep.equal([
      { name: '', address: 'ana@example.test' },
      { name: '', address: 'beto@example.test' },
    ]);
    for (const [message] of sendMail.args) {
      expect(message).to.not.have.any.keys('cc', 'bcc', 'html');
      expect(message.from).to.equal(mailSettings.from);
    }
  });

  it('writes a Spanish plain text email with the event data', async () => {
    await notifier.notifyCreated(evento);

    const [message] = sendMail.firstCall.args;
    expect(message.subject).to.equal('Nuevo evento en Parque Independencia: Recital');
    expect(message.text).to.include('Evento: Recital');
    expect(message.text).to.include('Descripción: Recital al aire libre');
    expect(message.text).to.include('Punto de interés: Parque Independencia');
    expect(message.text).to.include('Comienza: 01/12/2026 a las 18:30');
    expect(message.text).to.include('Termina: 02/12/2026 a las 01:15');
  });

  it('says that a festivity repeats every year', async () => {
    await notifier.notifyCreated({ ...evento, tipo: 'festividad' });

    expect(sendMail.firstCall.args[0].text).to.include('Se repite todos los años.');
  });

  it('says on which days a periodic event repeats, until when and about holidays', async () => {
    await notifier.notifyCreated({
      ...evento,
      tipo: 'periodico',
      dias: [6, 1, 7],
      repiteHasta: '2027-03-31',
      abreFeriado: false,
    });

    const { text } = sendMail.firstCall.args[0];
    expect(text).to.include('Se repite los lunes, sábados y domingos hasta el 31/03/2027.');
    expect(text).to.include('No abre los feriados.');
  });

  it('says nothing about repetition for a non periodic event', async () => {
    await notifier.notifyCreated({ ...evento, tipo: 'noPeriodico' });

    expect(sendMail.firstCall.args[0].text).to.not.include('Se repite');
  });

  it('configures the SMTP transport from the mail settings', async () => {
    await notifier.notifyCreated(evento);

    expect(createTransport.firstCall.args[0]).to.include({
      host: mailSettings.host,
      port: 587,
      secure: false,
    });
    expect(createTransport.firstCall.args[0].auth).to.deep.equal({
      user: mailSettings.user,
      pass: mailSettings.password,
    });
  });

  it('uses implicit TLS on port 465', async () => {
    config.mail.port = 465;

    await notifier.notifyCreated(evento);

    expect(createTransport.firstCall.args[0]).to.include({ secure: true });
  });

  it('sends nothing when nobody has the point in their favorites', async () => {
    findOne.resolves(pointWithFans());

    await notifier.notifyCreated(evento);

    expect(sendMail.called).to.be.false;
  });

  for (const setting of ['host', 'port', 'user', 'password', 'from'] as const) {
    it(`skips sending and logs only once when the mail ${setting} is missing`, async () => {
      (config.mail as any)[setting] = setting === 'port' ? 0 : '';

      await notifier.notifyCreated(evento);
      await notifier.notifyCreated(evento);

      expect(findOne.called).to.be.false;
      expect(createTransport.called).to.be.false;
      expect(warn.calledOnce).to.be.true;
    });
  }

  it('keeps sending after a failure and logs it without secrets or addresses', async () => {
    sendMail.onFirstCall().rejects(
      Object.assign(new Error('535 smtp-secret rejected for ana@example.test'), {
        code: 'EAUTH',
        responseCode: 535,
      })
    );

    await notifier.notifyCreated(evento);

    expect(sendMail.calledTwice).to.be.true;
    expect(error.calledOnce).to.be.true;
    expect(logged(error)).to.include('EAUTH').and.include('535');
    expect(logged(error)).to.not.include('smtp-secret');
    expect(logged(error)).to.not.include('example.test');
  });

  it('never rejects when the recipients cannot be loaded', async () => {
    findOne.rejects(new Error('database down for mysql://user:db-secret@host'));

    await notifier.notifyCreated(evento);

    expect(sendMail.called).to.be.false;
    expect(error.calledOnce).to.be.true;
    expect(logged(error)).to.not.include('db-secret');
  });

  it('prevents user text from injecting headers', async () => {
    findOne.resolves({
      ...pointWithFans('ana@example.test'),
      nombre: 'Parque\r\nCc: evil@example.test',
    });

    await notifier.notifyCreated({ ...evento, titulo: 'Recital\r\nBcc: evil@example.test' });

    const [message] = sendMail.firstCall.args;
    expect(message.subject).to.equal(
      'Nuevo evento en Parque Cc: evil@example.test: Recital Bcc: evil@example.test'
    );
    expect(message).to.not.have.any.keys('cc', 'bcc', 'headers');
  });
});
