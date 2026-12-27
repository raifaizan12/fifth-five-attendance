# BS IT 5M v14.2 • Assignment files

Extract the ZIP. In the folder containing Update-Portal.ps1 open PowerShell and run

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Update-Portal.ps1

The updater stages the entire release against the GitHub default branch. Review the changes before entering PUSH, especially if you have edited the portal since v14. Back up Neon before upgrading. See v14 setup below.

## How submissions work

Students tap Upload Assignment on Home or Upload in the phone navigation. CR accounts use Assignment files on Home or More → Assignments. New assignments require files to count as completed. Old completion records remain in the database. Only files actually submitted appear in the upload count and ZIP. A student selects up to 10 non-empty files of any format (100 MiB combined). Choose all files together. A complete replacement supersedes the old set. The server closes uploads at midnight after the due date in Pakistan. Leave the date blank to keep submissions open.

Files are private to their submitter and CR accounts. The CR can see pending names, send a reminder once per day, save one file or download roll-numbered ZIPs. Large class exports are grouped into separate ZIPs around 150 MiB each for browser memory. Use a desktop for large exports. The portal does not scan or preview attachments. Treat them as untrusted and scan before opening. Do not run unfamiliar programs.

The app stores original bytes in 2 MiB chunks in Neon. Check database capacity and data transfer costs before inviting video uploads. For example, 45 submissions of 100 MiB require about 4.4 GiB for a single assignment before database overhead, backups and replacements. Incomplete drafts are cleaned on the next upload by that student for the same assignment, or on an upload after 24 hours. Deleting an assignment or student also deletes linked files. Keep downloaded ZIPs private.

No additional storage keys are needed. The database role must be able to create tables and functions. Browser ZIP library is JSZip with its license in public/jszip-license.md.

# BS IT 5M mobile portal • v14

This release builds on the saved v13.1 ZIP. It includes both the web app and the API. The phone app is an installable PWA. Use a single HTTPS address on desktop and phone.

## Windows update

1. Install Git, Node.js 22 and npm. Save a database backup and check whether your repository has newer changes. This updater copies complete release files to a fresh clone. It can overwrite edits you made to the same files since v13.1.
2. Extract the ZIP. Open PowerShell inside the folder containing package.json. Run the following command.

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Update-Portal.ps1

3. The updater targets raifaizan12/fifth-five-attendance. It removes retired modules, stages changes, runs tests and waits for PUSH. Review the staged changes before typing PUSH. Publishing requires write access. If your Vercel project follows the default branch, it can deploy automatically. No secrets belong in Git.
4. Keep the existing Neon DATABASE_URL and Vercel settings. Use a separate Neon branch for preview testing. On first API use the app creates tables, columns and an attendance trigger. The database role must be able to perform these operations. Existing sessions must sign in again. Open /api/health and verify database is ok. Test one CR and two student accounts before rollout.
5. On Android open the deployed address in Chrome and select Install app or Add to Home screen. On iPhone use Safari, Share, Add to Home Screen. Launch from the icon, sign in and enable push in Alerts. Open Hub on the bottom bar. Choose Save timetable offline only on a personal device. The weekly schedule persists across sign-outs until cleared in Hub → Account. No offline edits.

For a local disposable demo, run npm ci --include=dev and npm test. In PowerShell set $env:PGLITE="1", $env:ADMIN_PASSWORD="choose-a-local-password", and $env:CLASS_CODE="choose-a-local-code" on separate lines, then run npm start and open http://localhost:3000. Default administrator username is cr. Local test data disappears on restart. Never set PGLITE in production.

## Setup and boundaries

