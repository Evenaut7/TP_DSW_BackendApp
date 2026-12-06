import { expect } from 'chai';
import sinon from 'sinon';
import nodemailer from 'nodemailer';
import { config } from '../shared/config.js';
import { Mailer } from '../shared/mailer.js';

describe('Unit Tests: Brevo mail delivery', () => {
  const brevo = { apiKey: 'brevo-secret', sender: 'equipo@gmail.com' };
  const smtp = { host: '', port: 0, user: '', password: '', from: '' };

  let sandbox: sinon.SinonSandbox;
  let fetchStub: sinon.SinonStub;
  let createTransport: sinon.SinonStub;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    sandbox
      .stub(config, 'mail')
      .value({ ...smtp, brevoApiKey: brevo.apiKey, brevoSender: brevo.sender });
    fetchStub = sandbox.stub(globalThis, 'fetch').resolves(new Response('{}', { status: 201 }));
    createTransport = sandbox.stub(nodemailer, 'createTransport');
    sandbox.stub(console, 'warn');
  });

  afterEach(() => sandbox.restore());

  it('is configured with only the Brevo key and sender, without SMTP settings', () => {
    expect(new Mailer().isConfigured()).to.equal(true);
  });

  it('is not configured when the Brevo sender is missing', () => {
    (config.mail as any).brevoSender = '';
    expect(new Mailer().isConfigured()).to.equal(false);
  });

  it('posts a plain text message to the Brevo API over HTTPS', async () => {
    await new Mailer().send({ to: 'ana@example.test', subject: 'Nuevo evento', text: 'Hola' });

    const [url, init] = fetchStub.firstCall.args;
    expect(url).to.equal('https://api.brevo.com/v3/smtp/email');
    expect(init.method).to.equal('POST');
    expect(init.headers['api-key']).to.equal(brevo.apiKey);
    expect(JSON.parse(init.body)).to.deep.equal({
      sender: { email: brevo.sender, name: 'Discover' },
      to: [{ email: 'ana@example.test' }],
      subject: 'Nuevo evento',
      textContent: 'Hola',
    });
    expect(createTransport.called).to.equal(false);
  });

  it('strips line breaks from the subject', async () => {
    await new Mailer().send({ to: 'ana@example.test', subject: 'Uno\r\nBcc: x@y.z', text: 't' });

    expect(JSON.parse(fetchStub.firstCall.args[1].body).subject).to.equal('Uno Bcc: x@y.z');
  });

  it('rejects with the status code only, never the key or the address', async () => {
    fetchStub.resolves(new Response('bad key brevo-secret for ana@example.test', { status: 401 }));

    let failure: any;
    await new Mailer()
      .send({ to: 'ana@example.test', subject: 's', text: 't' })
      .catch((e) => (failure = e));

    expect(failure.responseCode).to.equal(401);
    expect(failure.message).to.not.include('brevo-secret');
    expect(failure.message).to.not.include('ana@example.test');
  });

  it('keeps using SMTP when no Brevo key is set', async () => {
    const sendMail = sandbox.stub().resolves();
    createTransport.returns({ sendMail } as any);
    sandbox.stub(config, 'mail').value({
      host: 'smtp.example.test',
      port: 587,
      user: 'u',
      password: 'p',
      from: 'eventos@example.test',
      brevoApiKey: '',
      brevoSender: '',
    });

    await new Mailer().send({ to: 'ana@example.test', subject: 's', text: 't' });

    expect(sendMail.calledOnce).to.equal(true);
    expect(fetchStub.called).to.equal(false);
  });
});
