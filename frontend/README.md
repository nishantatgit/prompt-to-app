# Vyskar frontend

The app at app.vyskar.com: React, Vite and Tailwind, deployed on Vercel. It
talks to the backend API (api.vyskar.com) and is an installable web app with
a service worker (`public/sw.js`).

## Run it

```sh
yarn install
yarn dev        # http://localhost:5173, /api goes to the backend on localhost:8000
```

Start the backend too (`make backend-dev` from the repo root).

## Checks

```sh
yarn lint       # ESLint
yarn test       # Vitest unit tests (src/**/*.test.js, *.test.jsx)
yarn build      # production build into dist/
yarn a11y       # axe and 44px tap target check on dist/, run after yarn build
```

## Settings

- `VITE_API_URL`: where the API is. Blank means the same site, which is what
  `yarn dev` uses through its `/api` proxy.
- `VITE_CLARITY_PROJECT_ID`: Microsoft Clarity, in `.env.production`. Not a
  secret; it only loads in production builds and never on `/admin`.

## Pages

- `/`: describe an app, build it, watch it build, change it later.
- `/admin`: feedback and waitlist emails, behind the backend's `ADMIN_TOKEN`.
  It is loaded only on that path (`src/Root.jsx`), and `vercel.json` sends
  `/admin` to the app.