- Today shows timetable overlaps, lecture status, available rooms, presentation order, deadlines and the daily PDF. The CR posts live changes manually. Status updates do not rewrite the timetable. Hub feeds poll about every 15 seconds while visible, pausing for forms. Use Refresh for the summary. WhatsApp sharing opens a draft.
- Attendance shows streaks, impact and recovery. Leave is excluded and late counts as attended. Freeze locks all dates through the selected date inclusive, including corrections. Clear the date to unlock. The most recent 100 mark changes support individual undo if the current mark still matches. Portal Plus handles evidence and approval. Use the existing register for bulk edits. The archive restores Hub entries only. Legacy deletions and other changes do not have universal undo.
- Study contains GPA simulations, manually recorded course coverage and credit hours, random presentation groups, queues and viva entries. Use Exams for graded assessments and Resources for past paper links. Enter grade points using the university's current scale. These are estimates.
- Services entries are maintained by staff. Add Honhaar deadlines, verification appointments, document checklists, transport times, office hours and fee reminders. No automatic IUB data feed. Use Countdown for the event calendar.
- Funds uses whole PKR and manual confirmation. Match the budget title exactly when recording contributions. Budget shares use all registered student accounts. Enrollment labels are informational and do not disable accounts. Receipts are visible to CRs. Members see their own payments and public expenses. Use Print → Save as PDF. No money is transferred.
- Voice supports suggestions and private complaints. Complaint entries omit the author's ID, but timing, content or hosting logs could identify someone. Manage allows expiring permission to publish a chosen category, without granting access to marks or payment records. Recent API activity is best effort.
- Set JWT_SECRET, CRON_SECRET and a valid VAPID_SUBJECT on Vercel. Daily notifications use /api/cron/daily. Scheduled notices appear by server time. For prompt scheduled push, configure an authenticated scheduler to GET /api/cron/notices every few minutes with Authorization Bearer plus your CRON_SECRET. Without this, delivery waits for an alerts check or the daily job. Push requires permission and device support.
- Optional CR_TOTP_SECRET is a Base32 authenticator secret. Generate it privately with node -e "console.log(new (require('otpauth').Secret)({size:20}).base32)" and enroll it in your authenticator before enabling. It applies to every CR login, so use only for a single CR setup. Recovery keys reset passwords only. Generate one in Hub → Account and store privately. For recovery enter your username and desired new password on the login screen then choose Use recovery key. Browser-change alerts compare user agent strings only.
- Optional OPENAI_API_KEY and OPENAI_MODEL enable AI. Usage may incur charges. Only submit material you can share. PDF extraction uses the first 12,000 characters of readable text. For scanned pages upload a photo. Review schedule JSON before importing. Rows publish sequentially. Exam imports can notify the class. The AI has limited summary context and does not see the entire database.
- Optional Windows automatic backup requires pg_dump.exe and pg_restore.exe on PATH, compatible with your Neon server. Run powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Backup-Portal.ps1 -Setup and enter the direct Neon connection URL. This creates an initial dump and registers a daily 8 PM local task under your Windows account. Keep the PC available and signed in. Credentials use Windows user protection. Dumps in %LOCALAPPDATA%\BSIT5M-Private contain private data. Use encrypted storage, control access and manage retention. Verify restoration with pg_restore into an empty test database before relying on it.
- Tests cover local PGlite API behavior. Device installation, live push, AI, Neon migration, Windows scheduling and Vercel deployment require separate checks in your environment.

## Previous release notes

# BS IT 5M (2024-28) Portal
The Islamia University of Bahawalpur · Department of Information Technology
## Version 13.1

Open Home → Class memories to share a class milestone. The CR or teacher can publish a message, photo or both. Set an optional Pakistan time for a surprise. The title and countdown are visible immediately. The server withholds the picture and message until the scheduled time. Students can view full photos and give one heart per post. The wall refreshes while open every ten seconds and checks for reveals when countdowns reach zero.

Live Room and the older Classroom module have been removed. Attendance modes, timetable, header adjustments and faster photo loading remain. Old database tables are left intact. Version 13.1 can be installed directly over version 12.

### Adjust a header photo

Sign in as CR/teacher. Go to Account → Home header photos → Adjust. Select Desktop or Phone. Zoom in and drag the image, or use the position sliders. Save both layouts together. Reset crop affects the currently selected layout. The preview uses representative screen sizes. The precise crop depends on the available space. Replacing a photo resets both crops.

## Version 12.1

