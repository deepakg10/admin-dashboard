FROM node:22-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /srv/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/src ./src
COPY --from=web /src/frontend/dist /srv/frontend/dist
USER node
EXPOSE 3000
CMD ["node", "src/index.ts"]
