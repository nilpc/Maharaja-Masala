FROM node:22-alpine
WORKDIR /app
COPY public ./public
COPY server.cjs .
USER node
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["node", "server.cjs"]
