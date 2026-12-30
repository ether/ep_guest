![Publish Status](https://github.com/ether/ep_guest/workflows/Node.js%20Package/badge.svg) [![Backend Tests Status](https://github.com/ether/ep_guest/actions/workflows/test-and-release.yml/badge.svg)](https://github.com/ether/ep_guest/actions/workflows/test-and-release.yml)

# Guest Access for Etherpad

![Screenshot](docs/img/screenshot.png)

Etherpad plugin that grants limited access to users that are not logged in via
another authentication plugin such as
[ep\_openid\_connect](https://www.npmjs.com/package/ep_openid_connect).

When a user first visits Etherpad, they will be "authenticated" as a guest user
with permissions configured by the administrator. A "log in" button in the user
drop-down list forces the user to authenticate via Etherpad's built-in HTTP
basic authentication or via an authentication plugin (if one is installed).
After logging in, the "log in" button becomes a "log out" button.

This is a fork of
[ep\_readonly\_guest](https://github.com/ether/ep_readonly_guest) that allows
admins to relax that plugin's read-only restriction.

## Configuration

#### Minimal Example

```json
  "requireAuthentication": true,
```

#### Full Example

The following is equivalent to the above minimal example:

```json
  "requireAuthentication": true,
  "ep_guest": {
    "username": "guest"
  },
  "users": {
    "guest": {
      "displayname": "Read-Only Guest",
      "displaynameChangeable": false,
      "readOnly": true
    }
  },
```

#### Details

  * `requireAuthentication`: Must be explicitly set to `true` to enable this
    plugin.
  * `ep_guest.username` (optional, defaults to `"guest"`): The username used for
    the guest account. The corresponding object in the `users` setting (see
    below) contains settings for the guest account.
  * `users[ep_guest.username]` (optional, default is described below): Object in
    `users` that holds settings for the guest account. Relevant properties:
      * `displayname` (optional): See the
        [ep\_user\_displayname](https://github.com/ether/ep_user_displayname#configuration)
        plugin.
      * `displaynameChangeable` (optional): See the
        [ep\_user\_displayname](https://github.com/ether/ep_user_displayname#configuration)
        plugin.
      * `readOnly` (optional): See [Etherpad's `settings.json`
        documentation](https://github.com/ether/etherpad-lite/blob/1.8.17/settings.json.template#L446-L447).
      * `canCreate` (optional): See [Etherpad's `settings.json`
        documentation](https://github.com/ether/etherpad-lite/blob/1.8.17/settings.json.template#L448-L449).

#### Default guest user settings

If `settings.json` (or another plugin) does not define a user object for the
guest user, an object like the following is used:

```json
{
  "displayname": "Read-Only Guest",
  "displaynameChangeable": false,
  "readOnly": true
}
```

## Troubleshooting

If clicking "Log In" shows "Authentication Required" and no login prompt:

  * Check that the account you want to log in with is in `users` with a
    `password`, or that an authentication plugin is installed.
  * If Etherpad runs behind a reverse proxy, make sure the proxy passes the
    401 response from `/ep_guest/forceauth` through unchanged, including its
    `WWW-Authenticate: Basic ...` header. Without that header the browser shows
    the error page instead of asking for a username and password.
  * Some embedded browsers (for example an app's web view, or a pad shown in a
    cross-site iframe) may not show HTTP basic auth prompts. Open the pad in a
    normal browser tab instead.

If clicking "Log In" logs you straight in as an account without asking, the
browser is reusing a username and password it remembered. Browsers keep HTTP
basic auth credentials until they are closed, and "Log Out" cannot make them
forget. The login prompt uses a new realm each time so that credentials from
other pages (such as `/admin`) are not reused, but after you have logged in
through "Log In" once, the browser sends that account again on the next login.
To switch to another account, close all browser windows (or all private
windows) and log in again.

## Installation

Install from the Etherpad admin UI (**Admin → Manage Plugins**,
search for `ep_guest` and click *Install*), or from the Etherpad
root directory:

```sh
pnpm run plugins install ep_guest
```

> ⚠️ Don't run `npm i` / `npm install` yourself from the Etherpad
> source tree — Etherpad tracks installed plugins through its own
> plugin-manager, and hand-editing `package.json` can leave the
> server unable to start.

After installing, restart Etherpad.

## Copyright and License

Copyright © 2022 the ep\_guest authors and contributors\
Copyright © 2020–2022 the ep\_reaonly\_guest authors and contributors

Licensed under the [Apache License, Version 2.0](LICENSE) (the "License"); you
may not use this file except in compliance with the License. You may obtain a
copy of the License at

http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed
under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
CONDITIONS OF ANY KIND, either express or implied. See the License for the
specific language governing permissions and limitations under the License.
