FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json build.mjs server.mjs ./
COPY --chown=node:node assets/ assets/
COPY --chown=node:node drizzle/ drizzle/
COPY --chown=node:node src/ src/
RUN chown node:node /app && install -d -o node -g node /app/data
USER node
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs"]
