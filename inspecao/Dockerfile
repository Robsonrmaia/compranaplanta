FROM python:3.12-slim-trixie
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install --no-install-recommends -y clamav \
    && rm -rf /var/lib/apt/lists/* && /usr/bin/clamscan --version
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --requirement requirements.txt
COPY servico.py test_servico.py ./
USER 10001:10001
RUN python -m unittest test_servico
EXPOSE 8080
CMD ["gunicorn", "--bind", "0.0.0.0:8080", "--workers", "1", "--timeout", "27", "--max-requests", "100", "--worker-tmp-dir", "/tmp", "servico:app"]
