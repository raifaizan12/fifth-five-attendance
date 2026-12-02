# Class Portal (Vercel + Neon Postgres)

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

## Version 3: what's new
**Leave in attendance**
- A fourth attendance status, **Leave (Lv)**, next to Present / Late / Absent. Days on leave are *not* counted in anyone's percentage.
- Approved leave requests show a "Leave approved" badge on the attendance sheet. **Apply approved leave (N)** marks them all in one click, and
  "All present" / "All absent" automatically mark those students as on leave instead.
- Leave requests have a type (Sick, Personal, Family, Event, Other), a day count, and CR filters (Pending / Approved / Rejected / All).
  The CR gets a badge on the Leave tab for pending requests.

**Groups, created by the CR**
- Groups tab -> **Create a group** (name + description), rename, delete, and add / remove students from the group card.
- Students **pick their group from a list** at sign-up and in Account. Account -> Attendance rules -> "Students can create new groups" lets you
  force them to use only groups you made.
- Group **leaderboard** and rank by attendance. Groups that students typed in older versions are converted automatically.

**Reports**
- Presets (This week / This month / Last 30 days / All time), filters apply instantly.
- **Day-by-day register** for one subject (P / L / A / Lv for every class day) and an **"Only below X%"** filter.
- Summary tiles (average, number below the minimum, classes held, leave marks). CSV and Print include the leave columns.

**More features**
1. **Light / Dark / Auto theme** (sidebar button or Account).
2. **Attendance coach** for students: "you can miss N more classes" or "attend the next N classes to reach 75%".
3. **Monthly attendance calendar** and **day streak** for students.
4. **Needs attention** list on the CR's Home (students below the minimum).
5. **Search** on the attendance sheet and the Students tab, plus sort by group / name / lowest attendance.
6. **Pinned announcements.**
7. **Configurable minimum attendance %** (default 75, set in Account).

**Smoothness**
- Marking attendance is instant (optimistic update with automatic rollback), the date has previous / next-day buttons, tapping an active mark clears it.
- Loading skeletons and fade-in transitions, parallel data loading, no full-page flicker on actions, busy buttons, in-app dialogs instead of browser pop-ups.

Upgrading: nothing to run. On the first request the new `class_groups` table is created, the attendance status rule is widened to allow Leave,
and existing groups / data are kept.
