# AI Internship Recommender System

An AI-powered platform connecting students with internship opportunities and recruiters with talented candidates.

## Features

- **AI Skill Detection**: Automatically extracts skills from resumes
- **Smart Matching**: Uses machine learning for optimal student-recruiter matching
- **Secure Authentication**: Password encryption and user management
- **Responsive Design**: Modern UI built with Tailwind CSS

## Tech Stack

- **Backend**: Node.js, Express.js, SQLite3
- **Frontend**: HTML, Tailwind CSS, JavaScript
- **Database**: SQLite
- **Authentication**: bcrypt for password hashing

## Setup

1. Clone the repository
2. Run `npm install` to install dependencies
3. Start the server with `node server.js`
4. Open `http://localhost:3000` in your browser

## API Endpoints

- `POST /api/register` - User registration
- `POST /api/login` - User authentication
- `GET /` - Serve landing page

## Project Structure

```
├── server.js          # Main server file
├── database.js        # Database configuration
├── package.json       # Dependencies
├── Frontend/          # Static web files
│   ├── landing_page.html
│   ├── student_auth.html
│   └── recruiter_auth.html
└── node_modules/      # Dependencies (not committed)
```</content>
<parameter name="filePath">c:\Users\dixit\OneDrive\Desktop\AI-Internship-recommender-system\README.md