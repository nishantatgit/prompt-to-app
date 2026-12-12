import os

from dotenv import load_dotenv
from fastapi.middleware.cors import CORSMiddleware
from config import ENV_FILE

loaded = load_dotenv(ENV_FILE)
print(
    f"[startup] .env loaded from {ENV_FILE}: {loaded} | "
    f"LANGSMITH_TRACING={os.getenv('LANGSMITH_TRACING')} | "
    f"LANGSMITH_PROJECT={os.getenv('LANGSMITH_PROJECT')}"
)

from fastapi import FastAPI  # noqa: E402

from api.routes import router  # noqa: E402
from api.voice import router as voice_router  # noqa: E402
from api.credits import router as credits_router  # noqa: E402
from api.feedback import router as feedback_router  # noqa: E402
from api.push import router as push_router  # noqa: E402

# Seconds a browser may reuse a CORS preflight answer.
PREFLIGHT_MAX_AGE = 7200

app = FastAPI()
app.include_router(router)
app.include_router(voice_router)
app.include_router(credits_router)
app.include_router(feedback_router)
app.include_router(push_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(","),
    allow_methods=["GET", "POST"],
    # Authorization: the admin page at app.vyskar.com/admin sends ADMIN_TOKEN.
    allow_headers=["Content-Type", "X-Vyskar-Visitor", "Authorization"],
    # Every request with the visitor header or a JSON or WAV body waits for
    # a preflight first, one per URL. Starlette's default lets browsers keep
    # the answer for 10 minutes; 2 hours (Chrome's cap) saves that extra
    # round trip on a slow phone network when a visitor comes back to the
    # same screen later in the session. Safari keeps it 10 minutes at most.
    max_age=PREFLIGHT_MAX_AGE,
)
