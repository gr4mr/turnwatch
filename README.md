# Turnwatch Initiative

A compact Owlbear Rodeo extension for one GM and their players. It runs in the browser with the bundled Owlbear SDK. No account, server application, analytics, or database is required for Turnwatch.

## Push the repository

The Git ZIP includes one initial commit on `main`. Extract the whole archive, including the hidden `.git` and `.github` directories. Open a terminal in the resulting `Turnwatch` folder. Create an empty remote repository without a generated README, license or gitignore, then replace the example URL below with its clone URL.

```sh
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
git push -u origin main
```

You can use any Git host. Pushing shares the files with whoever has access to that repository. The initial commit uses a generic project identity. Future commits use your own Git configuration.

## Optional GitHub Pages installation

1. In GitHub open **Settings → Pages** and set the source to **GitHub Actions**.
2. Under **Actions → Deploy Turnwatch**, select **Run workflow** on `main`. The workflow runs tests, builds the extension for the configured Pages path and deploys only `dist/`. Repeat this step to publish updates. A push alone will not trigger deployment.
3. Copy the manifest link from the workflow summary. For a standard project site it looks like `https://YOUR-ACCOUNT.github.io/YOUR-REPO/manifest.json`. Make sure the URL loads JSON without a sign-in prompt.
4. Choose **Add Extension** in your Owlbear profile, paste that link and enable **Turnwatch Initiative** for the room.

The published extension files must be accessible to everyone playing. Only use a hosting origin you trust. GitHub project sites under the same hostname share a browser storage origin.

## Other static hosting

1. Run `npm ci` and `npm run build` with Node.js 24. Upload only the contents of `dist/` to a dedicated HTTPS site. Keep the assets folder and filenames intact. The site root should contain manifest.json, index.html and background.html. Never serve the working tree or the .git directory.
2. Allow unauthenticated GET requests and cross-origin reads of the public extension files. The included _headers file sets the headers on hosts that support that format. For other servers, configure the equivalent headers yourself. In particular, serve the manifest as application/json with Access-Control-Allow-Origin set to * and allow framing from https://www.owlbear.rodeo. Avoid X-Frame-Options DENY or SAMEORIGIN. Serve JavaScript as JavaScript and SVG as image/svg+xml.
3. Open the hosted site to preview fictional examples. **Copy manifest URL** copies the install address. It should look like https://your-host.example/manifest.json. Opening that address directly must return the actual JSON file without a login, HTML wrapper or redirect to a dashboard.
4. In your Owlbear profile choose **Add Extension**, paste the manifest URL, then enable **Turnwatch Initiative** for the room. Open a scene and click the die in the extension bar.

For a subdirectory, set the build environment variable `TURNWATCH_BASE_PATH` to its path, such as `/my-repo`. The build adjusts the manifest and the header rule automatically. Leave it unset for the site root. Keep the hosting origin stable across upgrades to retain browser storage.

## At the table

- Select one or more **Character** images and use the die icon in the token menu. If every selected token is tracked, the action removes those entries. Otherwise it adds missing entries. The map tokens themselves stay unchanged.
- Alternatively, open **Add tokens**, search, select and choose **Add**. Map selections are preselected. Use **×** on a row to remove it. Removed entries retain stats in the GM browser for re-adding. Deleting the map token clears its tracked record when the GM is connected.
- Click any initiative or AC number to edit it. Press Enter or click away to save, or Escape to cancel. Clear either field to unset it. Initiative sorts highest first with stable ties. Unrolled entries appear last.
- The GM can set current or maximum HP first. A first maximum initializes full health. A first current value also initializes maximum HP, with a minimum maximum of 1. Increase maximum first when healing above it. Lowering the maximum caps current HP at the new value.
- Use **Stage** in the picker or **Stage for initiative** on the map to prepare an entry privately. Click **Unstage** to insert it in initiative order. A staged token that is visible on the map stays visible on the map. Players may see it in the scene picker, but they cannot release it into initiative. A hidden token stays GM-only even after the GM unstages it. Making it visible on the map releases it if unstaged.
- **Start**, **Next turn**, **Previous turn** and **Reset** are GM controls. Reset clears the turn and round and preserves entries. Hidden tokens participate in turns without a player highlight. Staged entries do not take turns. Zero HP does not automatically remove an entry.

| Health shown to players | Current HP |
| --- | --- |
| Healthy | Above 75% |
| Injured | Above 50% through 75% |
| Bloodied | Above 0% through 50% |
| Dead | 0 |
| Dash | HP has not been set |

## Data and limits

Keep the GM connected to the room for player edits. The panel can be closed. The background extension validates player edits and writes a limited public roster to Owlbear scene metadata. It never needs permission to edit map images. Only token IDs of visible, unstaged entries, initiative, AC, health labels, public turn and round information, a scene key and a GM connection identifier are shared in this record. Player edit requests use Owlbear broadcasts. Names and artwork are read from the scene. The extension displays existing token images from their original URLs.

The GM's exact HP, hidden and staged rows, and retained stats are saved in that browser's local storage under the extension origin, GM user and scene key. Use one GM browser. Clearing site data, changing domain, browser, profile or device, or blocking storage can make private state unavailable. The GM gets a warning if storage fails. Only one connected GM window handles the private roster at a time. Private state does not sync to another GM device.

Use a dedicated trusted origin. Scripts on the same origin and people with access to that browser profile may be able to read local data. The static host receives normal web requests for extension files. There is no Turnwatch service receiving game data. As with other client extensions, these controls govern the tracker. They do not prevent someone using separate tools to edit shared Owlbear metadata.

## Development

Use Node.js 22.18+ or 24 LTS. Run these commands in the repository root.

```sh
npm ci
npm test
npm run build
npm run test:browser
npm run demo
```

- **npm run dev** starts the Vite development server. Open http://localhost:5173/ for the interactive preview. For local SDK development, the manifest is at http://localhost:5173/manifest.json. Other devices cannot use a localhost URL on your computer.
- **npm run build** checks TypeScript and generates the uploadable dist folder. Keep the included dependency notices. The SDK uses the UUID v4 API and the lockfile pins a patched UUID dependency.
- **npm run test:browser** requires locally installed Chrome, or set BROWSER_CHANNEL to msedge for Edge. It checks the build, loads the real SDK in two browser profiles, and simulates Owlbear's parent window messages. It does not join any actual room.
- **npm run demo** creates Turnwatch-preview.html. Open that file directly to try both roles with fictional data and no network connection. Reloading resets it. There is no role switch in an embedded room.

## Quick check after hosting

With a GM and a player in a test room, add a token from the player panel. Edit initiative and AC. Have the GM enter 20 maximum HP and 10 current HP. The player should see only Bloodied. Stage another visible token, edit it and unstage it. Hide it on the map to confirm the player loses the row. Reload using the same GM browser and check that HP is retained.

[Owlbear extension installation](https://docs.owlbear.rodeo/extensions/tutorial-hello-world/install-your-extension/) · [Manifest reference](https://docs.owlbear.rodeo/extensions/reference/manifest/) · [SDK overview](https://docs.owlbear.rodeo/extensions/apis/)
