FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# Run as a non-root user (Hugging Face Spaces also runs containers as uid 1000).
RUN useradd --create-home --uid 1000 decisio && mkdir -p /data && chown decisio /data
USER decisio

EXPOSE 8000

# The API is stateless, so the container needs no volume. PORT lets free
# hosts (Hugging Face Spaces, Render, Koyeb) pick the port.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
