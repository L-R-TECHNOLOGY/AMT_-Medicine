# Ansuman Memorial Trust – MediDesk

Medicine delivery service of Ansuman Memorial Trust.

| Page | What it is |
|---|---|
| `/` | Public home page with how it works, a call-back form, FAQ and the chat assistant |
| `/admin` | MediDesk staff app: patients, prescriptions and orders, inventory, invoices, delivery app, reports, activity log, locations, staff and roles, website enquiries |

## Logins

Super Admin: **admin / Demo**. The other demo staff accounts (entry, medicine, supervisor, ravi, sunil, accounts) are created on first run. Change every password in **Staff & roles** before real use.

## How it works

- `server.mjs` (Node 22, no framework) serves `public/` and a small API.
- All MediDesk data is one JSON document shared by every staff member (`/api/state`). Each save carries a version number; if two people save at the same moment, the second one gets the latest data and is asked to repeat the step.
- Prescription files and delivery photos are uploaded to `/api/file` and can only be opened by signed-in staff.
- Only the Super Admin receives staff passwords, edits staff, locations and home page details, or sees enquiries.
- Data is stored in Cloud Storage at `gs://lr-technology-sites-data/amt-medidesk/` (`medidesk.json`, `enquiries.json`, `files/`, `config/auth-secret.json`). Without `BLOB_BUCKET` it uses `./.data` for local testing.

## Run locally

```
npm install
npm start          # http://localhost:8080
```

## Deploy (Google Cloud Run)

```
gcloud run deploy amt-medidesk --source . --project lr-technology-sites --region asia-south1 \
  --service-account sites-runtime@lr-technology-sites.iam.gserviceaccount.com --allow-unauthenticated \
  --min-instances 0 --max-instances 1 --cpu-throttling --no-cpu-boost --memory 512Mi \
  --set-env-vars BLOB_BUCKET=lr-technology-sites-data
```

Keep `--max-instances 1`: the server caches the data in memory and saves one change at a time.
