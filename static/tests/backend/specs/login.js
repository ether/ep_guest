'use strict';

const assert = require('assert').strict;
const common = require('ep_etherpad-lite/tests/backend/common');
const epGuest = require('../../../../index');
const padManager = require('ep_etherpad-lite/node/db/PadManager');
const settings = require('ep_etherpad-lite/node/utils/Settings');
const supertest = require('supertest');

describe(__filename, function () {
  const backup = {};
  let agent;
  let socket;

  const enable = async (requireAuthentication = true) => {
    settings.requireAuthentication = requireAuthentication;
    settings.requireAuthorization = false;
    settings.users = {
      user1: {password: 'user1-password'},
    };
    await epGuest.loadSettings('loadSettings', {
      settings: {requireAuthentication, users: settings.users},
    });
  };

  // The href of the log in/out button in the page, or null if there is none.
  const buttonHref = (html) => {
    const m = /<a href="([^"]*)"[^>]*data-l10n-id="ep_guest_(?:login|logout)"/.exec(html);
    return m == null ? null : m[1].replace(/&amp;/g, '&');
  };

  before(async function () {
    await common.init();
    backup.settings = {
      requireAuthentication: settings.requireAuthentication,
      requireAuthorization: settings.requireAuthorization,
      users: settings.users,
    };
  });

  beforeEach(async function () {
    agent = supertest.agent(common.baseUrl);
    await enable();
  });

  afterEach(async function () {
    if (socket != null) socket.close();
    socket = null;
    settings.requireAuthentication = backup.settings.requireAuthentication;
    settings.requireAuthorization = backup.settings.requireAuthorization;
    settings.users = backup.settings.users;
    await epGuest.loadSettings('loadSettings', {settings: backup.settings});
  });

  it('a visitor without credentials gets the pad as guest', async function () {
    const res = await agent.get('/p/ep_guest_test').expect(200);
    assert.equal(buttonHref(res.text), '../ep_guest/login?redirect_uri=%2Fp%2Fep_guest_test');
  });

  it('login drops the session and redirects to forceauth with the whole query', async function () {
    await agent.get('/ep_guest/login?redirect_uri=%2Fp%2Ffoo')
        .expect(303)
        .expect('location', 'forceauth?redirect_uri=%2Fp%2Ffoo');
    await agent.get('/ep_guest/login?redirect_uri=/p/foo')
        .expect(303)
        .expect('location', 'forceauth?redirect_uri=/p/foo');
  });

  it('forceauth without credentials asks for HTTP basic auth', async function () {
    await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
        .expect(401)
        .expect('www-authenticate', /^Basic /);
  });

  it('forceauth with a wrong password is refused', async function () {
    await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
        .auth('user1', 'wrong')
        .expect(401);
  });

  it('the guest account cannot be logged into with basic auth', async function () {
    await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
        .auth('guest', '')
        .expect(401);
    await agent.get('/p/ep_guest_test').auth('guest', 'x').expect(401);
  });

  it('log in with valid credentials, then log out again', async function () {
    await agent.get('/p/ep_guest_test').expect(200);
    await agent.get('/ep_guest/login?redirect_uri=%2Fp%2Fep_guest_test').expect(303);
    await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Fep_guest_test')
        .auth('user1', 'user1-password')
        .expect(303)
        .expect('location', '../p/ep_guest_test');
    let res = await agent.get('/p/ep_guest_test').expect(200);
    assert.equal(buttonHref(res.text), '../ep_guest/logout?redirect_uri=%2Fp%2Fep_guest_test');
    await agent.get('/ep_guest/logout?redirect_uri=%2Fp%2Fep_guest_test')
        .expect(303)
        .expect('location', '../p/ep_guest_test');
    res = await agent.get('/p/ep_guest_test').expect(200);
    assert.equal(buttonHref(res.text), '../ep_guest/login?redirect_uri=%2Fp%2Fep_guest_test');
  });

  for (const target of [
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example/x',
    '\\\\evil.example/x',
    'javascript:alert(1)', // eslint-disable-line no-script-url
    'http://localhost//evil.example/x',
    'x:/\\evil.example/x',
    'http://[',
  ]) {
    it(`redirect_uri cannot leave the site: ${target}`, async function () {
      for (const ep of ['forceauth', 'logout']) {
        const req = agent.get(`/ep_guest/${ep}?redirect_uri=${encodeURIComponent(target)}`);
        if (ep === 'forceauth') req.auth('user1', 'user1-password');
        const res = await req.expect(303);
        const base = new URL(`/ep_guest/${ep}`, common.baseUrl);
        const dest = new URL(res.headers.location, base);
        assert.equal(dest.origin, base.origin, `${ep}: ${res.headers.location}`);
        assert(!dest.pathname.startsWith('//'), `${ep}: ${res.headers.location}`);
      }
    });
  }

  it('the guest gets a read-only pad over socket.io', async function () {
    await padManager.getPad('ep_guest_readonly');
    const res = await agent.get('/p/ep_guest_readonly').expect(200);
    socket = await common.connect(res);
    const clientVars = await common.handshake(socket, 'ep_guest_readonly');
    assert.equal(clientVars.type, 'CLIENT_VARS');
    assert.equal(clientVars.data.readonly, true);
  });

  it('the guest cannot create a pad', async function () {
    const res = await agent.get('/p/ep_guest_no_such_pad').expect(200);
    socket = await common.connect(res);
    const message = await common.handshake(socket, 'ep_guest_no_such_pad');
    assert.equal(message.accessStatus, 'deny');
  });

  it('does nothing when requireAuthentication is false', async function () {
    await enable(false);
    await agent.get('/ep_guest/login').expect(404);
    await agent.get('/ep_guest/forceauth').expect(404);
    await agent.get('/ep_guest/logout').expect(404);
  });
});
