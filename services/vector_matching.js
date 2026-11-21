// services/vector_matching.js
// Content-Based Vector Embedding & Cosine Similarity Engine
//
// Two matching strategies are available:
//
//   1. TF-IDF Token Matching  (rankByVectorSimilarity)
//      Works without Gemini API. Builds a vocabulary from the student's profile
//      and all open internships, then scores by cosine similarity + skill overlap.
//      Ready to use immediately with no additional setup.
//
//   2. Dense Embedding Matching  (rankByEmbeddingSimilarity)  — Phase 4
//      Requires pre-computed 768-dim Gemini embeddings stored in the `embeddings`
//      table (or pgvector column in PostgreSQL).  Call generateAndStore() from
//      embedding_service.js after each resume upload / internship creation to
//      keep embeddings fresh.  This method is more semantically accurate and
//      scales to millions of records via pgvector HNSW index.

// ─── Math helpers ─────────────────────────────────────────────────────────────

/**
 * Cosine similarity between two numeric vectors.
 * Returns a value in [0, 1] where 1 means identical direction.
 */
function cosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
    const len = Math.min(vecA.length, vecB.length);
    let dotProduct = 0, normA = 0, normB = 0;

    for (let i = 0; i < len; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }

    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// ─── Strategy 1: TF-IDF Token Matching ───────────────────────────────────────

function tokenize(text) {
    if (!text) return [];
    return String(text)
        .toLowerCase()
        .replace(/[^a-z0-9+#.\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 1);
}

function createVocabularyVector(tokens, vocabulary) {
    const wordCounts = new Map();
    for (const w of tokens) {
        wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
    }
    return vocabulary.map(term => wordCounts.get(term) || 0);
}

/**
 * Rank internships using TF-IDF cosine similarity + keyword overlap bonus.
 * Falls back gracefully when Gemini embeddings are not available.
 *
 * @param {object} studentProfile - Row from student_profiles table
 * @param {object[]} internships  - Rows from internships table
 * @returns {object[]} Internships annotated with match_score and match_reasoning
 */
function rankByVectorSimilarity(studentProfile, internships) {
    if (!studentProfile || !internships || internships.length === 0) return [];

    let studentSkills = [];
    try {
        studentSkills = typeof studentProfile.skills === 'string'
            ? JSON.parse(studentProfile.skills)
            : (studentProfile.skills || []);
    } catch (_) {
        studentSkills = [];
    }

    const studentTokens = [
        ...studentSkills.flatMap(s => tokenize(s)),
        ...tokenize(studentProfile.experience),
        ...tokenize(studentProfile.interests)
    ];

    // Build a shared vocabulary across student + all internships
    const vocabSet = new Set(studentTokens);
    internships.forEach(i => {
        tokenize(i.title).forEach(t => vocabSet.add(t));
        tokenize(i.description).forEach(t => vocabSet.add(t));
        tokenize(i.type).forEach(t => vocabSet.add(t));
    });
    const vocabulary = Array.from(vocabSet);
    const studentVector = createVocabularyVector(studentTokens, vocabulary);

    return internships.map(internship => {
        const internshipTokens = [
            ...tokenize(internship.title),
            ...tokenize(internship.description),
            ...tokenize(internship.type),
            ...tokenize(internship.location)
        ];
        const internshipVector = createVocabularyVector(internshipTokens, vocabulary);
        const rawSim = cosineSimilarity(studentVector, internshipVector);

        // Keyword overlap bonus
        const fullText = `${internship.title} ${internship.description || ''}`.toLowerCase();
        const matchedSkills = studentSkills.filter(
            s => s && fullText.includes(String(s).toLowerCase().trim())
        );
        const overlapRatio = studentSkills.length > 0 ? matchedSkills.length / studentSkills.length : 0;

        // Score formula: baseline 40 + vector similarity (35) + overlap bonus (25)
        const score = Math.min(98, Math.max(40, Math.round(40 + rawSim * 35 + overlapRatio * 25)));

        let reasoning;
        if (matchedSkills.length > 0) {
            reasoning = `Strong alignment with your skills in ${matchedSkills.slice(0, 3).join(', ')}.`;
        } else if (rawSim > 0.2) {
            reasoning = `Good contextual match with your experience and interests in ${internship.type || 'this field'}.`;
        } else {
            reasoning = 'General opportunity matching your overall technical profile.';
        }

        return { ...internship, match_score: score, match_reasoning: reasoning, vector_similarity: Number(rawSim.toFixed(4)) };
    }).sort((a, b) => b.match_score - a.match_score);
}

// ─── Strategy 2: Dense Embedding Matching (Phase 4 / pgvector) ───────────────

/**
 * Rank internships using pre-computed Gemini embeddings.
 * Called when a student embedding is available in the `embeddings` table.
 *
 * Each internship that has a stored embedding is ranked by cosine similarity
 * against the student vector.  Internships without a stored embedding fall back
 * to a neutral score of 50.
 *
 * When running on PostgreSQL + pgvector, replace this in-process loop with a
 * single SQL query using the <=> operator:
 *
 *   SELECT *, 1 - (embedding <=> $studentVector) AS similarity
 *   FROM internships
 *   ORDER BY embedding <=> $studentVector
 *   LIMIT 20;
 *
 * @param {number[]} studentEmbedding - 768-dim float array for the student
 * @param {object[]} internships      - Rows from internships table
 * @param {Map<number, number[]>} embeddingMap - internshipId → embedding vector
 * @returns {object[]} Internships sorted by semantic similarity descending
 */
function rankByEmbeddingSimilarity(studentEmbedding, internships, embeddingMap) {
    if (!studentEmbedding || !internships || internships.length === 0) return [];

    return internships.map(internship => {
        const internshipEmbedding = embeddingMap.get(internship.id);
        const similarity = internshipEmbedding
            ? cosineSimilarity(studentEmbedding, internshipEmbedding)
            : 0;

        // Map cosine similarity [0,1] to a score in [40,98]
        const score = internshipEmbedding
            ? Math.min(98, Math.max(40, Math.round(40 + similarity * 58)))
            : 50; // neutral score for un-embedded internships

        const reasoning = similarity > 0.7
            ? 'Highly similar profile based on semantic embedding analysis.'
            : similarity > 0.4
                ? 'Moderately similar profile based on semantic analysis.'
                : 'General match based on your overall profile.';

        return {
            ...internship,
            match_score: score,
            match_reasoning: reasoning,
            vector_similarity: Number(similarity.toFixed(4)),
            match_method: internshipEmbedding ? 'dense_embedding' : 'fallback'
        };
    }).sort((a, b) => b.match_score - a.match_score);
}

module.exports = {
    cosineSimilarity,
    rankByVectorSimilarity,
    rankByEmbeddingSimilarity
};
