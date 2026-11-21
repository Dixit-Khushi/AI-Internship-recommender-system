-- =======================================================================
-- PostgreSQL + pgvector Production Schema Migration Script
-- Internship Recommendation System
-- =======================================================================

-- 1. Enable Required Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector"; -- pgvector extension for ML embeddings

-- 2. Define Custom Types & Enums
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('student', 'recruiter', 'admin');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE application_status AS ENUM (
        'Applied', 
        'Under Review', 
        'Interview Scheduled', 
        'Accepted', 
        'Rejected', 
        'Withdrawn'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE internship_status AS ENUM ('Draft', 'Open', 'Closed', 'Archived');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 3. Unified Users Table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role user_role DEFAULT 'student' NOT NULL,
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    phone VARCHAR(30),
    is_active BOOLEAN DEFAULT TRUE,
    email_verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. Companies Table
CREATE TABLE IF NOT EXISTS companies (
    id SERIAL PRIMARY KEY,
    recruiter_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    logo_url TEXT,
    description TEXT,
    website VARCHAR(255),
    location VARCHAR(255),
    industry VARCHAR(100),
    verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. Internships Table with pgvector Embeddings
CREATE TABLE IF NOT EXISTS internships (
    id SERIAL PRIMARY KEY,
    recruiter_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    requirements TEXT,
    stipend VARCHAR(100),
    location VARCHAR(255),
    type VARCHAR(50) DEFAULT 'Remote',
    status internship_status DEFAULT 'Open',
    skills_required JSONB DEFAULT '[]'::jsonb,
    -- 768-dimensional vector embedding for Content-Based Cosine Similarity matching
    embedding vector(768),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- HNSW Vector Index for sub-millisecond Cosine Similarity Search:
CREATE INDEX IF NOT EXISTS idx_internships_embedding 
ON internships USING hnsw (embedding vector_cosine_ops);

-- 6. Student Profiles Table with pgvector Embeddings
CREATE TABLE IF NOT EXISTS student_profiles (
    student_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    skills JSONB DEFAULT '[]'::jsonb,
    experience TEXT,
    interests JSONB DEFAULT '[]'::jsonb,
    hobbies JSONB DEFAULT '[]'::jsonb,
    resume_text TEXT,
    resume_file_url TEXT,
    completeness_score INTEGER DEFAULT 0,
    -- 768-dimensional vector embedding of student skills & profile
    embedding vector(768),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- HNSW Vector Index on Student Profile Embeddings:
CREATE INDEX IF NOT EXISTS idx_student_profiles_embedding 
ON student_profiles USING hnsw (embedding vector_cosine_ops);

-- 7. Applications Table
CREATE TABLE IF NOT EXISTS applications (
    id SERIAL PRIMARY KEY,
    internship_id INTEGER REFERENCES internships(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    status application_status DEFAULT 'Applied',
    match_score_at_apply INTEGER,
    applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_student_internship_app UNIQUE (internship_id, student_id)
);

-- 8. Audit Logs: Application Status History Table
CREATE TABLE IF NOT EXISTS status_history (
    id SERIAL PRIMARY KEY,
    application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
    previous_status VARCHAR(50),
    new_status VARCHAR(50) NOT NULL,
    changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_by_role VARCHAR(50),
    notes TEXT,
    changed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 9. Messages Table
CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    recruiter_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    sender_type VARCHAR(20) CHECK (sender_type IN ('student', 'recruiter')),
    content TEXT NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_internships_recruiter ON internships(recruiter_id);
CREATE INDEX IF NOT EXISTS idx_applications_student ON applications(student_id);
CREATE INDEX IF NOT EXISTS idx_applications_internship ON applications(internship_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(recruiter_id, student_id);

-- 10. Automated Trigger for Updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS set_internships_updated_at ON internships;
CREATE TRIGGER set_internships_updated_at 
BEFORE UPDATE ON internships 
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_profiles_updated_at ON student_profiles;
CREATE TRIGGER set_profiles_updated_at 
BEFORE UPDATE ON student_profiles 
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
