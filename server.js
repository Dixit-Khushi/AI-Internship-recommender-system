require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const bcrypt = require('bcrypt');
const multer = require('multer');
const pdfParseLib = require('pdf-parse');
const pdfParse = pdfParseLib.default || pdfParseLib;
const { GoogleGenAI } = require('@google/genai');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize AI
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Initialize Multer for PDF upload in memory
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(bodyParser.json());

// Serve static files from the Frontend directory
app.use(express.static(path.join(__dirname, 'Frontend')));

// Redirect root to landing page
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'Frontend', 'landing_page.html'));
});

// Register Endpoint
app.post('/api/register', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        
        db.run(`INSERT INTO users (email, password) VALUES (?, ?)`, [email, hashedPassword], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.status(400).json({ error: 'Email already exists' });
                }
                return res.status(500).json({ error: 'Database error' });
            }
            res.status(201).json({ message: 'User registered successfully', userId: this.lastID });
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// Login Endpoint
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        if (!row) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const match = await bcrypt.compare(password, row.password);
        if (match) {
            res.json({ message: 'Login successful', userId: row.id, email: row.email });
        } else {
            res.status(401).json({ error: 'Invalid email or password' });
        }
    });
});

// Recruiter Register Endpoint
app.post('/api/recruiter_register', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        
        db.run(`INSERT INTO recruiters (email, password) VALUES (?, ?)`, [email, hashedPassword], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.status(400).json({ error: 'Email already exists' });
                }
                return res.status(500).json({ error: 'Database error' });
            }
            res.status(201).json({ message: 'Recruiter registered successfully', recruiterId: this.lastID });
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// Recruiter Login Endpoint
app.post('/api/recruiter_login', (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    db.get(`SELECT * FROM recruiters WHERE email = ?`, [email], async (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        if (!row) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const match = await bcrypt.compare(password, row.password);
        if (match) {
            res.json({ message: 'Login successful', recruiterId: row.id, email: row.email });
        } else {
            res.status(401).json({ error: 'Invalid email or password' });
        }
    });
});

// --- Internships Endpoints ---
app.post('/api/internships', (req, res) => {
    const { recruiter_id, title, description, stipend, location, type } = req.body;
    db.run(`INSERT INTO internships (recruiter_id, title, description, stipend, location, type) VALUES (?, ?, ?, ?, ?, ?)`,
        [recruiter_id, title, description, stipend, location, type],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Internship created', id: this.lastID });
        });
});

