'use strict';

const $ = require('cheerio');
const crypto = require('crypto');
const plugins = require('ep_etherpad-lite/static/js/pluginfw/plugin_defs');
const util = require('util');

const pluginName = 'ep_guest';
let logger = {};
for (const level of ['debug', 'info', 'warn', 'error']) {
  logger[level] = console[level].bind(console, `${pluginName}:`);
}
let user;

const endpoint = (ep) => `/${encodeURIComponent(pluginName)}/${ep}`;
const endpointToBase = '..';

// Relative path from the page being rendered back to Etherpad's root, e.g. '../' for /p/foo and
// '../../' for /p/foo/timeslider. The button links must be relative so that they keep working when
// a reverse proxy serves Etherpad under a path prefix (e.g. /etherpad/p/foo): an absolute
// '/ep_guest/login' would leave the prefix and miss Etherpad.
const pathToRoot = (req) => {
  const depth = (req.path || '/').split('/').length - 2;
  return depth > 0 ? '../'.repeat(depth) : './';
};

const makeLogInOutButton = (req) => {
  const {user: {username} = {}} = req.session;
  const isGuest = username === user.username;
  const ep = isGuest ? 'login' : 'logout';
  const buttonUri = `${pathToRoot(req)}${encodeURIComponent(pluginName)}/${ep}` +
      `?redirect_uri=${encodeURIComponent(req.url)}`;
  const buttonText = isGuest ? 'Log In' : 'Log Out';
  return $.load('')('<div/>')
      .addClass('btn-container')
      .append($.load('')('<a/>')
          .attr('href', buttonUri)
          .addClass('btn')
          .addClass('btn-primary')
          .attr('data-l10n-id', `${pluginName}_${ep}`)
          .text(buttonText));
};

// Prevent open redirectors: https://cwe.mitre.org/data/definitions/601.html
const sanitizeRedirectUrl = (url) => {
  let u;
  try {
    u = new URL(url, new URL(endpoint('ignored'), 'http://localhost'));
  } catch (err) {
    return `${endpointToBase}/`; // Unparsable (e.g. 'http://['): go to the start page.
  }
  // Other schemes (e.g. 'x:/\\host') keep backslashes in the path, which browsers read as '/'.
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return `${endpointToBase}/`;
  // Collapse leading slashes so the result can never look like a protocol-relative URL
  // ('//host/...'), whatever a reverse proxy in front does with the '..' prefix.
  const pathname = u.pathname.replace(/^[/\\]+/, '/');
  return `${endpointToBase}${pathname}${u.search}${u.hash}`;
};

// Whether a plugin other than this one implements the authnFailure (or the deprecated
// authFailure) hook, i.e. whether a failed authentication leads somewhere other than Etherpad's own
// login prompt. Checked on every call because plugins can be installed while Etherpad runs.
const otherPluginHandlesAuthnFailure = () => ['authnFailure', 'authFailure'].some(
    (hookName) => (plugins.hooks[hookName] || []).some(
        (h) => ((h.part && (h.part.plugin || h.part.name)) || '') !== pluginName));

exports.authenticate = async (hookName, {req}) => {
  logger.debug(`${hookName} ${req.url}`);
  if (user == null) return;
  // If the user is visiting the 'forceauth' endpoint then fall through to the next authenticate
  // plugin (or to the built-in basic auth). This is what forces the real authentication.
  if (req.path === endpoint('forceauth')) return;
  // Defer to other authn plugins / built-in basic auth when the request carries an explicit
  // Authorization header (the admin login form sends one) or targets /admin-auth, where Etherpad
  // checks for an admin. Otherwise a user logging in as a real admin would be silently logged in as
  // guest (without admin rights), producing the "Login Failed" redirect loop reported in #85.
  if (req.path.toLowerCase().startsWith('/admin-auth')) return;
  if (req.headers.authorization) return;
  // The admin pages themselves (/admin, /admin/login, ...) are served to the guest so that the
  // admin login form shows up. Deferring there made a visitor without a session (for example right
  // after logging out of /admin) get the browser's password prompt or "Authentication Required"
  // instead of the login form (ether/etherpad#8814). Keep deferring when another plugin handles
  // authentication failures (for example ep_openid_connect, which sends the visitor to its login
  // page): its admins log in there, not through the form.
  if (req.path.toLowerCase().startsWith('/admin') && otherPluginHandlesAuthnFailure()) return;
  req.session.user = user;
  return true;
};

// Asks for a username and password on the 'forceauth' endpoint. Etherpad's own 401 always uses
// the realm "Protected Area". A browser that already has a username and password for that realm
// (for example from logging in to /admin) sends them again without asking, so the user is logged
// in as that account and never sees a login prompt (#8814 in ether/etherpad). A realm that is new
// for every challenge makes the browser ask.
exports.authnFailure = async (hookName, {req, res}) => {
  if (user == null) return;
  if (req.path !== endpoint('forceauth')) return;
  // Leave the failure to a plugin that still uses the deprecated authFailure hook (it runs after
  // authnFailure), so that it can send the user to its own login page.
  if ((plugins.hooks.authFailure || []).length > 0) return;
  const id = crypto.randomBytes(6).toString('hex');
  res.header('WWW-Authenticate', `Basic realm="Protected Area (login ${id})"`);
  // Same delay as Etherpad's own 401, to slow down password guessing.
  const webaccess = require('ep_etherpad-lite/node/hooks/express/webaccess');
  const delayMs = webaccess.authnFailureDelayMs == null ? 1000 : webaccess.authnFailureDelayMs;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  res.status(401).send('Authentication Required');
  return true;
};

