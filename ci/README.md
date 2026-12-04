# CI

`ci.yml.example` is the GitHub Actions workflow for this repo (install, typecheck, test, build). It lives here because the token used to push this branch lacks the `workflow` scope, and GitHub rejects pushes that touch `.github/workflows/`. To enable CI, copy it to `.github/workflows/ci.yml` using a token or account with `workflow` scope.

There is deliberately no Pages workflow: the site builds with a relative base (`base: './'` in `vite.config.ts`), so `npm run build` output can be deployed from a `gh-pages` branch or any subpath. Note that GitHub Pages on a private repository needs a paid GitHub plan.
