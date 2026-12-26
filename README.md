# kb-sync-tnh

Build image:

    ```bash
    docker build -t kb-sync-tnh .
    ```

    Chạy, truyền 2 biến môi trường bắt buộc:

    ```bash
    docker run --rm --init \
      -e OPENAI_API_KEY=your-openai-api-key \
      -e VECTOR_STORE_ID=your-vector-store-id \
      kb-sync-tnh
    ```
