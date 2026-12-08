# OpenInventory — all-in-one image (frontend build + API + SQLite in a volume)
FROM node:20.20.2-alpine3.23 AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12.16-slim-trixie AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tzdata && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ ./backend/
COPY assets/ ./assets/
COPY --from=frontend /build/dist ./frontend/dist
# Fail the build instead of shipping a crash-looping container
RUN PYTHONPATH=/app/backend python -c "import app.main"
WORKDIR /app/backend
# SQLite lives on a volume so data survives container replacement
VOLUME ["/data"]
ENV DATABASE_URL=sqlite:////data/openinventory.db
EXPOSE 8410
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port 8410"]
