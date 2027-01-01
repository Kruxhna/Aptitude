# Back up and restore personal practice

A study export is a readable record for **one learner**. It cannot restore an account. Keep a separate full MongoDB archive and copy of the matching question pack and media. The full archive includes private account data; keep the backup directory private, encrypted, and outside the repository.

## Local Compose backup

Run in PowerShell from the repository root with Node dependencies installed. Finish and sync open attempts first: unsent drafts live on the phone and unfinished sprint sessions live in Redis. The steps below target the new `aptitude_personal` database, never the pre-upgrade volumes. Use the learner's MongoDB ObjectId (the `id` or `userId` from the authenticated profile), not an email.

```powershell
$learnerId = Read-Host "Learner ObjectId"
$stamp = Get-Date -Format yyyyMMdd-HHmmss
$studyBackup = New-Item -ItemType Directory -Path "$env:USERPROFILE\Aptitude-$stamp"
$env:MONGO_URI = 'mongodb://127.0.0.1:27017/aptitude_personal?replicaSet=rs0&directConnection=true'
docker compose stop api
node api/src/scripts/export-study.js $learnerId "$studyBackup/study.json"
docker compose exec -T mongo mongodump --db aptitude_personal --archive=/tmp/practice-$stamp.gz --gzip
docker compose cp "mongo:/tmp/practice-$stamp.gz" "$studyBackup/database.gz"
Copy-Item -Recurse api/content "$studyBackup/content"
git rev-parse HEAD | Set-Content "$studyBackup/revision.txt"
docker compose start api
```

Stop on any failure, restart the API if needed, and keep the previous backup. Once the copy is verified, remove only the temporary archive from the MongoDB container. The export refuses to overwrite an existing path. It contains the goal, timezone, progress, original attempts, notebook, counts and SHA-256 media manifest. It excludes credentials, contact details and session tokens. Keep any additional legacy media with the backup; if using a consolidated media directory set `STUDY_MEDIA_DIR` to that folder before export and copy it as well. For a hosted service use its consistent snapshot procedure while writes are paused.

## Restore drill

Use an unused database name and a separate restored media copy. Never point a restore at the original database or use a clearing import. In a later shell set `$learnerId` and `$studyBackup` to the saved learner ID and backup directory, then set a fresh `$stamp`.

```powershell
$restoreName = "aptitude_personal_restore_$stamp"
docker compose cp "$studyBackup/database.gz" "mongo:/tmp/restore-$stamp.gz"
docker compose exec -T mongo mongorestore --archive=/tmp/restore-$stamp.gz --gzip --stopOnError --nsFrom='aptitude_personal.*' --nsTo="$restoreName.*"
$env:RESTORE_MONGO_URI = "mongodb://127.0.0.1:27017/${restoreName}?replicaSet=rs0&directConnection=true"
$env:RESTORE_MEDIA_DIR = "$studyBackup/content/spatial"
node api/src/scripts/verify-restore.js $learnerId "$studyBackup/study.json"
```

The verifier is read-only and rejects the original database name. It compares all exported study records, not only their counts. A missing diagram, a changed last score or a shifted due day must fail. Check the output and exit code, then remove the temporary restore archive from the container.

For a sign-in check, start an isolated API and engine on the restored database with the same app revision, restored media, fresh Redis and separate signing secrets. Sign in with the owner account and verify History → latest score, streak, daily goal, next reviews and all five diagrams of a spatial question. Confirm the original database counts are unchanged. Keep the old stack available until the new stack passes. Do not treat the JSON export or a successful automated test as evidence that your own archive can be restored.

## Forgotten password

There is no public email reset flow. The database owner should verify account ownership independently and back up the database first. During maintenance, use a trusted local administrator console with the application's `bcryptjs` package. Select the one account by its confirmed ObjectId and email. Use a concealed prompt for the new password, apply the same registration validation and bcrypt work factor as `src/services/authService.js`, and replace only that account's password hash while revoking its refresh sessions. Never put a password in a command line, log or document. Verify one matched account, let existing short-lived access tokens expire (15 minutes), then restart the API and sign in normally. Preserve the ObjectId so the study history remains attached.
