# API and worker (same image, different command). Build from the repository root.
FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.11.32 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1 PATH="/srv/.venv/bin:$PATH"
WORKDIR /srv
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend/alembic.ini ./
COPY backend/migrations ./migrations
COPY backend/app ./app
RUN useradd --system --uid 10001 rune && mkdir -p /data /secrets/api /secrets/publish \
  && chown -R rune /data /secrets
USER rune
ENV APP_ENV=prod VAR_DIR=/data
EXPOSE 8000
# No access log: it would record share tokens and signed URLs. The app logs each request without them.
# The API is reachable only through the proxy container, so its forwarded headers are trusted.
CMD ["uvicorn", "app.main:app_from_env", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-server-header", "--no-access-log", "--timeout-graceful-shutdown", "10"]
