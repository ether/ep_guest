'use strict';

// Regression test for https://github.com/ether/etherpad/issues/8814: a browser that already holds
// a username and password for Etherpad's "Protected Area" realm (e.g. from /admin) answers the
// forceauth challenge with them without asking, so the user never sees a login prompt. The
// forceauth challenge must use a realm the browser has not seen before.

const assert = require('assert').strict;
const common = require('ep_etherpad-lite/tests/backend/common');
const epGuest = require('../../../../index');
const plugins = require('ep_etherpad-lite/static/js/pluginfw/plugin_defs');
const settings = require('ep_etherpad-lite/node/utils/Settings');
const supertest = require('supertest');

describe(__filename, function () {
  const backup = {};
  let agent;

  const realmOf = (res) => {
    const m = /^Basic realm="([^"]*)"$/.exec(res.headers['www-authenticate'] || '');
    assert(m != null, `unexpected WWW-Authenticate: ${res.headers['www-authenticate']}`);
    return m[1];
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
    settings.requireAuthentication = true;
    settings.requireAuthorization = false;
    settings.users = {user1: {password: 'user1-password'}};
    await epGuest.loadSettings('loadSettings', {
      settings: {requireAuthentication: true, users: settings.users},
    });
  });

  afterEach(async function () {
    settings.requireAuthentication = backup.settings.requireAuthentication;
    settings.requireAuthorization = backup.settings.requireAuthorization;
    settings.users = backup.settings.users;
    await epGuest.loadSettings('loadSettings', {settings: backup.settings});
  });

  it('forceauth asks with a new realm every time', async function () {
    const realms = new Set();
    for (let i = 0; i < 3; i++) {
      const res = await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo').expect(401);
      const realm = realmOf(res);
      assert.notEqual(realm, 'Protected Area');
      realms.add(realm);
    }
    assert.equal(realms.size, 3);
  });

  it('a wrong password on forceauth also gets a new realm', async function () {
    const res = await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
        .auth('user1', 'wrong')
        .expect(401);
    assert.notEqual(realmOf(res), 'Protected Area');
  });

  it('a valid password on forceauth still logs in', async function () {
    await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
        .auth('user1', 'user1-password')
        .expect(303)
        .expect('location', '../p/foo');
  });

  it('other pages keep Etherpad\'s own realm', async function () {
    const res = await agent.get('/p/ep_guest_test').auth('user1', 'wrong').expect(401);
    assert.equal(realmOf(res), 'Protected Area');
  });

  it('a plugin using the deprecated authFailure hook still handles the failure', async function () {
    /* eslint-disable camelcase */
    const fake = {
      hook_name: 'authFailure',
      hook_fn_name: 'fake_auth_plugin/index.js:authFailure',
      part: {name: 'fake_auth_plugin', plugin: 'fake_auth_plugin'},
      hook_fn: (hookName, {res}) => { res.redirect(302, '/fake-login'); return true; },
    };
    /* eslint-enable camelcase */
    const backupHooks = plugins.hooks.authFailure;
    plugins.hooks.authFailure = [...(backupHooks || []), fake];
    try {
      await agent.get('/ep_guest/forceauth?redirect_uri=%2Fp%2Ffoo')
          .expect(302)
          .expect('location', '/fake-login');
    } finally {
      plugins.hooks.authFailure = backupHooks;
    }
  });

  it('other plugins\' authnFailure functions run first', async function () {
    const parts = plugins.hooks.authnFailure.map((h) => h.part.name);
    assert.equal(parts[parts.length - 1], 'ep_guest');
  });
});
