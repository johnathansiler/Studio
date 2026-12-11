# Path of Exile 2 build advisor

A phone-friendly advisor for one Path of Exile 2 character. Describe the build you want, import the character, then read which slots, gems, and defences to fix first.

The checks for uncapped resistances, empty slots, a thin life pool, and a skill with no supports run in the browser. They do not need an API key. A written plan that names affixes and support gems is optional and calls a language model from the server, so the key never reaches the browser.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Run it locally

From this folder:

```bash
npm install
npm run dev
```

Open http://localhost:5174. Vite serves the page and proxies `/api` to the API on port 8790.

```bash
npm test
npm run build
npm start
```

`npm start` serves the built app and the API on `PORT` (default 8790) and `HOST` (default `0.0.0.0`). Node 22.6 or newer is required.

`Load a sample build` on the import step pastes a real Path of Building 2 code (zlib-compressed XML, base64url) so you can see the gear summary and the checks without exporting your own character.

## Deploy

CueHarbor, at the repository root, is a Render web service. The NICET study app is a static folder on GitHub Pages. This advisor needs a server (the model key, and any Path of Exile request), so it follows CueHarbor: its own Node process, health check at `/api/health`, and a service in the repo's `render.yaml`. It does not share CueHarbor's process. GitHub Pages cannot host the API.

The blueprint service is `poe2-advisor`, with root directory `poe2`, the free plan, and `GET /api/health`. Syncing the blueprint creates it next to CueHarbor. You can also create a Web Service in the Render dashboard, set the root directory to `poe2`, and use:

- Build: `npm ci --include=dev && npm run build`
- Start: `npm start`
- Health check path: `/api/health`

`npm ci --include=dev` is required because Render sets `NODE_ENV=production`, which would otherwise skip the TypeScript and Vite install. The start command still runs in production.

A free instance sleeps after about 15 minutes without a request and takes a short while to wake. Nothing is stored on the server. The last goal and character stay in the browser's local storage.

Docker, from this folder:

```bash
docker build -t poe2-advisor .
docker run -p 8790:8790 -e PORT=8790 -e LLM_API_KEY=your-key poe2-advisor
```

Open http://localhost:8790.

## Environment variables

Set these on the server. None of them are compiled into the browser.

| Variable | Required | Purpose |
| --- | --- | --- |
| `LLM_API_KEY` | For the written plan | Key for an OpenAI-compatible chat API. `OPENAI_API_KEY` is also accepted. |
| `LLM_BASE_URL` | No | API root. Default `https://api.openai.com/v1`. Point this at any compatible host (OpenRouter, Groq, a local gateway). |
| `LLM_MODEL` | No | Default `gpt-4o-mini`. |
| `LLM_PROVIDER` | No | `openai` (default) or `anthropic`. |
| `ANTHROPIC_API_KEY` | For Anthropic | Used when `LLM_PROVIDER=anthropic`, or when it is the only key set. Default model `claude-sonnet-4-5`. Default base `https://api.anthropic.com`. |
| `GGG_CLIENT_ID` | For account sign-in | Confidential OAuth client from Grinding Gear Games. |
| `GGG_CLIENT_SECRET` | For account sign-in | Client secret. Never put this in the repo or the browser. |
| `GGG_REDIRECT_URI` | For account sign-in | Exact registered redirect, for example `https://poe2-advisor.onrender.com/api/oauth/callback`. GGG does not accept localhost or an IP address. |
| `GGG_CONTACT` | Recommended with OAuth | Email in the required `User-Agent`, `OAuth {clientId}/0.1.0 (contact: {email})`. |
| `PORT` / `HOST` | No | Listen address. Render sets `PORT`. |

