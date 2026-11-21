# 🔍 PROJECT AUDIT REPORT — InternAI Internship Recommendation System

> **Audit Date:** November 20, 2026  
> **Written in:** Simple, easy-to-understand English

---

## Part A: Things That Are Currently Broken or Not Working

This section lists every button, feature, and connection in the project that is **not working correctly right now**. Each item tells you what's wrong, where the problem is, and what it means.

---

### 🔴 Critical Bugs (Will cause errors for users)

#### 1. "Apply Now" Button Fails — Missing Login Token
- **What's wrong:** When a student clicks "Apply Now" on an internship card, the request is sent **without the login token** (the Authorization header). The server requires a valid login token to accept applications, so it will reject every application with a "401 Access Denied" error.
- **Where:** [student_dashboard.html, Lines 308–314](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L308-L314)
- **What needs fixing:** The `handleApply` function sends `headers: {'Content-Type': 'application/json'}` but forgets to include `...getAuthHeaders()`. Add the auth header so the server knows who is applying.

#### 2. Profile Status Fetch Fails — Missing Login Token
- **What's wrong:** When the dashboard loads, it tries to fetch the student's profile completion score. But the request goes out **without a login token**. The server requires authentication for this endpoint, so it returns 401 and the profile score stays stuck at the default 25%.
- **Where:** [student_dashboard.html, Line 227](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L227)
- **What needs fixing:** Change `fetch(\`/api/students/${id}/profile-status\`)` to include `headers: { ...getAuthHeaders() }`.

