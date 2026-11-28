# Luma Eats

Luma Eats is an Expo food-ordering prototype with a glass-inspired interface,
shared recipe-site accounts, INR pricing, a saved delivery address, Hyderabad
sample restaurants, a bag and simulated order tracking. The Recipes shortcut
opens The Gathered Table website. Your profile name, photo, and delivery address
sync between both sites, and the recipe book greets you by name after sign-in.

## Run locally

Install the app dependencies and start Expo:

```powershell
npm install
npm start
```

To open Luma Eats as a responsive website in your browser:

```powershell
npm run web
```

For a static web export suitable for deployment, run `npm run build:web`.
The website adapts its content width and food layout to phone, tablet, and
desktop viewports.

## Public website deployment

The Render blueprint in `render.yaml` deploys Luma Eats at the site root and
The Gathered Table at `/recipes`, with the account API on the same origin.
This keeps secure sign-in cookies working between the sites. The blueprint
attaches a persistent disk for account data and login sessions; creating the
Render service requires a paid plan that supports persistent disks.

Connect this private repository in Render and deploy using the blueprint.
The deployment uses the public `onrender.com` address assigned to the service.
Never commit local `.env` files or `recipe-site/data/accounts.json`.

In a second terminal, start the recipe website and account API:

```powershell
Set-Location recipe-site
npm start
```

The website/API runs at `http://localhost:3001`. Port 3001 avoids collisions
with other local servers on port 3000. Start it before signing in to the app.
Expo web and Expo Go use this API for shared accounts. The default development
allowlist includes Expo web ports 8081, 8082, and 8083. If you use another web
origin, set `APP_ALLOWED_ORIGINS` to a comma-separated list of exact origins
(for example `http://localhost:8084,http://192.168.1.25:8082`) before starting
the recipe server. The server allows only same-origin requests and configured
app origins.

Local account records are stored in `recipe-site/data/accounts.json` and are
excluded from version control. The recipe website and app use the same account.
On Render, account records and login sessions are stored on the persistent disk.

## Recipe collection

The website contains a curated 200-dish starter collection from six Indian
regions. Recipe instructions are template-assisted and should be editorially
reviewed before production use. Photos are sourced from Wikimedia Commons; the
recipe cards and detail view link to the source and display available license
and attribution metadata. An internet connection is needed to load these images.
To rebuild the catalog from its seed list, run `npm run generate:catalog` in
`recipe-site`; this contacts Wikimedia Commons and requires Python 3 and an
internet connection.

## Demo limitations

The restaurant menu is a small Hyderabad demo catalog. Changing the saved
address filters the sample neighborhood availability; it does not query live
restaurant services. GPS requires location permission, and manual address entry
is also available.

Checkout does not place a real order or charge a payment method. The rider name,
demo ID, and ETA are illustrative only; there is no dispatched delivery partner
or live tracking. Cash on delivery is the only simulated payment option.

## Android release

The Android application ID is `com.devendrakoduru.lumaeats`. Before release,
confirm this ID is available and update it in `app.json` if needed.

1. Configure your Expo account and EAS with `npx eas-cli build:configure`.
2. Build the Play Store bundle with `npm run build:android`.
3. Configure and deploy the recipe server with HTTPS, a production account
   store, and `APP_ALLOWED_ORIGINS` set to the app's exact production origin.
4. Create the Play Console listing and complete required testing, privacy,
   data-safety, and policy declarations before requesting production release.

Play Store publishing requires your own Expo and Google Play Console accounts,
signing credentials, deployed backend, store listing, and policy declarations;
it cannot be completed from this project alone.

Support: [devendrakoduru008@gmail.com](mailto:devendrakoduru008@gmail.com)
