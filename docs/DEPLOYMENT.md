# YRC SYS 2.0 — Production Deployment, Database & Backup Guide
**Institution:** Kristu Jayanti University (KJU), Bengaluru

---

## 1. Environment Variables

Configure all secrets in Netlify Site Settings (Environment Variables) or your Node host `.env` file. **Never commit `.env` or real secrets to Git.**

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `DATABASE_URL` | Yes | Neon PostgreSQL pooled connection string (`?sslmode=require`) |
| `DATABASE_SSL` | Yes | `true` for Neon / managed TLS PostgreSQL |
| `CLIENT_ORIGIN` | Yes | Production frontend URL (e.g. `https://yrc.kristujayanti.edu.in`) |
| `JWT_ACCESS_SECRET` | Yes | Random 64+ hex char secret (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `JWT_REFRESH_SECRET` | Yes | Distinct random 64+ hex char secret |
| `JWT_ACCESS_EXPIRES_IN` | Optional | Defaults to `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Optional | Defaults to `7d` |
| `COOKIE_SECURE` | Yes | `true` in HTTPS production |
| `MAX_UPLOAD_MB` | Optional | Defaults to `5` |
| `VITE_API_BASE_URL` | Yes | `/api/v1` (when hosted on Netlify with redirect) or full backend API URL |
| `SEED_SUPER_ADMIN_EMAIL` | Initial Setup | Initial Super Admin login email for `npm run db:seed` |
| `SEED_SUPER_ADMIN_PASSWORD` | Initial Setup | Initial Super Admin password (rotate after first login) |

---

## 2. Database Setup (Neon PostgreSQL)

1. Create a Neon project (Region: `ap-southeast-1` Singapore or nearest to Bengaluru).
2. Copy the connection string into `DATABASE_URL` and set `DATABASE_SSL=true`.
3. Run versioned SQL migrations:
   ```bash
   npm run db:migrate
   ```
4. Seed institutional roles, permissions, 8 standard semesters, 16 YRC event categories, KJU departments, and initial Super Admin:
   ```bash
   npm run db:seed
   ```

---

## 3. Deploying to Netlify

1. Connect the repository to Netlify.
2. Netlify reads `netlify.toml` automatically:
   - **Build command:** `npm run build`
   - **Publish directory:** `apps/web/dist`
   - **Functions directory:** `netlify/functions`
3. Add all environment variables listed above in Netlify Dashboard → Site Configuration → Environment Variables.
4. Deploy and verify `GET https://<your-domain>/api/v1/health` returns `200 OK` with `"institution": "Kristu Jayanti University (KJU), Bengaluru"`.

---

## 4. Database Backup & Recovery Procedures

### Automated Point-in-Time Recovery (Neon)
- Enable Neon Point-in-Time Restore (PITR) / Branching for 7–30 day instant recovery windows.

### Logical SQL Backup (`pg_dump`)
Schedule a daily encrypted `pg_dump` job (GitHub Actions / cron):
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "kju_yrc_$(date +%Y%m%d).dump"
```
To restore into a target database:
```bash
pg_restore --dbname="$TARGET_DATABASE_URL" --clean --if-exists --no-owner kju_yrc_YYYYMMDD.dump
```

### In-App Super Admin JSON Export
- Super Admins can export an immediate institutional snapshot (`departments`, `batches`, `batch_semesters`, `events`, `volunteers`, `attendance`, `eligibility`) from **System Settings → Export JSON Backup**.
