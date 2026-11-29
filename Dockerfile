FROM node:22-bookworm-slim AS api-dependencies
WORKDIR /app/api
COPY api/package.json api/package-lock.json ./
RUN npm ci --omit=dev

FROM python:3.13-slim-bookworm AS python-dependencies
COPY --from=ghcr.io/astral-sh/uv:0.13.1 /uv /usr/local/bin/uv
WORKDIR /app/agent
COPY agent/pyproject.toml agent/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

FROM python:3.13-slim-bookworm
ENV PORT=8080 NODE_ENV=production PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY --from=api-dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=api-dependencies /app/api/node_modules ./api/node_modules
COPY --from=python-dependencies /app/agent/.venv ./agent/.venv
COPY api/package.json ./api/
COPY api/src ./api/src
COPY agent/agent.py agent/quiz_cli.py agent/topics.json ./agent/
RUN useradd --system --create-home quiz
USER quiz
EXPOSE 8080
CMD ["node", "api/src/server.js"]
