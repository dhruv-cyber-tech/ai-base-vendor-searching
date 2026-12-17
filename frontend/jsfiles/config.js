/**
 * Occasia Frontend API Configuration
 *
 * After deploying the FastAPI backend to Hugging Face Spaces (Docker),
 * paste your live Space URL below WITHOUT a trailing slash, for example:
 *   API_BASE_URL: "https://your-username-occasia-api.hf.space"
 *
 * Leave as "" (empty string) only when serving frontend/ directly from FastAPI
 * on the same origin (e.g., local `uvicorn main:app --reload`).
 */
window.OCCASIA_CONFIG = {
    API_BASE_URL: "",
};
