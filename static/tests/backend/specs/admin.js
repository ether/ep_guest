'use strict';

const assert = require('assert').strict;
const common = require('ep_etherpad-lite/tests/backend/common');
const epGuest = require('../../../../index');
const settings = require('ep_etherpad-lite/node/utils/Settings');
const supertest = require('supertest');

// ether/etherpad#8814: after logging out of /admin, the admin login page must show the login form
// instead of a browser password prompt.
describe(__filename, function () {
  const backup = {};
  let agent;

  before(async function () {
    await common.init();
    backup.settings = {
      requireAuthentication: settings.requireAuthentication,
      requireAuthorization: settings.requireAuthorization,
      users: settings.users,
    };
  });

  beforeEach(async function () {
    settings.requireAuthentication = true;
    settings.requireAuthorization = false;
    settings.users = {
      admin: {password: 'admin-password', is_admin: true}, // eslint-disable-line camelcase
      user1: {password: 'user1-password'},
    };
    await epGuest.loadSettings('loadSettings', {
      settings: {requireAuthentication: true, users: settings.users},
    });
    agent = supertest.agent(common.baseUrl);
  });

  afterEach(async function () {
    settings.requireAuthentication = backup.settings.requireAuthentication;
    settings.requireAuthorization = backup.settings.requireAuthorization;
    settings.users = backup.settings.users;
    await epGuest.loadSettings('loadSettings', {settings: backup.settings});
  });

  it('a visitor without a session gets the admin login page, not a password prompt',
      async function () {
        const res = await agent.get('/admin/login');
        assert.notEqual(res.status, 401);
        assert.equal(res.headers['www-authenticate'], undefined);
      });

  it('the admin can still log in through the login form (#85)', async function () {
    await agent.get('/admin/login');
    await agent.post('/admin-auth/').expect(401);
    await agent.post('/admin-auth/').auth('admin', 'admin-password').expect(200);
    await agent.post('/admin-auth/').expect(200);
  });

  it('the guest gets no admin rights', async function () {
    await agent.get('/admin/login');
    const res = await agent.post('/admin-auth/').expect(401);
    assert.equal(res.headers['www-authenticate'], undefined);
    await agent.get('/admin-auth/socket-token').expect(401);
  });

  it('a user that is not an admin is refused', async function () {
    await agent.post('/admin-auth/').auth('user1', 'user1-password').expect(403);
  });

  it('logging out of /admin leads back to the login form', async function () {
    await agent.post('/admin-auth/').auth('admin', 'admin-password').expect(200);
    const logout = await agent.post('/admin-auth/logout');
    // Older Etherpad (e.g. 2.7.3) has no logout endpoint: it answers 200 like any authorized
    // /admin-auth request, so there is nothing to log out of there.
    if (logout.status !== 204) this.skip();
    const res = await agent.get('/admin/login');
    assert.notEqual(res.status, 401);
    assert.equal(res.headers['www-authenticate'], undefined);
  });
});
