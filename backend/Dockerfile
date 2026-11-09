FROM node:22-alpine

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY backend/database ./database

WORKDIR /app
COPY Index.html ./Index.html
COPY Authentication ./Authentication
COPY landing-page ./landing-page
COPY organizer-pov ./organizer-pov
COPY redirectory ./redirectory
COPY sponsor-pov ./sponsor-pov

EXPOSE 3000
CMD ["npm", "--prefix", "backend", "start"]
