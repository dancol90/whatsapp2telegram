FROM node:26-alpine AS builder

WORKDIR /opt/app

COPY package*.json .
RUN npm install --production

ENV WHATSAPP_AUTH_DIR=/opt/auth
COPY index.js .

CMD ["npm", "start"]