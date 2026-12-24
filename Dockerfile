FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4173
ENV HOST=0.0.0.0

COPY package.json ./
COPY server.mjs ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p /app/var /app/exports && chown -R node:node /app

USER node
EXPOSE 4173
VOLUME ["/app/var"]

CMD ["node", "server.mjs"]
