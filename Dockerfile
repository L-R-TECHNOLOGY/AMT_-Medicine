# Built on Google Cloud Build and run on Cloud Run.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server.mjs ./
COPY public ./public
EXPOSE 8080
USER node
CMD ["node", "server.mjs"]