Without `LLM_API_KEY` (and without `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), the plan page still shows the deterministic checks and says the written plan is off.

The app asks the model for JSON: a summary, an ordered priority list, slot upgrades, skill and support links, and a defence checklist. The character, the goal, and the checks are sent as data. If the model returns something unreadable, the checks stay on the page and the error is shown above them.

## How character import works

Three paths, in the order you should trust them.

### 1. Path of Building code (this is the one that works today)

Path of Building 2 (the community fork, `PathOfBuildingCommunity/PathOfBuilding-PoE2`) builds a share code in `ImportTab`: `SaveDB("code")` writes a `<PathOfBuilding2>` XML document, `Deflate` compresses it, and the result is URL-safe base64 (`+` becomes `-`, `/` becomes `_`).

`Deflate` in Path of Building's runtime (`PathOfBuilding-SimpleGraphic` `ui_api.cpp`) is zlib with a normal zlib header (`deflateInit2` with `MAX_WBITS`), not raw deflate. `Inflate` accepts zlib or gzip. This app decodes that zlib wrapper first, then gzip, then raw deflate, then parses the XML in the browser.

A code includes:

- class, ascendancy, and level
- calculated sheet stats, when Path of Building saved them (`Life`, `FireResist`, `ColdResist`, `LightningResist`, `ChaosResist`, armour, evasion, energy shield, spirit)
- equipped items as the same text you can copy in game, slotted into Weapon 1, helmet, body armour, gloves, boots, amulet, rings, belt, flasks, and charms
- skill groups and support gems
- allocated passive node ids and the passive-tree URL, when the export has them

It does not need an account, a session cookie, or GGG's permission. Paste the code, not a pobb.in or poe.ninja link. Generate a fresh code from the PoE2 fork. A Path of Exile 1 code can still decode if it is the same compression, but the slots and gems will be a PoE1 build and the advice will be wrong for PoE2.

The sample in `public/sample.pob.txt` is a zlib code of `test/fixtures/amazon.xml`. `npm test` decodes it and checks the spear, the supports, the empty boots, and the resistances.

### 2. Public account name (wired, often refused)

The old website endpoints are:

- `GET https://www.pathofexile.com/character-window/get-characters?accountName=&realm=poe2`
- `GET https://www.pathofexile.com/character-window/get-items?accountName=&character=&realm=poe2`
- `GET https://www.pathofexile.com/character-window/get-passive-skills?accountName=&character=&realm=poe2`

The browser cannot call these reliably. On 11 December 2026 a request from this environment with `Accept: application/json` reached GGG (the response carried their `backend-character-request-limit` headers) and returned `403` with `{"error":{"code":6,"message":"Forbidden"}}` for a known public PoE 1 account, for a PoE2 realm lookup, and for an account name that does not exist. `api.pathofexile.com` does not serve `character-window` at all (`404`). Those routes are also absent from the official API reference. GGG's developer docs say only documented resources are supported, and that using other website endpoints is outside that contract. They can change or block them without notice.

The server still proxies them, with a descriptive `User-Agent`, a per-IP limit, and no session cookie. A `403` is shown as: the profile is private, the account name is wrong, or anonymous character-window access is blocked. A `404`, a `429` (with `Retry-After` when GGG sends it), and a non-JSON page are separate errors. Do not paste a `POESESSID`. That cookie is a logged-in session.

When a lookup does succeed, gear comes from item mods only. There is no calculated sheet, so resistance and life checks say they were added from the items and can miss the tree. Passive data is a list of node ids, not node names. Skill gems are included when the payload has a `skills` array or gem-like items.

### 3. OAuth (official, and the only supported account API)

Documented character routes, from https://www.pathofexile.com/developer/docs/reference :

- `GET https://api.pathofexile.com/character/poe2` lists the signed-in account's characters. Scope `account:characters`.
- `GET https://api.pathofexile.com/character/poe2/{name}` returns that character, including equipment, PoE2 skill gems, and passives (`hashes`, and weapon-set `specialisations`).

This is authorization-code OAuth 2.1 with PKCE (S256), a confidential client, and scopes `account:profile` and `account:characters`. The server keeps the access token and the refresh token in `HttpOnly` cookies. The browser never sees the client secret. Sign-in is hidden until `GGG_CLIENT_ID`, `GGG_CLIENT_SECRET`, and `GGG_REDIRECT_URI` are all set. Tokens are refreshed when they expire. `401` means the sign-in expired. `403` means the token is missing `account:characters`.

OAuth reads the signed-in account only. It cannot import someone else's public character.

As of 11 December 2026 the English developer docs say **"We are currently unable to process new applications."** Existing clients are managed from the profile's Manage applications link. GGG does not accept localhost redirect URIs, even for development. Check https://www.pathofexile.com/developer/docs before applying, because that status changes. If they are taking requests again, the details they have asked for in the past are: your account name including the discriminator, the app name, a confidential client, the authorization code grant with PKCE, why you need `account:profile` and `account:characters`, and the HTTPS redirect URI. An older copy of the docs used oauth@grindinggear.com for that request. The current page does not promise that mailbox is open.

The official character has the same limit as a public lookup: items, gems, and passive hashes, not Path of Building's calculated sheet. Uncapped-resist checks on an OAuth import are gear-mod totals unless you also paste a Path of Building code.

### poe.ninja

poe.ninja's economy API is a public, unsupported surface. Its builds and profile API is explicitly closed to third-party apps: it is undocumented, it is easy to overload, and serving it would ignore players who hid a character. This advisor does not call poe.ninja.

## What you need to set up

1. Deploy the `poe2` folder as its own Render web service, as above.
2. Nothing else, if a Path of Building code and the built-in checks are enough.
3. Add `LLM_API_KEY` (and `LLM_MODEL` / `LLM_BASE_URL` if you are not using OpenAI's `gpt-4o-mini`) for the written plan.
4. For "sign in with Path of Exile", register a confidential OAuth client when GGG is accepting applications, then set `GGG_CLIENT_ID`, `GGG_CLIENT_SECRET`, `GGG_REDIRECT_URI`, and `GGG_CONTACT`. The redirect must be `https://<your host>/api/oauth/callback` and it must match the registered URI exactly.
