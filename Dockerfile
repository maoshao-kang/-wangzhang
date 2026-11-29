FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:online

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/apps/plane-hall/src/quiz ./apps/plane-hall/src/quiz
RUN mkdir -p /data
ENV DATA_DIR=/data
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/index.js"]