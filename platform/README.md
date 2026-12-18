# Hosted app (Phase 3)

The shared site where proofs live: reviewers sign in with ORCID, each proof is a project tied to a
GitHub repository, and every push uploads a new, unchangeable version from CI. It frames the Phase 2
viewer (`../web`) for each version.

- **Sign-in**: ORCID (scope `/authenticate`); the site keeps only the iD and name, in a signed cookie
- **Projects**: one per repository. You ask for one on your profile page; it is created when that
  repository's CI uploads its first bundle naming your iD, so only someone who can change the
  repository's workflows can attach it to an account. For a proof whose authors do not run the tool,
  name a *builder* repository whose CI builds it; the project page says so.
- **Uploads**: the Action asks GitHub for an OIDC token with this site as audience. The token says which
  repository and commit the run is for; no secret is stored anywhere. A bundle for a commit never
  changes; a different upload for the same commit is refused. The newest 10 versions are kept in full,
  older ones as records (commit, SHA-256, summary).
- **Visibility and roles**: public, or private until the owner makes it public (one way). Roles: owner,
  reviewer, observer, plus site admins listed in `SITE_ADMINS`.
- **Safeguards**: rate limits on sign-in, changes and uploads; an audit log of owner, admin and CI
  actions at `/admin`; form posts must come from this site.

State lives in Upstash Redis (free tier); nothing here is the record of sign-offs, which go to the
public ledger repository in Phase 4.

```sh
npm install
cp .env.example .env.local   # set PWB_DEV_LOGIN=1 to sign in locally without ORCID
npm run dev                  # http://localhost:3000 (run `npm run viewer` once first)
npm test                     # unit tests
npm run build && npm run e2e # browser tests against the built app
```

Deploy on Vercel with **Root Directory** `platform`; `npm run build` builds the viewer too. Set the
variables in `.env.example`.
