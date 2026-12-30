FROM node:24-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3-alpine
COPY --from=web /web/dist /web
WORKDIR /app
CMD ["python", "-u", "app.py"]