exports.eejsBlock_permissionDenied = (hookName, context) => {
  logger.debug(hookName);
  if (user == null) return;
  // Load the HTML into a throwaway div instead of calling $.load() to avoid
  // https://github.com/cheeriojs/cheerio/issues/1031
  const content = $.load('')('<div/>').html(context.content);
  content.find('#permissionDenied')
      .prepend(makeLogInOutButton(context.renderContext.req)
          .css('float', 'right')
          .css('padding', '10px'));
  context.content = content.html();
};

exports.eejsBlock_userlist = (hookName, context) => {
  logger.debug(hookName);
  if (user == null) return;
  // Load the HTML into a throwaway div instead of calling $.load() to avoid
  // https://github.com/cheeriojs/cheerio/issues/1031
  const content = $.load('')('<div/>').html(context.content);
  content.find('#myuser').append(
      makeLogInOutButton(context.renderContext.req).css('margin-left', '10px'));
  context.content = content.html();
};

// Note: The expressCreateServer hook is executed after plugins have been loaded, including after
// installing a plugin from the admin page.
exports.expressCreateServer = (hookName, {app}) => {
  logger.debug(hookName);
  // The routes are registered even while the plugin is disabled (requireAuthentication false),
  // and each handler checks `user` when it runs. loadSettings runs again when the settings are
  // reloaded, so the plugin can be switched on or off without the routes going missing.
  // Make sure this plugin's authenticate function is called before any other plugin's authenticate
  // function, otherwise users will not be able to visit pads as the guest user.
  plugins.hooks.authenticate.sort(
      (a, b) => (b.part.name === pluginName) - (a.part.name === pluginName));
  // Run this plugin's authnFailure function after every other plugin's, so that an authentication
  // plugin that handles the failure itself (e.g. by redirecting to its login page) still does.
  plugins.hooks.authnFailure.sort(
      (a, b) => (a.part.name === pluginName) - (b.part.name === pluginName));
  // Login is handled by two endpoints:
  //   1. The 'login' endpoint destroys the Express session state and redirects the user to the
  //      'forceauth' endpoint.
  //   2. The 'forceauth' endpoint forces the user to authenticate with Etherpad, then redirects the
  //      user back to wherever they came from. (How this works: This plugin's authenticate function
  //      defers the authn decision if the user visits the 'forcelogin' endpoint, which causes
  //      Etherpad to fall back to the next authenticate plugin or to the built-in HTTP basic auth
  //      if there is no other authn plugin.)
  // Endpoint #1 is only needed if the user is already logged in as guest (or another user). These
  // steps cannot be combined in a single handler because the Express route needs to restart from
  // the beginning after the session is destroyed. I couldn't find a good way to do that other than
  // to force the user to visit a different URL.
  app.get(endpoint('login'), (req, res, next) => {
    if (user == null) return next();
    (async () => {
      logger.debug(req.url);
      // Use a relative URL when redirecting to the 'forceauth' endpoint in case the reverse proxy
      // is configured to offset the Etherpad paths (e.g., /etherpad/p/foo instead of /p/foo). Keep
      // the query string whole: an unencoded '/' in redirect_uri must not be mistaken for a path
      // separator.
      const queryStart = req.url.indexOf('?');
      const query = queryStart === -1 ? '' : req.url.slice(queryStart);
      await util.promisify(req.session.destroy.bind(req.session))();
      res.redirect(303, `forceauth${query}`);
    })().catch(next);
  });
  app.get(endpoint('forceauth'), (req, res, next) => {
    if (user == null) return next();
    logger.debug(req.url);
    res.redirect(303, sanitizeRedirectUrl(req.query.redirect_uri || '..'));
  });
  app.get(endpoint('logout'), (req, res, next) => {
    if (user == null) return next();
    (async () => {
      logger.debug(req.url);
      await util.promisify(req.session.destroy.bind(req.session))();
      res.redirect(303, sanitizeRedirectUrl(req.query.redirect_uri || '..'));
    })().catch(next);
  });
};

exports[`init_${pluginName}`] = async (hookName, {logger: l}) => {
  if (l != null) logger = l;
};

exports.loadSettings = async (hookName, {settings}) => {
  logger.debug(hookName);
  user = null;
  if (!settings.requireAuthentication) {
    logger.warn('disabled because requireAuthentication is false');
    return;
  }
  if (settings[pluginName] == null) settings[pluginName] = {};
  const s = settings[pluginName];
  s.username = s.username || 'guest';
  const configured = settings.users[s.username];
  if (configured != null && configured.is_admin) {
    // Every visitor would be logged in as this account, and so be an admin.
    logger.error(`disabled: the guest account "${s.username}" has is_admin set in ` +
                 'settings.users. Remove is_admin from it or set ep_guest.username to another ' +
                 'account.');
    return;
  }
  user = configured;
  if (user == null) {
    user = settings.users[s.username] = {
      displayname: 'Read-Only Guest',
      displaynameChangeable: false,
      readOnly: true,
    };
  }
  user.username = s.username;
  logger.info('configured:', s);
  logger.info('guest user settings:', user);
};

exports.preAuthorize = async (hookName, {req}) => {
  if (user == null) return;
  // Don't bother logging the user in as guest if they're simply visiting the 'login' endpoint.
  if (req.path === endpoint('login')) return true;
};
