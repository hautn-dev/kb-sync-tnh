FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Copy manifest trước để tận dụng cache khi chỉ sửa code
COPY package.json package-lock.json ./
RUN npm install

COPY main.js scrape.js ./

# scrape.js xoá và tạo lại thư mục articles/ nên user node cần quyền ghi vào /app
RUN chown node:node /app
USER node

# Batch job: chạy xong thì container tự dừng
CMD ["node", "main.js"]