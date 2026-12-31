'use strict';

const assert = require('assert').strict;
const common = require('ep_etherpad-lite/tests/backend/common');
const epGuest = require('../../../../index');
const plugins = require('ep_etherpad-lite/static/js/pluginfw/plugin_defs');
const settings = require('ep_etherpad-lite/node/utils/Settings');
const supertest = require('supertest');

describe(__filename, function () {
  const backup = {};
  let agent;

  const configure = async (users) => {
    settings.requireAuthentication = true;
    settings.requireAuthorization = false;
    settings.users = users;
    await epGuest.loadSettings('loadSettings', {settings: {requireAuthentication: true, users}});
  };

  before(async function () {
    await common.init();
    backup.settings = {
      requireAuthentication: settings.requireAuthentication,
      requireAuthorization: settings.requireAuthorization,
      users: settings.users,
    };
    backup.authnFailure = plugins.hooks.authnFailure;
  });

  beforeEach(async function () {
    agent = supertest.agent(common.baseUrl);
  });

  afterEach(async function () {
    plugins.hooks.authnFailure = backup.authnFailure;
    settings.requireAuthentication = backup.settings.requireAuthentication;
    settings.requireAuthorization = backup.settings.requireAuthorization;
    settings.users = backup.settings.users;
    await epGuest.loadSettings('loadSettings', {settings: backup.settings});
  });

  describe('another plugin sends failed logins to its own login page (e.g. SSO)', function () {
    beforeEach(async function () {
      await configure({admin: {password: 'admin-password', is_admin: true}}); // eslint-disable-line camelcase
      /* eslint-disable camelcase */
      const fake = {
        hook_name: 'authnFailure',
        hook_fn_name: 'fake_sso_plugin/index.js:authnFailure',
        part: {name: 'main', plugin: 'fake_sso_plugin'},
        hook_fn: (hookName, {req, res}) => {
          if (req.method !== 'GET') return;
          res.redirect(302, '/fake-idp');
          return true;
        },
      };
      /* eslint-enable camelcase */
      // Like a real authn plugin, run before ep_guest's own authnFailure function.
      plugins.hooks.authnFailure = [fake, ...(backup.authnFailure || [])];
    });

    it('a visitor without a session on /admin is sent to that login page', async function () {
      await agent.get('/admin/').expect(302).expect('location', '/fake-idp');
      await agent.get('/admin/login').expect(302).expect('location', '/fake-idp');
    });

    it('pads are still served to the guest', async function () {
      await agent.get('/p/ep_guest_sso_test').expect(200);
    });
  });

  describe('the guest account is an admin account', function () {
    beforeEach(async function () {
      await configure({guest: {password: 'guest-password', is_admin: true}}); // eslint-disable-line camelcase
    });

    it('the plugin refuses to enable itself', async function () {
      // Enabled, the login endpoint would answer 303 to forceauth. Disabled, Etherpad asks for a
      // password before the request gets that far.
      const res = await agent.get('/ep_guest/login').expect(401);
      assert.equal(res.headers.location, undefined);
    });

    it('visitors do not become admin', async function () {
      await agent.get('/p/ep_guest_admin_guest').expect(401);
      await agent.post('/admin-auth/').expect(401);
    });
  });
});
