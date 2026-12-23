# GeoBiomass & Carbon Ledger Backend Dockerfile
# Tahap 10 SDLC: Ringan (python:3.11-slim), siap untuk Hugging Face Spaces (port 7860) & Render ($PORT)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Install system dependencies minimal untuk HTTPS & sertifikat SSL
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies terlebih dahulu (Docker layer cache)
COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

# Copy seluruh source code backend
COPY app ./app
COPY sql ./sql

# Jalankan sebagai non-root user (wajib untuk Hugging Face Spaces Docker SDK)
RUN useradd -m -u 1000 appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
