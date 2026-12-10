# Precedent

Marketing compliance review for ClearPath Financial (fictional take-home). Work in progress; full README comes at the end of the build.

## Run locally

```bash
cp .env.example .env.local   # fill in DATABASE_URL etc.
npm install
npm run db:migrate
npm run dev
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`.