#### 3. Recruiter's "My Listings" Fetch Fails — Missing Login Token
- **What's wrong:** When a recruiter opens the "My Listings" tab, the internship list is fetched **without a login token**. The server endpoint `/api/internships/recruiter/:id` requires authentication (line 388 in server.js), so the request fails and the recruiter sees an empty list.
- **Where:** [recruiter_dashboard.html, Lines 122–124](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/recruiter_dashboard.html#L122-L124)
- **What needs fixing:** Add `headers: { ...getAuthHeaders() }` to the fetch call.

#### 4. Recruiter "View Applicants" Fails — Missing Login Token
- **What's wrong:** Same issue as above. When a recruiter clicks on an internship listing to see who applied, the fetch to `/api/applications/internship/:id` goes out without authentication.
- **Where:** [recruiter_dashboard.html, Lines 140–142](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/recruiter_dashboard.html#L140-L142)
- **What needs fixing:** Add `headers: { ...getAuthHeaders() }` to the fetch call.

#### 5. Student Messages Fetch Fails — Missing Login Token
- **What's wrong:** When a student goes to the Messages tab, the recruiter list and messages are fetched without an auth token. The server requires authentication for messaging endpoints.
- **Where:** [student_dashboard.html, Lines 284–286 and 301–303](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L284-L303)
- **What needs fixing:** Add `headers: { ...getAuthHeaders() }` to both `fetchMessagedRecruiters` and `fetchMessages`.

#### 6. Student Send Message Fails — Missing Login Token
- **What's wrong:** When a student sends a chat message, the POST request doesn't include the auth token.
- **Where:** [student_dashboard.html, Lines 322–340](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L322-L340)
- **What needs fixing:** Add `...getAuthHeaders()` to the headers alongside `'Content-Type': 'application/json'`.

#### 7. Recruiter Messages Fetch Fails — Missing Login Token
- **What's wrong:** When a recruiter goes to Messages, the student list fetch at `/api/messages/recruiter/:id` is missing auth headers.
- **Where:** [recruiter_dashboard.html, Lines 151–153 and 170–173](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/recruiter_dashboard.html#L151-L173)
- **What needs fixing:** Add `headers: { ...getAuthHeaders() }` to both `fetchMessagedStudents` and `fetchMessages`.

---

### 🟡 Non-Working UI Elements (They look clickable but do nothing)

#### 8. Notification Bell Icon — Does Nothing
- **What's wrong:** The bell icon (🔔) in the student dashboard navbar has a red dot suggesting notifications exist, but clicking it does absolutely nothing. There is no notification system built.
- **Where:** [student_dashboard.html, Lines 80–83](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L80-L83)
- **Impact:** Confuses users who think there are unread notifications.

#### 9. Navbar Search Bar — Does Nothing
- **What's wrong:** The search bar in the student dashboard top bar accepts text input but has no `onChange` handler or submit logic. Typing into it and pressing Enter does nothing — no search is performed.
- **Where:** [student_dashboard.html, Lines 72–78](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L72-L78)
- **Impact:** Looks functional but doesn't actually search.

#### 10. "Complete Profile" Button — Does Nothing
- **What's wrong:** The "Complete Profile" button on the profile completion banner is a plain button with no click handler. Clicking it doesn't navigate anywhere or open a form.
- **Where:** [student_dashboard.html, Lines 481–483](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L481-L483)
- **Impact:** Users can't manually complete their profile by filling in details.

#### 11. "Take Skill Assessment" Button — Does Nothing
- **What's wrong:** This sidebar action button is decorative only. No assessment feature is built.
- **Where:** [student_dashboard.html, Line 682](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L682)

#### 12. "Set Job Alerts" Button — Does Nothing
- **What's wrong:** This sidebar action button is decorative only. No job alert or email notification system is built.
- **Where:** [student_dashboard.html, Line 683](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L683)

#### 13. "Browse by Category" Button — Does Nothing
- **What's wrong:** This sidebar action button is decorative only. No category browsing page exists.
- **Where:** [student_dashboard.html, Line 684](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L684)

#### 14. "Premium Career Coaching — Learn More" Button — Does Nothing
- **What's wrong:** This promotional card and its button are purely decorative. No coaching feature exists.
- **Where:** [student_dashboard.html, Lines 686–693](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L686-L693)

#### 15. User Profile Avatar / Dropdown — Only Shows Logout
- **What's wrong:** The user avatar and dropdown menu only have a "Logout" option. There is no way to view or edit your profile (name, photo, skills, bio) from here.
- **Where:** [student_dashboard.html, Lines 84–90](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L84-L90)

#### 16. "Upcoming Deadlines" Card — Shows Fake Data
- **What's wrong:** The dashboard card says there are "2" upcoming deadlines, but this number is hardcoded (not real). There is no deadline tracking system in the database.
- **Where:** [student_dashboard.html, Line 456](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/student_dashboard.html#L456)

---

### 🟠 Minor Issues

#### 17. Recruiter Auth — Toggle Text Shows "This is a toggle"
- **What's wrong:** When a recruiter clicks "Sign Up" on the login page, the toggle area briefly shows the debug text "This is a toggle" before the sign-in link. This looks unprofessional.
- **Where:** [recruiter_auth.html, Line 80](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/Frontend/recruiter_auth.html#L80)
- **What needs fixing:** Remove the text "This is a toggle \<br/\>" from the innerHTML string.

#### 18. `docx` Package Installed But Never Used
- **What's wrong:** The package `docx` (for generating Word documents) is listed in `package.json` dependencies but is never imported or used anywhere in the project. It's wasting space in `node_modules`.
- **Where:** [package.json, Line 31](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/package.json#L31)

#### 19. `industry` Field Accepted But Never Saved
- **What's wrong:** The company creation and update API endpoints accept an `industry` field in the validation schema, but the SQL INSERT/UPDATE queries never actually save it to the database.
- **Where:** [server.js, Lines 252–260 (create) and Lines 285–307 (update)](file:///c:/Users/dixit/OneDrive/Desktop/AI-Internship-recommender-system/server.js#L252-L260)

---

## Part B: Things Missing to Make This a Real, Complete Website

These are features that a professional internship website would need but are **not built yet**:

| # | Missing Feature | Why It Matters |
|---|----------------|----------------|
| 1 | **Student Profile Edit Page** | Students can only upload a resume. There's no form to manually add/edit skills, experience, interests, bio, or profile picture. |
| 2 | **Password Reset / Forgot Password** | If a user forgets their password, there is no way to recover their account. |
| 3 | **Email Verification** | Anyone can register with any email (even fake ones). No email verification is sent. |
| 4 | **Loading Spinners on All Pages** | Only the recommendations section has a loading spinner. All other data fetches (applications, messages, listings) show nothing while loading — the user thinks the page is broken. |
| 5 | **Error Messages Shown to User** | Most fetch errors are silently logged to the console. If a request fails, the user has no idea why. |
| 6 | **Mobile Responsiveness** | The dashboard sidebar buttons, messages panel, and application tables don't work well on phone screens. The nav tabs are hidden on mobile (`hidden md:flex`) with no hamburger menu. |
| 7 | **Notification System** | The bell icon exists but there is no system to create, store, or display notifications (new messages, status changes, etc.). |
| 8 | **Application Status Tracking for Students** | Students can see the status text in their applications list, but there's no timeline, detail view, or status history visible to them. |
| 9 | **Recruiter Company Profile** | Recruiters can create a company via the API, but there is no UI for it. Students also can't see company profiles/logos on internship cards. |
| 10 | **Internship Details Page** | There's no way to click on an internship card and see the full description, requirements, and company info on a dedicated page. |
| 11 | **Search & Filter System** | The backend supports search, location, and type filters. But the frontend has no filter dropdowns or working search bar to use them. |
| 12 | **Pagination** | The backend supports pagination, but the frontend loads all internships at once with no "Load More" or page numbers. |
| 13 | **Admin Dashboard** | There's no admin panel to manage users, moderate content, or view platform analytics. |
| 14 | **Logout Token Invalidation** | The logout button clears localStorage but doesn't invalidate the JWT token server-side. The old token could still be used until it expires. |
| 15 | **Real-Time Chat (WebSockets)** | The messaging system works through manual refresh. There's no WebSocket or polling for real-time message updates. |
| 16 | **Terms of Service / Privacy Policy Pages** | No legal pages exist. |
| 17 | **404 Page** | Navigating to a wrong URL shows a blank page instead of a helpful "Page Not Found" page. |
| 18 | **Favicon** | The browser tab shows the default icon — no custom InternAI favicon. |

---

## Part C: Step-by-Step Fix Plan

### 🔧 Step 1 — Fix Broken Buttons & Core Features (Completed ✅)

All core buttons and connections have now been fixed:

| # | What was Fixed | Status |
|---|----------------|--------|
| 1.1 | Added auth login token to `handleApply` in `student_dashboard.html` | ✅ Fixed |
| 1.2 | Added auth login token to `profile-status` fetch in `student_dashboard.html` | ✅ Fixed |
| 1.3 | Added auth login token to `fetchInternships` & `fetchApplications` in `recruiter_dashboard.html` | ✅ Fixed |
| 1.4 | Added auth login token to all messaging fetches across both dashboards | ✅ Fixed |
| 1.5 | Removed "This is a toggle" debug text from `recruiter_auth.html` | ✅ Fixed |
| 1.6 | Connected navbar search bar to backend `/api/internships?search=...` endpoint | ✅ Fixed |
| 1.7 | Replaced fake deadline card with real "Scheduled Interviews" count from database | ✅ Fixed |

---

### 🛠 Step 2 — Add Important Missing Features (Do This Next)

These are the features needed to make the website feel complete and professional:

| # | Feature to Add | Effort |
|---|---------------|--------|
| 2.1 | Build a Student Profile Edit page (edit skills, experience, bio manually) | 2–3 hours |
| 2.2 | Add filter dropdowns (Location, Type) and wire the search bar to backend filters | 1–2 hours |
| 2.3 | Add loading spinners to all data-fetching sections | 30 min |
| 2.4 | Add user-visible error messages (toast/banner) when API calls fail | 1 hour |
| 2.5 | Build an Internship Details modal/page (full description, requirements, company) | 1–2 hours |
| 2.6 | Add a mobile-friendly hamburger menu to the nav bar | 1 hour |
| 2.7 | Build a Company Profile UI for recruiters | 1–2 hours |
| 2.8 | Add pagination UI ("Load More" button or page numbers) for internship listings | 1 hour |
| 2.9 | Wire the "Complete Profile" button to scroll to / open a profile editor | 30 min |

**Expected time: ~10–14 hours**

### ✨ Step 3 — Final Polish (Do This Last)

These make the website production-ready and professional:

| # | Polish Item | Effort |
|---|------------|--------|
| 3.1 | Add a Forgot Password flow (email reset link) | 3–4 hours |
| 3.2 | Add email verification on registration | 2–3 hours |
| 3.3 | Build a simple notification system (new messages, status changes) | 3–4 hours |
| 3.4 | Add a 404 "Page Not Found" page | 30 min |
| 3.5 | Add a custom favicon | 10 min |
| 3.6 | Remove unused `docx` dependency from package.json | 2 min |
| 3.7 | Add Terms of Service and Privacy Policy pages | 1–2 hours |
| 3.8 | Implement real-time messaging (WebSocket or polling) | 3–4 hours |
| 3.9 | Add an admin dashboard (optional for a college project) | 5–8 hours |

**Expected time: ~18–28 hours**

---

> [!TIP]
> **Recommended priority:** Start with **Step 1** — it's just quick fixes that will make all the existing buttons work. Then move to **Step 2** for the most impactful new features. Step 3 is "nice to have" polish for when everything else works.