The first header image starts before dashboard requests finish. Other slides download on selection. Versioned covers and logos use the private browser cache. Existing photos work without re-uploading. New uploads use smaller JPEGs.

## Version 12

Use Account → Home header photos to add, replace or remove up to three pictures. Everyone signed in can use the small buttons at the bottom of Home to switch pictures.

In Attendance choose a subject and today's date. Choose Classroom, Online or Hybrid. Set a duration and a late threshold. Enable one-minute code changes for a projected screen or live video call. For a lesson check, add both a question and a short answer. Matching ignores case and surrounding spaces. Share only the code with the class.

Students sign in and check in from Home or Attendance. Hybrid students select their location type. No GPS is collected. A code can be forwarded and cannot prove physical presence. Check the roster before marking remaining students absent. Each student has one official mark per subject per day. A second session does not overwrite present, late or leave marks.

Lesson feedback shows students their 15 latest code check-ins. They can share a question and their confidence level with staff. The existing combined CR/teacher role can view up to 500 recent check-ins with names, questions and participation formats. Responses are identifiable.

The Campus section and associated tools, including its recycle bin and PDF signatures, have been retired. Old database tables are left intact. New announcement and resource deletions are permanent. The app adds the new tables and columns at startup. Keep the existing Neon connection and environment variables when updating. Back up your database before deployment.

To update the existing GitHub project from Windows, extract this ZIP, review Update-Portal.ps1 and run it in PowerShell. It clones the current branch, copies release files, removes obsolete module files, runs tests and asks for PUSH before publishing. Verify the diff first. If Vercel is connected to that branch, check the deployment after pushing.


CR/teacher login, student login, **subject-wise attendance with reports (CSV / print to PDF)**, assignments,
announcements and maintenance mode.
Backend: Express as a Vercel serverless function (`api/index.js`). Database: Neon Postgres.
Frontend: `public/index.html` (no build step).

## Deploy on Vercel (same project / same link)
1. Neon: create a project at neon.tech, copy the **pooled** connection string.
2. Vercel -> your project -> Settings -> Environment Variables, add (Production, Preview, Development):
   - `DATABASE_URL`  (Neon string)
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD`  (your CR login)
   - `CLASS_CODE`  (code students need to sign up)
3. Push this repo to GitHub. Vercel redeploys automatically.
4. Open the site and log in with ADMIN_USERNAME / ADMIN_PASSWORD. Tables are created on first request.

`vercel.json` already sets Framework = Other, no build command, output folder `public`.
If a deploy fails, check Settings -> General: remove any old Build Command / Output Directory overrides.

## Run locally
```
npm install
# set DATABASE_URL, ADMIN_PASSWORD, CLASS_CODE in your shell, then:
node server.js
```

## Notes
- Change the CR password after first login (Account tab). Changing ADMIN_PASSWORD later does not
  change an existing account; it is only used when no CR exists.
- The CR can add more CR accounts in the Students tab.
- Database data lives in Neon, so redeploys never erase it.

## Troubleshooting (server error / 500)
Open `https://YOUR-SITE/api/health` in the browser. It shows the Node version, whether `DATABASE_URL` and `ADMIN_PASSWORD` are set, whether the database connects, and whether the PDF / Excel / push libraries load. Send that text to whoever is helping you.
- `has_database_url: false` -> add `DATABASE_URL` in Vercel -> Settings -> Environment Variables, then Redeploy.
- `database: FAILED ...` -> the Neon connection string is wrong or the Neon project is paused.
- Use Node 22.x (Vercel -> Settings -> General -> Node.js Version). `package.json` already asks for 22.x.

