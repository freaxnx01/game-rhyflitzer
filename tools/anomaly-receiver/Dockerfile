# #2419: the Zürich anomaly report receiver -- dev only, never exposed past the LAN. Python stdlib only,
# so the image stays small; the logs go to stdout (docker reads them from there).
FROM python:3.12-alpine
WORKDIR /app
COPY server.py .
USER 1000
EXPOSE 8788
CMD ["python", "-u", "server.py"]
