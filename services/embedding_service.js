// services/embedding_service.js
// Gemini text-embedding-004 wrapper.
//
// Generates 768-dimensional dense vector embeddings for student profiles and
// internship descriptions and persists them in the `embeddings` table.
//
// These embeddings power Phase 4 pgvector cosine similarity matching, which
// is more accurate and far cheaper than prompting the full LLM for every query.
//
// Usage:
//   const { generateEmbedding, storeEmbedding, getEmbedding } = require('./embedding_service');

const { GoogleGenAI } = require('@google/genai');
const db = require('../db');

const EMBEDDING_MODEL = 'gemini-embedding-001';
const MAX_INPUT_CHARS = 8000; // ~2000 tokens; well within the model's limit

let _ai = null;
function getAiClient() {
    if (!_ai && process.env.GEMINI_API_KEY) {
        _ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }
    return _ai;
}

// ─── Core embedding generation ────────────────────────────────────────────────

/**
 * Generate a 768-dimensional embedding vector for the given text.
 * Returns null if the Gemini API key is absent or the call fails.
 *
 * @param {string} text - The text to embed
 * @returns {Promise<number[]|null>}
 */
async function generateEmbedding(text) {
    const ai = getAiClient();
    if (!ai || !text || !text.trim()) return null;

    try {
        const response = await ai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: text.slice(0, MAX_INPUT_CHARS),
            config: { outputDimensionality: 768 }
        });
        // SDK returns embeddings as response.embeddings[0].values
        return response?.embeddings?.[0]?.values ?? null;
    } catch (err) {
        console.error('[EmbeddingService] Generation failed:', err.message);
        return null;
    }
}

// ─── Persistence helpers ──────────────────────────────────────────────────────

/**
 * Persist an embedding vector to the `embeddings` table.
 * Uses INSERT OR REPLACE so it's safe to call after every profile update.
 *
 * @param {'student'|'internship'} entityType
 * @param {number} entityId
 * @param {number[]} vector - 768-dimensional float array
 */
function storeEmbedding(entityType, entityId, vector) {
    if (!vector || !vector.length) return;
    db.run(
        `INSERT OR REPLACE INTO embeddings (entity_type, entity_id, vector, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
        [entityType, entityId, JSON.stringify(vector)],
        (err) => {
            if (err) console.error('[EmbeddingService] Storage error:', err.message);
        }
    );
}

/**
 * Retrieve a stored embedding vector.
 *
 * @param {'student'|'internship'} entityType
 * @param {number} entityId
 * @param {function(Error|null, number[]|null): void} callback
 */
function getEmbedding(entityType, entityId, callback) {
    db.get(
        `SELECT vector FROM embeddings WHERE entity_type = ? AND entity_id = ?`,
        [entityType, entityId],
        (err, row) => {
            if (err || !row) return callback(null, null);
            try {
                callback(null, JSON.parse(row.vector));
            } catch (_) {
                callback(null, null);
            }
        }
    );
}

// ─── Async fire-and-forget helper ─────────────────────────────────────────────

/**
 * Generate and persist an embedding in the background (non-blocking).
 * Logs failures but never throws — safe to call anywhere without await.
 *
 * @param {'student'|'internship'} entityType
 * @param {number} entityId
 * @param {string} text - Raw text to embed
 */
function generateAndStore(entityType, entityId, text) {
    generateEmbedding(text)
        .then(vector => {
            if (vector) storeEmbedding(entityType, entityId, vector);
        })
        .catch(err => {
            console.error('[EmbeddingService] Background generate-and-store failed:', err.message);
        });
}

module.exports = {
    generateEmbedding,
    storeEmbedding,
    getEmbedding,
    generateAndStore
};
