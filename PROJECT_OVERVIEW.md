# 📘 PROJECT OVERVIEW — InternAI (AI Internship Recommendation System)

> **Written in:** Simple, beginner-friendly English so anyone can understand how this project works.

---

## 1. What Is This Project?

**InternAI** is a website that connects **students** looking for internships with **recruiters** who are hiring. What makes it special is that it uses **Artificial Intelligence (AI)** to automatically read a student's resume (PDF), figure out their skills, and then recommend the best matching internships — kind of like how Netflix recommends movies based on what you've watched.

---

## 2. Folder Structure — What Each File and Folder Does

Here's what every file and folder in your project is for, explained in plain English:

```
AI-Internship-recommender-system/
│
├── 📄 server.js                  ← The "brain" of the whole app. This is the main
│                                    server file. It handles ALL the website's logic:
│                                    login, signup, posting internships, applying,
│                                    messaging, resume parsing, and AI recommendations.
│
├── 📄 database.js                ← Sets up the database (a file called database.sqlite).
│                                    Creates all the tables: users, internships,
│                                    applications, messages, profiles, and more.
│                                    Think of it as the "filing cabinet" setup.
│
├── 📄 database.sqlite            ← The actual database file — all user accounts,
│                                    internship listings, and applications are
│                                    stored in here as data.
│
├── 📄 .env                       ← Stores secret keys (Gemini AI key, JWT secret).
│                                    Never share this file! It's like the master
│                                    password file for the project.
│
├── 📄 package.json               ← Lists all the tools/libraries the project needs
│                                    to run (Express, bcrypt, Gemini AI, etc.).
│
├── 📄 import_data.js             ← A one-time script that reads internship data
│                                    from the CSV file and puts it into the database.
│
├── 📄 internship-dataset.csv     ← A spreadsheet file with sample internship data
│                                    (titles, companies, locations, stipends).
│
├── 📄 .gitignore                 ← Tells Git which files NOT to upload (like
│                                    node_modules and the database file).
│
├── 📄 README.md                  ← The project's introduction page on GitHub.
│
├── 📄 gap_analysis.md            ← An older report about what was missing (many
│                                    items from this list have now been fixed).
│
├── 📄 Gap_Analysis_Report.docx   ← Same gap analysis but as a Word document.
│
├── 📄 Master_Architecture_Audit.docx ← A detailed Word document about the system's
│                                       architecture and design decisions.
│
├── 📄 test_gaps_verification.js  ← A test script that checks whether the fixed
│                                    features (auth, validation, etc.) work correctly.
│
├── 📂 Frontend/                  ← All the web pages the user sees in the browser
│   ├── landing_page.html         ← The home page — "Find Internships Smarter with AI"
│   ├── student_auth.html         ← Student login and signup page
│   ├── recruiter_auth.html       ← Recruiter login and signup page
│   ├── student_dashboard.html    ← The main student page after login: see matches,
│   │                                apply, view applications, chat with recruiters
│   └── recruiter_dashboard.html  ← The main recruiter page: post internships, view
│                                    applicants, change statuses, chat with students
│
├── 📂 middleware/                ← "Security guards" that check requests before they
│   │                               reach the main server logic
│   ├── auth.js                   ← Handles login tokens (JWT). Makes sure only
│   │                                logged-in users can access protected features.
│   │                                Also checks user roles (student vs recruiter).
│   ├── validation.js             ← Checks that the data users send is valid
│   │                                (proper email format, strong password, etc.)
│   │                                using a library called Zod.
│   └── startup.js                ← Checks on server startup that all required
│                                    secret keys (.env variables) are set up.
│
├── 📂 db/                        ← Database connection layer (supports two databases)
│   ├── index.js                  ← Automatically picks SQLite (for development) or
│   │                                PostgreSQL (for production) based on settings.
│   ├── sqlite.js                 ← Points to the SQLite database file.
│   └── postgres.js               ← Connects to a PostgreSQL database (for when you
│                                    deploy the app to a real server).
│
├── 📂 services/                  ← The AI/Machine Learning brain of the project
│   ├── embedding_service.js      ← Uses Google's Gemini AI to convert resume text
│   │                                into a "number fingerprint" (embedding vector)
│   │                                that represents the student's skills.
│   └── vector_matching.js        ← Compares student "fingerprints" with internship
│                                    "fingerprints" to find the best matches.
│                                    Uses math (cosine similarity) to rank them.
│
└── 📂 scripts/                   ← Helper scripts for database migration
    ├── migrate_to_postgres.sql   ← SQL commands to set up the PostgreSQL database
    │                                with all the tables and indexes.
    └── migrate_sqlite_to_pg.js   ← A script that copies all data from SQLite to
                                     PostgreSQL when you're ready to go to production.
```

---

## 3. How the Three Main Parts Connect

```mermaid
flowchart TD
    A["🌐 Frontend\n(HTML pages in browser)"] -->|"User clicks buttons,\nfills forms"| B["⚙️ Backend\n(server.js on port 3000)"]
    B -->|"Reads/writes data"| C["🗄️ Database\n(database.sqlite)"]
    B -->|"Sends resume text"| D["🤖 AI Layer\n(Google Gemini API)"]
    D -->|"Returns skills,\nmatch scores"| B
    B -->|"Sends JSON data back"| A
```

### In plain English:

1. **Frontend** (what the user sees) → The 5 HTML pages in the `Frontend/` folder. They are built with Tailwind CSS (for styling) and React (loaded from a CDN, for the dashboard interactivity). When a user clicks a button or submits a form, the frontend sends a request to the backend.

2. **Backend** (the server logic) → `server.js` running on Node.js. It receives requests from the frontend, checks if the user is logged in (using JWT tokens), validates the data (using Zod), and either reads from or writes to the database. It also talks to the Gemini AI when needed.