## Version 7: notification centre, WhatsApp, push, reports
**Notification centre (new "Notifications" tab + bell in the top bar)**
- Automatic alerts: new assignment, new list, exam announced, result announced (once per exam), attendance uploaded, attendance open (self-marking), upcoming deadlines (due today / tomorrow, only for students who have not finished), attendance shortage, presentation and exam reminders, important CR announcements.
- CR composer: Class cancelled, Exam, Presentation, Result, Important, General. Class cancelled and Important alerts stay on screen until dismissed.
- Read / unread status, "Mark all read", filter (All / Unread), full history with "Load more". The unread count also appears on the app icon where the phone supports it.
- Attendance: saving marks sends one "Attendance uploaded" alert per session (no spam on every tap). "Notify class" sends each student a personal message (Present / Late / Absent / shortage).
- Daily job (`/api/cron/daily`, set in `vercel.json`, 03:00 UTC) creates deadline and reminder alerts even if nobody opens the portal.

**Push notifications (work when the portal is closed)**
- Each student taps "Turn on notifications" once (Notifications tab). Android Chrome/Edge: works with the browser closed. iPhone: Add to Home Screen first (iOS 16.4+), then open from the icon and turn notifications on.
- No setup needed: VAPID keys are generated automatically and stored in the database. Optional: set `VAPID_SUBJECT=mailto:your-email` in Vercel (recommended for iPhone).
- Optional: set `CRON_SECRET` in Vercel to protect the daily job.
- Browsers never allow "forced" notifications: a student must allow them once. The CR sees how many students have them on.

**WhatsApp group**
- CR pastes the group invite link in Account. Students get a "Join class WhatsApp group" card on Home and in Notifications.
- Every alert has a "Share to WhatsApp" button (and "Absentees" / "Defaulters" lists). WhatsApp does not let any website post into a group by itself, so the CR taps Send once.

**Download centre (Reports tab)**
- University-branded **PDF** and **Excel** reports: Attendance (any subject, any date range), Monthly attendance, Individual student, Subject-wise, Assignment completion, Examination results (all or one exam), Class performance (charts), Custom list.
- Students can download their own report from the Attendance tab (CR can download any student).
- Print-ready: every PDF has the letterhead (The Islamia University of Bahawalpur / Department of Information Technology / BS IT 5M (2024-28)), page numbers and a footer. The on-screen Print button still works too.

## Version 6: game mode
- **Game dashboard on Home (students):** big "Level 08" badge, XP, class rank, progress bar to the next level, the **next badge to unlock** (with progress), and **6 weekly challenges** (Show up, Perfect week, Daily thinker, Sharp mind, Battle ready, Get organized). Finished challenges pay bonus XP automatically. The week runs Monday to Sunday (Asia/Karachi).
- **Live Class Battles (new "Class Battle" tab):** the CR opens a lobby (5/10/15 questions, 15/20/30 s each) and presses Start. Everyone gets the same question at the same moment with a countdown bar. Correct answers score 100 plus up to 50 speed points. After each question the correct answer and a live leaderboard are shown, then a podium at the end plus the class total score. Players earn XP (+10 for playing, +5 per correct, +30/20/10 podium). Questions come from the daily-quiz bank plus the CR's own questions.
- 3 new badges (Battle Ready, Class Champion, Challenge Accepted). 15 badges in total.
- CR can switch Live class battles on/off in Account.
- Battles use short polling (every 1.5 s), so it works on Vercel without websockets.

## Version 5: new sections
All of these can be switched on/off for students in Account -> Student portal sections (except ID Card and Wrapped).

- **Semester Wrapped** (students): Spotify-style story slides with attendance, best subject, longest streak, exam average, quiz results, what you got done, badges and your "persona". Open it from Home or the ID Card tab. Copy and share the summary.
- **Digital Student ID Card**: photo (resized on the phone before upload), roll number, class identity, level and XP bar, earned badges, class rank. Print it. Plus a badge wall and a class XP leaderboard.
- **XP, levels and 12 badges**: computed from real activity (attendance, daily questions, assignments, lists, exams, streaks, posts). Nothing to maintain.
- **Daily Quiz (Question of the Day)**: 30 built-in MCQs (general knowledge + IT) rotate daily. CR can add own questions or schedule one for a date. One try per student per day, daily ranking (fastest correct first) and all-time leaders.
- **Class Countdown**: live days/hours/minutes/seconds to midterms, finals, presentations, holidays and events. Next event also shows on Home. CR adds and removes events.
- **Community**
  - **Confession box**: students send anonymously. The author is never stored, so even the CR cannot see who wrote it. CR approves or rejects, students can heart approved ones.
  - **Lost & Found**: post lost/found items with a photo and contact, WhatsApp button, mark resolved.
  - **Marketplace**: sell, exchange or give away books and notes, with photo and price, mark sold.
