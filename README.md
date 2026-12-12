# BS IT 5M (2024-28) Portal
The Islamia University of Bahawalpur · Department of Information Technology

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
