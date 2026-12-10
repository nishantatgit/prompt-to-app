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
from api.server_errors import ServerErrors  # noqa: E402

app = FastAPI()
app.include_router(router)
app.include_router(voice_router)
app.include_router(credits_router)
app.include_router(feedback_router)
app.include_router(push_router)

# Added before CORS so it runs inside it: an unexpected error's 500 then
# carries the CORS headers, and the browser can read it (api/server_errors.py).
app.add_middleware(ServerErrors)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(","),
    allow_methods=["GET", "POST"],
    # Authorization: the admin page at app.vyskar.com/admin sends ADMIN_TOKEN.
    allow_headers=["Content-Type", "X-Vyskar-Visitor", "Authorization"],
)
