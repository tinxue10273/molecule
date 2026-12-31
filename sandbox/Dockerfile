# Independent execution sandbox for untrusted generated apps.
# The browser runs as the non-root pwuser inside this container. It has no
# database, model, or platform credentials and is launched with the Chromium
# sandbox enabled by default.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app
ENV NODE_ENV=production
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.mjs ./
RUN chown -R pwuser /app

USER pwuser
EXPOSE 10000
CMD ["node", "server.mjs"]
