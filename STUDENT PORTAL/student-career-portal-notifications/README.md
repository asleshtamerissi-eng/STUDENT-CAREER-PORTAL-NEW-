# Student Career Portal

A self-contained, single-file HTML/CSS/JavaScript web application (`Student Career Portal (1).html`) that aggregates career, scholarship, course, aptitude, government job, and internship resources for students, complete with student registration, role-based login, live notice ticker, deadline alerts, and an admin management dashboard.

## Features

### Authentication & Password Security
- **Student Login (`#f-in`):** Students log in with their registered email address or auto-generated Student ID (`SCPxxxx`) and password. Unregistered accounts and incorrect passwords are rejected with clear inline errors.
- **Admin Login (`#f-ad`):** Restricted to the configured administrator email and password, verified using SHA-256 digests (`crypto.subtle` with a pure-JS SHA-256 fallback so hashing works consistently across `file://` and HTTP contexts).
- **Student Registration (`#f-rg`):** Captures full name, email, phone, college, course/year, state, password, and alert category preferences, generating a unique `SCPxxxx` Student ID.
- **Password Strength & Short-Password Popup:**
  - Live password strength meter and requirements checklist (`8+` characters, uppercase letter, lowercase letter, digit, and special character).
  - Entering fewer than 8 characters triggers an accessible modal popup (`Password Must Be 8 Characters`) and blocks account creation.
  - Passwords that are `8+` characters but fail strength criteria are rejected (`Password needs to be strong...`).
- **Show/Hide Password Toggle:** Available on all login and registration password fields.

### Student Dashboard
- **Live News Ticker:** Continuously scrolling notice bar highlighting urgent/flashing notices and upcoming deadlines.
- **5-Slide Resource Carousel & Topic Tiles:** Interactive carousel and quick-jump topic tiles covering **74 curated links** across five categories:
  1. **Scholarships** (13 sources — Government, Private, Study abroad)
  2. **Courses** (14 sources — Government, Free, Global platforms)
  3. **Aptitude** (13 sources — Practice, Coding, Mock tests)
  4. **Govt Jobs and Exams** (16 sources — Job portals, Job alerts, Exams, State, Banking, Science, Defence)
  5. **Internships and Jobs** (18 sources — Internships, Startups, Job portals, Companies)
- **Personalized Deadline Tracker & Notifications:** Filters upcoming deadlines within 14 days based on the student's selected interests, tracks unread alerts via the header bell menu, and supports optional browser `Notification` alerts for deadlines within 3 days.
- **Responsive Light & Dark Themes:** Automatically adapts to system `prefers-color-scheme` and mobile/desktop viewports.

### Admin Dashboard
- **Overview Stats:** Displays live counts of registered students, active news/deadlines, and total source links.
- **Post News & Deadlines (`#f-nw`):** Add new notices with category, deadline date, link, and an optional live ticker flash toggle; delete existing items.
- **Add Source Links (`#f-lk`):** Append custom sites directly into any of the 5 category dropdowns.
- **Registered Students Table:** View registered students' names, Student IDs, emails, colleges, and selected alert categories.

## Getting Started

The portal works on its own in a browser. To also send **real email and SMS**, run the small notification server below.

1. Clone this repository or download `Student Career Portal (1).html`.
2. Double-click `Student Career Portal (1).html` to open it directly in any modern browser (Chrome, Edge, Firefox, Safari).

## Client-Side Storage

Accounts, sessions, notices, and admin-added links are stored locally in the browser using `localStorage` (with a `window.name` fallback if `localStorage` is restricted):
- `scp_u` — Registered student accounts (with SHA-256 password hashes)
- `scp_s` — Active login session
- `scp_n` — News and deadline items (seeded with 6 sample notices on first load)
- `scp_x` — Custom source links added by the admin
- `scp_seen_<id>` / `scp_bn_<id>` — Read notification state and daily browser alert tracking

> **Note:** Because this is a client-side prototype, data is stored per browser/origin rather than in a remote database.

## Email & SMS Notifications

A small Node server (`server/server.js`) sends alerts by **email (SMTP)** and **SMS (Twilio)**:

- **Login alert:** every student login sends a "new login" message to the student's email and mobile number.
- **New notice alert:** when the admin posts news/a deadline, matching students are messaged immediately.
- **Deadline reminders:** daily at 09:00 (`REMINDER_CRON`), students get reminders 7, 3, 1 and 0 days before each deadline (`REMINDER_DAYS`), only for categories they chose, never twice.
- Students choose Email and/or SMS at registration and must enter a mobile number.
- Admin dashboard has a **Send due reminders now** button for testing.

### Run it
```bash
npm install
cp .env.example .env     # fill in SMTP_* and TWILIO_* (leave blank to test: messages are written to server/data/outbox.log)
npm start                # open http://localhost:3000
```
Set a long random `TOKEN_SECRET`. Default region is India (`+91`, `Asia/Kolkata`); change `DEFAULT_COUNTRY_CODE` / `PORTAL_TZ` if needed.

### Notes
- The server must be hosted somewhere that runs Node (Render, Railway, a VPS). Static-only hosts cannot send SMS/email. If the page is hosted elsewhere, set `window.SCP_API='https://your-server'` before the main script.
- SMS to Indian numbers usually needs DLT template registration with your SMS provider; Twilio trial accounts can only text verified numbers.
- This is still a prototype: logins are verified in the browser, and phone/email are not OTP-verified. For production, move login to the server and verify contacts with an OTP.
