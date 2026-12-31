FROM node:24-alpine AS base
WORKDIR /app

FROM base AS dev
COPY package.json package-lock.json* ./
RUN npm install
COPY index.html vite.config.js ./
COPY src ./src
EXPOSE 4001 50051
CMD ["npm", "run", "dev"]

FROM base AS build
COPY package.json package-lock.json* ./
RUN npm install
COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

FROM base AS prod-deps
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

FROM base AS prod
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY src/backend ./src/backend
RUN chown -R node:node /app
USER node
EXPOSE 4001 50051
CMD ["node", "src/backend/server.js"]