- Photos are stored in the database (resized to about 640px), so no extra storage service is needed.

## Version 4: what changed
**Removed:** groups (tab, picker, leaderboard, filters). Students only need a name and roll number.

**Reports** now start with the letterhead: *The Islamia University of Bahawalpur*, then *Department of Information Technology*, then *BS IT 5M (2024-28)*. Same header on print/PDF and as the first lines of every CSV.

**Custom Lists (new tab "Lists")** - the CR builds any list: assignment submission, fee record, form, quiz marks.
Choose the type (Done/Not done, Marks out of N, or Text/link per student), due date, and which students are on it. Tick students, type marks or notes (saved instantly).
Search, filter Pending/Done, mark all done, duplicate, edit, CSV, print/PDF, copy pending names for WhatsApp.
Optional "Students can tick/submit themselves" so students hand in on their own.

**Attendance fixes**
- **Move a session** to the correct subject (and/or date) with one tap: Attendance -> Recent sessions -> Move. Merge is offered if the target already has marks.
- **Rename subjects** (pencil icon in Subjects).
- Server date now uses Asia/Karachi (set `PORTAL_TZ` to change) so "today" is correct late at night.

**Students mark their own attendance**
- CR: Attendance -> "Open for students" -> choose duration and when "late" starts. A 4-digit code appears; show it on the board.
- Students see "Attendance is open" on Home/Attendance, enter the code, and are marked Present (or Late after the chosen minutes).
- CR sees the live count and the sheet fills in by itself. "Close and mark the rest absent" finishes the class (approved leave becomes Leave).

**More features**
1. Live counter + auto-refreshing sheet while a session is open
2. Automatic Late after N minutes
3. Close and mark the rest absent / on leave
4. Wrong-code throttling for self-marking
5. Copy absentees (WhatsApp) from the sheet
6. Copy defaulters (below minimum %) from Reports
7. Paste a class list to create all student accounts at once (Students -> Paste a list)
8. Edit a student's name / roll
9. List progress rings, overdue badges, due dates
10. Duplicate a list for next week
11. Backup download (Account -> Backup, JSON)
12. Installable on phones (Add to Home Screen) with app icon
13. Day-by-day register and report CSV without group columns
14. Cleaner header/brand and a lighter, faster UI

Upgrading: nothing to run. New tables are created on first request; existing attendance, leave and exams are kept. Old group names stay in the database but are no longer used.

## Subjects and reports
- CR: Attendance tab -> add subjects (Mathematics, Physics...), pick subject + date, mark Present/Absent/Late.
- CR: Report tab -> choose subject (or all), date range, Generate. Download CSV (opens in Excel) or
  Print / Save as PDF. Below 75% is highlighted.
- Students see their attendance per subject and overall.
- Upgrading an older install: existing attendance is moved automatically into a subject called "General".

## More sections (all controlled by the CR, shown to students)
- **Attendance edit:** change or clear any mark, reopen a past session with Edit, or delete a session.
- **Timetable:** CR builds the weekly timetable; students see it, plus "Today's classes" on Home.
- **Resources:** CR shares links (notes, videos, PDFs); students open them.
- **Exams and marks:** CR creates exams and enters marks; each student sees only their own marks and average.
- **Leave requests:** students request leave; CR approves or rejects with a note; students see the status.
- **On/off switches:** Account tab (CR) -> "Student portal sections". Turned-off sections disappear for students.
- New tables are created automatically on the first request after deploy; existing data is kept.


For optional browser smoke testing, install Playwright separately (`npm install --no-save playwright`, then `npx playwright install chromium`) and run `node tests/ui-smoke.js`. Set `CHROMIUM_PATH` if using a system Chromium binary. It uses a temporary database and browser contexts without location access.
