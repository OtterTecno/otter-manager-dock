FROM node:24-alpine

WORKDIR /agent
COPY server.js ./server.js

ENV AGENT_HOST=0.0.0.0
ENV AGENT_PORT=4002
ENV DOCKER_SOCKET=/var/run/docker.sock

EXPOSE 4002

CMD ["node", "server.js"]
