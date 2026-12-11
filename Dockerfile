FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production PORT=5556
COPY package.json ./
COPY src ./src

USER node
EXPOSE 5556
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1
CMD ["node", "src/index.js"]