app.get('/api/internships', (req, res) => {
    db.all(`SELECT internships.*, recruiters.email as company FROM internships JOIN recruiters ON internships.recruiter_id = recruiters.id ORDER BY internships.created_at DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/internships/recruiter/:id', (req, res) => {
    db.all(`SELECT * FROM internships WHERE recruiter_id = ? ORDER BY created_at DESC`, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// --- Applications Endpoints ---
app.post('/api/applications', (req, res) => {
    const { internship_id, student_id } = req.body;
    db.run(`INSERT INTO applications (internship_id, student_id) VALUES (?, ?)`,
        [internship_id, student_id],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Applied successfully', id: this.lastID });
        });
});

app.get('/api/applications/student/:id', (req, res) => {
    db.all(`SELECT applications.*, internships.title as role, internships.location, internships.type, recruiters.email as company FROM applications JOIN internships ON applications.internship_id = internships.id JOIN recruiters ON internships.recruiter_id = recruiters.id WHERE applications.student_id = ? ORDER BY applications.applied_at DESC`, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/applications/internship/:id', (req, res) => {
    db.all(`SELECT applications.*, users.email as student_email FROM applications JOIN users ON applications.student_id = users.id WHERE applications.internship_id = ? ORDER BY applications.applied_at DESC`, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.put('/api/applications/:id/status', (req, res) => {
    const { status } = req.body;
    db.run(`UPDATE applications SET status = ? WHERE id = ?`, [status, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: "Status updated" });
    });
});

// --- Messages Endpoints ---
app.post('/api/messages', (req, res) => {
    const { recruiter_id, student_id, sender_type, content } = req.body;
    db.run(`INSERT INTO messages (recruiter_id, student_id, sender_type, content) VALUES (?, ?, ?, ?)`,
        [recruiter_id, student_id, sender_type, content],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Message sent', id: this.lastID });
        });
});

app.get('/api/messages/:recruiter_id/:student_id', (req, res) => {
    db.all(`SELECT * FROM messages WHERE recruiter_id = ? AND student_id = ? ORDER BY timestamp ASC`, [req.params.recruiter_id, req.params.student_id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/messages/recruiter/:id', (req, res) => {
    // Get unique students this recruiter has messaged
    db.all(`SELECT DISTINCT student_id, users.email as student_email FROM messages JOIN users ON messages.student_id = users.id WHERE recruiter_id = ?`, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/messages/student/:id', (req, res) => {
    // Get unique recruiters who have messaged this student
    db.all(`SELECT DISTINCT recruiter_id, recruiters.email as recruiter_email FROM messages JOIN recruiters ON messages.recruiter_id = recruiters.id WHERE student_id = ?`, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// AI Parse Resume Endpoint
app.post('/api/upload-resume', upload.single('resume'), async (req, res) => {
    try {
        const studentId = req.body.student_id;
        if (!studentId) return res.status(400).json({ error: 'Student ID is required' });
        if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });

        // Parse PDF
        const pdfData = await pdfParse(req.file.buffer);
        const resumeText = pdfData.text;

        // Ask Gemini to extract data
        const prompt = `
        You are an expert recruiter AI. Read the following resume text and extract the candidate's profile.
        Return ONLY a JSON object with the following schema, and no other text:
        {
            "skills": ["skill1", "skill2"],
            "experience": "A brief summary of their work experience",
            "interests": ["interest1", "interest2"],
            "hobbies": ["hobby1", "hobby2"]
        }
        
        Resume Text:
        ${resumeText}
        `;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
            config: {
                responseMimeType: "application/json",
            }
        });

        const parsedData = JSON.parse(response.text);

        // Save to Database
        db.run(`INSERT OR REPLACE INTO student_profiles (student_id, skills, experience, interests, hobbies, resume_text) 
                VALUES (?, ?, ?, ?, ?, ?)`, 
            [
                studentId, 
                JSON.stringify(parsedData.skills || []), 
                parsedData.experience || '', 
                JSON.stringify(parsedData.interests || []), 
                JSON.stringify(parsedData.hobbies || []), 
                resumeText
            ], 
            function(err) {
                if (err) return res.status(500).json({ error: 'Database error while saving profile' });
                res.json({ message: 'Profile extracted and saved', profile: parsedData });
            }
        );

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Error processing resume' });
    }
});

// AI Recommendations Endpoint
app.get('/api/recommendations/:student_id', (req, res) => {
    const studentId = req.params.student_id;
    
    // Fetch profile
    db.get('SELECT * FROM student_profiles WHERE student_id = ?', [studentId], (err, profile) => {
        if (err || !profile) return res.status(404).json({ error: 'Profile not found. Please upload a resume first.' });
        
        // Fetch internships
        db.all('SELECT * FROM internships', async (err, internships) => {
            if (err) return res.status(500).json({ error: 'Database error fetching internships' });
            if (internships.length === 0) return res.json([]);

            try {
                const prompt = `
                You are an expert AI matching engine for internships.
                I will provide a student's profile and a list of available internships.
                For each internship, calculate a match score (0-100) based on how well the student's skills, experience, and interests align with the internship's description, title, and requirements.
                Return ONLY a JSON array of objects, with no markdown formatting.
                Schema:
                [
                    { "internship_id": 1, "match_score": 95, "reasoning": "Strong match because..." }
                ]
                
                Student Profile:
                Skills: ${profile.skills}
                Experience: ${profile.experience}
                Interests: ${profile.interests}
                
                Available Internships:
                ${JSON.stringify(internships.map(i => ({ id: i.id, title: i.title, description: i.description, type: i.type })))}
                `;

                const response = await ai.models.generateContent({
                    model: 'gemini-2.5-flash',
                    contents: prompt,
                    config: {
                        responseMimeType: "application/json",
                    }
                });

                const recommendations = JSON.parse(response.text);
                
                // Map recommendations back to the full internship objects
                const rankedInternships = recommendations
                    .map(rec => {
                        const internship = internships.find(i => i.id === rec.internship_id);
                        if (internship) {
                            return { ...internship, match_score: rec.match_score, match_reasoning: rec.reasoning };
                        }
                        return null;
                    })
                    .filter(i => i !== null)
                    .sort((a, b) => b.match_score - a.match_score);

                res.json(rankedInternships);
            } catch (aiErr) {
                console.error(aiErr);
                res.status(500).json({ error: 'Error generating recommendations' });
            }
        });
    });
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
