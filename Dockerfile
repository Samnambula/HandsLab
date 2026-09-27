FROM node:24-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM python:3.13-slim-bookworm AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    FRONTEND_DIST_DIR=/app/frontend \
    UPLOAD_DIR=/app/uploads
WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt \
    && groupadd --system handslab \
    && useradd --system --gid handslab --home-dir /app handslab \
    && mkdir -p /app/uploads \
    && chown handslab:handslab /app/uploads
COPY backend/app ./app
COPY backend/alembic.ini ./alembic.ini
COPY backend/migrations ./migrations
COPY --from=frontend /build/dist ./frontend
COPY scripts/start-production.sh ./start-production.sh
USER handslab
EXPOSE 8000
CMD ["sh", "/app/start-production.sh"]
