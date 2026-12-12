# Playwright's image already has Node, Chromium and its system libraries.
# Match this tag to the @playwright/test version in templates/react-vite/package.json.
FROM mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f
RUN npm install -g corepack --force && corepack enable

# uv for the Python backend; it installs the Python version from pyproject.toml.
# Pinned, like the Playwright image above: uv's 0.x minor releases can change
# how it reads uv.lock, and "latest" would pick that up on whichever deploy
# happens next. Bump this on purpose, after uv sync --frozen works locally.
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /bin/
ENV UV_PYTHON=3.14

WORKDIR /app

# Install Python dependencies first, so code changes don't reinstall them
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

# Copy the backend code
COPY . .

# Job folders live here inside the container
ENV WORKSPACES_DIR=/data/workspaces
RUN mkdir -p /data/workspaces

EXPOSE 8000

# 8000 matches internal_port in fly.toml; PORT can override it locally
CMD ["sh", "-c", ".venv/bin/uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]