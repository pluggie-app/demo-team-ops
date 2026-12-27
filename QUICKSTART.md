# Run Tailboard on your own Pluggie project

You need Node 22 or later, a Pluggie project and a Cloudflare account. Use an empty project: applying replaces collections of the same names.

## 1. The backend

```bash
git clone https://github.com/pluggie-app/demo-team-ops && cd demo-team-ops
cp .env.example .env   # fill in the three values
npm ci && npm --prefix web ci
npm run apply
```

`npm run apply` turns on the services, creates the collections, deploys the two functions, and creates the message templates and the hourly job. It prints what it did, and it is safe to run again.

Then turn on **Auth** for the environment on its Services page in Pluggie. Until you do, Tailboard says that accounts are not open yet and offers the demo.

## 2. The web app

1. Set `PROJECT` in `web/src/backend.ts` to your environment's id.
2. Create an environment token that may call functions, and store it on the Worker. The command asks for the value, so it never reaches your shell history:

   ```bash
   cd web
   npx cf deploy
   npx wrangler secret put PLUGGIE_TOKEN --name team-ops
   ```

3. From now on, deploy with `npm run deploy` in `web/`.

If `cf deploy` stops after the build on Windows, run `npx cf build`, end it once the output is written, and then run `npx cf deploy --prebuilt`.

## 3. Changing things

- `npm run dev` serves the app at http://localhost:8791 from an in-memory stand-in. Add `PORT=9000` to use another port.
- `npm run check` builds, lints, checks types and runs the tests.
- Release the function and the Worker together when you change what an action returns.