3. **AI Recommendation System** → Two-part system:
   - **Part 1 (Always works):** `vector_matching.js` breaks the student's skills and internship descriptions into individual words, counts them, and uses math (TF-IDF + cosine similarity) to find the best matches. No internet needed.
   - **Part 2 (Needs Gemini API key):** `embedding_service.js` sends text to Google's Gemini AI and gets back a 768-number "fingerprint." These fingerprints are compared for even smarter matching. If the AI is unavailable, Part 1 takes over automatically.

---

## 4. What Is Completed (Already Built and Working) ✅

### Authentication System
- ✅ Student registration with password hashing (bcrypt)
- ✅ Student login with JWT token generation
- ✅ Recruiter registration (writes to both `users` and `recruiters` tables)
- ✅ Recruiter login with JWT token generation
- ✅ JWT middleware that protects API endpoints
- ✅ Role-Based Access Control (students can't post internships, recruiters can't apply)
- ✅ Self-or-role authorization (students can only see their own data)
- ✅ Password complexity enforcement on registration (uppercase, number required)
- ✅ Zod schema validation on all API inputs
- ✅ Rate limiting on login and AI endpoints (prevents abuse)

### Internship Management
- ✅ Recruiters can post new internships (title, description, stipend, location, type)
- ✅ Recruiters can edit their own internship listings
- ✅ Recruiters can archive (soft-delete) their internship listings
- ✅ Recruiters can change internship status (Open / Closed / Draft)
- ✅ Public listing of all open internships with search, location, and type filters (backend only)
- ✅ Pagination support on the internship listing API (backend only)

### Application System
- ✅ Students can apply to internships (with duplicate check — can't apply twice)
- ✅ Students can view their application history
- ✅ Recruiters can view applicants for each internship
- ✅ Recruiters can change application status (Applied → Under Review → Interview → Accepted/Rejected)
- ✅ Full audit trail: every status change is logged in the `status_history` table

### AI & Resume System
- ✅ PDF resume upload (5 MB limit, PDF-only validation, magic byte check)
- ✅ Resume text extraction from PDF using pdf2json
- ✅ AI-powered skill extraction using Gemini AI (with heuristic fallback)
- ✅ Student profile auto-creation from resume data
- ✅ Dynamic profile completeness scoring (0–100%)
- ✅ TF-IDF cosine similarity matching (works without Gemini API)
- ✅ Gemini embedding-based dense vector matching (768-dimensional)
- ✅ AI enrichment of top-5 recommendations with reasoning
- ✅ Background embedding generation for new profiles and internships

### Messaging System
- ✅ Recruiters can send messages to students
- ✅ Students can reply to recruiters
- ✅ Chat history is stored and retrievable
- ✅ Both dashboards have a chat UI

### Company System
- ✅ API endpoints to create, read, and update company profiles (backend only)

### Database & Infrastructure
- ✅ SQLite database with 9 tables and proper schema
- ✅ PostgreSQL migration script and schema ready
- ✅ Database adapter pattern (automatically uses SQLite or PostgreSQL)
- ✅ Environment variable validation at startup
- ✅ CORS configuration (restricted to allowed origins)
- ✅ Global error handler (catches file upload, CORS, and unhandled errors)
- ✅ CSV data importer for bulk-loading sample internships

### Frontend Pages
- ✅ Landing page with feature cards and role selection
- ✅ Student login/signup page with validation
- ✅ Recruiter login/signup page with validation
- ✅ Student dashboard with tabs: Dashboard, Browse, Applications, Messages
- ✅ Recruiter dashboard with tabs: Post Internship, My Listings, Messages
- ✅ AI match score badges on internship cards
- ✅ AI reasoning text shown for top recommendations
- ✅ Post-upload skill display and top-matches sidebar

---

## 5. What Is Remaining (Still Left to Build or Fix) ❌

### Must-Fix Bugs (Quick Fixes)
- ❌ Add auth tokens to 7 frontend fetch calls that are currently missing them (Apply, Profile Status, Recruiter Listings, Messages)
- ❌ Remove debug text "This is a toggle" from recruiter auth page
- ❌ Fix hardcoded "2 Upcoming Deadlines" to show real data or remove

### Missing Frontend Features
- ❌ Working navbar search bar (needs to wire to backend search API)
- ❌ Filter dropdowns for location and internship type
- ❌ Pagination UI (page numbers or "Load More" button)
- ❌ Student profile edit page (manually add/edit skills, experience, bio)
- ❌ Internship details page or modal (full description view)
- ❌ Company profile UI for recruiters
- ❌ Mobile hamburger menu (nav tabs are hidden on mobile)
- ❌ Loading spinners on all data-loading sections
- ❌ User-visible error messages when things go wrong
- ❌ 404 "Page Not Found" page
- ❌ Custom favicon for browser tab

### Missing Backend Features
- ❌ Forgot password / password reset flow
- ❌ Email verification on registration
- ❌ Notification system (new messages, status changes)
- ❌ Real-time messaging (WebSocket or polling)
- ❌ Admin dashboard and user management
- ❌ Token invalidation on logout

### Non-Functional / Polish
- ❌ Fix all sidebar action buttons (Skill Assessment, Job Alerts, Browse by Category — currently decorative only)
- ❌ Remove unused `docx` dependency from package.json
- ❌ Terms of Service and Privacy Policy pages

---

> [!IMPORTANT]
> **Bottom Line:** The backend (server, database, AI matching) is about **80% complete** — most of the core logic is solid. The frontend is about **60% complete** — it looks great visually but several buttons and features aren't connected to the backend yet. The biggest quick win is fixing the 7 missing auth headers, which will make the Apply, Profile, Listings, and Messages features all start working properly.
