FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/* \
 && pip3 install --break-system-packages --no-cache-dir pandas

WORKDIR /app/trajectory-visualizer
COPY trajectory-visualizer/package.json trajectory-visualizer/package-lock.json ./
RUN npm ci --omit=dev

COPY trajectory-visualizer/ ./
COPY ["trajectory construction", "/app/trajectory construction"]
COPY demo-data/ /app/demo-data/

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    TRAJECTORY_DATA_ROOT=../demo-data \
    TRAJECTORY_PYTHON=python3

# Verify the actual Linux/Python image and bundled data before deployment.
RUN npm run build && node --test tests/deployment-data.test.mjs
EXPOSE 10000
CMD ["npm", "start"]
